import {startup,setStartup} from '../tools/startup-option.mjs'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {makeServer} from './server.mjs'
import {checkLogin,cleanEnv,SUPPORTED_CODEX} from './codex.mjs'
import {runSession} from './interactive.mjs'
import {matrix,panel} from './dashboard.mjs'

const home=join(process.env.LOCALAPPDATA||homedir(),'SuiXingAssistant')
const base=dirname(fileURLToPath(import.meta.url))
const network=join(base,'../dist/SuixingNet.exe')
const cfg=join(home,'tailnet')
const key=randomBytes(32).toString('base64url')
const app=makeServer({root:join(home,'mobile'),port:0,mode:'live',interactive:true,engine:runSession,gatewayKey:key})
let state={phase:'starting',address:''},auth='',cp=null,stopped=false,code='',awake=true,version='',loginChecked=0,bridgePort=0
const getSha=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
function login(){
  try{version=checkLogin().version}catch{version=''}
  loginChecked=Date.now()
}
function safeAuth(s){
  try{const x=new URL(s);return x.protocol==='https:'&&['login.tailscale.com','controlplane.tailscale.com'].includes(x.host)&&!x.username&&!x.password?x.href:''}catch{return ''}
}
function cancelCode(){app.store.invitation=null;code=''}
function status(phase,address='',loginUrl=''){
  if(phase!=='ready'||state.address!==address)cancelCode()
  auth=loginUrl
  state={phase,address}
}
function requestPower(){if(cp?.stdin.writable)cp.stdin.write(awake&&!app.jobs.paused?'stay-on\n':'normal\n')}
let retryTimer,attempts=0
function restoreLink(){
  if(stopped||retryTimer||attempts>=5)return
  retryTimer=setTimeout(()=>{retryTimer=null;if(!stopped&&!cp)connect()},[3500,8000,20000,60000,120000][attempts++])
}
function connect(){
  clearTimeout(retryTimer);retryTimer=null
  if(cp||stopped)return
  mkdirSync(cfg,{recursive:true})
  if(!existsSync(network)||getSha(network)!==readFileSync(join(base,'../private-net/SHA256'),'utf8').trim())return status('integrity')
  status('starting')
  cp=spawn(network,[],{env:cleanEnv(),cwd:home,stdio:['pipe','pipe','ignore'],windowsHide:true})
  const thisChild=cp
  const ended=()=>{if(cp===thisChild){cp=null;status('unavailable');restoreLink()}}
  cp.once('error',ended);cp.once('exit',ended)
  cp.stdin.on('error',()=>{})
  const stream=createInterface({input:cp.stdout,crlfDelay:Infinity})
  stream.on('line',s=>{
    if(thisChild!==cp||stopped)return
    try{
      const {Phase,Address,Login}=JSON.parse(s)
      if(Phase==='login'&&safeAuth(Login))status(Phase,'',safeAuth(Login))
      else if(Phase==='ready'&&/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(Address)){attempts=0;status(Phase,Address)}
      else if(['offline','starting','connecting','approve','dns','certificate','certwait','unavailable','error'].includes(Phase))status(Phase)
      else status('error')
    }catch{status('error')}
  })
  cp.stdin.write(JSON.stringify({Port:bridgePort,Dir:cfg,Key:key})+'\n')
  requestPower()
}
async function disconnect(){
  cancelCode();auth=''
  const old=cp;cp=null;status('off')
  if(old){await new Promise(ok=>{
    const timer=setTimeout(()=>{old.kill();ok()},4500)
    old.once('close',()=>{clearTimeout(timer);ok()})
    old.stdin.end()
  })}
}
async function close(){
  if(stopped)return
  stopped=true;clearTimeout(retryTimer);app.jobs.paused=true
  dash.close()
  await Promise.all([disconnect(),app.close()])
}
let locked=false
async function control(action,id,settings){
  if(stopped)throw Error()
  if(action==='login'&&state.phase==='login'&&auth)return {link:auth}
  if(action==='state'){
    if(Date.now()-loginChecked>300000&&!version)login()
    if(!app.store.invitation?.attempts||app.store.invitation.end<=Date.now())cancelCode()
    let startOnLogin=null
    try{startOnLogin=startup()}catch{}
    return {...state,startOnLogin,awake,version,login:!!auth,paused:app.jobs.paused,devices:app.store.devices(),unpaired:app.store.unpaired().items,active:!!app.jobs.running||!!app.jobs.preflight.size,queued:app.jobs.queue.length,
      compatible:version===SUPPORTED_CODEX,expires:code?app.store.invitation.end:0}
  }
  if(locked)throw Error()
  locked=true
  try{
    if(action==='access'&&id){
      app.access.assertPaired(id)
      const office=await app.workspace.accounts.officeStatus()
      app.access.assertPaired(id)
      return {settings:app.access.getLocal(id),office,...app.access.view(id)}
    }
    if(action==='saveAccess'&&id){
      try{return {ok:true,...app.access.configure(id,settings)}}
      catch(e){if(e.status===400||e.status===401)return {ok:false,error:e.message};throw e}
    }
    if(action==='check')login()
    else if(action==='pause'){app.jobs.paused=true;cancelCode();requestPower()}
    else if(action==='resume'){login();if(!version)throw Error();app.jobs.paused=false;app.jobs.pump();requestPower()}
    else if(action==='startupOn'||action==='startupOff')setStartup(action==='startupOn')
    else if(action==='power'){awake=!awake;requestPower()}
    else if(action==='retry'){if(app.jobs.running||app.jobs.preflight.size)throw Error();await disconnect();login();connect()}
    else if(action==='revoke'&&id){app.jobs.revoke(id);cancelCode()}
    else if(action==='purge'){if(!await app.jobs.purgeUnpaired())throw Error()}
    else if(action==='cancel')cancelCode()
    else if(action==='stop'){setTimeout(close,350)}
    else if(action==='invite'||action==='apk'){
      if(state.phase!=='ready'||!state.address)throw Error()
      if(action==='apk')return {qr:matrix(state.address+'/install'),address:state.address+'/install'}
      login()
      if(app.jobs.paused||!version)throw Error()
      code=app.store.invite()
      return {code,qr:matrix(JSON.stringify({url:state.address,code})),address:state.address,expires:app.store.invitation.end}
    }else throw Error()
    return {ok:true}
  }finally{locked=false}
}
const dash=panel(control)
try{
  await dash.listen()
  bridgePort=new URL(await app.listen()).port
  bridgePort=Number(bridgePort)
  login();connect()
}catch{console.error('启动失败，请检查控制台端口、文件及 Windows 用户权限。');process.exit(2)}
process.once('SIGINT',close)
process.once('SIGTERM',close)
