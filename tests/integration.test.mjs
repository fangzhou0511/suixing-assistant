import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {open,input} from './support.mjs'
import {extract} from '../bridge/office/index.mjs'
const item=(name,text,projectId='assistant-lab')=>({name,base64:Buffer.from(text).toString('base64'),projectId})
test('P4 上传、来源、二进制下载、校验和设备隔离',async t=>{
  const {app,call,session,base,until}=await open(t,{engine:async({prompt})=>({answer:JSON.parse(prompt.split('\n').at(-1)).资料[0].text})})
  const doc=item('要求.md','只读试验文字')
  const file=await call('uploads',doc)
  assert.equal((await call('uploads',doc)).id,file.id)
  for(const n of ['../a.md','D:\\x.md','test.exe','trick.docx','fake.png'])await assert.rejects(call('uploads',item(n,'x')),{status:400})
  await assert.rejects(call('tasks',input({projectId:'personal',uploadIds:[file.id]})),{status:403})
  const a=await call('tasks',input({uploadIds:[file.id],action:'document',format:'docx'}))
  const out=await until(a.id)
  assert.equal(out.state,'completed',out.error)
  const f=out.files[0],path='tasks/'+a.id+'/files/'+f.id
  assert.equal(f.path,undefined)
  const r=await fetch(base+'/v1/'+path,{headers:{authorization:'Bearer '+session.token}})
  assert.equal(r.status,200)
  assert.equal(Buffer.from(await r.arrayBuffer()).length,f.size)
  const data=app.jobs.load(session.deviceId,a.id)
  assert.match(await extract(data.files[0].path),/只读试验文字/)
  await assert.rejects(call(path+'/preview',{}),{status:403})
  const other=await call('pair/claim',{code:app.store.invite()})
  await assert.rejects(call(path,null,other.token),{status:404})
  writeFileSync(data.files[0].path,'tampered')
  await assert.rejects(call(path),{status:409})
})
test('P4 手动选择目录，确认资料和改动，语法检查，原件不改',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'sx-source-'))
  writeFileSync(join(folder,'sum.js'),'module.exports = (a,b)=>a-b')
  const {call,until}=await open(t,{project:folder})
  const {id}=await call('tasks',input({action:'develop',projectId:'project'}))
  for(let step=0;step<2;step++){
    const p=await until(id,['waiting'])
    assert.match(p.pending.detail,/sum\.js/)
    if(step===1){
      assert.match(p.pending.detail,/− module.exports = \(a,b\)=>a-b/)
      assert.match(p.pending.detail,/\+ function sum/)
    }
    await call('tasks/'+id+'/decisions/'+p.pending.id,{decision:'accept'})
  }
  const out=await until(id)
  assert.equal(out.state,'completed',out.error)
  assert.equal(out.files[0].name,'sum.js.txt')
  assert.match(out.answer,/语法通过/)
  assert.match(readFileSync(join(folder,'sum.js'),'utf8'),/a-b/)
})
test('P5 邮件仅出草稿、日历导入文件，未授权不调用账户',async t=>{
  const {app,call,session,until}=await open(t)
  for(const action of ['email','calendar']){
    const a=await call('tasks',input({action,projectId:'personal'}))
    const out=await until(a.id)
    assert.equal(out.state,'completed',out.error)
    const file=app.jobs.load(session.deviceId,a.id).files[0]
    assert.ok((await extract(file.path)).length)
    assert.ok(file.name.endsWith(action==='email'?'.eml':'.ics'))
  }
  for(const provider of ['google','microsoft']){
    await assert.rejects(call('office/'+provider+'/mail'),{status:403})
    await assert.rejects(call('tasks',input({source:{provider,kind:'calendar',id:'fake'}})),{status:403})
  }
})
test('P6 提醒重复提交、完成与设备隔离',async t=>{
  const {call,app}=await open(t)
  const data={requestId:randomUUID(),title:'测试提醒',at:new Date(Date.now()+60000).toISOString()}
  const a=await call('reminders',data)
  assert.equal((await call('reminders',data)).id,a.id)
  assert.equal((await call('reminders')).reminders.length,1)
  const other=await call('pair/claim',{code:app.store.invite()})
  await assert.rejects(call('reminders/'+a.id+'/done',{},other.token),{status:404})
  await call('reminders/'+a.id+'/done',{})
  assert.equal((await call('reminders')).reminders[0].done,true)
  assert.equal((await call('tasks')).tasks.length,0)
})
test('P3 执行中追加、超时审批与一轮只能确认一次',async t=>{
  let steering
  const {call,until}=await open(t,{approvalMs:200,engine:async({ask,onSteer})=>{
    const input=await new Promise(yes=>{onSteer(async text=>{steering=text;yes(text)})})
    await ask({title:'确认？',detail:input})
    return {answer:'should never appear'}
  }})
  const {id}=await call('tasks',input())
  const running=await until(id,['running'])
  assert.equal(running.canSteer,true)
  await call('tasks/'+id+'/messages',{requestId:randomUUID(),mode:'steer',text:'仅看第三行'})
  const {pending}=await until(id,['waiting'])
  assert.equal(pending.detail,steering)
  assert.equal((await until(id)).state,'failed')
  await assert.rejects(call('tasks/'+id+'/decisions/'+pending.id,{decision:'accept'}),{status:409})
})
