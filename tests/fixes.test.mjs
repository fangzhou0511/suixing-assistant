import test from 'node:test'
import assert from 'node:assert/strict'
import {input,open} from './support.mjs'
import {codexError} from '../bridge/codex.mjs'
import {extractBytes,render,pythonPath} from '../bridge/office/index.mjs'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,readdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'

const python=async(script,bytes=Buffer.alloc(0))=>execFileSync(await pythonPath(),['-I','-B','-X','utf8','-c','import sys,io\n'+script],{input:bytes,timeout:18000,windowsHide:true})

test('R1 只有额度、登录和身份问题会暂停电脑，数字巧合不会',()=>{
  for(const s of ['You have hit your usage limit','{"codexErrorInfo":"usageLimitExceeded"}','{"httpConnectionFailed":{"httpStatusCode":429}}','exceeded retry limit, last status: 429 Too Many Requests',
    'HTTP 429','insufficient_quota','rate_limit_exceeded','unexpected status 401 Unauthorized: token','error 403','Not logged in','Please log in again','authentication failed'])
    assert.equal(codexError(s).pause,true,s)
  for(const s of ['','model crashed','2026-12-30T04:29:11.429Z ERROR tool failed','request id 7f401c: internal error','error: 4290 bytes','took 429 ms','thread 403-21 closed','reading login.md failed','catalogue insufficient data'])
    assert.equal(codexError(s).pause,undefined,s)
  assert.match(codexError('stream disconnected').message,/网络/)
})
test('R1 普通错误只影响本次任务，登录错误暂停后可重新处理',async t=>{
  let error=codexError('internal error')
  const {call,until,app}=await open(t,{engine:async()=>{if(error)throw error;return {answer:'好'}}})
  const a=await call('tasks',input())
  assert.equal((await until(a.id)).state,'failed')
  assert.equal((await call('status')).paused,false)
  error=codexError('status 401 Unauthorized')
  const b=await call('tasks',input())
  assert.equal((await until(b.id)).state,'blocked')
  assert.equal((await call('status')).paused,true)
  await assert.rejects(call('tasks/'+b.id+'/resume',{requestId:randomUUID()}),{status:503})
  error=null;app.jobs.paused=false
  const again=await call('tasks/'+b.id+'/resume',{requestId:randomUUID()})
  assert.equal((await until(again.id)).state,'completed')
})
test('R2 追加要求送达后才算成功，失败可用原编号重试，重复请求只送一次',async t=>{
  let release,fail=true;const sent=[]
  const {call,until}=await open(t,{engine:async({onSteer})=>{
    onSteer(async text=>{await wait(60);if(fail)throw Error('lost');sent.push(text)})
    await new Promise(r=>release=r);return {answer:'完成'}}})
  const a=await call('tasks',input());await until(a.id,['running'])
  while(!(await call('tasks/'+a.id)).canSteer)await wait(10)
  const m={mode:'steer',text:'补一条',requestId:randomUUID()},path='tasks/'+a.id+'/messages'
  await assert.rejects(call(path,m),{status:409})
  fail=false
  await Promise.all([call(path,m),call(path,m)])
  await call(path,m)
  assert.deepEqual(sent,['补一条'])
  await assert.rejects(call(path,{...m,text:'换内容'}),{status:409})
  release();await until(a.id)
  await call(path,m)
  assert.equal(sent.length,1)
})
test('R3 听写只转换含义唯一的数字',()=>{
  const source=readFileSync(new URL('../android/ui/talk5.js',import.meta.url),'utf8')
  const {normalized}=new Function(source+';return Talk5')()
  for(const [a,b] of Object.entries({'一百二十五页':'125页','二百三十人':'230人','两千三百字':'2300字','一千零一字':'1001字','二十五页':'25页','十二页':'12页','二零二七年':'2027年','三零二号':'302号',
    '三五人参加':'三五人参加','改七八页':'改七八页','二三十人':'二三十人','三十五六人':'三十五六人','两三百字':'两三百字','两百五人':'两百五人','几十人':'几十人','十字路口':'十字路口'}))assert.equal(normalized(a),b)
})
const rows=(app,table)=>app.store.db.prepare('SELECT count(*) AS n FROM '+table).get().n
test('R4 解除配对默认保留数据，选择清理时删除本机全部记录和文件，不影响其他手机',async t=>{
  const {call,until,app,root}=await open(t)
  const make=async token=>{
    const f=await call('uploads',{projectId:'assistant-lab',name:'资料.txt',mime:'text/plain',base64:Buffer.from('私密资料').toString('base64')},token)
    const a=await call('tasks',input({action:'document',format:'md',prompt:'私密要求',uploadIds:[f.id]}),token)
    for(let v;!['completed','failed'].includes(v?.state);v=await call('tasks/'+a.id,undefined,token))await wait(30)
    return {f,a}
  }
  const second=await call('pair/claim',{code:app.store.invite(),deviceName:'第二部'},null)
  const mine=await make(),other=await make(second.token)
  assert.ok(existsSync(join(root,'jobs',mine.a.id)))
  await assert.rejects(app.store.purge(second.deviceId),{status:409})
  assert.deepEqual(await call('unpair',{purge:true}),{ok:true,purged:true})
  assert.equal(existsSync(join(root,'jobs',mine.a.id)),false)
  assert.deepEqual(readdirSync(join(root,'uploads')).map(n=>n.split('.')[0]),[other.f.id])
  assert.equal((await call('tasks/'+other.a.id,undefined,second.token)).state,'completed')
  assert.deepEqual(await call('unpair',{},second.token),{ok:true})
  assert.ok(existsSync(join(root,'jobs',other.a.id)))
  assert.ok(app.store.unpaired().items>=2)
  assert.equal(await app.jobs.purgeUnpaired(),true)
  for(const table of ['records','cards','events','requests','devices'])assert.equal(rows(app,table),0,table)
  assert.deepEqual(readdirSync(join(root,'jobs')),[]);assert.deepEqual(readdirSync(join(root,'uploads')),[])
})
test('R4 任务执行中解除并清理，停止后不会留下记录',async t=>{
  const {call,until,app}=await open(t,{engine:({signal})=>new Promise((_,no)=>signal.addEventListener('abort',()=>setTimeout(()=>no(Error('停')),150)))})
  const a=await call('tasks',input());await until(a.id,['running'])
  while(!app.jobs.running||app.jobs.running.preparing)await wait(10)
  await call('tasks',input())
  assert.equal((await call('unpair',{purge:true})).purged,true)
  await wait(50)
  for(const table of ['records','cards','events','requests'])assert.equal(rows(app,table),0,table)
})
test('R5 Excel 日期、时间和百分比按显示含义提取',async()=>{
  const book=epoch=>python(`
import openpyxl,datetime as d
from openpyxl.utils.datetime import CALENDAR_MAC_1904
w=openpyxl.Workbook();s=w.active
${epoch?'w.epoch=CALENDAR_MAC_1904':''}
for v,f in [(d.date(2026,1,5),'yyyy"年"m"月"d"日"'),(d.datetime(2026,1,5,14,30),'yyyy-mm-dd hh:mm'),(d.time(9,5),'h:mm AM/PM'),(d.timedelta(hours=30),'[h]:mm:ss'),(0.255,'0.0%'),(1234.5,'"day"#,##0.00'),(46027,'General'),(12,'[Red]0.00;[$-409]d'),(-3,'yyyy-mm-dd')]:
  s.append([v]);s.cell(s.max_row,1).number_format=f
o=io.BytesIO();w.save(o);sys.stdout.buffer.write(o.getvalue())`)
  const expected=['2026-01-05','2026-01-05 14:30','09:05','30:00:00','25.5%','1234.5','46027','12','-3']
  for(const epoch of [false,true])assert.deepEqual((await extractBytes(await book(epoch),'a.xlsx')).trim().split('\n').slice(1),expected)
  const early=await python(`
import openpyxl
w=openpyxl.Workbook();s=w.active
for v in (1,59,60,61):
  s.append([v]);s.cell(s.max_row,1).number_format='yyyy-mm-dd'
o=io.BytesIO();w.save(o);sys.stdout.buffer.write(o.getvalue())`)
  assert.deepEqual((await extractBytes(early,'a.xlsx')).trim().split('\n').slice(1),['1900-01-01','1900-02-28','60','1900-03-01'])
})
test('R6 Word 各编号列表独立编号，保留原起始数字和嵌套',async t=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'suixing-list-')))
  t.after(()=>rmSync(dir,{recursive:true}))
  const file=await render('docx','# 报告\n## 甲\n1. a\n2. b\n说明\n3. c\n## 乙\n1. d\n1. e\n## 丙\n5. f\n6. g\n## 丁\n1. h\n   1. x\n   2. y\n2. i\n## 戊\n1. 单\n',dir)
  const out=JSON.parse(await python(`
import docx,json
d=docx.Document(io.BytesIO(sys.stdin.buffer.read()))
nums={n.numId:n for n in d.part.numbering_part.element.num_lst}
count={};out=[]
for p in d.paragraphs:
  r=p._p.pPr.numPr if p._p.pPr is not None else None
  if r is None: continue
  i=r.numId.val
  start=nums[i].findall('.//{*}startOverride')[0]
  count[i]=count.get(i,int(next(iter(start.attrib.values())))-1)+1
  out.append(p.text+str(count[i]))
print(json.dumps(out))`,readFileSync(file)))
  assert.deepEqual(out,['a1','b2','c3','d1','e2','f5','g6','h1','x1','y2','i2','单1'])
})
