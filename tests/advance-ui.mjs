// All UI flows run against the shipped WebView resources. No customer data leaves this process.
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const out=process.env.ADVANCE_SHOTS;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const viewport={width:390,height:810};
const p=await browser.newPage({viewport,locale:'zh-CN',hasTouch:true,reducedMotion:'reduce'});
const errors=[],captured=[];
p.setDefaultTimeout(4600);
p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>{
  const url=new URL(r.request().url()),file=url.pathname.slice(1)||'index.html';
  if(url.origin!=='https://assistant.invalid'||!/^(index\.html|[\w-]+\.(js|css))$/.test(file)){ errors.push('unexpected route');return r.abort() }
  const contentType=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript';
  return r.fulfill({body:readFileSync(new URL('../android/ui/'+file,import.meta.url)),contentType:contentType+';charset=utf-8'});
});
const now=new Date().toISOString();
const mockUser='示例手机', mail={id:'samplemail01',subject:'确认下周的分享会时间',from:'小林 <lin@example.invalid>',date:now,preview:'周三下午两点方便吗？请告诉我你希望安排的时间。'};
const work={id:'example-task-01',requestId:'example-request-01',projectId:'personal',action:'inspect',state:'completed',createdAt:now,updatedAt:now,canFollow:true,files:[],lastSeq:4,timeoutMinutes:15,
  prompt:'整理下周分享会的准备清单。',answer:'## 分享会准备清单\n- 确认周三下午的会议时间。\n- 检查演示文件和投影设备。\n- 提前发送阅读材料。\n- 确认现场分工。'};
const draftTask={...work,id:'example-task-02',requestId:'example-request-02',action:'email',
  prompt:'起草一封简短的确认回复。',answer:'小林你好，\n\n周三下午两点可以。我会提前带好演示资料，谢谢！',
  replyTo:{...mail,provider:'google'},files:[{id:'draft-0001',name:'回复草稿.eml',size:820}]};
const taskList=[work,draftTask];
const cards=taskList.map(({id,requestId,projectId,action,state,createdAt,updatedAt,lastSeq,format,prompt})=>(
  {summary:true,id,taskId:id,requestId,projectId,action,state,createdAt,updatedAt,lastSeq,format,prompt}
));
const localPrefs='请用中文，先给结论，再列出下一步行动。保留资料中的人名、日期和金额。';
const plan={id:'routine-test-01',name:'周会材料准备',time:'08:30',steps:['列出本周分享会的准备清单。','按优先级排序，标出待确认事项。'],
  enabled:true,active:false,runs:1,step:2,limit:5,format:'docx',preferences:'',lastAt:now,lastTaskId:work.id,
  nextAt:new Date(new Date().setHours(32,30,0,0)).toISOString(),error:''};
let plans=[plan,{...plan,id:'routine-test-02',name:'每日英语练习',time:'18:00',steps:['为我出五道英语词汇题，最后附参考答案。'],
  enabled:false,step:1,runs:2,limit:7,nextAt:null,format:'',lastTaskId:null}];
let exported;
const transcript='请用扣代克斯做一份十二页的演示文稿。';
const savedDraft=(prompt,action,t)=>({projectId:'personal',action,prompt,format:'docx',files:[],savedAt:Date.now()-t*60000});
const initial=JSON.stringify({shelf:[savedDraft('回复分享会邀请，说明可用时间。','email',10),savedDraft('把本周笔记整理成一份复习报告。','document',28)],
  voicePro:{terms:[{from:'扣代克斯',to:'Codex'}],commands:[{phrase:'写会议纪要',body:'提取会议结论和待办，列明负责人。',projectId:'personal',action:'document',format:'docx'}]},voicePrefs:{language:'zh-CN',offline:true}});
let saved=initial;
const calls=[];
let voiceSession='';
function reply(method,arg){
  const {path,body}=arg;
  if(method==='info')return {paired:true,voice:true,haptic:true,privacy:false,name:mockUser,version:'0.5.0',darkSystem:false,url:'https://suixing-home.example.ts.net',watch:{mode:'smart',allowed:true,tracking:false}};
  if(method==='saveDraft'){saved=arg.value;return {}}
  if(method==='readDraft')return {value:saved};
  if(method==='dictation'&&arg.op==='start')voiceSession=arg.token;
  if(method==='network')return {connected:true,wifi:true,vpn:true,validated:true,tailscaleInstalled:true};
  if(method==='recognize')return {text:transcript};
  if(method==='exportPrefs'){exported=arg;return {ok:true}}
  if(method==='importPrefs')return exported;
  if(method!=='request')return {};
  if(path==='/v1/status')return {mode:'live',hostName:'家中电脑',version:'0.8.0',capabilities:{interactive:true,mail:true,calendar:true},office:{google:true,microsoft:false}};
  if(path==='/v1/projects')return {projects:[{id:'personal',name:'个人办公',actions:['inspect','document','email','calendar']},{id:'folder',name:'电脑资料',actions:['inspect','document']}]};
  if(path==='/v1/reminders')return {reminders:[]};
  if(path==='/v1/tasks?summary=1')return {tasks:cards};
  if(path==='/v1/office/google/mail')return {items:[mail]};
  if(path==='/v1/recognize')return {available:true,languages:['zh-CN','en-GB'],engine:'Windows 离线语音'};
  if(path.includes('?after='))return {unchanged:true};
  const task=taskList.find(t=>path==='/v1/tasks/'+t.id);
  if(task)return task;
  if(path==='/v1/automations'){
    if(!body)return {items:plans};
    if(body.op==='pause'){
      assert.ok(plans.some(item=>item.id===body.id&&item.enabled));
      plans=plans.map(item=>item.id===body.id?{...item,enabled:false,nextAt:null}:item);
      return {items:plans};
    }
    if(body.op==='add'){
      assert.equal(body.enabled,true);
      const createdId='routine-test-03';
      plans.unshift({...plan,...body,id:createdId,runs:0,step:0,lastAt:null,lastTaskId:null});
      return {items:plans,createdId};
    }
  }
  throw Error('缺少预设路由 '+path);
}
await p.exposeFunction('advanceBridge',({id,method,params})=>{
  calls.push({method,...params});
  try{return {id,result:reply(method,params)}}catch(e){errors.push(e.message);return {id,error:e.message,status:400}}
});
await p.addInitScript(()=>{window.Native={postMessage:raw=>window.advanceBridge(JSON.parse(raw)).then(window.onNativeMessage)}});
const loc=s=>p.locator(s).first();
const button=(a,key,root='')=>loc(root+' [data-action="'+a+'"]'+(key!=null?'[data-key="'+key+'"]':''));
const click=(...args)=>button(...args).click();
const nav=a=>click(a,null,'#nav');
const see=s=>loc(s).waitFor({state:'visible'});
const event=(event,data)=>p.evaluate(msg=>window.onNativeMessage(msg),{event,data});
const close=async()=>{await click('close',null,'#dialog');await p.waitForSelector('#overlay',{state:'hidden'})};
async function shot(name,focus){
  for(const width of [320,480,760,390]){
    await p.setViewportSize({width,height:width===320?570:width===760?410:810});
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const overflow=await p.evaluate(()=>['main','dialog','dock','bar','nav'].filter(id=>{
      const n=document.getElementById(id);return n.clientWidth>0&&n.scrollWidth>n.clientWidth+1;
    }));
    assert.deepEqual(overflow,[],'横溢出 '+name+' @'+width+' '+overflow.join(','));
  }
  if(out){
    mkdirSync(out,{recursive:true});
    await p.evaluate(()=>{document.getElementById('toast').hidden=true;document.getElementById('dialog').scrollTop=0;document.activeElement.blur()});
    if(focus)await loc(focus).evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await p.waitForTimeout(220);
    await p.screenshot({path:join(out,name+'.png')});
  }
  captured.push(name);console.log('✓',name);
}
async function first(){
  await click('ds-open');await see('[data-action=ds-load]');
  assert.equal(await p.locator('[data-action=ds-load]').count(),2);
  await shot('drafts');await click('ds-load','0');await p.waitForSelector('#overlay',{state:'hidden'});
  assert.match(await p.inputValue('#prompt'),/邀请/);
  await click('ds-open');await click('ds-new');
  assert.equal(await p.inputValue('#prompt'),'');
  await click('fl-limit');await click('fl-time','15');
  await click('fl-limit');await see('[data-action=fl-time][data-key="15"] svg');
  await shot('limits');await close();
  await nav('tasks');await click('task',work.id);await click('tk-read');await click('tk-play');
  await p.waitForFunction(()=>!!shade?.session);
  const read=calls.find(x=>x.method==='speechDesk'&&x.op==='read');
  assert.equal(read.text,work.answer);
  const speak=(state,message,part=1)=>event('speechStatus',{state,message,part,parts:4,session:read.session});
  await speak('speaking','正在朗读',2);await see('[data-action=tk-pause]');
  await shot('reading');await click('tk-pause');await speak('paused','已暂停',2);await click('tk-resume');await speak('speaking','正在朗读',2);
  await click('tk-next');await speak('speaking','正在朗读',3);await close();
  assert.deepEqual(calls.filter(x=>x.method==='speechDesk').map(x=>x.op),['read','pause','resume','next','cancel']);
  await click('back');await nav('office');await click('of-tools');await see('#of-template');
  await shot('office5');await p.check('#of-template');await click('of-choose','xlsx');
  assert.equal(await p.inputValue('#format'),'xlsx');
  assert.match(await p.inputValue('#prompt'),/沿用模板。.*求和.*柱形图/);
}
async function extra(){
  await nav('device');await click('d5-edit');await click('d5-size','large');await click('d5-up','quick');
  await see('[data-action=d5-size][data-key=large][aria-pressed=true]');
  assert.equal(await loc('[data-action=d5-toggle]').getAttribute('data-key'),'quick');
  await shot('design5');await click('d5-mode','simple');await click('d5-see');await see('#prompt');
  assert.equal(await loc('[data-card=quick]').isVisible(),false);
  assert.equal(await loc('[data-card=recent]').isVisible(),true);
  await nav('device');await click('d5-edit');await click('d5-mode','pro');await click('d5-toggle','recent');
  await click('d5-see');await see('#prompt');
  assert.equal(await loc('[data-card=recent]').isVisible(),false);
  assert.equal(await loc('[data-card]').getAttribute('data-card'),'quick');
  await nav('device');await click('d5-edit');await click('d5-reset');await click('d5-see');
  await see('#recent [data-action=task]');
  assert.equal(await loc('[data-card]').getAttribute('data-card'),'focus');
  for(const width of [320,360,390,412,455,456,480,760]){
    await p.setViewportSize({...viewport,width});
    const tools=await p.locator('.ds-line button').evaluateAll(buttons=>buttons.map(el=>{
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      return {t:el.innerText.trim(),x:Math.round(x),y:Math.round(y),w:Math.round(w),h:Math.round(h),cut:el.scrollWidth>el.clientWidth+1}
    }));
    assert.equal(tools.length,4);
    assert.ok(tools.every(v=>!v.cut&&v.x>=0&&v.x+v.w<=width&&v.h>=40),JSON.stringify(tools));
    assert.equal(tools[0].y,tools[1].y,'交办页首排按钮错位 @'+width);
    assert.equal(tools[2].y,tools[3].y,'交办页全屏听写单独成行 @'+width);
  }
  await p.setViewportSize(viewport);
  await click('d5-full');await see('#overlay.immersive #vp-words');
  await click('vp-start');await see('[data-action=vp-cancel]');
  assert.ok(voiceSession);
  const hear=(state,text='',level=4)=>event('dictation',{token:voiceSession,state,text,level});
  await hear('listening');await hear('volume');await hear('segment','把本周会议记录整理成一份工作报告。');
  await hear('partial','请先列结论，再列负责人和截止日期。');
  await see('[data-action=vp-pause]');await shot('fullvoice');
  await click('vp-pause');await hear('paused');
  await click('vp-finish');await click('vp-use');await see('#prompt');
  assert.match(await p.inputValue('#prompt'),/工作报告/);
  await click('ds-open');assert.equal(await loc('#overlay').evaluate(el=>el.classList.contains('immersive')),false);await close();
  const prior=await p.inputValue('#prompt');
  await click('tk-pc');await click('tk-record');await see('[data-action=tk-finish]');
  const recording=calls.find(c=>c.method==='speechDesk'&&c.op==='record');
  assert.ok(recording.session);
  await event('speechStatus',{session:'old',state:'recorded',message:'已录音'});
  assert.equal(await button('tk-recognize').isVisible(),false);
  await click('tk-finish');
  await event('speechStatus',{session:recording.session,state:'recorded',message:'已录音'});
  assert.ok(!calls.some(c=>c.method==='recognize'));
  await click('tk-recognize');await see('#voice-edit');
  assert.equal(calls.find(c=>c.method==='recognize').language,'zh-CN');
  assert.match(await p.inputValue('#voice-edit'),/Codex.*12页/);
  assert.equal(await p.inputValue('#prompt'),prior);
  await click('voice-option','1');await click('voice-use');
  assert.equal(await p.inputValue('#prompt'),prior+'\n'+transcript);
  await click('voice-undo');assert.equal(await p.inputValue('#prompt'),prior);
  await nav('device');await click('a5-prefs');await see('#a5-pref');
  assert.equal(await p.inputValue('#a5-pref'),'');
  await click('a5-tag','先说结论');await click('a5-tag','先说结论');
  assert.equal(await p.inputValue('#a5-pref'),'先说结论');
  await p.fill('#a5-pref',localPrefs);await shot('prefs');await click('a5-save');
  await p.waitForSelector('#overlay',{state:'hidden'});assert.equal(JSON.parse(saved).personalPrefs,localPrefs);
  await nav('home');await see('[data-action=a5-use][aria-checked=true]');
  await click('a5-use');await see('[data-action=a5-use][aria-checked=false]');
  await click('a5-use');await see('[data-action=a5-use][aria-checked=true]');
  await nav('office');await click('of-tools');await click('of-choose','scan');
  await click('confirm');await see('#prompt');assert.match(await p.inputValue('#prompt'),/仅本地识别/);
  assert.equal(await button('a5-use').isVisible(),false);
  await nav('office');await click('a5-auto');await see('#a5-plans');
  assert.equal(await p.locator('.a5-card').count(),2);
  await see('[data-action=a5-enable]');await see('[data-action=a5-pause]');
  assert.match(await loc('#a5-plans').innerText(),/每步.*订阅额度/);
  await shot('automations');
  await click('a5-pause',plan.id);assert.equal(plans[0].enabled,true);
  await click('confirm');await see('[data-action=a5-enable][data-key="'+plan.id+'"]');
  assert.equal(plans[0].enabled,false);
  await click('a5-new');await see('#a5-form');
  await p.fill('#a5-name','每日写作练习');await p.fill('#a5-first','出三道英文邮件写作题。');
  await p.check('#a5-daily');await p.fill('#a5-time','08:30');
  await p.fill('#a5-limit','31');await click('a5-review');
  assert.equal(await button('a5-create').isVisible(),false);
  await p.fill('#a5-limit','5');await p.selectOption('#a5-format','docx');
  await click('a5-step');
  const second='为每道题补充参考答案和常见错误。';
  await p.fill('#a5-step-2',second);
  await click('a5-less');await click('a5-undo');
  assert.equal(await p.inputValue('#a5-step-2'),second);
  const submitted=()=>calls.filter(c=>c.path==='/v1/automations'&&c.body?.op==='add');
  await click('a5-review');await see('#a5-check');assert.equal(submitted().length,0);
  const review=await loc('#a5-check').innerText();
  for(const term of ['08:30','5 次','10 步','Word','参考答案','Codex 订阅','额度',localPrefs])assert.ok(review.includes(term),term);
  await shot('routine');
  await click('a5-edit');assert.equal(await p.inputValue('#a5-limit'),'5');
  assert.equal(await p.locator('#a5-steps textarea').count(),2);
  await click('a5-review');await click('a5-create');await see('#a5-plans');
  assert.equal(submitted().length,1);
  const {limit,time,format,steps,preferences}=submitted()[0].body;
  assert.deepEqual([limit,time,format,steps.length,preferences],[5,'08:30','docx',2,localPrefs]);
  await click('a5-new');await p.fill('#a5-name','单次练习');await p.fill('#a5-first','提炼主题');
  await p.uncheck('#a5-include');
  await click('a5-review');await see('#a5-check');
  assert.match(await loc('#a5-check').innerText(),/立即执行一次/);
  assert.ok(!(await loc('#a5-check').innerText()).includes(localPrefs));
  await click('a5-edit');
  for(let i=2;i<=5;i++){await click('a5-step');await p.fill('#a5-step-'+i,'继续到第 '+i+' 步')}
  await click('a5-step');assert.equal(await p.locator('#a5-steps textarea').count(),5);
  await p.check('#a5-daily');await p.fill('#a5-limit','30');await click('a5-review');
  assert.match(await loc('#a5-check').innerText(),/150 步/);
  await close();assert.equal(submitted().length,1);
  await click('a5-mail');await see('#dialog [data-action=inbox][data-key="google/mail"]');
  assert.equal(await button('inbox','microsoft/mail','#dialog').isVisible(),false);
  await click('task',draftTask.id,'#dialog');
  await loc('#main summary:has-text("查看原信摘要")').click();
  const body=await loc('#main').innerText();
  for(const term of ['邮件草稿','尚未发送','Gmail',mail.from,mail.subject,mail.preview,'小林你好','周三下午两点可以。','回复草稿.eml'])assert.ok(body.includes(term),term);
  await shot('mail5','.answer');
  await click('copy-answer',null,'#main section:not(.answer)');
  assert.equal(calls.find(c=>c.method==='copy').text,draftTask.answer);
  await click('back');await nav('device');await click('bx-open');await click('bx-export');
  await click('bx-import');await see('[data-action=bx-apply]');
  assert.deepEqual(Object.keys(exported).sort(),['appearance','design5','personalPrefs','version','voicePrefs','voicePro']);
  assert.equal(exported.personalPrefs,localPrefs);
  assert.ok(!JSON.stringify(exported).includes('会议记录'));
  await loc('.bx-wrap details summary').click();
  // chat-files5.mjs also captures an import example. Keep its paired screenshots consistent.
  if(out&&!existsSync(join(out,'backup.png')))await shot('backup');
  await close();
}
async function begin(){
  await p.goto('https://assistant.invalid/');await see('#recent [data-action=task]');
}
try{
  if(!process.argv.includes('--later')){await begin();await first()}
  if(!process.argv.includes('--first')){saved=initial;await begin();await extra()}
  assert.deepEqual(errors,[]);
  assert.ok(!calls.some(x=>x.path==='/v1/tasks'&&x.method==='POST'));
  console.log(captured.length+' screens checked at four sizes, synthetic data only');
}catch(e){
  console.error('页面错误',errors,await p.evaluate(()=>document.body.innerText.slice(-650)));throw e
}finally{await browser.close()}

