/* Browser UI + real local HTTP middle tier in isolated demo mode. No real credentials. */
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { makeServer } from '../bridge/server.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const app=makeServer({root:mkdtempSync(join(tmpdir(),'assistant-ui-check-')),mode:'demo',port:0});
const base=await app.listen();
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const p=await browser.newPage({viewport:{width:365,height:725},locale:'zh-CN',hasTouch:true});
p.setDefaultTimeout(14000);
const errors=[];
p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',async route=>{
  const u=new URL(route.request().url()),fn=u.pathname.slice(1)||'index.html';
  if(!/^(index\.html|(?:ui|icons|tiles|voice-pro|style-pro|library|safety|drafts5|chat5|files5|flow5|talk5|design5|assistant5|office5|backup5)\.(?:js|css))$/.test(fn))return route.abort();
  await route.fulfill({body:readFileSync(new URL('../android/ui/'+fn,import.meta.url)),contentType:(fn.endsWith('.html')?'text/html':fn.endsWith('.css')?'text/css':'application/javascript')+'; charset=utf-8'})
});
let token='',draft='',downloaded=0,readCount=0;
const uiReads=[];
async function http(path,body){
  assert.ok(path.startsWith('/v1/'));
  readCount++;
  const r=await fetch(base+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})}});
  if(r.ok&&/\/files\/[\w-]+$/.test(path)){downloaded=(await r.arrayBuffer()).byteLength;return {ok:true}}
  const obj=await r.json();
  if(!r.ok)throw Object.assign(Error(obj.error),{status:r.status});
  return obj;
}
const info=()=>({paired:!!token,scan:false,voice:false,name:'本机连通性测试',version:'demo',url:base});
await p.exposeFunction('dispatchTestBridge',async({id,method,params})=>{
  let result={};
  try{
    if(method==='info')result=info();
    if(method==='pair'){token=(await http('/v1/pair/claim',{code:params.code,deviceName:params.name})).token;result=info()}
    if(method==='unpair'){token='';draft=''}
    if(method==='request'){
      if(params.method==='GET')uiReads.push(params.path);
      result=await http(params.path,params.body)
    }
    if(method==='saveDraft')draft=params.value;
    if(method==='readDraft')result={value:draft};
    if(method==='pick')result={id:'local',name:'示范.txt',size:8};
    if(method==='upload')result=await http('/v1/uploads',{projectId:params.projectId,name:'示范.txt',mime:'text/plain',base64:Buffer.from('只读测试案例').toString('base64')});
    if(method==='download')result=await http(params.path);
    return {id,result};
  }catch(e){return {id,error:e.message,status:e.status||0}}
});
await p.addInitScript(()=>{
  window.Native={postMessage:raw=>window.dispatchTestBridge(JSON.parse(raw)).then(res=>window.onNativeMessage(JSON.stringify(res)))};
});
const btn=(act,key='')=>p.locator('[data-action="'+act+'"]'+(key?'[data-key="'+key+'"]':'')).first().click();
const visible=(s)=>p.locator(s).first().waitFor({state:'visible'});
const waitState=label=>p.locator('.task-meta .badge').filter({hasText:label}).waitFor({state:'visible'});
try{
  await p.goto('https://assistant.invalid/');
  await p.fill('#pair-url','https://lab.example.ts.net');
  await p.fill('#pair-code',app.store.invite());
  await p.click('#pair-form button[type=submit]');
  await visible('#prompt');
  assert.equal((await http('/v1/status')).mode,'demo');
  const capabilities=await http('/v1/projects');
  await p.fill('#prompt','提取五项标题。');await btn('send');await waitState('已完成');
  assert.match(await p.innerText('.answer'),/云端办公/);
  const rows=()=>http('/v1/tasks').then(r=>r.tasks);
  assert.equal((await rows()).length,1);
  await p.fill('#follow','演示提问');await p.click('#follow-form button[type=submit]');
  await visible('#answer');await p.fill('#answer','简体中文');await btn('answer');await waitState('已完成');
  assert.equal((await rows()).length,2);
  await btn('events');await visible('#dialog .history p');await btn('close');
  await btn('back');await visible('#prompt');await p.fill('#prompt','测试草稿恢复');
  await p.waitForTimeout(900);await p.reload();await visible('#prompt');
  assert.equal(await p.inputValue('#prompt'),'测试草稿恢复');
  console.log('Demo HTTP + UI: pair, create, complete, follow, answer, records, draft persistence passed');
  if(capabilities.projects.some(x=>x.actions.includes('document'))){
    await p.fill('#prompt','');await btn('quick','document');
    if(await p.locator('[data-action="for-mode"]').count())await btn('for-mode');
    await btn('attach');await visible('.chip');await p.fill('#prompt','根据示范生成 Word');await btn('send');
    await waitState('已完成');await btn('download');await p.waitForTimeout(500);assert.ok(downloaded>100);
    console.log('Demo HTTP + UI: upload / artifact download passed, bytes',downloaded);
    await btn('back');await visible('#prompt');
  }
  if(await http('/v1/reminders').then(()=>true).catch(()=>false)){
    await btn('reminders');await btn('new-reminder');await p.fill('#reminder-title','仅测试');await p.click('#new-reminder button');await visible('[data-action="finish-reminder"]');
    await btn('finish-reminder');await p.waitForTimeout(400);assert.equal((await http('/v1/reminders')).reminders[0].done,true);
    await btn('back');console.log('Demo HTTP + UI: reminders passed');
  }
  await btn('device');await visible('[data-action="unpair"]');
  await btn('unpair');assert.equal(await p.isChecked('#unpair-purge'),false);await p.check('#unpair-purge');await btn('confirm');await visible('#pair-form');
  await p.getByText('已解除配对，电脑数据已删除').waitFor();
  assert.equal(app.store.devices().length,0);assert.equal(app.store.unpaired().items,0);assert.deepEqual(errors,[]);
  assert.ok(uiReads.includes('/v1/tasks?summary=1')&&!uiReads.includes('/v1/tasks'));
  assert.ok(uiReads.some(x=>/\/v1\/tasks\/[^/]+\?after=\d+$/.test(x)));
  console.log('UI reads, summary, conditional details',uiReads.length,uiReads.filter(x=>x.includes('?summary=1')).length,uiReads.filter(x=>x.includes('?after=')).length);
  console.log('Demo HTTP + UI: revocation passed. Calls',readCount);
}catch(e){
  console.error(await p.evaluate(()=>document.body.innerText.slice(-550)),errors);throw e;
}finally{await browser.close();await app.close()}
