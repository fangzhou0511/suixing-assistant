import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,parse} from 'node:path'
import {randomUUID} from 'node:crypto'
import {open,input} from './support.mjs'
import {panel} from '../bridge/dashboard.mjs'
import {healthCheck,SUPPORTED_CODEX,BRIDGE_VERSION} from '../bridge/codex.mjs'

const off={mail:false,calendar:false,desktop:false,folder:false,project:false}
const settings=(values={})=>({...off,folder:'',project:'',...values})
const pair=async a=>a.call('pair/claim',{code:a.app.store.invite(),deviceName:'独立设备'})
const email={provider:'google',kind:'mail',id:'inbox-a'}
const inbox=()=>[{id:email.id,subject:'PRIVATE_TOPIC',from:'PRIVATE@example.org'}]
const status=()=>({google:true,microsoft:false})
const decide=(call,id,pending)=>call('tasks/'+id+'/decisions/'+pending.id,{decision:'accept'})

test('E4 F2 账户与目录默认关闭。电脑授权按设备生效，手机只能调整开出的范围',async t=>{
  let read=0
  const a=await open(t,{mode:'live',accounts:{
    officeStatus:status,listMail:inbox,readSource:async()=>{read++;return '文稿'}
  },engine:async()=>({answer:'结果'})})
  const {app,call,session:{deviceId},until}=a,other=await pair(a)
  assert.deepEqual(await call('permissions'),{available:off,enabled:off})
  await assert.rejects(call('office/google/mail'),{status:403})
  await assert.rejects(call('permissions',{enabled:{mail:true}}),{status:403})
  await assert.rejects(call('permissions',{enabled:{folder:a.root}}),{status:400})
  app.access.configure(deviceId,settings({mail:true}))
  assert.deepEqual((await call('permissions',null,other.token)).available,off)
  assert.deepEqual((await call('status',null,other.token)).office,{google:false,microsoft:false})
  assert.equal((await call('status')).capabilities.mail,true)
  assert.equal((await call('status')).capabilities.calendar,false)
  await assert.rejects(call('office/google/calendar'),{status:403})
  await call('office/google/mail')
  const x=await call('tasks',input({source:email}))
  const {pending}=await until(x.id,['waiting'])
  assert.match(pending.detail,/PRIVATE_TOPIC/)
  assert.equal(read,0)
  await decide(call,x.id,pending)
  assert.equal((await until(x.id)).state,'completed')
  assert.equal(read,1)
  await call('permissions',{enabled:{mail:false}})
  await assert.rejects(call('office/google/mail'),{status:403})
  await call('permissions',{enabled:{mail:true}})
  await assert.rejects(call('tasks/'+x.id+'/messages',{mode:'follow',text:'再看一次',requestId:randomUUID()}),{status:409})
  assert.doesNotMatch(JSON.stringify(await call('audit')),/PRIVATE|@example|inbox-a|文稿/)
})

test('F2 调整权限会中断涉及该权限的等待与排队项，独立项继续。目录原件保持完整',async t=>{
  const a=await open(t,{engine:async()=>({answer:'完成'})})
  const {app,call,session:{deviceId},root,until}=a
  const folder=join(root,'private-topic')
  mkdirSync(folder)
  writeFileSync(join(folder,'note.txt'),'原件')
  writeFileSync(join(folder,'secret_token.txt'),'私密')
  for(const path of ['relative',parse(folder).root,'\\\\host\\share\\folder',join(root,'missing')])
    assert.throws(()=>app.access.configure(deviceId,settings({folder:path})),{status:400})
  app.access.configure(deviceId,settings({folder,project:folder,desktop:true}))
  assert.equal((await call('projects')).projects.length,5)
  for(const route of ['projects','permissions','status','audit'])assert.doesNotMatch(JSON.stringify(await call(route)),/private-topic/i)
  const attempt=()=>call('tasks',input({projectId:'folder'}))
  const x=await attempt()
  const {pending}=await until(x.id,['waiting'])
  assert.match(pending.detail,/note.txt/)
  assert.doesNotMatch(pending.detail,/private-topic|secret_token/)
  const y=await attempt(),z=await call('tasks',input({projectId:'personal'}))
  const disabled=await call('permissions',{enabled:{folder:false}})
  assert.deepEqual(disabled.enabled,{...off,project:true,desktop:true})
  assert.deepEqual((await call('projects')).projects.map(p=>p.id),['assistant-lab','personal','code-sample','project'])
  await assert.rejects(attempt(),{status:403})
  await assert.rejects(decide(call,x.id,pending),{status:409})
  for(const id of [x.id,y.id])assert.equal((await until(id)).state,'interrupted')
  assert.equal((await until(z.id)).state,'completed')
  app.access.configure(deviceId,settings())
  assert.equal(app.access.configure(deviceId,settings({folder})).enabled.folder,false)
  await call('permissions',{enabled:{folder:true}})
  const next=await attempt()
  await decide(call,next.id,(await until(next.id,['waiting'])).pending)
  assert.equal((await until(next.id)).state,'completed')
  assert.equal(readFileSync(join(folder,'note.txt'),'utf8'),'原件')
})

test('E4 F2 异步账户查询期间变更权限，丢弃旧查询结果',async t=>{
  const started=Promise.withResolvers(),pending=Promise.withResolvers()
  const a=await open(t,{mode:'live',accounts:{
    officeStatus:status,listMail:async()=>{started.resolve();return pending.promise}
  }})
  const {app,call,session:{deviceId}}=a
  app.access.configure(deviceId,settings({mail:true}))
  const result=assert.rejects(call('office/google/mail'),{status:409})
  await started.promise
  await call('permissions',{enabled:{mail:false}})
  await call('permissions',{enabled:{mail:true}})
  pending.resolve(inbox())
  await result
  assert.equal(app.workspace.choices.size,0)
})

test('F3 本设备活动只保留动作和任务编号，重放任务不新增活动，撤销会清除记录',async t=>{
  const a=await open(t,{engine:async()=>({answer:'PRIVATE_OUTPUT'})})
  const {app,call,session:{deviceId},until}=a,other=await pair(a)
  const q=input({prompt:'PRIVATE_PROMPT'})
  const x=await call('tasks',q)
  await until(x.id)
  await call('tasks',q)
  await call('uploads',{projectId:'personal',name:'PRIVATE_UPLOAD.txt',base64:'YWJj'})
  app.access.configure(deviceId,settings({desktop:true}))
  await call('permissions',{enabled:{desktop:false}})
  const {events}=await call('audit')
  assert.equal(events.filter(v=>v.taskId===x.id&&v.text.includes('电脑已收到')).length,1)
  assert.equal(events.filter(v=>v.taskId===x.id&&v.text.includes('已完成')).length,1)
  assert.ok(events.every(v=>Object.keys(v).sort().join(',')==='at,taskId,text'&&Date.parse(v.at)>0))
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE|YWJj/)
  assert.equal((await call('audit',null,other.token)).events.length,1)
  for(let i=0;i<110;i++)app.store.audit(deviceId,'设备活动')
  assert.equal((await call('audit')).events.length,100)
  await call('unpair',{})
  assert.deepEqual(app.store.activity(deviceId),[])
  assert.equal(app.access.disabled(deviceId).size,0)
  assert.equal(app.access.local.has(deviceId),false)
  await assert.rejects(call('audit'),{status:401})
})

test('F4 健康检查仅取本机状态，按设备计算队列，不泄露诊断，不启动模型',async t=>{
  let calls=0
  const a=await open(t,{mode:'live',loginProbe:async()=>{calls++;return {version:SUPPORTED_CODEX,login:'ChatGPT',extra:'PRIVATE_ACCOUNT'}}})
  const {app,call}=a,other=await pair(a)
  app.jobs.paused=true
  app.jobs.queue=[{owner:a.session.deviceId,id:randomUUID()},{owner:other.deviceId,id:randomUUID()},{owner:other.deviceId,id:randomUUID()}]
  const [mine,theirs]=await Promise.all([call('health'),call('health',null,other.token)])
  assert.deepEqual(mine,{version:BRIDGE_VERSION,mode:'live',androidVersion:'0.5.1',androidCode:22,
    codexVersion:SUPPORTED_CODEX,loggedIn:true,compatible:true,paused:true,queueCount:1})
  assert.equal((await call('status')).version,mine.version)
  assert.equal(theirs.queueCount,2)
  assert.equal(calls,1)
  app.jobs.queue=[]
  const demo=await healthCheck('demo',()=>calls++)()
  assert.equal(calls,1)
  assert.equal(demo.loggedIn,false)
  for(const probe of [()=>({version:'PRIVATE',login:'API'}),()=>{throw Error('PRIVATE')} ]){
    const info=await healthCheck('live',probe)()
    assert.ok(!info.compatible&&!info.loggedIn&&!info.codexVersion)
  }
  assert.equal((await healthCheck('live',()=>({version:'codex-cli 1.0.0',login:'ChatGPT'}))()).compatible,false)
})

test('F2 电脑配置只接受本地控制台的同源请求及令牌',async t=>{
  const seen=[]
  const dash=panel(async (...args)=>{seen.push(args);return {ok:true}},0)
  const origin=await dash.listen()
  t.after(()=>dash.close())
  const html=await (await fetch(origin)).text()
  const nonce=html.match(/content="([A-Za-z0-9_-]{43})"/)?.[1]
  assert.ok(nonce)
  const id=randomUUID(),data={action:'saveAccess',id,settings:settings({desktop:true})}
  const headers={origin,'x-local-ui':nonce,'content-type':'application/json'}
  const send=(h,p=data)=>fetch(origin+'/control',{method:'POST',headers:h,body:JSON.stringify(p)})
  assert.equal((await send({...headers,origin:'https://example.org'})).status,403)
  assert.equal((await send({...headers,'x-local-ui':'bad'})).status,403)
  assert.equal((await send(headers,{...data,action:'state'})).status,400)
  assert.equal((await send(headers)).status,200)
  assert.deepEqual(seen,[['saveAccess',id,data.settings]])
})
