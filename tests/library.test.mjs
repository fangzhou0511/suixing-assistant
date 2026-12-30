import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {input,open} from './support.mjs'

const attachment=(name='样本.md',body='样本文本')=>({name,base64:Buffer.from(body).toString('base64'),projectId:'personal'})
const second=async({call,app})=>(await call('pair/claim',{code:app.store.invite(),deviceName:'隔离设备'})).token
test('E1 搜索上传与成品，分页、容量及跨设备隔离',async t=>{
  const a=await open(t,{engine:async()=>({answer:'清单结果'})})
  const {call,until}=a
  for(let n=0;n<41;n++)await call('uploads',attachment(n+'样本.md','文本'))
  const p=await call('library',{kind:'upload',query:'样本.MD'})
  assert.equal(p.count,41)
  assert.equal(p.maxCount,400)
  assert.equal(p.used,246)
  assert.equal(p.files.length,40)
  assert.equal(p.nextOffset,40)
  assert.equal(p.files[0].path,undefined)
  assert.equal(p.files[0].taskId,null)
  const end=await call('library',{offset:p.nextOffset})
  assert.equal(end.files.length,1)
  assert.equal(end.nextOffset,null)
  assert.ok(!p.files.some(f=>f.id===end.files[0].id))
  const params=input({action:'document',format:'txt',projectId:'personal',uploadIds:[end.files[0].id]})
  const task=await until((await call('tasks',params)).id)
  const files=await call('library',{kind:'output'})
  assert.equal(files.total,1)
  assert.equal(files.files[0].id,task.files[0].id)
  assert.equal(files.files[0].taskId,task.id)
  assert.equal(files.files[0].canDelete,false)
  assert.equal((await call('library',{kind:'upload',offset:40})).files[0].canDelete,false)
  const tok=await second(a)
  assert.equal((await call('library',{},tok)).total,0)
  assert.equal((await call('history',{},tok)).total,0)
  await assert.rejects(call('library',{offset:-2}),{status:400})
})

test('E1 超过 100 条历史仍可按要求、答复搜索且只返回摘要',async t=>{
  const {app,call,session}=await open(t)
  for(let n=0;n<105;n++){
    const id=randomUUID(),time=new Date(Date.now()+n).toISOString()
    const task={...input({prompt:'主'.repeat(120)+n+'号文档'}),id,state:'completed',owner:session.deviceId,
      answer:n===1?'罕见的关键词':'内容',files:[],updatedAt:time,createdAt:time,lastSeq:1}
    app.store.save('task',task)
  }
  assert.equal((await call('tasks?summary=1')).tasks.length,100)
  const found=await call('history',{query:'罕见的关键词'})
  assert.equal(found.total,1)
  assert.equal(found.tasks[0].answer,undefined)
  assert.equal(found.tasks[0].prompt.length,100)
  assert.equal((await call('history',{query:'33号文档'})).total,1)
  assert.equal((await call('history',{offset:80})).tasks.length,25)
})

test('E1 上传清理会复查引用及文件，整批包含越权或被引用文件时保持原样',async t=>{
  const a=await open(t,{engine:async()=>({answer:'回复'})})
  const {call,until,app,session}=a
  const x=await call('uploads',attachment()),y=await call('uploads',attachment('另一个.txt'))
  await until((await call('tasks',input({projectId:'personal',uploadIds:[y.id]}))).id)
  const file=app.store.get('upload',x.id,session.deviceId)
  await assert.rejects(call('library/remove',{ids:[x.id,y.id]}),{status:409})
  await assert.rejects(call('library/remove',{ids:[x.id]},await second(a)),{status:404})
  assert.equal(existsSync(file.path),true)
  assert.equal((await call('library/remove',{ids:[x.id]})).removed,1)
  assert.equal(existsSync(file.path),false)
  assert.equal((await call('library',{})).count,1)
  await assert.rejects(call('tasks',input({projectId:'personal',uploadIds:[x.id]})),{status:404})
})
test('E2 手机读取原文、文档和 Office 预览，拒绝篡改及跨设备访问',async t=>{
  const a=await open(t,{engine:async()=>({answer:'正文摘录'})})
  const {call,base,until,session,app}=a
  const id=(await call('uploads',attachment('文字.md','文'.repeat(35000)))).id
  const text=await call('library/preview',{id})
  assert.ok(text.truncated)
  assert.equal(text.text.length,32000)
  const pdf=await call('uploads',attachment('示例.pdf','%PDF-1.4'))
  const r=await fetch(base+'/v1/uploads/'+pdf.id,{headers:{authorization:'Bearer '+session.token}})
  assert.equal(r.headers.get('content-type'),'application/octet-stream')
  assert.equal(await r.text(),'%PDF-1.4')
  await assert.rejects(call('library/preview',{id:pdf.id}),{status:422})
  const tok=await second(a)
  await assert.rejects(call('uploads/'+pdf.id,null,tok),{status:404})
  const done=await until((await call('tasks',input({action:'document',format:'docx'}))).id)
  assert.equal(done.state,'completed',done.error)
  const p={id:done.files[0].id,taskId:done.id}
  assert.match((await call('library/preview',p)).text,/正文摘录/)
  await assert.rejects(call('library/preview',p,tok),{status:404})
  const file=app.store.get('upload',id,session.deviceId)
  writeFileSync(file.path,'外部替换')
  await assert.rejects(call('library/preview',{id}),{status:409})
  await assert.rejects(call('library/remove',{ids:[id]}),{status:409})
  assert.equal(existsSync(file.path),true)
})
