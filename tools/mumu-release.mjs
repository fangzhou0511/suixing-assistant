// Release check on a dedicated, empty MuMu instance. Usage:
//   node tools/mumu-release.mjs --serial=127.0.0.1:16480 round21|backup-v6|live-v6
// Uses the signed release APK, a separate observer and a temporary data folder. live-* sends one synthetic request to Codex.
import {execFile,execFileSync,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash,randomBytes} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {makeServer} from '../bridge/server.mjs'
import {demoRun} from '../bridge/jobs.mjs'
import {checkLogin,codexError} from '../bridge/codex.mjs'
import {runSession} from '../bridge/interactive.mjs'
import {liveCheck} from './mumu-live-bridge.mjs'

const round=process.argv.find(x=>/^(round\d+|backup-v\d+|live-v\d+)$/.test(x)),serial=process.argv.find(x=>x.startsWith('--serial='))?.slice(9)
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
check(round&&/^127\.0\.0\.1:\d{5}$/.test(serial||''),'请指定轮次和专用模拟器')
const live=round.startsWith('live'),backup=round.startsWith('backup'),mode=live?'live':'demo'
const app='cn.personal.codexassistant',test=app+'.test',tcp='tcp:43127',target=resolve('dist','随行助手.apk'),evidence=resolve('evidence','mumu',round)
const adbExe=process.env.ADB||'C:/Program Files/YXArkNights-12.0/shell/adb.exe',exec=promisify(execFile)
const adb=async(...args)=>(await exec(adbExe,['-s',serial,...args],{windowsHide:true,timeout:60000,maxBuffer:32<<20})).stdout.trim()
const bytes=async(...args)=>(await exec(adbExe,['-s',serial,...args],{windowsHide:true,timeout:60000,maxBuffer:32<<20,encoding:'buffer'})).stdout
const digest=createHash('sha256').update(readFileSync(target)).digest('hex')
const nonce=randomBytes(5).toString('hex'),prompt='ReplyOnlyWith_'+nonce,backupName='SuixingQA_'+nonce
const report={apkSha256:digest,serial,mode,round,steps:[]},counts={summary:0,delta:0,other:0}
const step=s=>{report.steps.push(s);console.log(s)}
let host,probe,screen=null,reverse=false,probeInstalled=false,appInstalled=false,submitted=false,saved=false,root,number=5
const db=sql=>host.store.db.prepare(sql).get().n
const tasks=()=>host.store.db.prepare("SELECT data FROM records WHERE kind='task' ORDER BY rowid").all().map(r=>JSON.parse(r.data))

async function until(fn,why,timeout=10000){
  const end=Date.now()+timeout
  while(Date.now()<end){if(screen&&await fn(screen.controls,screen.flags))return;await sleep(120)}
  if(screen)console.log('可见控件',Object.keys(screen.controls).join(','),'标识',Object.keys(screen.flags).filter(k=>screen.flags[k]).join(','))
  throw Error(why)
}
function observe(){
  probe=spawn(adbExe,['-s',serial,'shell','am','instrument','-w','-r','-e','sample',nonce,test+'/.Probe'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
  let buf=''
  probe.stdout.on('data',d=>{
    buf+=d
    for(let n;(n=buf.indexOf('\n'))!==-1;buf=buf.slice(n+1)){
      const s=buf.slice(0,n).trim()
      if(!s.startsWith('INSTRUMENTATION_STATUS: probe='))continue
      try{const [x,y,w,dom,protectedView]=JSON.parse(s.slice(s.indexOf('=')+1));if(dom?.width>0)screen={...dom,x,y,protectedView,scale:w/dom.width}}catch{}
    }
  })
}
const front=async()=>(await adb('shell','dumpsys','activity','activities')).split('\n').some(s=>/(mResumedActivity|topResumedActivity)/.test(s)&&s.includes(app+'/.MainActivity'))
async function shot(name){
  check(await front()&&!screen.protectedView&&!screen.flags.validCode,'当前画面不允许截图')
  writeFileSync(join(evidence,String(++number).padStart(2,'0')+'-'+name+'.png'),await bytes('exec-out','screencap','-p'))
}
const px=(x,y)=>[String(Math.round(x*screen.scale+screen.x)),String(Math.round(y*screen.scale+screen.y))]
async function tap(key){
  await until(c=>c[key],'缺少控件 '+key)
  for(let i=0;i<8;i++){
    const [,y]=screen.controls[key],mid=screen.height/2
    // Controls inside a dialog or below the fold are scrolled to the middle first.
    if(y>70&&y<screen.height-(screen.controls.dialog?20:90))break
    const x=screen.width*.5,d=y>mid?-1:1
    await adb('shell','input','swipe',...px(x,mid-d*130),...px(x,mid+d*130),'400');await sleep(700)
  }
  check(await front(),'助手不在前台，准备点按 '+key)
  const [x,y]=screen.controls[key]
  check(y>0&&y<screen.height,'控件超出屏幕 '+key)
  await adb('shell','input','tap',...px(x,y));await sleep(450)
}
async function hideKeyboard(){
  if((await adb('shell','dumpsys','input_method')).includes('mInputShown=true')){await adb('shell','input','keyevent','4');await sleep(600)}
}
async function type(key,text){
  check(/^[\w.:-]+$/.test(text),'无效测试文本')
  await tap(key);await adb('shell','input','text',text);await sleep(400);await hideKeyboard()
}
// Native dialogs and the system file picker are outside the page, so read them from the accessibility tree.
async function nodes(){
  let xml
  // The dump fails while the screen is still animating.
  for(let i=0;!xml;i++)try{
    await adb('shell','uiautomator','dump','/data/local/tmp/suixing-ui.xml')
    xml=await adb('shell','cat','/data/local/tmp/suixing-ui.xml')
  }catch(e){if(i>7)throw Error('无法读取系统界面');await sleep(400)}
  await adb('shell','rm','-f','/data/local/tmp/suixing-ui.xml')
  return [...xml.matchAll(/<node [^>]*>/g)].map(([s])=>{
    const get=k=>s.match(new RegExp(' '+k+'="([^"]*)"'))?.[1]||'',b=get('bounds').match(/\d+/g).map(Number)
    return {text:get('text'),desc:get('content-desc'),id:get('resource-id'),cls:get('class'),enabled:get('enabled')==='true',x:(b[0]+b[2])/2,y:(b[1]+b[3])/2}
  })
}
async function node(fn,why,timeout=15000){
  const end=Date.now()+timeout;let all=[]
  while(Date.now()<end){
    try{all=await nodes()}catch{}
    const n=all.find(fn);if(n)return n
    await sleep(400)
  }
  console.log(all.map(n=>n.text||n.desc||n.id).filter(Boolean).join(' | ').slice(0,900))
  throw Error(why)
}
const hit=async n=>{await adb('shell','input','tap',String(n.x),String(n.y));await sleep(700)}
async function password(fields,button){
  await node(n=>n.text===button,'未出现备份密码框')
  const list=(await nodes()).filter(n=>n.cls.endsWith('EditText'))
  check(list.length===fields,'密码框数量不符')
  for(const f of list){await hit(f);await adb('shell','input','text','Synthetic'+nonce)}
  await hit(await node(n=>n.text===button,'密码确认按钮不可见'))
}
async function downloads(){
  if((await nodes()).some(n=>/^(Download|Downloads|下载|下载内容)$/.test(n.text)&&n.id.includes('breadcrumb')))return
  await hit(await node(n=>/Show roots|显示根目录/.test(n.desc),'文件选择器没有目录入口'))
  await hit(await node(n=>/^(Downloads?|下载|下载内容)$/.test(n.text)&&n.id==='android:id/title','文件选择器没有下载目录'))
}
let refuse=true;const steered=[]
async function demo(ctx){
  const p=ctx.task.prompt
  if(p==='BlockOnce'&&refuse){refuse=false;throw codexError('unexpected status 401 Unauthorized')}
  if(p==='SteerProbe'){
    let fail=true,done;const wait=new Promise(r=>done=r)
    ctx.onStep('演示执行中')
    ctx.onSteer(async text=>{if(fail){fail=false;throw Error('lost')}steered.push(text);setTimeout(done,1500)})
    await Promise.race([wait,sleep(60000,undefined,{signal:ctx.signal})])
    return {answer:'【演示结果】未调用模型。'}
  }
  return demoRun(ctx)
}
async function home(){
  for(let i=0;i<4&&!screen.controls.prompt;i++){
    if(screen.controls.draftHome)await tap('draftHome');else{await adb('shell','input','keyevent','4');await sleep(700)}
  }
  await until(c=>c.prompt,'无法返回交办页')
}
async function send(text){
  await home();await until((c,f)=>f.blank,'交办框不是空的');await type('prompt',text)
  const before=tasks().length
  await tap('send');await until(()=>tasks().length===before+1,'任务没有到达电脑')
  submitted=true
}
async function openDevice(){
  // The navigation stays in the page below an open dialog, so close the dialog first.
  for(let i=0;i<4&&(screen.controls.dialog||!screen.controls.device);i++){await adb('shell','input','keyevent','4');await sleep(700)}
  await tap('device');await until(c=>c.unpair,'设备页未打开')
}
async function fixes(){
  check(screen.flags.numbers,'安装包中的听写数字转换不符合预期')
  step('安装包内听写数字：125页、230人正确转换，三五人和七八页保持原样')
  await send('SteerProbe')
  await until(c=>c.follow&&c.followSend,'执行中不能追加要求')
  const seen=db('SELECT count(*) AS n FROM requests')
  await type('follow','ExtraNote');await tap('followSend')
  await until((c,f)=>f.steerFailed,'追加失败时手机没有提示')
  check(!steered.length&&db('SELECT count(*) AS n FROM requests')===seen,'失败的追加要求不应留下成功记录')
  await sleep(900);await tap('followSend')
  await until(()=>tasks().at(-1).state==='completed','重试后任务未完成',20000)
  check(steered.length===1&&steered[0]==='ExtraNote','追加要求应当只送达一次')
  step('首次追加要求送达失败，手机提示重试；再点一次后只送达一次')
  await send('BlockOnce')
  await until(c=>c.recoverJob&&host.jobs.paused,'登录错误未暂停电脑或手机缺少重新处理入口',20000)
  check(tasks().at(-1).state==='blocked','任务状态应为已阻止')
  await shot('blocked')
  host.jobs.paused=false
  await tap('recoverJob');await tap('confirm')
  await until(()=>tasks().at(-1).state==='completed'&&tasks().length===4,'重新处理未完成',20000)
  step('模拟登录错误后电脑暂停；恢复后可从手机重新处理被阻止的任务')
  await openDevice();await tap('unpair')
  await until(c=>c.purge&&c.confirm,'解除配对没有清理选项')
  check(!screen.flags.purgeOn,'清理选项不应默认勾选')
  await tap('purge');await until((c,f)=>f.purgeOn,'清理选项未选中');await shot('unpair')
  check(readdirSync(join(root,'data','jobs')).length>0,'清理前应有任务文件夹')
  await tap('confirm');await until(c=>c.pair,'未清除本机配对')
  for(const t of ['devices','records','cards','events','requests'])check(db('SELECT count(*) AS n FROM '+t)===0,'电脑仍有数据 '+t)
  check(!readdirSync(join(root,'data','jobs')).length,'电脑仍有任务文件')
  report.purgeVerified=true
  step('手机解除配对并勾选清理，确认电脑撤销且任务记录与文件全部删除')
}
async function settings(){
  await openDevice();await tap('personal');await tap('addPref');await tap('savePref')
  await until((c,f)=>!c.dialog,'偏好未保存')
  await tap('backup');await until((c,f)=>f.backupSaved,'备份摘要没有个人偏好')
  await tap('bxExport');await password(2,'选择保存位置')
  await downloads()
  const field=await node(n=>n.cls.endsWith('EditText'),'保存界面没有文件名')
  await hit(field);await adb('shell','input','keyevent','123')
  await adb('shell','input','keyevent',...Array(24).fill('67'));await adb('shell','input','text',backupName+'.sxp')
  await hideKeyboard()
  await hit(await node(n=>/^(save|保存)$/i.test(n.text)&&n.enabled,'保存按钮不可用'));saved=true
  await until(c=>c.bxImport||c.backup,'未返回助手',15000)
  const file=await bytes('exec-out','cat','/sdcard/Download/'+backupName+'.sxp')
  check(file.length>40&&!file.includes('简体中文')&&!file.includes('personalPrefs'),'备份文件缺失或未加密')
  step('安卓系统文件选择器导出密码加密的测试设置')
  await openDevice();await tap('personal');await tap('clearPref');await tap('confirm');await until(c=>!c.dialog,'偏好未清空')
  await tap('backup');await until((c,f)=>c.bxImport&&!f.backupSaved,'清空后仍有偏好')
  await tap('bxImport');await sleep(1200);await downloads()
  await hit(await node(n=>n.text.startsWith(backupName),'下载目录中没有备份'))
  await password(1,'查看设置')
  await until((c,f)=>c.bxApply&&f.backupSaved,'未显示导入内容',15000);await tap('bxApply')
  await until(c=>!c.dialog,'导入未应用')
  await tap('backup');await until((c,f)=>f.backupSaved,'偏好未恢复')
  check(db('SELECT count(*) AS n FROM devices')===1&&!tasks().length,'配对或任务状态发生变化')
  step('清空后重新选取文件并核对导入，恢复偏好，临时配对保持，未产生任何任务')
}
async function unpair(){
  await openDevice();await tap('unpair');await tap('confirm');await until(c=>c.pair,'未清除本机配对')
  check(db('SELECT count(*) AS n FROM devices')===0,'电脑端未完成设备撤销')
  report.androidUnpaired=report.desktopRevoked=true
  step('手机解除配对并确认电脑撤销')
}
try{
  check(!live||!existsSync(join(evidence,'report.json')),'已有真实测试记录，禁止重复提交')
  check(await adb('get-state')==='device','模拟器未启动')
  check(!(await adb('reverse','--list')).includes(tcp),'已有端口映射，停止测试')
  check(!(await adb('shell','pm','list','packages',app)).includes('package:'),'模拟器中已有随行助手，停止测试')
  const login=live&&checkLogin()
  mkdirSync(evidence,{recursive:true});root=mkdtempSync(join(tmpdir(),'assistant-mumu-'))
  execFileSync(process.execPath,['build-android.mjs','--mumu-probe'],{windowsHide:true,stdio:'pipe'})
  for(const [path,flags] of [[target,[]],[resolve('.local','mumu-test.apk'),['-t']]]){
    check((await adb('install',...flags,path)).includes('Success'),'安装失败')
    if(path===target)appInstalled=true;else probeInstalled=true
  }
  const path=(await adb('shell','pm','path',app)).replace(/^package:/,'')
  check(/^\/data\/app\/[\w.=~+/-]+\/base\.apk$/.test(path),'无法定位已安装的助手包')
  check(createHash('sha256').update(await bytes('exec-out','cat',path)).digest('hex')===digest,'已安装的包与发布包不同')
  report.installedApkVerified=true;step('已核对安装后 APK 与发布包哈希相同')
  let receipt
  const single=live&&liveCheck(nonce,async ctx=>{
    const began=Date.now(),r=await runSession({...ctx,ephemeral:true})
    receipt={version:login.version,login:login.login,apkSha256:digest,ephemeral:r.ephemeral===true,isolatedStore:true,completedCount:1,completedAt:new Date().toISOString(),elapsedMs:Date.now()-began,
      matchingReply:r.answer?.trim()===nonce,threadCreated:!!r.thread,usage:Object.fromEntries(Object.entries(r.usage||{}).filter(([,v])=>Number.isSafeInteger(v)))}
    return r
  })
  host=makeServer({root:join(root,'data'),mode,interactive:live,engine:live?single:demo})
  host.server.prependListener('request',q=>{counts[q.url==='/v1/tasks?summary=1'?'summary':/^\/v1\/tasks\/[\w-]+\?after=\d+$/.test(q.url)?'delta':'other']++})
  await host.listen()
  await adb('reverse',tcp,tcp);reverse=true
  observe();await until(c=>c.pair,'未看到配对页',20000)
  if(!screen.controls.usb)await tap('help')
  await tap('usb');await until((c,f)=>f.usb,'USB 地址填入失败')
  await type('code',host.store.invite());await tap('pair')
  await until((c,f)=>c.prompt&&f.online&&f.demo===!live,'未连接测试服务',15000)
  check(db('SELECT count(*) AS n FROM devices')===1&&!tasks().length,'预期空白测试环境')
  step(live?'独立临时库配对，连接电脑 ChatGPT 登录的 Codex':'独立演示库临时配对')
  if(backup)await settings()
  else{
    if(live)writeFileSync(join(evidence,'report.json'),JSON.stringify({...report,submitted:true,passed:false},null,2),{flag:'wx'})
    await send(prompt)
    await until((c,f)=>f.result&&(live?f.answerMatch:f.demoResult)&&tasks()[0].state==='completed','未看到预期结果',live?180000:25000)
    if(live){
      check(tasks().length===1&&tasks()[0].answer.trim()===nonce&&receipt?.matchingReply,'回复与随机串不符')
      report.codex=receipt;report.answerMatched=true
      writeFileSync(join(evidence,'codex.json'),JSON.stringify(receipt,null,2),{flag:'wx'})
      step('仅交办一次，手机、电脑与订阅模型随机校验串一致')
    }else{await shot('result');step('单次交办任务完成并回传');await fixes()}
  }
  if(live||backup)await unpair()
  report.passed=true
}catch(e){
  report.passed=false;report.failure=String(e.message).split('\n')[0].replace(/\d{8}/g,'***').slice(0,200)
  console.error('未通过',report.failure);process.exitCode=1
  if(root)try{writeFileSync(join(tmpdir(),'suixing-mumu-failure.png'),await bytes('exec-out','screencap','-p'))}catch{}
}finally{
  report.submitted=submitted
  const quiet=async f=>{try{return await f()}catch(e){console.error('清理未完成',String(e.message).split('\n')[0])}}
  if(saved)await quiet(()=>adb('shell','rm','-f','/sdcard/Download/'+backupName+'.sxp'))
  if(reverse)report.reverseRemoved=await quiet(async()=>{await adb('reverse','--remove',tcp);return !(await adb('reverse','--list')).includes(tcp)})
  probe?.kill()
  if(probeInstalled)report.testRemoved=await quiet(async()=>(await adb('uninstall',test)).includes('Success'))
  if(appInstalled)report.appRemoved=await quiet(async()=>(await adb('uninstall',app)).includes('Success'))
  if(host)report.serverClosed=await quiet(async()=>{await host.close();return true})
  if(root)report.tempRemoved=await quiet(async()=>{rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});return !existsSync(root)})
  if(!live)report.requests=counts
  if(existsSync(evidence)&&(!live||submitted))writeFileSync(join(evidence,'report.json'),JSON.stringify(report,null,2)+'\n')
  process.exit()
}
