import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {input,open} from './support.mjs'

const other=async({call,app})=>(await call('pair/claim',{code:app.store.invite(),deviceName:'另一台'})).token

test('C / D1 观察接口无正文，增量只在本轮可见，序号不会提前报未变',async t=>{
  let publish,finish
  const gate=new Promise(resolve=>{finish=resolve})
  const a=await open(t,{engine:async({onPartial,signal})=>{
    publish=onPartial
    signal.addEventListener('abort',finish)
    await gate
    return {answer:'最终内容'}
  }})
  const {call,until}=a,{id}=await call('tasks',input())
  const path='tasks/'+id
  const initial=await until(id,['running'])
  publish('文本片段')
  const r=await call(path+'?after='+initial.lastSeq)
  assert.equal(r.partial,'文本片段')
  assert.equal((await call(path+'?after='+r.lastSeq)).unchanged,true)
  assert.equal((await call('watch')).tasks.length,1)
  assert.deepEqual(Object.keys((await call('watch')).tasks[0]).sort(),['id','lastSeq','state'])
  const stranger=await other(a)
  assert.deepEqual(await call('watch',null,stranger),{tasks:[]})
  await assert.rejects(call(path,null,stranger),{status:404})
  finish()
  const final=await until(id)
  assert.equal(final.answer,'最终内容')
  assert.equal(final.partial,undefined)
  assert.ok(final.lastSeq>r.lastSeq)
  assert.doesNotMatch(JSON.stringify(await call(path+'/events')),/文本片段/)
})

test('D1 结构化日历输出不会在详情临时显示',async t=>{
  const a=await open(t,{engine:async({onPartial,task})=>{
    onPartial('内部分段')
    assert.equal(a.app.jobs.view(task).partial,undefined)
    return {answer:'无效日历'}
  }})
  const r=await a.call('tasks',input({action:'calendar'}))
  const done=await a.until(r.id)
  assert.equal(done.state,'failed')
  assert.equal(done.partial,undefined)
})

test('D2 D3 追问按祖先顺序最多展示十轮，不泄露内部字段和跨设备内容',async t=>{
  const a=await open(t,{engine:async({onStep})=>{onStep('进度测试');return {answer:'答'.repeat(4000)}}})
  const {call,until}=a
  let r=await until((await call('tasks',input({prompt:'第0轮'}))).id)
  for(let i=1;i<=11;i++)r=await until((await call('tasks/'+r.id+'/messages',{requestId:randomUUID(),text:'第'+i+'轮',mode:'follow'})).id)
  assert.equal(r.history.length,10)
  assert.ok(r.historyMore&&r.history.every(h=>h.truncated&&!h.owner&&!h.thread))
  assert.equal(r.history[0].prompt,'第1轮')
  assert.equal(r.history.at(-1).prompt,'第10轮')
  assert.ok(Date.parse(r.startedAt)<=Date.parse(r.finishedAt))
  assert.equal(r.stages.at(-1).state,'completed')
  assert.ok(r.stages.some(x=>x.text==='进度测试'))
  await assert.rejects(call('tasks/'+r.id,null,await other(a)),{status:404})
  assert.ok(!(await call('tasks?summary=1')).tasks[0].history)
})

test('D4 只能调整本设备排队项，不占另一台的位置，过时操作被拒绝',async t=>{
  const a=await open(t,{engine:async({ask})=>({answer:await ask({kind:'question',title:'待定',detail:'答复'})})})
  const {app,call,until}=a
  const active=await call('tasks',input())
  await until(active.id,['waiting'])
  const s=await other(a)
  const x=await call('tasks',input()),y=await call('tasks',input(),s),z=await call('tasks',input())
  assert.equal(z.queuePosition,2)
  assert.match(z.waitReason,/确认/)
  for(const [id,position,status] of [[active.id,1,409],[x.id,3,409],[y.id,1,404]])
    await assert.rejects(call('tasks/'+id+'/move',{position}),{status})
  assert.equal((await call('tasks/'+z.id+'/move',{position:1})).queuePosition,1)
  assert.deepEqual(app.jobs.queue.map(q=>q.id),[z.id,y.id,x.id])
  assert.equal((await call('tasks/'+x.id+'?after='+x.lastSeq)).queuePosition,2)
  assert.equal((await call('tasks?summary=1',null,s)).tasks[0].queueCount,1)
})
