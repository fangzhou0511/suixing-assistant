/* Local regression for the release WebView UI. The synthetic listener never opens a microphone. */
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const p=await browser.newPage({viewport:{width:390,height:810},locale:'zh-CN',hasTouch:true});
const errors=[],requests=[],out=process.env.SPEECH_SHOTS;
let saved='',checks=0;
p.setDefaultTimeout(4300);
p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>{
  const url=new URL(r.request().url()),file=url.pathname.slice(1)||'index.html';
  if(url.origin!=='https://assistant.invalid'||!/^(index\.html|[\w-]+\.(js|css))$/.test(file))return r.abort();
  const contentType=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript';
  return r.fulfill({body:readFileSync(new URL('../android/ui/'+file,import.meta.url)),contentType:contentType+';charset=utf-8'});
});
const now=new Date().toISOString();
const tasks=['running','waiting','completed'].map((state,i)=>({
  id:'example-'+i,requestId:'request-'+i,projectId:'personal',action:['document','email','inspect'][i],state,
  prompt:['整理课程报告，保留原始表格','起草一封会议确认邮件','列出本周的阅读清单'][i],
  createdAt:now,updatedAt:now,lastSeq:1,summary:true
}));
let session='',voiceText='';
await p.exposeFunction('speakBridge',({id,method,params})=>{
  const {path}=params;
  let result={};requests.push({method,...params});
  if(method==='info')result={paired:true,voice:true,haptic:true,name:'样机',version:'0.5.0',darkSystem:false};
  if(method==='saveDraft')saved=params.value;
  if(method==='readDraft')result={value:saved};
  if(method==='dictation'&&params.op==='start')session=params.token;
  if(method==='voice')result={text:voiceText};
  if(method==='network')result={connected:true,wifi:true,vpn:true,validated:true,tailscaleInstalled:true};
  if(path==='/v1/status')result={mode:'live',hostName:'示例电脑',version:'0.8.0',capabilities:{interactive:true}};
  if(path==='/v1/projects')result={projects:[{id:'personal',name:'个人办公',actions:['inspect','document','email','calendar']},{id:'course',name:'课程资料',actions:['inspect','document']}]};
  if(path==='/v1/reminders')result={reminders:[]};
  if(path==='/v1/tasks?summary=1')result={tasks};
  return {id,result};
});
await p.addInitScript(()=>{window.Native={postMessage:raw=>window.speakBridge(JSON.parse(raw)).then(window.onNativeMessage)}});
const click=(id,key='',root='')=>p.locator(root+' [data-action="'+id+'"]'+(key?'[data-key="'+key+'"]':'')).first().click();
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const status=async text=>{await p.getByText(text,{exact:false}).first().waitFor({state:'visible'});checks++};
const event=(state,text='',token=session)=>p.evaluate(data=>window.onNativeMessage({event:'dictation',data}),{state,text,token});
const stream=async()=>{
  const before=session;
  await click('vp-start');
  for(let i=0;i<25&&before===session;i++)await new Promise(resolve=>setTimeout(resolve,12));
  assert.notEqual(session,before);checks++;await event('listening');
};
const home=()=>click('home','','#nav'),device=()=>click('device','','#nav');
const screens=async name=>{
  for(const width of [320,390,480,760]){
    await p.setViewportSize({width,height:width===320?540:width===760?430:810});
    const clipped=await p.evaluate(()=>['main','bar','nav','dialog','dock'].filter(k=>{
      const node=document.getElementById(k);return node.scrollWidth>node.clientWidth+1;
    }));
    eq(clipped,[]);
    if(out&&width===390){
      mkdirSync(out,{recursive:true});
      await p.evaluate(()=>document.getElementById('toast').hidden=true);
      await p.waitForTimeout(260);
      await p.screenshot({path:join(out,name+'.png')});
    }
  }
  await p.setViewportSize({width:390,height:810});
};
try {
  await p.goto('https://assistant.invalid/');
  await p.waitForSelector('#prompt');
  await screens('home');
  await click('vp-open');
  await stream();await event('partial','前半句');await event('segment','先读附件');
  await event('partial','正在识别');
  eq(await p.inputValue('#vp-words'),'先读附件\n正在识别');
  await event('segment','核对数字');
  await click('vp-pause');await event('paused');await screens('dictation');
  await p.fill('#vp-words','先读附件，核对数字');
  const older=session;
  await stream();
  await event('segment','过时回调',older);await event('segment','生成 Excel');
  await click('vp-finish');await event('finished');
  await click('vp-use');
  eq(await p.inputValue('#prompt'),'先读附件，核对数字\n生成 Excel');
  await click('vp-apply');await status('应用输入建议');await click('confirm');
  eq(await p.inputValue('#format'),'xlsx');
  await click('voice-undo');eq(await p.inputValue('#prompt'),'');
  await click('vp-open');await stream();await event('unavailable','识别服务暂不可用');
  await status('分段听写不可用');await click('close');
  await event('segment','取消后的过时回调');
  eq(await p.inputValue('#prompt'),'');
  await device();
  await click('vp-terms');await click('vp-term-new');await p.fill('#vp-from','扣代克斯');await p.fill('#vp-to','Codex');await click('vp-term-save');
  await status('替换为 Codex');await screens('terms');await click('close');
  await click('vp-commands');await click('vp-command-new');await p.fill('#vp-phrase','检查作业');
  await p.fill('#vp-body','比照评分标准，列出遗漏和修改建议。');
  await p.selectOption('#vp-project','course');await p.selectOption('#vp-kind','document');await p.selectOption('#vp-format','md');
  await screens('command');
  await click('vp-command-save');await status('检查作业');await click('close');
  await home();voiceText='请扣代克斯帮忙';await click('voice');await status('核对听写');
  eq(await p.inputValue('#voice-edit'),'请Codex帮忙');
  await click('voice-option','1');eq(await p.inputValue('#voice-edit'),'请扣代克斯帮忙');
  await click('close');
  await p.fill('#prompt','检查作业。');await click('vp-apply');await status('课程资料 · 做文档 · Markdown');
  await click('confirm');eq(await p.inputValue('#prompt'),'比照评分标准，列出遗漏和修改建议。');
  eq(await p.inputValue('#format'),'md');
  await p.fill('#prompt','想做一份 Word 或 Excel');
  eq(await p.locator('[data-action=vp-apply]').count(),0);
  await p.fill('#prompt','切回个人办公生成 PPT');await click('vp-apply');await click('confirm');
  eq(await p.inputValue('#format'),'pptx');
  await p.fill('#prompt','');await p.waitForTimeout(700);await p.reload();await p.waitForSelector('#prompt');
  eq(JSON.parse(saved).voicePro.commands.length,1);
  eq(JSON.parse(saved).voicePro.terms.length,1);
  if(!process.argv.includes('--voice')){
    eq(await p.getAttribute('#work-focus [data-action=task]','data-key'),'example-1');
    await screens('day');
    await device();await click('sp-theme');await screens('themes');
    await click('sp-mode','dark');eq(await p.getAttribute('html','data-appearance'),'dark');
    await home();await screens('night');
    await click('sp-arrange');await click('sp-toggle','calendar');await click('sp-toggle','document');
    await click('sp-up','develop');await screens('arrange');await click('sp-save');
    const order=()=>p.locator('.quick button').evaluateAll(nodes=>nodes.map(n=>n.dataset.key));
    eq(await order(),['develop','email','review','calendar']);
    await p.reload();await p.waitForSelector('#prompt');
    eq(await p.getAttribute('html','data-appearance'),'dark');
    eq(await order(),['develop','email','review','calendar']);
    await click('sp-arrange');
    for(const k of ['develop','email','review','calendar'])await click('sp-toggle',k);
    await click('sp-save');eq(await order(),[]);
    await device();await click('sp-arrange');await click('sp-reset');await click('sp-save');
    await click('sp-theme');await click('sp-mode','auto');
    eq(await p.getAttribute('html','data-appearance'),'light');
    await p.evaluate(()=>window.onNativeMessage({event:'systemTheme',data:{dark:true}}));
    eq(await p.getAttribute('html','data-appearance'),'dark');
    await p.emulateMedia({reducedMotion:'reduce'});await home();
    eq(await order(),['document','email','develop','review']);
    eq(await p.evaluate(()=>document.getElementById('main').getAnimations().length),0);
  }
  eq(requests.filter(r=>r.method==='POST').length,0);eq(errors,[]);
  console.log('输入和外观检查通过',checks,'项。语音由固定事件模拟，未访问麦克风、联网或调用模型。');
} catch (e){console.error('UI errors',errors);throw e}
finally{await browser.close()}
