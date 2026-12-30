// Runs only our signed app and a separate fixed-selector observer on the local MuMu test instance.
import {execFileSync,spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';

const serial='127.0.0.1:16384', app='cn.personal.codexassistant', tcp='tcp:43127';
const test=app+'.test', target=resolve('dist','随行助手.apk');
const live=process.argv.includes('--live');
const mode=live?'live':'demo';
const round=live?'live-v2':process.argv.find(x=>/^round[0-6]$/.test(x))||'round6';
const nonce=live||/^round[3-6]$/.test(round)?randomBytes(5).toString('hex'):'';
const prompt=nonce?'ReplyOnlyWith_'+nonce:'AssistantSmokeTest';
const evidence=resolve('evidence','mumu',round);
const resume=!live&&process.argv.find(x=>/^--resume=assistant-mumu-[\w-]{6}$/.test(x))?.slice(9);
const root=resume?join(tmpdir(),resume):mkdtempSync(join(tmpdir(),'assistant-mumu-'));
const report={apkSha256:createHash('sha256').update(readFileSync(target)).digest('hex'),serial,mode,round,steps:[]};
const measure=/^round[2-6]$/.test(round);
const counts={summary:0,delta:0,other:0};
const total=()=>counts.summary+counts.delta+counts.other;
const adbExe='C:/Program Files/YXArkNights-12.0/shell/adb.exe';
const run=(args,input)=>execFileSync(adbExe,['-s',serial,...args],{
  windowsHide:true,timeout:30000,maxBuffer:32*1024*1024,stdio:['pipe','pipe','pipe'],input
});
const adb=(...args)=>run(args).toString().trim();
const activity=()=>adb('shell','dumpsys','activity','activities').split('\n').some(s=>/(mResumedActivity|topResumedActivity)/.test(s)&&s.includes(app+'/.MainActivity'));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
function step(label){report.steps.push(label);console.log(label)}
let bridge,probe,reverse=false,installedProbe=false,submitted=false,own=false,screen=null;
const shot=(name)=>{
  check(activity(),'随行助手未在前台');
  check(!screen?.protectedView,'已开启屏幕保护，请勿截图');
  check(!screen?.flags.validCode,'不允许截图配对码');
  const png=run(['exec-out','screencap','-p']);
  check(png.readUInt32BE(0)===0x89504e47,'截图无效');
  writeFileSync(join(evidence,name+'.png'),png);
};
function install(apk,qa){
  const tmp='/data/local/tmp/cn-personal-assistant-qa.apk';
  adb('push',apk,tmp);
  try{check(adb('shell','pm','install','-r',...qa?['-t']:[],tmp).includes('Success'),'安装失败')}
  finally{adb('shell','rm','-f',tmp)}
}
async function until(predicate,why,timeout=9000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    if(screen&&predicate(screen.controls,screen.flags))return;
    if(probe?.exitCode!=null)break;
    await sleep(120);
  }
  if(screen)console.log('可见测试元素',Object.keys(screen.controls).join(','),'标识',Object.keys(screen.flags).filter(k=>screen.flags[k]).join(','));
  throw Error(why);
}
async function observe(){
  probe=spawn(adbExe,['-s',serial,'shell','am','instrument','-w','-r',...nonce?['-e','sample',nonce]:[],test+'/.Probe'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  probe.stderr.resume();
  let buf='';
  probe.stdout.on('data',d=>{
    buf+=d;
    let n;
    while((n=buf.indexOf('\n'))!==-1){
      let s=buf.slice(0,n).trim();buf=buf.slice(n+1);
      if(!s.startsWith('INSTRUMENTATION_STATUS: probe='))continue;
      try{
        const [x,y,w,dom,protectedView]=JSON.parse(s.slice(s.indexOf('=')+1));
        if(dom?.width>0)screen={...dom,x,y,protectedView,scale:w/dom.width};
      }catch{}
    }
  });
  await until((c,f)=>c.pair||c.device,'未收到本应用的测试控件',12500);
}
function point(key){
  const [x,y]=screen.controls[key]||[];
  check(x>0&&x<screen.width&&y>0&&y<screen.height,'控件超出屏幕 '+key);
  return [String(Math.round(x*screen.scale+screen.x)),String(Math.round(y*screen.scale+screen.y))];
}
async function tap(key){
  check(activity(),'前台应用已变化');
  adb('shell','input','tap',...point(key));
  await sleep(420);
}
async function reveal(key){
  for(let i=0;i<5;i++){
    const p=screen.controls[key],pane=screen.controls.dialog||screen.controls.main;
    check(p&&pane,'缺少控件 '+key);
    const y=p[1],middle=pane[1],gap=Math.max(55,Math.min(middle,screen.height-middle)-90);
    if(Math.abs(y-middle)<gap+25&&y>20&&y<screen.height-22||screen.controls.dialog&&y>middle&&y<screen.height-26)return;
    const begin=middle+(y>middle?gap:-gap),end=middle+(y>middle?-gap:gap);
    const x=String(Math.round(screen.x+screen.scale*screen.width*.52));
    check(activity(),'助手不在前台');
    adb('shell','input','swipe',x,String(Math.round(screen.y+screen.scale*begin)),x,String(Math.round(screen.y+screen.scale*end)),'420');
    await sleep(850);
  }
}
async function type(key,text){
  await tap(key);
  check(activity(),'输入前前台应用已变化');
  check(/^[a-zA-Z0-9_:.//-]+$/.test(text),'无效测试文本');
  run(['shell','sh'],'input text '+text+'\n');
  await sleep(360);
  if(adb('shell','dumpsys','input_method').includes('mInputShown=true')){adb('shell','input','keyevent','4');await sleep(550)}
}
async function startBridge(){
  const args=live?['tools/mumu-live-bridge.mjs','--live',root,nonce]:['--import','./tools/mumu-count.mjs','bridge/main.mjs','--demo'];
  bridge=spawn(process.execPath,args,{windowsHide:true,env:live?process.env:{...process.env,LOCALAPPDATA:root},stdio:live?['pipe','pipe','pipe']:['pipe','pipe','pipe','ipc']});
  bridge.on('message',s=>{if(Object.hasOwn(counts,s))counts[s]++});
  bridge.stderr.resume();
  let resolvePin;
  let buf='';
  bridge.stdout.on('data',d=>{
    buf=(buf+d.toString()).slice(-500);
    if(buf.includes('p 生成配对码')){buf='';bridge.stdin.write('p\n');return}
    const match=buf.match(/配对码 (\d{8})/);
    if(match){buf='';resolvePin(match[1]);}
  });
  return await new Promise((resolve,reject)=>{
    resolvePin=resolve;
    bridge.once('error',()=>reject(Error('测试进程启动失败')));
    bridge.once('exit',()=>reject(Error('测试进程提前退出，请确认端口未被使用')));
    setTimeout(()=>reject(Error('未能取得本地测试配对邀请')),live?30000:8500).unref();
  });
}
function dbStats(){
  const db=new DatabaseSync(join(root,'SuiXingAssistant',mode,'assistant.sqlite'),{readOnly:true});
  try{
    return {paired:db.prepare('SELECT COUNT(*) AS n FROM devices').get().n,
      tasks:db.prepare("SELECT json_extract(data,'$.state') AS state,json_extract(data,'$.answer') AS answer FROM records WHERE kind='task'").all()};
  }finally{db.close()}
}
async function unpair(){
  check(own&&dbStats().paired===1,'测试设备未绑定');
  if(!screen.controls.device){
    check(activity(),'助手不在前台');
    adb('shell','input','keyevent','4');
    await until(c=>c.device,'无法返回主界面');
  }
  await tap('device');
  await until(c=>c.unpair,'设备页未打开');
  await reveal('unpair');
  await tap('unpair');
  await until((c,f)=>c.confirm&&f.confirm,'未出现配对确认');
  await tap('confirm');
  await until(c=>c.pair,'未清除本机配对');
  check(dbStats().paired===0,'电脑端未完成设备撤销');
  own=false;step('手机解除配对并确认电脑撤销');
}
try{
  check(!live||!process.argv.some(x=>x.startsWith('--resume')),'实测不允许复用旧会话');
  check(!live||!existsSync(join(evidence,'report.json')),'已有真实测试记录，禁止重复提交');
  mkdirSync(evidence,{recursive:true});
  check(adb('get-state')==='device','模拟器未启动');
  check(!adb('reverse','--list').includes(tcp),'已有端口映射，停止测试');
  check(!adb('shell','pm','list','packages',test).includes('package:'),'同名测试程序已存在，停止测试');
  execFileSync(process.execPath,['build-android.mjs','--mumu-probe'],{windowsHide:true,stdio:'pipe'});
  install(resolve('.local','mumu-test.apk'),true);installedProbe=true;
  if(process.argv.includes('--install'))install(target,false);
  const path=adb('shell','pm','path',app).replace(/^package:/,'');
  check(/^\/data\/app\/[a-zA-Z0-9.=_~+/-]+\/base\.apk$/.test(path),'无法定位已安装的助手包');
  const installedHash=createHash('sha256').update(run(['exec-out','cat',path])).digest('hex');
  check(installedHash===report.apkSha256,'安装包版本不匹配，请传入 --install');
  report.installedApkVerified=true;
  if(resume)check(dbStats().paired===1,'恢复的测试数据库未绑定');
  const pin=await startBridge();
  adb('reverse',tcp,tcp);reverse=true;
  await observe();
  if(!resume){
    check(screen.controls.pair&&screen.flags.blankCode,'预期空白配对页。若已绑定真实设备，停止测试');
    shot('01-pair');step('初次打开配对页');
    if(!screen.controls.usb&&screen.controls.help){
      check(screen.flags.homeNetwork,'未见外出连接指引');
      await tap('diagnose');
      await until((c,f)=>c.close&&c.recheck&&f.network,'未显示系统网络诊断');
      shot('01a-network');
      await reveal('recheck');
      await tap('recheck');
      await until((c,f)=>c.close&&f.network,'无法再次检查网络');
      await tap('close');
      await until(c=>!c.dialog,'网络诊断未关闭');
      step('免数据线指引、网络诊断和重新检查正常');
      await tap('help');
      await until(c=>c.usb,'连接帮助未提供本机调试入口');
      await reveal('usb');
    }
    if(screen.controls.usb){
      await tap('usb');
      await until((c,f)=>f.usb,'USB 地址填入失败');
      step('USB 一键填入地址');
    }else await type('url','http://127.0.0.1:43127');
    await type('code',pin);
    await until((c,f)=>f.usb&&f.validCode,'未填入测试配对信息');
    await tap('pair');
  }
  await until((c,f)=>c.prompt&&f.online&&f.demo===!live,'未连接指定测试服务');
  check(dbStats().paired===1,'未在测试进程中找到设备');
  own=true;
  if(!resume){
    await sleep(2600);
    check(screen.flags.demo===!live&&screen.flags.online,'当前连接模式不匹配');
    shot('02-home');step(live?'独立临时库已绑定，电脑在线，无演示标识':'配对成功，演示标识可见');
    check(screen.flags.blank&&dbStats().tasks.length===0,'预期空白测试环境');
    await type('prompt',prompt);
    await until((c,f)=>f.pose&&c.send?.[2],'未找到可用发送按钮');
    check(!submitted&&dbStats().paired===1&&dbStats().tasks.length===0&&screen.flags.online&&screen.flags.demo===!live,'测试待发状态不符');
    submitted=true;
    if(live)writeFileSync(join(evidence,'report.json'),JSON.stringify({...report,submitted:true,passed:false},null,2),{flag:'wx'});
    await tap('send');
    await until((c,f)=>f.result&&(live?f.answerMatch:f.demoResult),'未看到预期测试结果',live?180000:22000);
    const {tasks}=dbStats();
    check(tasks.length===1&&tasks[0].state==='completed','测试任务状态异常');
    if(live){
      check(tasks[0].answer?.trim()===nonce,'任务结果不匹配本次合成随机串');
      report.answerMatched=true;
    }
    shot('03-result');step(live?'仅提交一次，安卓显示和电脑数据库回复都与本次随机串吻合':'提交测试任务，仅执行一次，已收到模拟结果');
    if(measure){
      check(counts.summary>0&&counts.delta>0,'未观察到摘要或增量请求');
      const idle=total();
      await sleep(4800);
      report.foregroundIdle={ms:4800,requests:total()-idle};
      check(report.foregroundIdle.requests===0,'空闲时仍发起请求');
      check(activity(),'助手不在前台');
      adb('shell','input','keyevent','3');
      await sleep(700);
      check(!activity(),'未切换至后台');
      const before=total();
      await sleep(6500);
      report.background={ms:6500,requests:total()-before};
      adb('shell','am','start','-n',app+'/.MainActivity');
      await sleep(1700);
      check(activity(),'未回到本助手');
      report.resumedRequests=total()-before;
      check(report.background.requests===0&&report.resumedRequests>0,'后台仍有请求或恢复未重新同步');
      step('观察到摘要和增量同步，已完成任务静置 4.8 秒、后台 6.5 秒均无新增请求，恢复后同步');
    }
    adb('shell','input','keyevent','4');
    await until(c=>c.tasks,'未返回主界面');
    await tap('tasks');
    await until((c,f)=>f.list&&f.history,'未看到任务列表中的记录');
    shot('04-tasks');step('返回任务列表可见同一任务');
    if(!live){
      check(activity(),'前台应用已变化');
      adb('shell','am','start','-n',app+'/.MainActivity','-a','android.intent.action.SEND','-t','text/plain','--es','android.intent.extra.TEXT','SharedViaAndroid');
      await until((c,f)=>f.share,'外部分享未加入草稿');
      check(dbStats().tasks.length===1,'外部分享未停留在草稿');
      step('外部分享文本仅填入草稿');
      adb('shell','am','start','-n',app+'/.MainActivity','-a',app+'.tasks');
      await until((c,f)=>f.list&&f.history,'快捷方式未进入任务列表');
      step('桌面快捷操作直达任务列表');
      if(/^round[3-6]$/.test(round)){
        await tap('device');
        await until(c=>c.prefs,'缺少听写设置');
        if(round==='round6'){
          await until(c=>c.privacy,'缺少屏幕保护设置');
          await reveal('privacy');
          check(!screen.protectedView&&!screen.flags.private,'预期默认隐私开关未选中');
          shot('05a-device');
          await tap('privacy');
          await until((c,f)=>f.private&&screen.protectedView,'未启用屏幕保护');
          report.secureFlagVerified=true;
          await tap('privacy');
          await until((c,f)=>!f.private&&!screen.protectedView,'未关闭屏幕保护');
          step('打开并关闭屏幕保护，标记与安卓窗口状态相符');
        }
        await reveal('prefs');
        await tap('prefs');
        await until(c=>c.offline&&c.savePrefs,'未找到离线听写偏好');
        await tap('offline');
        await until((c,f)=>f.preferOffline,'离线偏好未启用');
        shot('05-voice');
        await tap('savePrefs');
        await until((c,f)=>f.offlineSaved,'听写偏好未保存');
        step('打开听写设置并保存优先离线选项');
      }
    }
  }
  await unpair();
  report.passed=true;
}catch(err){
  report.passed=false;report.failure=String(err.message||'验收失败').split('\n')[0].replace(/\d{8}/g,'***').slice(0,150);
  console.error(report.failure);process.exitCode=1;
}finally{
  report.submitted=submitted;
  if(own){
    try{await unpair()}catch(e){console.log(e.message.split('\n')[0],basename(root));step('待核查测试配对状态，当前会话是独立临时数据库')}
  }
  if(bridge&&bridge.exitCode===null){
    bridge.stdin.end('q\n');await sleep(450);
    if(bridge.exitCode===null)bridge.kill();
  }
  if(reverse){
    adb('reverse','--remove',tcp);
    report.reverseRemoved=!adb('reverse','--list').includes(tcp);
    console.log('本次端口映射已移除',report.reverseRemoved);
  }
  if(probe){
    adb('shell','am','force-stop',app);probe.kill();
  }
  if(installedProbe)report.testRemoved=adb('shell','pm','uninstall',test).includes('Success');
  if(measure)report.requests=counts;
  if(existsSync(evidence)&&(!live||submitted))writeFileSync(join(evidence,resume?'cleanup.json':'report.json'),JSON.stringify(report,null,2));
}


