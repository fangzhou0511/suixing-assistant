import test from 'node:test'
import assert from 'node:assert/strict'
import {input,open} from './support.mjs'
import {cleanEnv,codexError} from '../bridge/codex.mjs'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
test('B01 过滤密钥及登录限制',async t=>{
  assert.deepEqual(cleanEnv({PATH:'bin',OPENAI_API_KEY:'no',CODEX_API_KEY:'no',OTHER:'no'}),{PATH:'bin'})
  const {call,until}=await open(t,{engine:async()=>{throw codexError('usage limit reached')}})
  const a=await call('tasks',input())
  assert.equal((await until(a.id)).state,'blocked')
  assert.equal((await call('status')).paused,true)
  await assert.rejects(call('tasks',input()),{status:503})
})
test('B02 B03 B05 相同请求、中文与引号、重复获取进度',async t=>{
  let runs=0
  const {call,until}=await open(t,{engine:async({prompt,onStep})=>{runs++;onStep('测试');return {answer:JSON.parse(prompt.split('\n').at(-1)).用户需求}}})
  const b=input({prompt:'中文 "引号" & $变量\r\n第二行'})
  const [a,c]=await Promise.all([call('tasks',b),call('tasks',b)])
  assert.equal(a.id,c.id)
  assert.equal((await until(a.id)).answer,b.prompt)
  assert.equal(runs,1)
  await assert.rejects(call('tasks',{...b,prompt:'其他'}),{status:409})
  const events=(await call('tasks/'+a.id+'/events?after=1')).events
  assert.equal(events[0].seq,2);assert.equal(events.at(-1).state,'completed')
  assert.equal((await call('tasks/'+a.id+'/events?after='+events.at(-1).seq)).events.length,0)
})
test('一次配对、拒绝伪造项目与其他设备、撤销',async t=>{
  const {call,code,app}=await open(t)
  await assert.rejects(call('pair/claim',{code}),{status:401})
  await assert.rejects(call('tasks',input({projectId:'C:/'})),{status:403})
  const a=await call('tasks',input())
  const other=await call('pair/claim',{code:app.store.invite(),deviceName:'第二台'})
  await assert.rejects(call('tasks/'+a.id,null,other.token),{status:404})
  await call('unpair',{})
  await assert.rejects(call('status'),{status:401})
})
test('B06 双向提问、审批、重复决定和新轮次',async t=>{
  const {call,until}=await open(t,{engine:async({ask})=>({answer:await ask({title:'是否继续',detail:'测试'})})})
  const a=await call('tasks',input()),p='tasks/'+a.id
  const pending=(await until(a.id,['waiting'])).pending
  await assert.rejects(call(p+'/decisions/invalid',{decision:'accept'}),{status:409})
  await call(p+'/decisions/'+pending.id,{decision:'decline'})
  await assert.rejects(call(p+'/decisions/'+pending.id,{decision:'accept'}),{status:409})
  assert.equal((await until(a.id)).answer,'decline')
  const n=await call(p+'/messages',{mode:'follow',text:'下一轮',requestId:randomUUID()})
  assert.notEqual(n.id,a.id)
})
test('B07 串行队列，排队项和运行项取消',async t=>{
  const {call,until}=await open(t,{engine:async({signal})=>{await wait(3000,null,{signal});return {answer:'never'}}})
  const a=await call('tasks',input()),b=await call('tasks',input())
  await until(a.id,['running'])
  assert.equal((await call('tasks/'+b.id+'/cancel',{})).state,'interrupted')
  await call('tasks/'+a.id+'/cancel',{})
  assert.equal((await until(a.id)).state,'interrupted')
})
test('B08 未完任务重启不会重跑',async t=>{
  const {app,call}=await open(t)
  const a=app.jobs.create(app.store.devices()[0].id,input())
  app.jobs.paused=true
  app.jobs.recover()
  assert.equal((await call('tasks/'+a.id)).state,'needs_review')
})
