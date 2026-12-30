import {existsSync, realpathSync} from 'node:fs'
import {join} from 'node:path'
import {spawn, execFile, execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'

export function nativeExe() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const platform = arch==='x64'?'x86_64':'aarch64'
  const root = join(process.env.APPDATA||join(homedir(),'AppData','Roaming'),'npm','node_modules','@openai','codex')
  const vendor = ['vendor',platform+'-pc-windows-msvc']
  for(const base of [join(root,'node_modules','@openai','codex-win32-'+arch),root]){
    for(const sub of ['bin','codex']){
      const file=join(base,...vendor,sub,'codex.exe')
      if(existsSync(file))return realpathSync(file)
    }
  }
  throw new Error('未找到 Windows npm 版 Codex，请在电脑核对安装。')
}
// Never inherit the parent agent, editor RPC handles, alternative providers or API keys.
export function cleanEnv(src=process.env) {
  return Object.fromEntries(Object.entries(src).filter(([k])=>/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|USERPROFILE|USERNAME|USERDOMAIN|COMPUTERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|TEMP|TMP|HOMEDRIVE|HOMEPATH|SYSTEMDRIVE|COMSPEC|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|LANG)$/i.test(k)))
}
export const BRIDGE_VERSION='0.8.0'
export const SUPPORTED_CODEX='codex-cli 0.167.0'
const subscription=child=>/^Logged in (using|with) ChatGPT\s*$/mi.test(child.stdout+'\n'+child.stderr)
export function checkLogin(exe=nativeExe(),env=cleanEnv()){
  const opt={env,windowsHide:true,timeout:12000,encoding:'utf8',stdio:['ignore','pipe','pipe']}
  let version,ok=false,checked=false
  try{
    version=execFileSync(exe,['--version'],opt).trim()
    const child=process.getBuiltinModule('node:child_process').spawnSync(exe,['login','status'],opt)
    checked=!child.error && child.status!==null
    ok=child.status===0 && subscription(child)
  }catch{}
  // A slow or failed launch says nothing about the account, so only this task stops.
  if(!checked) throw new Error('Codex 登录状态检查未完成，本次未执行，请稍后重试。')
  if(!ok) throw pauseError('未确认当前 Windows 用户以 ChatGPT 登录，已停止。请在电脑检查 codex login status。')
  return {version,login:'ChatGPT'}
}
// Only these two local queries may run when the user opens Health. Never start a turn.
async function probe(exe=nativeExe(),env=cleanEnv()){
  const run=args=>new Promise(done=>{
    const child=execFile(exe,args,{env,windowsHide:true,timeout:6000,maxBuffer:32768,encoding:'utf8'},
      (err,stdout,stderr)=>done(err?null:{stdout,stderr}))
    child.stdin?.end()
  })
  const [version,auth]=await Promise.all([run(['--version']),run(['login','status'])])
  return {version:version?.stdout.trim(),login:auth&&subscription(auth)?'ChatGPT':''}
}
export function healthCheck(mode,loginProbe=probe){
  let pending,expiry=0
  return async ()=>{
    if(!pending||Date.now()>=expiry){
      expiry=Date.now()+10000
      pending=(async ()=>{
        let info
        if(mode==='live')try{info=await loginProbe()}catch{}
        // Never return diagnostics, tokens, account names or local paths.
        const codexVersion=/^codex-cli [0-9][0-9a-z._-]{1,64}$/i.test(info?.version)?info.version:''
        return {version:BRIDGE_VERSION,mode,androidVersion:'0.5.1',androidCode:22,codexVersion,
          loggedIn:info?.login==='ChatGPT',compatible:codexVersion===SUPPORTED_CODEX}
      })()
    }
    return pending
  }
}
export function safeFlags(){
  return ['-c','model_provider="openai"','-c','web_search="disabled"','-c','model_reasoning_effort="low"',
    '-c','analytics.enabled=false','-c','check_for_update_on_startup=false','-c','mcp_servers={}',
    ...['apps','browser_use','computer_use','hooks','plugin_hooks','multi_agent','shell_tool','unified_exec','skill_mcp_dependency_install'].flatMap(v=>['--disable',v])]
}
// Only errors marked pause stop the whole bridge. They need the owner at the PC: quota, login or provider identity.
export const pauseError=(message,status)=>Object.assign(new Error(message),{pause:true,...(status?{status}:{})})
// A bare number in a timestamp or request id is not a status code. Require its label or its standard reason.
const httpStatus=(code,reason)=>new RegExp('(?:status|http|code|error)[\\w/.]*["\'\\s:=(]{1,6}(?:code["\'\\s:=]{1,4})?'+code+'(?![\\w.:-])|(?<![\\w.:-])'+code+'\\s+'+reason,'i')
const quota=[/usage[\s_-]?limit|rate[\s_-]?limit|too many requests|quota|insufficient[\s_-]?(?:credits?|balance|funds)|(?:out of|no|not enough) credits/i,httpStatus(429,'too many')]
const login=[/unauthori[sz]ed|unauthenticated|not logged in|(?:log|sign) ?in (?:again|required)|please (?:log|sign) ?in|login required|authentication (?:failed|required|error)|refresh token|token (?:has )?expired/i,
  httpStatus(401,'unauthori'),httpStatus(403,'forbidden')]
export function codexError(detail=''){
  const text=String(detail??''),hit=list=>list.some(r=>r.test(text))
  if(hit(quota))return pauseError('订阅额度或频率受限，已暂停，未切换其他计费。')
  if(hit(login))return pauseError('登录或访问权限异常，请在电脑重新检查。')
  if(/connection|timeout|network|dns|transport|stream disconnected|send request|connect error/i.test(text))return new Error('Codex 网络连接中断，未自动重发任务。')
  if(/unknown (feature|variant)|unexpected argument|invalid configuration|error loading config|invalid type/i.test(text))return new Error('Codex 版本或启动参数不兼容，已停止。')
  return new Error('Codex 未正常完成，未自动重发。可重新处理，反复出现时请在电脑检查。')
}
export function runExec({cwd,prompt,image,signal,onStep=()=>{},timeout=240000}) {
  const exe=nativeExe(),env=cleanEnv()
  checkLogin(exe,env)
  signal?.throwIfAborted()
  const args=['exec','--json','--ephemeral','--ignore-user-config','--sandbox','read-only','--skip-git-repo-check','-C',cwd,...safeFlags(),...(image?['-i',image]:[]),'-']
  return new Promise((resolve,reject)=>{
    const cp=spawn(exe,args,{windowsHide:true,shell:false,cwd,env,stdio:['pipe','pipe','pipe']})
    let answer='',issue='',fault='',done=false,ended=false,stop='',usage=null,events=[]
    const stopNow=why=>{if(!stop)stop=why;cp.kill()}
    const cancel=()=>stopNow('已请求停止')
    signal?.addEventListener('abort',cancel,{once:true})
    const timer=setTimeout(()=>stopNow('执行超时，请核对任务状态。'),timeout)
    const finish=err=>{
      if(ended)return
      ended=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel)
      if(err)reject(err);else resolve({answer,usage,events})
    }
    cp.on('error',()=>finish(new Error('Codex 子进程启动失败')))
    cp.stdin.on('error',()=>{})
    cp.stderr.on('data',b=>{issue=(issue+b.toString()).slice(-6000)})
    const lines=createInterface({input:cp.stdout,crlfDelay:Infinity})
    lines.on('line',line=>{
      let m;try{m=JSON.parse(line)}catch{return}
      if(events.length<128 && /^[a-z_.]+$/.test(m.type))events.push(m.type)
      if(m.type==='turn.started')onStep('Codex 已开始处理')
      if(m.type==='item.completed'&&m.item?.type==='agent_message')answer=m.item.text||''
      if(m.type==='turn.completed'){done=true;usage=m.usage}
      if(m.type==='error'||m.type==='turn.failed')fault=(fault+' '+(m.message||m.error?.message||'')).slice(-6000)
    })
    cp.on('close',code=>finish(stop?new Error(stop):code!==0||!done||!answer.trim()?codexError(fault.trim()||issue):null))
    cp.stdin.end(prompt,'utf8')
  })
}
