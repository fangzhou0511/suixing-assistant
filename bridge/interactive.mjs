import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {relative} from 'node:path'
import {cleanEnv,nativeExe,checkLogin,safeFlags,codexError,pauseError,BRIDGE_VERSION,SUPPORTED_CODEX} from './codex.mjs'
import {need} from './store.mjs'

// Account or provider mismatches affect every task, so they pause the bridge.
const verified=(flag,message)=>{if(!flag)throw pauseError(message,403)}
// One active, private pipe per turn. No WebSocket, no passthrough RPC.
export async function runSession(opts){
  const disabled=await isolated({...opts,inspectOnly:true})
  if(opts.preflight)return {overrides:disabled.length/2}
  return isolated({...opts,disabled})
}
async function isolated({cwd,prompt,image,signal,onStep,ask,onSteer,onPartial,previous,timeout=300000,inspectOnly=false,disabled=[],ephemeral=false}){
  const exe=nativeExe(),env=cleanEnv()
  const {version}=checkLogin(exe,env)
  need(version===SUPPORTED_CODEX,'Codex 交互协议版本未核对，请更新适配器或切回普通模式',409)
  signal.throwIfAborted()
  const cp=spawn(exe,['app-server','--stdio',...safeFlags(),'-c','plugins={}','-c','approval_policy="on-request"','-c','sandbox_mode="read-only"',...disabled],
    {cwd,env,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']})
  return new Promise((resolve,reject)=>{
    let seq=0,saved,thread,turn,buffer='',answer='',stopped=false,cancelTimer,diag='',closed=false,usage=null,agentItem=null
    const requests=new Map()
    const send=v=>{if(cp.stdin.writable&&!closed)cp.stdin.write(JSON.stringify(v)+'\n')}
    const rpc=(method,params)=>new Promise((ok,no)=>{
      if(closed)return no(Error('对话已结束'))
      const id=++seq
      requests.set(id,{ok,no,method});send({id,method,params})
    })
    const finish=(err,value)=>{
      if(closed)return
      closed=true;clearTimeout(timer);clearTimeout(cancelTimer)
      signal.removeEventListener('abort',interrupt)
      for(const p of requests.values())p.no(Error('对话已中止'))
      requests.clear()
      cp.stdin.end()
      const term=setTimeout(()=>{if(cp.exitCode===null)cp.kill()},1500);term.unref()
      if(err)reject(err);else resolve(value)
    }
    const interrupt=()=>{
      if(stopped)return
      stopped=true
      if(thread&&turn){
        send({id:++seq,method:'turn/interrupt',params:{threadId:thread,turnId:turn}})
        cancelTimer=setTimeout(()=>{cp.kill();finish(Error('对话中断未确认'))},4500)
      }else{cp.kill();finish(Error('对话已中止'))}
    }
    const timer=setTimeout(()=>{cp.kill();finish(Error('执行超时，未自动重发'))},timeout)
    signal.addEventListener('abort',interrupt,{once:true})
    cp.stdin.on('error',()=>{})
    cp.stderr.on('data',b=>{diag=(diag+b.toString()).slice(-4000)})
    cp.on('error',()=>finish(Error('Codex 启动失败')))
    cp.on('close',()=>finish(codexError(diag)))
    async function inbound(message){
      const {method,id,params:p={}}=message
      if(!method){
        const q=requests.get(id)
        if(!q)return
        requests.delete(id)
        if(message.error){const e=codexError(message.error.message);e.message+=' ['+q.method+']';q.no(e)}
        else q.ok(message.result)
        return
      }
      if(id!=null){
        // Refuse all elevation. Business approvals for file generation are separate.
        if(method==='item/commandExecution/requestApproval'||method==='item/fileChange/requestApproval')return send({id,result:{decision:'decline'}})
        if(method==='item/permissions/requestApproval')return send({id,result:{permissions:{},scope:'turn'}})
        if(method==='item/tool/requestUserInput'&&p.threadId===thread&&p.turnId===turn){
          const answers={}
          for(const q of p.questions||[]){
            const value=await ask({kind:'question',title:String(q.header||'需要补充').slice(0,90),detail:String(q.question||'').slice(0,1500)})
            answers[q.id]={answers:[value]}
          }
          send({id,result:{answers}})
          return
        }
        return send({id,error:{code:-32601,message:'Unsupported by this client'}})
      }
      if(!thread||p.threadId!==thread||closed)return
      if(method==='turn/started')turn=p.turn.id
      if(p.turnId&&p.turnId!==turn)return
      if(method==='item/started'&&p.item?.type==='agentMessage'){
        agentItem=p.item
        buffer=''
      }
      if(method==='item/agentMessage/delta'&&typeof p.delta==='string'){
        // The bridge exposes only user-facing answer text. Never forward raw protocol events.
        if(!agentItem||agentItem.id!==p.itemId||agentItem.phase&&agentItem.phase!=='final_answer')return
        buffer+=p.delta
        need(buffer.length<=300000,'回复过长，请拆分要求',422)
        onPartial?.(buffer)
      }
      if(method==='item/completed'&&p.item?.type==='agentMessage'){
        if(p.item.phase==='commentary')onStep('Codex 正在整理内容')
        else answer=p.item.text
        buffer='';agentItem=null
      }
      if(method==='thread/tokenUsage/updated')usage=p.tokenUsage?.last||null
      if(method==='turn/completed'&&p.turn?.id===turn){
        if(stopped||p.turn.status==='interrupted')finish(Error('对话已中止'))
        else if(p.turn.status!=='completed')finish(codexError([p.turn.error?.message,JSON.stringify(p.turn.error?.codexErrorInfo)].filter(Boolean).join(' ')))
        else finish(null,{answer:answer||buffer,thread,usage,ephemeral:saved===false})
      }
    }
    createInterface({input:cp.stdout,crlfDelay:Infinity}).on('line',line=>{
      try{inbound(JSON.parse(line)).catch(finish)}catch{finish(Error('对话协议解析失败'))}
    })
    async function start(){
      await rpc('initialize',{clientInfo:{name:'suixing_local',title:'Suixing',version:BRIDGE_VERSION},capabilities:{experimentalApi:false}})
      send({method:'initialized'})
      const a=await rpc('account/read',{refreshToken:false})
      verified(a?.account?.type==='chatgpt','身份不符，停止使用套餐')
      const {config}=await rpc('config/read',{includeLayers:false})
      if(inspectOnly){
        const flags=[]
        for(const group of ['mcp_servers','plugins']){
          for(const key of Object.keys(config[group]||{})){
            verified(/^[\w@:-]{1,180}$/.test(key),'供应商预检遇到无法验证的工具配置')
            flags.push('-c',group+'.'+key+'.enabled=false')
          }
        }
        return finish(null,flags)
      }
      verified(config?.model_provider==='openai','供应商未确认，停止交互模式')
      verified(!config.openai_base_url,'供应商地址被覆盖，停止交互模式')
      verified(Object.values(config.mcp_servers||{}).every(v=>v?.enabled===false),'供应商预检发现其他 MCP 工具，停止交互模式')
      verified(!Object.values(config.plugins||{}).some(v=>v?.enabled),'供应商预检发现启用中的插件，停止交互模式')
      const res=await rpc(previous?.thread?'thread/resume':'thread/start',{
        ...(previous?.thread?{threadId:previous.thread}:{ephemeral}),
        cwd,sandbox:'read-only',approvalPolicy:'on-request',approvalsReviewer:'user'})
      verified(res.modelProvider==='openai'&&res.sandbox?.type==='readOnly'&&!res.sandbox?.networkAccess&&
        res.approvalsReviewer==='user'&&relative(cwd,res.cwd)==='','供应商、沙箱或工作目录不符，拒绝启动')
      thread=res.thread.id;saved=!res.thread.ephemeral
      const input=[{type:'text',text:prompt}]
      if(image)input.push({type:'localImage',path:image})
      const started=await rpc('turn/start',{threadId:thread,input})
      turn=started.turn.id
      if(closed)return
      onSteer(async text=>{await rpc('turn/steer',{threadId:thread,expectedTurnId:turn,input:[{type:'text',text}]})})
      onStep('Codex 已开始处理，可在本轮补充要求')
    }
    start().catch(finish)
  })
}
