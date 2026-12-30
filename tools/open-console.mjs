import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const url='http://127.0.0.1:43128'
const home=fileURLToPath(new URL('../',import.meta.url))
async function running(){
  try{
    const reply=await fetch(url+'/health',{signal:AbortSignal.timeout(900),redirect:'error'})
    if(reply.ok&&(await reply.json()).app==='suixing-console-v2')return true
    throw Error('端口占用')
  }catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw Error('本机控制台无法访问，请检查 43128 端口。')}
}
try{
  if(!await running()){
    const daemon=spawn(process.execPath,[join(home,'tools/supervise.mjs')],{cwd:home,detached:true,windowsHide:true,stdio:'ignore'})
    daemon.unref()
    for(let i=0;i<40&&!await running();i++)await sleep(250)
    if(!await running())throw Error('控制台启动失败，请确认完整解压和 Node.js 24 环境。')
  }
  if(!process.argv.includes('--no-open'))spawn(join(process.env.SystemRoot,'explorer.exe'),[url+'/'],{windowsHide:true,stdio:'ignore',detached:true}).unref()
  console.log('电脑控制台已开启',url)
}catch(e){console.error(e.message);process.exitCode=1}
