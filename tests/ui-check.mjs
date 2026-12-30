import {createRequire} from 'node:module';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const output=process.env.UI_SHOTS||join(tmpdir(),'assistant-ui-shots');
if(process.env.UI_SHOTS)mkdirSync(output,{recursive:true});
const errors=[];
let checks=0;
function init(){
  const m=window.mock={info:{name:'测试设备',paired:false,scan:true,voice:true,haptic:true,privacy:false,url:'',version:'0.5.0',watch:{mode:'smart',allowed:false,tracking:false}},tasks:[],reminders:[],requests:[],content:'',failNext:false};
  m.network={connected:true,cellular:true,vpn:true,metered:true,validated:true,wifi:false,tailscaleInstalled:true,tailscaleVisible:true};
  const make=(b)=>{
    const now=new Date().toISOString();
    return {...b,id:'task'+(1+m.tasks.length),createdAt:now,updatedAt:now,state:'completed',lastSeq:1,canFollow:true,files:[{name:'评分报告.'+(b.format||'docx'),size:7584,id:'f1'}],answer:'已根据评分表整理好各项指标、分值和待确认事项。你可以将文件保存到手机后查看。',progress:'已完成'};
  };
  m.make=make;
  function respond(method,p){
    if(method==='info')return m.info;
    if(method==='network')return m.network;
    if(method==='privacy'){m.info.privacy=!!p.enabled;return {enabled:m.info.privacy}}
    if(method==='scan')return m.scan||{url:'https://suixing-home.example.ts.net',code:'00123456'};
    if(method==='pair'){
      if(p.code!=='00123456')throw Error('错误的配对码');
      m.info.url=p.url;m.info.paired=true;return m.info;
    }
    if(method==='readDraft')return {value:m.content};
    if(method==='saveDraft'){m.content=p.value;return {}}
    if(method==='voice'){
      if(m.voiceError)throw Error(m.voiceError);
      return m.voice??{text:'按评分表写一份报告'};
    }
    if(method==='pick')return {id:'id1',name:'项目文件.pdf',size:2048};
    if(method==='upload')return {id:'sampleupload1',name:'项目文件.pdf',size:2048};
    if(method==='unpair'){m.info.paired=false;m.info.url='';m.content='';return {}}
    if(method==='syncReminders')return {enabled:true};
    if(method==='request'){
      const {path,body,method:verb}=p;
      const pieces=path.split('?')[0].split('/'),id=pieces[3];
      if(m.offline)throw Error('测试离线');
      if(m.revoked)throw Object.assign(Error('测试撤销'),{status:401});
      if(m.forbidden)throw Object.assign(Error('测试私网身份不符'),{status:403});
      if(path==='/v1/status')return {hostName:'我的测试电脑',deviceName:'测试设备',version:'0.8.0',mode:'demo',paused:false,office:{google:true,microsoft:false},capabilities:{interactive:true,desktop:true}};
      if(path==='/v1/projects')return {projects:[{id:'demo',name:'助手试验',description:'测试项目',actions:['inspect','document','email','calendar']},{id:'dev',name:'项目副本',description:'开发测试',actions:['develop','inspect']}]};
      if(path==='/v1/reminders'&&verb==='GET')return {reminders:m.reminders};
      if(path==='/v1/reminders'&&verb==='POST'){const r={id:'r1',...body,done:false};m.reminders.push(r);return r}
      if(path==='/v1/reminders/r1/done'){m.reminders[0].done=true;return {ok:true}}
      if(path==='/v1/office/google/mail')return {items:[{id:'g1',subject:'调整时间',from:'Alex',date:new Date().toISOString(),preview:'可以明天下午吗？'}]};
      if(path==='/v1/office/google/calendar')return {items:[{id:'g2',title:'周会',start:new Date().toISOString(),end:new Date().toISOString()}]};
      if(path==='/v1/tasks?summary=1')return {tasks:m.tasks.map(({id,requestId,projectId,action,state,lastSeq,prompt,createdAt,updatedAt})=>({id,requestId,projectId,action,state,lastSeq,prompt:prompt.slice(0,100),createdAt,updatedAt,summary:true}))};
      if(path==='/v1/tasks'&&verb==='POST'){
        if(m.failNext){m.failNext=false;throw Error('测试超时')}
        const t=make(body);m.tasks.unshift(t);return t;
      }
      if(path==='/v1/unpair')return {ok:true};
      const t=m.tasks.find(x=>x.id===id);
      if(t){
        if(path.endsWith('?after='+t.lastSeq))return {id,unchanged:true,lastSeq:t.lastSeq};
        if(pieces[4]?.startsWith('events'))return {events:[{seq:1,text:'已接收',at:t.createdAt}]};
        if(pieces[4]==='files')return {ok:true};
        if(pieces[4]==='cancel')Object.assign(t,{state:'interrupted',canSteer:false});
        if(pieces[4]==='messages'){
          if(body.mode==='follow'){const n=make({...t,prompt:body.text,requestId:body.requestId});m.tasks.unshift(n);return n}
          t.progress='已补充'
        }
        if(['decisions','answers'].includes(pieces[4]))Object.assign(t,{state:'completed',pending:null});
        return t;
      }
      throw Error('未注册的测试路径 '+path);
    }
    return {};
  }
  window.Native={postMessage(str){
    const {id,method,params}=JSON.parse(str);
    m.requests.push({method,...params});
    setTimeout(()=>{
      try{window.onNativeMessage({id,result:structuredClone(respond(method,params))})}
      catch(e){window.onNativeMessage({id,error:e.message,status:e.status})}
    },2);
  }};
}
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const p=await browser.newPage({viewport:{width:390,height:810},locale:'zh-CN',hasTouch:true});
p.setDefaultTimeout(2700);
p.on('pageerror',err=>errors.push(err.message));
await p.route('**/*',async route=>{
  const u=new URL(route.request().url()),fn=u.pathname.slice(1)||'index.html';
  if(!/^(index\.html|(?:ui|icons|tiles|voice-pro|style-pro|library|safety|drafts5|chat5|files5|flow5|talk5|design5|assistant5|office5|backup5)\.(?:js|css))$/.test(fn))return route.abort();
  const contentType=fn.endsWith('.html')?'text/html':fn.endsWith('.css')?'text/css':'application/javascript';
  await route.fulfill({body:readFileSync(new URL('../android/ui/'+fn,import.meta.url)),contentType:contentType+'; charset=utf-8'})
});
await p.addInitScript(init);
await p.clock.install();
const click=async(action,key='',scope='')=>p.locator(scope+' [data-action="'+action+'"]'+(key?'[data-key="'+key+'"]':'')).first().click();
const has=async selector=>{await p.locator(selector).first().waitFor({state:'visible'});checks++};
const find=async text=>{await p.getByText(text,{exact:false}).first().waitFor({state:'visible'});checks++};
const ensure=async fn=>{await p.waitForFunction(fn);checks++};
const evt=(event,data={})=>p.evaluate(({event,data})=>window.onNativeMessage({event,data}),{event,data});
const snap=async name=>{
  for(const width of [320,390,480,680,900]){
    await p.setViewportSize({width,height:width===900?412:width===680?390:width===320?560:810});
    const result=await p.evaluate(()=>['#main','#bar','#dock','#nav'].filter(sel=>{
      const el=document.querySelector(sel);return el.scrollWidth>el.clientWidth+1
    }));
    assert.deepEqual(result,[],name+' overflow at '+width+' '+result);checks++;
    if(name==='pair'&&width>=680){
      assert.equal(await p.evaluate(()=>document.querySelector('.safe').getBoundingClientRect().bottom<=innerHeight),true,'pair clipping '+width);checks++;
      if(process.env.UI_SHOTS&&width===900)await p.screenshot({path:join(output,'pair-wide.png')})
    }
    if(process.env.UI_SHOTS&&width===390){await p.evaluate(()=>document.querySelector('#toast').hidden=true);await p.waitForTimeout(50);await p.screenshot({path:join(output,name+'.png')})}
  }
  await p.setViewportSize({width:390,height:810});
};
try{
  await p.goto('https://assistant.invalid/');
  await has('#pair-form');await snap('pair');
  await ensure(()=>document.querySelector('#net-hint').innerText.includes('移动数据')&&!document.querySelector('[data-action="usb"]'));
  await click('diagnose');await find('系统 VPN');await find('检测到 VPN');await has('[data-action="open-tailscale"]');
  await click('open-tailscale');await ensure(()=>mock.requests.some(x=>x.method==='openTailscale'));await click('close');
  await click('pair-help');await find('保持 Tailscale 开启');await snap('help');await click('usb','','#dialog');
  await ensure(()=>document.querySelector('#pair-url').value==='http://127.0.0.1:43127'&&document.activeElement.id==='pair-code');
  await p.fill('#pair-url','https://lab.test');await p.keyboard.press('Enter');await ensure(()=>document.activeElement.id==='pair-code'&&!mock.info.paired);
  await p.fill('#pair-code','00123456');await p.fill('#pair-url','http://lan.invalid:43127');await p.click('#pair-form [type=submit]');
  await ensure(()=>!mock.requests.some(r=>r.method==='pair')&&!document.querySelector('#pair-error').hidden);
  await p.fill('#pair-url','custom.example');await p.click('#pair-form [type=submit]');
  await find('确认自定义地址');await ensure(()=>!mock.requests.some(r=>r.method==='pair'));await click('close');
  await p.fill('#pair-code','');await p.evaluate(()=>mock.scan={url:'https://suixing-home.example.ts.net/install'});
  await click('scan');await find('安装包二维码只用于下载');
  await p.evaluate(()=>mock.scan={url:'https://other.example',code:'00123456'});
  await click('scan');await find('私网配对二维码');
  await ensure(()=>!document.querySelector('#pair-code').value&&!mock.requests.some(r=>r.method==='pair'));
  await p.evaluate(()=>mock.scan=null);
  await p.fill('#pair-code','12345678');await p.fill('#pair-url','suixing-home.example.ts.net/install');await p.click('#pair-form [type=submit]');
  await ensure(()=>document.querySelector('#pair-url').value==='https://suixing-home.example.ts.net'&&!mock.info.paired);
  await click('scan');await ensure(()=>document.querySelector('#pair-code').value==='00123456');
  await snap('pair-filled');
  await ensure(()=>document.querySelector('#pair-code').type==='password');
  await click('reveal');await ensure(()=>document.querySelector('#pair-code').type==='text');
  await evt('pause');await ensure(()=>document.querySelector('#pair-code').type==='password');await evt('resume');
  await click('reveal');await p.clock.runFor(12500);await ensure(()=>document.querySelector('#pair-code').type==='password');
  await p.click('#pair-form [type=submit]');await has('#prompt');await find('演示模式');await snap('home');
  await click('expand');await has('#editor');
  await p.fill('#editor','整理本月表格\n列出每项支出');
  await ensure(()=>document.querySelector('#prompt').value==='整理本月表格\n列出每项支出'&&mock.tasks.length===0);
  await click('editor-done');await ensure(()=>document.querySelector('#prompt').value.endsWith('每项支出'));
  await click('expand');await p.fill('#editor','追加要求');await evt('back');
  await ensure(()=>mock.requests.some(r=>r.method==='haptic'&&r.kind==='selection')&&document.querySelector('#prompt').value==='追加要求');
  await click('device','','#nav');await click('privacy');
  await ensure(()=>mock.info.privacy&&document.querySelector('[data-action="privacy"]').getAttribute('aria-checked')==='true');
  await click('privacy');await ensure(()=>!mock.info.privacy&&document.querySelector('[data-action="privacy"]').getAttribute('aria-checked')==='false');
  await click('voice-config');await p.selectOption('#voice-language','en-US');await p.check('#voice-offline');
  await click('voice-save');await ensure(()=>mock.content&&JSON.parse(mock.content).voicePrefs?.offline);
  await click('home','','#nav');await p.fill('#prompt','已有要求。');
  await p.evaluate(()=>mock.voice={text:'明天9点安排会议',candidates:['明天9点安排会议','明天10点安排会议','明天上午安排会议','第四项']});
  await click('voice');await has('#voice-edit');
  await ensure(()=>document.querySelectorAll('.voice-options button').length===3&&document.querySelector('#prompt').value==='已有要求。');
  await ensure(()=>mock.requests.some(r=>r.method==='voice'&&r.language==='en-US'&&r.offline===true));
  await click('voice-option','1');await ensure(()=>document.querySelector('#voice-edit').value==='明天10点安排会议');
  await snap('voice');
  await p.fill('#voice-edit','周五10点安排会议');await click('voice-use');
  await ensure(()=>document.querySelector('#prompt').value==='已有要求。周五10点安排会议'&&document.querySelector('.mode').textContent.includes('问答'));
  await find('核对时间、数字');await find('改为排日程');
  await click('voice-edit');await click('voice-option','2');await click('voice-use');
  await ensure(()=>document.querySelector('#prompt').value==='已有要求。明天上午安排会议');
  await click('voice-undo');await ensure(()=>document.querySelector('#prompt').value==='已有要求。');
  await p.evaluate(()=>mock.voice={text:'起草邮件',candidates:['起草邮件','起草邮件','   ']});
  await click('voice');await find('改为邮件草稿');
  await ensure(()=>document.querySelector('#overlay').hidden&&document.querySelector('.mode').innerText.includes('问答'));
  await click('voice-mode');await ensure(()=>document.querySelector('.mode').innerText.includes('写邮件'));await click('voice-undo');
  await click('action');await click('quick','inspect','#dialog');await p.fill('#prompt','旧内容');
  await p.evaluate(()=>{
    document.querySelector('#prompt').setSelectionRange(0,1);
    mock.voice={text:'新'};
  });
  await click('voice');await has('#voice-edit');await click('voice-use');await ensure(()=>document.querySelector('#prompt').value==='新内容');
  await click('voice-undo');await ensure(()=>document.querySelector('#prompt').value==='旧内容');
  await p.focus('#prompt');await p.evaluate(()=>document.querySelector('#prompt').setSelectionRange(0,0));
  await click('voice');await ensure(()=>document.querySelector('#prompt').value==='新旧内容');
  await p.fill('#prompt','');await p.evaluate(()=>mock.voice={text:'根据邮件写一份报告'});
  await evt('shortcut',{action:'voice'});await find('已加入听写');
  await ensure(()=>!document.querySelector('[data-action="voice-mode"]'));
  await p.fill('#prompt','手动改过的内容');
  await ensure(()=>document.querySelector('#prompt-note').hidden);
  await p.evaluate(()=>mock.voice={text:'',candidates:[]});await click('voice');await find('未听清');
  await p.evaluate(()=>mock.voiceError='设备无识别器');await click('voice');await find('听写未完成');
  await ensure(()=>document.activeElement.id==='prompt'&&document.querySelector('#prompt').value==='手动改过的内容');
  await p.evaluate(()=>{mock.voiceError='';mock.voice={text:'<script>foo()</script>',candidates:['备选文本']}});await click('voice');await has('#voice-edit');
  await ensure(()=>!document.querySelector('#dialog script'));await click('close');
  await p.fill('#prompt','');await p.evaluate(()=>{mock.voice=null});await click('voice');await find('改为做文档');
  await click('voice-edit');await p.evaluate(()=>{mock.voice={text:'重新听写的文本'}});await click('voice-retry');await has('#voice-edit');
  await ensure(()=>document.querySelector('#voice-edit').value==='重新听写的文本'&&document.querySelector('#prompt').value==='按评分表写一份报告');
  await click('voice-use');await click('voice-undo');await ensure(()=>!document.querySelector('#prompt').value&&!mock.tasks.length);
  await p.evaluate(()=>{mock.voice=null});
  await click('quick','inspect');await ensure(()=>document.querySelector('#prompt').value.includes('资料'));await click('clear-template');
  await click('quick','email');await ensure(()=>document.querySelector('#prompt').value.includes('回复'));
  await click('quick','develop');await ensure(()=>document.querySelector('.mode').innerText.includes('开发')&&document.querySelector('#prompt').value.includes('测试'));
  await p.fill('#prompt','保留这条开发要求');await click('quick','document');await click('for-mode','demo');await click('confirm');
  await ensure(()=>document.querySelector('#prompt').value==='保留这条开发要求');
  await p.fill('#prompt','');await click('quick','document');await ensure(()=>document.querySelector('#prompt').value.includes('文档'));
  await p.selectOption('#format','xlsx');
  await click('attach');await find('项目文件.pdf');await click('voice');await ensure(()=>document.querySelector('#prompt').value.includes('评分表'));
  await ensure(()=>document.querySelector('#prompt').value.endsWith('\n按评分表写一份报告'));
  await p.focus('#prompt');
  for(const height of [410,310,226]){
    await p.setViewportSize({width:320,height});
    await ensure(()=>{const main=document.querySelector('#main').getBoundingClientRect(),send=document.querySelector('#send').getBoundingClientRect(),input=document.querySelector('#prompt').getBoundingClientRect();return input.top>=main.top&&send.bottom<=main.bottom});
    if(process.env.UI_SHOTS&&height===310){await p.evaluate(()=>document.querySelector('#toast').hidden=true);await p.screenshot({path:join(output,'keyboard.png')})}
  }
  await p.setViewportSize({width:390,height:810});
  assert.equal(await p.evaluate(()=>mock.tasks.length),0);
  await click('send');await has('.answer');await snap('result');
  await p.evaluate(()=>{mock.tasks[0].answer='输出内容 <script>throw 44</script>。'});await click('reload');await find('throw 44');
  await ensure(()=>mock.tasks[0]?.format==='xlsx'&&mock.tasks[0]?.uploadIds[0]==='sampleupload1'&&!document.querySelector('.answer script'));
  await click('download');await ensure(()=>mock.requests.some(x=>x.method==='download'));
  await click('preview');await click('confirm');await ensure(()=>mock.requests.some(x=>x.path?.endsWith('/preview')));
  await click('events');await find('已接收');await click('close');
  await click('voice');await ensure(()=>document.querySelector('#follow').value.includes('评分表'));await click('voice-undo');await ensure(()=>document.querySelector('#follow').value==='');
  await p.fill('#follow','再给我一个摘要');await p.click('#follow-form [type=submit]');await find('再给我一个摘要');
  await ensure(()=>mock.tasks.length===2);
  await click('back');await click('tasks','','#nav');await snap('tasks');
  await p.waitForTimeout(60);
  const searchReads=await p.evaluate(()=>mock.requests.filter(r=>r.path).length);
  await p.fill('#task-search','摘要');await ensure(()=>document.querySelectorAll('#matches .entry').length===1);
  await p.fill('#task-search','试验');await ensure(()=>document.querySelectorAll('#matches .entry').length===2);
  await p.fill('#task-search','<test>');await find('暂无匹配任务');
  await click('clear-search');await ensure(()=>document.activeElement.id==='task-search'&&document.querySelectorAll('#matches .entry').length===2);
  assert.equal(await p.evaluate(()=>mock.requests.filter(r=>r.path).length),searchReads);checks++;
  await p.evaluate(()=>{
    const t=mock.tasks[0];
    t.canFollow=false;t.state='waiting';t.pending={id:'q1',kind:'question',title:'需要补充',detail:'你想要什么格式？',expiresAt:new Date(Date.now()+70000).toISOString()};
  });await click('reload');await click('filter','review');await click('task');await has('#answer');
  await click('voice','answer');await ensure(()=>document.querySelector('#answer').value.includes('评分表'));
  await click('reload');await p.waitForTimeout(60);await ensure(()=>document.querySelector('#answer').value.includes('评分表')&&!mock.requests.some(r=>r.path?.endsWith('/answers/q1')));
  await click('voice-undo');await ensure(()=>!document.querySelector('#answer').value);await click('back');
  await p.evaluate(()=>{
    const t=mock.tasks[0];
    t.state='waiting';t.pending={id:'p1',kind:'approval',title:'核对本次操作',detail:'打开文件',expiresAt:new Date(Date.now()+100000).toISOString()};
  });await click('reload');await click('filter','review');await click('task');await has('.approval');await click('accept');
  await ensure(()=>!mock.requests.some(x=>x.path?.includes('/decisions/')));
  await p.evaluate(()=>{mock.tasks[0].pending.id='p2';mock.tasks[0].lastSeq++});await p.clock.runFor(12300);
  await click('confirm');await find('确认已过期或变更');await ensure(()=>!mock.requests.some(x=>x.path?.includes('/decisions/')));
  await click('accept');await click('confirm');await ensure(()=>!mock.tasks[0].pending);
  await p.evaluate(()=>Object.assign(mock.tasks[0],{state:'running',canSteer:true,canFollow:false}));await click('reload');await has('[data-action="stop"]');
  await p.fill('#follow','补充');await p.click('#follow-form [type=submit]');await ensure(()=>mock.requests.some(x=>x.body?.mode==='steer'));
  await click('stop');await click('confirm');await find('已停止');
  await click('back');await click('office','','#nav');await snap('office');
  await click('inbox','google/mail');await find('调整时间');await click('source');await has('#prompt');await p.fill('#prompt','只回复草稿');await click('send');
  await ensure(()=>mock.tasks[0]?.source?.id==='g1'&&mock.tasks[0].action==='email');
  await click('back');await click('office','','#nav');await click('inbox','google/calendar');await click('source');await has('#prompt');await p.fill('#prompt','生成日程');
  await click('send');await ensure(()=>mock.tasks[0]?.source?.id==='g2'&&mock.tasks[0].action==='calendar');
  await click('back');await click('reminders');await click('new-reminder');await p.fill('#reminder-title','测试到期');await p.click('#new-reminder button');await find('测试到期');
  await click('finish-reminder');await ensure(()=>mock.reminders[0].done);
  await click('back');await click('home','','#nav');
  await evt('share',{text:'分享的文字',files:[{id:'f',name:'需求.md',size:10}]});await find('需求.md');
  await p.evaluate(()=>{mock.failNext=true});await click('send');await has('[data-action="resolve"]');await click('reload');
  await click('resolve');await click('retry');await has('.answer');
  const rs=await p.evaluate(()=>mock.requests.filter(x=>x.path==='/v1/tasks'&&x.method==='POST').slice(-2));
  assert.equal(rs.length,2);assert.equal(rs[0].body.requestId,rs[1].body.requestId);checks++;
  await click('back');await click('device','','#nav');await snap('device');
  await click('diagnose');await find('移动数据 · 计费');await find('上次已连通');await snap('diagnosis');
  await click('check-connection');await find('上次同步');await click('close');
  await click('tasks','','#nav');await p.waitForTimeout(40);
  const requests=()=>p.evaluate(()=>mock.requests.filter(r=>r.path).map(r=>r.path));
  const reset=async()=>{await p.waitForTimeout(60);await p.evaluate(()=>{mock.requests=[]})};
  await reset();await evt('networkChanged',{connected:false});await find('电脑暂不可达');
  await p.clock.runFor(1200);await evt('networkChanged',await p.evaluate(()=>mock.network));await p.clock.runFor(100);
  await ensure(()=>!document.body.innerText.includes('电脑暂不可达'));
  assert.equal((await requests()).filter(x=>x==='/v1/status').length,1);checks++;
  await p.evaluate(()=>mock.forbidden=true);await click('reload');await find('私网身份不符');
  await ensure(()=>!document.querySelector('#task-search')&&!document.querySelector('#prompt')&&!document.querySelector('[data-action="task"]'));
  await reset();await p.clock.runFor(60000);assert.deepEqual(await requests(),[]);checks++;
  await p.evaluate(()=>mock.forbidden=false);await click('reload');await ensure(()=>!document.body.innerText.includes('私网身份不符'));await click('tasks','','#nav');
  await reset();await p.clock.runFor(60000);
  assert.deepEqual(await requests(),[],'idle must stop polling');checks++;
  await p.evaluate(()=>Object.assign(mock.tasks[0],{state:'running',canFollow:false,canSteer:true,lastSeq:7,prompt:'长内容'.repeat(90)}));
  await click('reload');await find('执行中');await click('task');await has('#follow');
  await ensure(()=>document.querySelector('.request .long').textContent.length===270);
  await p.fill('#follow','输入中的补充');await p.evaluate(()=>window.beforePoll=document.querySelector('#follow'));
  await reset();await p.clock.runFor(60000);
  const running=await requests();
  assert.ok(running.length>=5&&running.length<=7&&running.every(x=>/^\/v1\/tasks\/task\d+\?after=7$/.test(x)),running.join(','));checks++;
  await ensure(()=>document.querySelector('#follow')===beforePoll&&beforePoll.value==='输入中的补充');
  await reset();await evt('pause');await evt('pause');await p.clock.runFor(180000);
  assert.deepEqual(await requests(),[],'background must not poll');checks++;
  assert.equal(await p.evaluate(()=>mock.requests.filter(x=>x.method==='saveDraft').length),0,'duplicate draft saves');checks++;
  await evt('resume');await evt('resume');await p.clock.runFor(100);
  assert.equal((await requests()).filter(x=>x==='/v1/status').length,1,'duplicate resume');checks++;
  await p.evaluate(()=>{mock.tasks[0].lastSeq++;mock.tasks[0].state='completed'});
  await p.clock.runFor(3300);await find('已完成');
  await click('back');await click('home','','#nav');await p.waitForTimeout(80);
  await p.evaluate(()=>{mock.tasks[0].lastSeq++;mock.tasks[0].state='running'});
  await click('tasks','','#nav');await find('执行中');await click('home','','#nav');await has('#prompt');
  await p.fill('#prompt','中文草稿');await p.evaluate(()=>{window.kept=document.querySelector('#prompt');mock.tasks[0].state='waiting';mock.tasks[0].lastSeq++});
  await reset();await p.clock.runFor(3200);
  await ensure(()=>document.querySelector('#prompt')===kept&&kept.value==='中文草稿'&&document.querySelector('#recent').textContent.includes('待确认'));
  assert.deepEqual(await requests(),['/v1/tasks?summary=1']);checks++;
  await p.evaluate(()=>{mock.offline=true});await p.clock.runFor(12500);await find('电脑暂不可达');await reset();
  await p.clock.runFor(120000);
  assert.deepEqual(await requests(),Array(3).fill('/v1/status'),'backoff 15, 30, 60s');checks++;
  await p.evaluate(()=>{mock.offline=false;mock.revoked=true});await click('reload');await find('设备授权已失效');await reset();
  await p.clock.runFor(210000);assert.deepEqual(await requests(),[],'revoked must stop polling');checks++;
  await ensure(()=>!document.body.innerText.includes('中文草稿')&&!document.querySelector('#prompt')&&!document.querySelector('#nav button'));
  await snap('revoked');
  await p.evaluate(()=>{mock.revoked=false});await click('reload');await has('#prompt');await click('device','','#nav');await find('已启用');
  console.log('Polling per minute on unchanged detail:',running.length,'GET. Idle, background, revoked: 0. Offline: 3 probes in 120s.');
  await click('unpair');await click('confirm');await has('#pair-form');
  assert.deepEqual(errors,[]);
  console.log('UI checks:',checks,'passed. No actual model, mail or PC connection.');
}catch(e){
  console.error(await p.evaluate(()=>({page:document.body.innerText.slice(-380),last:mock.requests.slice(-3)})),errors);throw e;
}finally{await browser.close()}
