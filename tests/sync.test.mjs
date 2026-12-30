import test from 'node:test'
import assert from 'node:assert/strict'
import {open,input} from './support.mjs'
import {Store} from '../bridge/store.mjs'
import {randomUUID} from 'node:crypto'

test('交互续聊沿用先前已批准的附件，避免重复附加正文和历史',async t=>{
  const seen=[]
  const {call,until}=await open(t,{interactive:true,engine:async({prompt,previous})=>{
    seen.push({prompt,thread:previous?.thread})
    return {answer:'上次回复样例'.repeat(2000),thread:'test-thread'}
  }})
  const {id}=await call('uploads',{name:'样例.txt',projectId:'personal',base64:Buffer.from('中文附件'.repeat(2000)).toString('base64')})
  const first=await call('tasks',input({projectId:'personal',uploadIds:[id]}))
  await until(first.id)
  const next=await call('tasks/'+first.id+'/messages',{requestId:randomUUID(),mode:'follow',text:'短一些'})
  assert.equal((await until(next.id)).state,'completed')
  assert.match(seen[0].prompt,/中文附件/)
  assert.equal(seen[1].thread,'test-thread')
  assert.doesNotMatch(seen[1].prompt,/中文附件|上次回复样例/)
  assert.match(seen[1].prompt,/短一些/)
})

test('简表截断 Unicode 文本，无附件和正文，详情每次变化都能获取',async t=>{
  const {call,until}=await open(t,{engine:async({ask})=>({answer:await ask({kind:'question',title:'核对',detail:'问题正文'})})})
  const prompt='例'.repeat(99)+'😀不进入预览'
  const a=await call('tasks',input({prompt})),path='tasks/'+a.id
  const waiting=await until(a.id,['waiting'])
  const {tasks}=await call('tasks?summary=1')
  assert.equal(tasks.length,1)
  assert.equal(tasks[0].prompt,'例'.repeat(99)+'😀')
  assert.equal(tasks[0].summary,true)
  for(const field of ['pending','answer','files','owner','source'])assert.ok(!(field in tasks[0]))
  const after=path+'?after='+waiting.lastSeq
  assert.deepEqual(await call(after),{unchanged:true,id:a.id,lastSeq:waiting.lastSeq})
  await assert.rejects(call(path+'?after=-1'),{status:400})
  await call(path+'/answers/'+waiting.pending.id,{text:'正文'})
  await until(a.id)
  assert.equal((await call(after)).answer,'正文')
  assert.equal((await call('tasks?summary=1')).tasks[0].state,'completed')
})
test('简表、进度和重启升级均保持设备隔离',async t=>{
  const {call,app,until,session,root}=await open(t,{engine:async()=>({answer:'隔离'})})
  const {id}=await call('tasks',input())
  const done=await until(id)
  const {token}=await call('pair/claim',{code:app.store.invite(),deviceName:'测试设备'})
  assert.deepEqual(await call('tasks?summary=1',null,token),{tasks:[]})
  await assert.rejects(call('tasks/'+id+'?after='+done.lastSeq,null,token),{status:404})
  app.store.db.prepare('DELETE FROM cards WHERE id=?').run(id)
  const upgraded=new Store(root)
  try{
    assert.equal(upgraded.cards(session.deviceId)[0].id,id)
    assert.equal(upgraded.get('task',id,session.deviceId).answer,'隔离')
  }finally{upgraded.close()}
})
