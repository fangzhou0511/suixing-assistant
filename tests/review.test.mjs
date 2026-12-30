import test from 'node:test'
import assert from 'node:assert/strict'
import {input,open} from './support.mjs'
import {previewEdit} from '../bridge/change-preview.mjs'
import {folderOption} from '../tools/launch.mjs'
import {parse,resolve} from 'node:path'
import {homedir} from 'node:os'

test('同名发件人确认展示来源中的地址与时区，拒绝错项和跨设备摘取',async t=>{
  const items=['a','b'].map(id=>({id,from:'王老师 <'+id+'@example.org>',subject:'课程资料',date:'2027-02-12T00:30:00Z'}))
  const reads=[]
  const {call,until,app}=await open(t,{mode:'live',office:true,accounts:{
    officeStatus:()=>({google:true}),
    listMail:async()=>items,
    readSource:async x=>{reads.push(x.id);return '答复正文'}
  },engine:async()=>({answer:'已经整理'})})
  const source={provider:'google',kind:'mail',id:'b'}
  const task=()=>input({source,projectId:'personal'})
  await assert.rejects(call('tasks',task()),{status:409})
  await call('office/google/mail')
  const {token}=await call('pair/claim',{code:app.store.invite(),deviceName:'其他设备'})
  await assert.rejects(call('tasks',task(),token),{status:409})
  await assert.rejects(call('tasks',input({source:{...source,id:'c'}})),{status:409})
  const a=await call('tasks',task())
  const {pending:p}=await until(a.id,['waiting'])
  assert.equal(reads.length,0)
  assert.match(p.detail,/b@example.org/)
  assert.doesNotMatch(p.detail,/a@example.org/)
  assert.match(p.detail,/GMT|UTC/)
  await call('tasks/'+a.id+'/decisions/'+p.id,{decision:'accept'})
  assert.equal((await until(a.id)).state,'completed')
  assert.deepEqual(reads,['b'])
  await call('unpair',{})
  assert.equal(app.workspace.choices.size,0)
})
test('批准前变更日程或过期时不再读取',async t=>{
  let title='讨论草稿',reads=0
  const {app,call,until}=await open(t,{mode:'live',office:true,accounts:{
    officeStatus:()=>({microsoft:true}),
    listCalendar:async()=>[{id:'test',title,start:'2027-02-12T00:30:00Z',end:'2027-02-12T02:30:00Z'}],
    readSource:async()=>{reads++;return '不可读取'}
  },engine:async()=>({answer:'不应运行'})})
  const source={provider:'microsoft',kind:'calendar',id:'test'}
  await call('office/microsoft/calendar')
  const a=await call('tasks',input({source}))
  const {pending:p}=await until(a.id,['waiting'])
  assert.match(p.detail,/讨论草稿/)
  title='新的安排'
  await call('office/microsoft/calendar')
  await call('tasks/'+a.id+'/decisions/'+p.id,{decision:'accept'})
  assert.equal((await until(a.id)).state,'failed')
  assert.equal(reads,0)
  app.workspace.choices.values().next().value.until=0
  await assert.rejects(call('tasks',input({source})),{status:409})
})
test('手机代码预览给出真实变更范围和截断说明',()=>{
  const same='shared\n',long='x'.repeat(20000)
  const preview=previewEdit('a.js',same+long+'a\nend',same+long+'b\nend')
  assert.match(preview,/第 2 行/)
  assert.match(preview,/− …x+a\n\+ …x+b/)
  assert.ok(preview.length<250)
  assert.match(previewEdit('a','a','a\nb\nc\nd\ne\nf\ng'),/省略 2 行/)
  assert.match(previewEdit('a','a\r\nb','a\nb'),/换行符/)
})
test('电脑向导目录参数不经过 shell，支持含空格目录并限制根目录',()=>{
  assert.deepEqual(folderOption('project',''),[])
  assert.deepEqual(folderOption('project','"'+resolve('tests')+'"'),['--project='+resolve('tests')])
  for(const p of [parse(process.cwd()).root,homedir(),'./tmp','--desktop'])assert.throws(()=>folderOption('folder',p))
})
