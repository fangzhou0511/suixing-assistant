import {uuid,str,now,need,reject,terminal} from './store.mjs'
import {trackedUsage} from './usage.mjs'
import {runExec} from './codex.mjs'
import {scopeOf} from './access.mjs'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

export async function demoRun({prompt,signal,onStep,action,ask,onPartial}){
  onStep('演示模式 · 本次不消耗模型额度')
  await delay(420,undefined,{signal})
  if(prompt.includes('演示提问')||prompt.includes('ApprovalProbe'))await ask({kind:'question',title:'核对格式',detail:'请补充需要的语言'})
  if(prompt.includes('WaitProbe'))await delay(5000,undefined,{signal})
  if(action==='calendar')return {answer:JSON.stringify({title:'演示日程',start:'2027-02-05T12:00:00Z',end:'2027-02-05T13:00:00Z'})}
  if(action==='email')return {answer:'【演示草稿】感谢你的来信。我会核实安排后回复。'}
  if(action==='develop')return {answer:JSON.stringify({summary:'【演示】修复示例加法',changes:[{name:'sum.js',text:'function sum(a,b) { return a + b }\nmodule.exports = sum\n'}]})}
  const answer='【演示结果】未调用模型。\n\n云端办公、电脑派活、跨来源处理、邮件回复、软件操作和断线。'
  if(action==='inspect'&&onPartial){
    onStep('正在整理演示答复')
    onPartial(answer.slice(0,13))
    await delay(1000,undefined,{signal})
    onPartial(answer.slice(0,28))
    await delay(1000,undefined,{signal})
  }
  return {answer}
}

export class Jobs {
  queue=[]
  // Preflight holds the proposed file list and a pending decision, never the folder contents.
  // Never give up an execution slot once a model or an output writer has started.
  preflight=new Map()
  paused=false
  closing=false
  running=null
  steering=new Map()
  purges=new Set()
  constructor(store,{mode='live',engine,workspace,approvalMs=180000}={}){
    this.store=store;this.mode=mode;this.workspace=workspace;this.approvalMs=approvalMs
    this.engine=engine||(mode==='demo'?demoRun:runExec)
  }
  recover(){
    for(const row of this.store.db.prepare("SELECT id,owner FROM cards WHERE state IN ('running','queued','waiting','validating','stopping')").all()){
      const t=this.store.get('task',row.id,row.owner)
      if(!terminal.has(t.state))this.mark(t,'needs_review','上次服务退出，执行情况待核对，未自动重跑')
    }
  }
  mark(t,state,text,kind){
    this.store.txn(()=>this.store.record(t,state,text,kind))
  }
  runner(id){return this.preflight.get(id)||(this.running?.t.id===id?this.running:null)}
  load(owner,id){
    const current=this.runner(id)?.t
    return current?.owner===owner?current:this.store.get('task',id,owner)
  }
  unchanged(owner,id,after){
    need(/^[0-9]{1,12}$/.test(after),'进度序号无效')
    if(this.queue.some(q=>q.owner===owner&&q.id===id))return false
    const t=this.running?.t
    if(t?.owner===owner&&t.id===id)return t.lastSeq===Number(after)
    return this.store.unchanged(owner,id,after)
  }
  queueInfo(owner,id){
    const mine=this.queue.filter(q=>q.owner===owner)
    const i=mine.findIndex(q=>q.id===id)
    if(i<0)return {}
    const waiting=this.running?.t
    const waitReason=this.paused?'电脑已暂停接单':waiting?.owner===owner&&waiting.state==='waiting'?'前一项等待你的确认':
      i>0?'前面还有 '+i+' 项排队任务':waiting?'电脑正在处理其他任务':'等待电脑开始'
    return {queuePosition:i+1,queueCount:mine.length,waitReason}
  }
  cards(owner){
    return this.store.cards(owner).map(t=>t.state==='queued'?{...t,...this.queueInfo(owner,t.id)}:t)
  }
  move(owner,id,position){
    const task=this.load(owner,id)
    const mine=this.queue.filter(q=>q.owner===owner)
    const index=mine.findIndex(q=>q.id===id)
    need(task.state==='queued'&&index>=0,'任务已开始或不再排队，请刷新',409)
    need(Number.isInteger(position)&&position>=1&&position<=mine.length,'本机队列位置已变化，请刷新',409)
    if(position!==index+1){
      const [moved]=mine.splice(index,1)
      mine.splice(position-1,0,moved)
      // Keep all other devices' slots in place.
      this.mark(task,'queued','已调整到你的队列第 '+position+' 位','progress')
      let i=0
      this.queue=this.queue.map(q=>q.owner===owner?mine[i++]:q)
    }
    return this.view(task)
  }
  conversation(t){
    if(!t.parentId)return {history:[],historyMore:false}
    const history=[],seen=new Set([t.id])
    let parentId=t.parentId
    while(parentId&&history.length<10&&!seen.has(parentId)){
      const previous=this.store.get('task',parentId,t.owner)
      const {id,prompt,answer,createdAt}=previous
      history.unshift({id,prompt:prompt.slice(0,1200).replace(/[\ud800-\udbff]$/,''),answer:answer.slice(0,3600).replace(/[\ud800-\udbff]$/,''),createdAt,
        truncated:prompt.length>1200||answer.length>3600})
      parentId=previous.parentId;seen.add(id)
    }
    return {history,historyMore:!!parentId}
  }
  view(t,detailed=true){
    const {id,requestId,projectId,action,prompt,format,state,createdAt,updatedAt,answer,error,progress,lastSeq,files,pending,parentId}=t
    return {id,taskId:id,requestId,projectId,action,prompt,format,state,createdAt,updatedAt,answer,error,progress,lastSeq,
      files:files.map(({id,name,size})=>({id,name,size})),pending,parentId,
      partial:state==='running'&&this.running?.t===t?this.running.partial:undefined,
      replyTo:detailed?t.replyTo:undefined,preferences:detailed?t.preferences:undefined,checks:detailed?t.checks:undefined,usage:detailed?trackedUsage(t.usage):undefined,timeoutMinutes:t.timeoutMinutes||5,retryOf:t.retryOf,selected:detailed?t.selected:undefined,startedAt:t.startedAt,finishedAt:t.finishedAt,stages:detailed?t.stages:undefined,
      ...(state==='queued'?this.queueInfo(t.owner,id):{}),
      ...(detailed?this.conversation(t):{}),
      canFollow:state==='completed'&&!t.localOnly,canSteer:state==='running'&&!!this.running?.steer&&this.running.t.id===id}
  }
  create(owner,b,parent,retryOf){
    const {requestId,projectId,action}=b
    const prompt=str(b.prompt,12000)
    const uploadIds=b.uploadIds??[],source=b.source??null,format=b.format||''
    const params={projectId,action,prompt,format,uploadIds,source,parentId:parent?.id||null}
    if(b.preferences){
      params.preferences=str(b.preferences,1000)
    }
    if(b.selected!==undefined)params.selected=b.selected
    if(b.timeoutMinutes!==undefined){
      need([5,15,30,60].includes(b.timeoutMinutes),'执行时限可选 5、15、30 或 60 分钟')
      params.timeoutMinutes=b.timeoutMinutes
    }
    if(retryOf)params.retryOf=retryOf
    const {id,fresh}=this.store.once(owner,requestId,params,()=>{
      need(!this.paused&&!this.closing,'已暂停接单',503)
      need(this.queue.length+[...this.preflight.values()].filter(r=>r.t.state==='waiting').length<10,'队列已满，请稍后再试',429)
      this.workspace.validate(owner,params)
      const scope=scopeOf(params)
      need(!scope||!parent||parent.accessEpoch,'旧任务没有可复用的授权，请重新选择资料并新建任务',409)
      const accessEpoch=scope?this.workspace.access.check(owner,scope,parent?.accessEpoch):undefined
      const t={id:uuid(),owner,requestId,...params,accessEpoch,createdAt:now(),files:[],answer:'',lastSeq:0,pending:null,error:''}
      this.store.record(t,'queued','电脑已接收')
      return t.id
    })
    if(fresh){this.queue.push({id,owner});setImmediate(()=>this.pump())}
    return this.view(this.load(owner,id))
  }
  resume(owner,id,{requestId,timeoutMinutes}){
    const t=this.load(owner,id)
    need(['needs_review','failed','interrupted','blocked'].includes(t.state),'只能重新启动未完成的任务，请先核对原任务',409)
    const scope=scopeOf(t)
    if(scope){
      need(t.accessEpoch,'请重新选择并授权资料',409)
      this.workspace.access.check(owner,scope,t.accessEpoch)
    }
    const parent=t.parentId?this.load(owner,t.parentId):null
    return this.create(owner,{...t,requestId,timeoutMinutes:timeoutMinutes??t.timeoutMinutes},parent,id)
  }
  async message(owner,id,b){
    const t=this.load(owner,id),text=str(b.text,12000)
    if(b.mode==='follow'){
      need(t.state==='completed'&&!t.localOnly,'此任务暂不支持追问',409)
      // The parent thread contains the previous inputs. Only read newly selected uploads.
      return this.create(owner,{...t,prompt:text,uploadIds:b.uploadIds??[],requestId:b.requestId},t)
    }
    const r=this.running,params={id,text,mode:b.mode}
    if(b.mode==='steer'){
      // A retry of a delivered message succeeds even after the turn has moved on.
      if(this.store.seen(owner,b.requestId,params))return this.view(t)
      const sending=this.steering.get(owner+b.requestId)
      if(sending){
        need(sending.id===id&&sending.text===text,'请求编号已用于其他内容',409)
        await sending.done
        return this.view(t)
      }
    }
    need(b.uploadIds===undefined||Array.isArray(b.uploadIds)&&!b.uploadIds.length,'正在执行时只能补充文字，完成后可追加附件')
    need(b.mode==='steer'&&r?.t===t&&r.steer&&t.state==='running','此轮已结束或不能追加',409)
    // Record the request only after Codex accepted it. A failed send stays retryable with the same number.
    const done=(async()=>{
      try{await r.steer(text)}catch{reject(409,'追加要求未送达，请重试')}
      this.store.once(owner,b.requestId,params,()=>id)
      this.store.audit(owner,'已追加要求',id)
      if(t.state==='running')this.mark(t,t.state,'已追加要求','progress')
    })()
    this.steering.set(owner+b.requestId,{id,text,done})
    try{await done}finally{this.steering.delete(owner+b.requestId)}
    return this.view(t)
  }
  async pump(){
    if(this.running||this.closing||this.paused||!this.queue.length)return
    const {id,owner}=this.queue.shift()
    const t=this.load(owner,id)
    if(t.state!=='queued'){setImmediate(()=>this.pump());return}
    const parked=this.preflight.get(id)
    if(parked){
      this.preflight.delete(id)
      this.running=parked
      this.mark(t,'running','已获准，继续准备资料')
      parked.proceed()
      return
    }
    const r=this.running={t,ab:new AbortController(),preparing:true}
    const signal=r.ab.signal
    const cwd=join(this.store.root,'jobs',id)
    // Only unsaved, running plain-language tasks have a partial snapshot.
    // Sequence gaps are intentional: transient tokens are not persisted as events.
    const onPartial=text=>{
      if(this.running!==r||signal.aborted||t.state!=='running'||!['inspect','email'].includes(t.action))return
      if(typeof text!=='string'||!text)return
      const chunk=text.slice(0,64000).replace(/[\ud800-\udbff]$/,'')
      if(chunk===r.partial)return
      r.partial=chunk
      t.lastSeq++
    }
    const onStep=step=>{if(!signal.aborted&&t.state==='running')this.mark(t,'running',step,'progress')}
    const ask=details=>{
      signal.throwIfAborted()
      need(!r.resolve,'已有待确认请求',409)
      const pending={id:uuid(),kind:details.kind||'approval',title:details.title,detail:details.detail,expiresAt:new Date(Date.now()+this.approvalMs).toISOString()}
      t.pending=pending;r.steer=null
      this.mark(t,'waiting',pending.title)
      if(r.preparing&&pending.kind==='approval'){
        this.preflight.set(id,r)
        this.running=null
        setImmediate(()=>this.pump())
      }
      return new Promise((resolve,reject)=>{
        const settle=(value,err)=>{
          clearTimeout(r.timer);r.resolve=null;t.pending=null
          if(!signal.aborted&&this.preflight.get(id)===r&&value==='accept'){
            r.proceed=()=>{r.proceed=null;if(signal.aborted)reject(new Error('任务已停止'));else resolve(value)}
            this.mark(t,'queued','本人已允许，等待可用执行位置')
            this.queue.unshift({id,owner})
            setImmediate(()=>this.pump())
            return
          }
          if(!signal.aborted)this.mark(t,'running',err?'确认已失效':'本人已答复')
          err?reject(new Error(err)):resolve(value)
        }
        r.resolve=settle
        r.timer=setTimeout(()=>settle(null,'确认超时，未批准'),this.approvalMs)
      })
    }
    try{
      this.mark(t,'running',t.uploadIds.length?'正在读取 '+t.uploadIds.length+' 份附件':'准备任务资料')
      mkdirSync(cwd,{recursive:true})
      const context=await this.workspace.prepare(t,cwd,ask)
      r.preparing=false
      signal.throwIfAborted()
      onStep(context.localAnswer?'电脑本地识别完成，未调用模型':this.mode==='live'?'正在调用本机 Codex':'正在演示')
      const result=context.localAnswer?{answer:context.localAnswer}:await this.engine({...context,action:t.action,cwd,signal,onStep,onPartial,ask,
        timeout:(t.timeoutMinutes||5)*60000,
        onSteer:fn=>{r.steer=fn},task:t})
      signal.throwIfAborted()
      r.steer=null
      need(typeof result.answer==='string'&&result.answer.trim()&&result.answer.length<=300000,'未收到有效结果',422)
      if(context.localAnswer)t.localOnly=true
      t.usage=result.usage
      this.mark(t,'validating',t.action==='inspect'?'检查输出':t.action==='develop'?'核对代码改动':'生成并核对成品')
      const final=await this.workspace.finish(t,result,cwd,ask,context)
      signal.throwIfAborted()
      t.files=final.files||[]
      t.answer=final.answer??result.answer
      t.checks=final.checks
      t.replyTo=context.replyTo
      t.thread=result.thread
      this.mark(t,'completed','已完成')
    }catch(e){
      const stopped=signal.aborted
      const message=stopped?'已中断，未自动重跑':e.status||e.pause||/^(订阅额度|Codex |未确认|执行超时|确认超时|登录或|对话|未找到 Windows|用户拒绝)/.test(e.message)?e.message:'执行失败，请检查文件格式和电脑工具配置'
      const blocked=!stopped&&e.pause===true
      if(blocked)this.paused=true
      t.error=message
      this.mark(t,stopped?'interrupted':blocked?'blocked':'failed',message)
    }finally{
      clearTimeout(r.timer)
      this.preflight.delete(id)
      if(this.running===r)this.running=null
      for(const p of this.purges)p.check()
      if(!this.closing)setImmediate(()=>this.pump())
    }
  }
  respond(owner,id,pid,b,kind){
    const t=this.load(owner,id),r=this.runner(id),p=t.pending
    need(t.state==='waiting'&&r?.t===t&&p?.id===pid&&p.kind===kind&&Date.parse(p.expiresAt)>Date.now()&&r.resolve,'确认已失效或已处理',409)
    if(kind==='approval')need(['accept','decline'].includes(b.decision))
    r.resolve(kind==='approval'?b.decision:str(b.text,4000))
    this.store.audit(owner,kind==='approval'?(b.decision==='accept'?'本人允许一次':'本人拒绝'):'本人已补充回答',id)
    return this.view(t)
  }
  cancel(owner,id){
    const t=this.load(owner,id)
    const parked=this.preflight.get(id)
    if(parked&&!terminal.has(t.state)){
      this.queue=this.queue.filter(q=>q.id!==id)
      this.mark(t,'stopping','正在停止')
      parked.ab.abort()
      parked.resolve?.(null,'任务已停止')
      parked.proceed?.()
    }else if(t.state==='queued'){
      this.queue=this.queue.filter(q=>q.id!==id)
      this.mark(t,'interrupted','已从队列取消')
    }else if(this.running?.t===t&&!terminal.has(t.state)){
      this.mark(t,'stopping','正在停止')
      this.running.ab.abort()
      this.running.resolve?.(null,'任务已停止')
    }
    return this.view(t)
  }
  changedAccess(owner,keys){
    if(keys.some(k=>k==='mail'||k==='calendar'))this.workspace.forget(owner)
    for(const q of [...this.queue,...Array.from(this.preflight.values(),r=>r.t).filter(t=>t.state==='waiting')]){
      if(q.owner===owner&&keys.includes(scopeOf(this.load(owner,q.id))))this.cancel(owner,q.id)
    }
    const active=this.running?.t
    if(active?.owner===owner&&keys.includes(scopeOf(active)))this.cancel(owner,active.id)
  }
  // Remove everything kept for a phone that is no longer paired. Resolves to false when something is left.
  purge(owner){
    const item={}
    item.done=new Promise(ok=>{
      item.check=()=>{
        // A cancelled task still writes its final state. Wait for it, or the record would come back.
        if(item.started||this.running?.t.owner===owner||[...this.preflight.values()].some(r=>r.t.owner===owner))return
        item.started=true
        this.store.purge(owner).then(()=>true,()=>false).then(done=>{this.purges.delete(item);ok(done)})
      }
    })
    this.purges.add(item);item.check()
    return Promise.race([item.done,delay(10000,false,{ref:false})])
  }
  async purgeUnpaired(){
    return (await Promise.all(this.store.unpaired().owners.map(o=>this.purge(o)))).every(Boolean)
  }
  revoke(owner){
    this.workspace.access?.forget(owner)
    this.workspace.forget?.(owner)
    for(const q of [...this.queue,...Array.from(this.preflight.values(),r=>r.t).filter(t=>t.state==='waiting')])if(q.owner===owner)this.cancel(owner,q.id)
    if(this.running?.t.owner===owner)this.cancel(owner,this.running.t.id)
    this.store.revoke(owner)
  }
  async stop(){
    this.closing=true
    if(this.running)this.cancel(this.running.t.owner,this.running.t.id)
    for(const {t} of this.preflight.values())this.cancel(t.owner,t.id)
    while(this.running||this.preflight.size)await delay(25)
    await Promise.all([...this.purges].map(p=>p.done))
  }
}
