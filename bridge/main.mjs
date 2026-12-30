import {makeServer} from './server.mjs'
import {checkLogin} from './codex.mjs'
import {runSession} from './interactive.mjs'
import {join,dirname} from 'node:path'
import {isAbsolute} from 'node:path'
import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {guide} from '../tools/launch.mjs'
let args=process.argv.slice(2),setup
if(args.includes('--guide')){
  try{
    const result=await guide()
    if(!result)process.exit(0)
    ;({args,setup}=result)
  }catch(e){console.error(e.code?'无法读取已授权设备，请检查 adb 和连接。':e.message);process.exit(1)}
}
const mode=args.includes('--demo')?'demo':'live'
const root=join(process.env.LOCALAPPDATA||homedir(),'SuiXingAssistant',mode)
const url=args.find(s=>s.startsWith('--url='))?.slice(6)||'http://127.0.0.1:43127'
if(url!=='http://127.0.0.1:43127'&&!/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/i.test(url))throw Error('配对地址请使用 https://电脑域名')
if(mode==='live'){
  try{console.log('本机登录已确认',checkLogin().version,'ChatGPT · 会用套餐额度')}
  catch(e){console.error(e.message);process.exit(1)}
}
else console.log('演示模式 · 不会调用模型')
const interactive=mode==='live'&&args.includes('--interactive')
function directory(name){
  const path=args.find(x=>x.startsWith('--'+name+'='))?.split('=').slice(1).join('=')
  if(path&&!isAbsolute(path))throw Error('请指定专用资料文件夹的绝对路径')
  return path
}
const app=makeServer({root,mode,interactive,engine:interactive?runSession:undefined,desktop:args.includes('--desktop'),
  folder:directory('folder'),project:directory('project'),office:args.includes('--office')})
try{await app.listen()}catch{console.error('端口 43127 无法使用，检查是否已启动。');process.exit(1)}
if(setup){
  try{process.once('exit',setup())}
  catch(e){console.error(e.code||e.status?'未能建立临时转发，请检查设备授权、数据线与 adb 版本。':e.message);await app.close();process.exit(1)}
}
console.log('随行助手 · 127.0.0.1:43127\n手机地址',url)
if(url.startsWith('http:'))console.log('此地址仅适用于 adb reverse；外出请先通过 Tailscale Serve 提供私网 HTTPS，并以 --url=https://电脑域名 启动。')
function pair(){
  const code=app.store.invite()
  try {
    const qr=createRequire(import.meta.url)(join(dirname(process.execPath),'node_modules/npm/node_modules/qrcode-terminal'))
    qr.generate(JSON.stringify({url,code}),{small:true})
  } catch {}
  console.log('配对码',code,'（90 秒有效，只能用一次，请勿转发）')
}
const help=()=>console.log('p 生成配对码 | l 设备 | revoke 编号 撤销 | clean 清理已撤销手机的数据 | pause 暂停 | resume 继续 | q 退出')
if(process.stdin.isTTY&&!app.store.devices().length)pair()
else if(process.stdin.isTTY)console.log('已配对设备可直接连接。添加新设备时输入 p。')
help()
const rl=createInterface({input:process.stdin})
let stopping=false
async function stop(){
  if(stopping)return
  stopping=true
  rl.close()
  await app.close()
  process.stdin.unref?.()
}
rl.on('line',s=>{
  if(stopping)return
  const [cmd,id]=s.trim().split(/\s+/)
  if(cmd==='p')pair()
  else if(cmd==='l')console.table(app.store.devices())
  else if(cmd==='revoke'&&id){app.jobs.revoke(id);console.log('已处理，请用 l 核对')}
  else if(cmd==='clean'){
    const {items}=app.store.unpaired()
    if(!items)console.log('没有需要清理的数据')
    else if(id!=='yes')console.log('已撤销的手机还留有 '+items+' 条记录及其文件。输入 clean yes 永久删除')
    else app.jobs.purgeUnpaired().then(ok=>console.log(ok?'已清理':'部分数据未能删除，请稍后重试'))
  }
  else if(cmd==='pause'){app.jobs.paused=true;console.log('已暂停新任务，当前任务仍运行')}
  else if(cmd==='resume'){app.jobs.paused=false;app.jobs.pump();console.log('已恢复')}
  else if(cmd==='q')stop()
  else help()
})
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
rl.once('SIGINT',stop)
