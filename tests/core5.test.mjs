import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import {randomUUID as uuid} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {makeServer} from '../bridge/server.mjs'
import {hash} from '../bridge/store.mjs'

const inspect=(more={})=>({projectId:'personal',action:'inspect',requestId:uuid(),prompt:'测试任务',...more})
const payload=body=>Buffer.from(body).toString('base64')
const run=async(t,opt={})=>{
  const base=realpathSync(tmpdir()),root=mkdtempSync(join(base,'sx-advance-'))
  const app=makeServer({mode:'demo',port:0,engine:async({task})=>({answer:'结果 '+task.prompt}),...opt,root})
  const origin=await app.listen()
  t.after(async()=>{
    await app.close()
    if(dirname(realpathSync(root))===base&&/^sx-advance-\w{6}$/.test(basename(root)))rmSync(root,{recursive:true,maxRetries:3,retryDelay:150})
  })
  const {deviceId,token}=app.store.pair(app.store.invite(),'合成手机')
  const call=async(route,body,auth=token)=>{
    const r=await fetch(origin+'/v1/'+route,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+auth},body:body?JSON.stringify(body):undefined})
    const j=await r.json()
    if(!r.ok)throw Object.assign(Error(j.error),{status:r.status})
    return j
  }
  const until=async(id,expected='completed')=>{
    for(let tries=0;tries<240;tries++){
      const task=await call('tasks/'+id)
      if(task.state===expected)return task
      if(['failed','blocked','interrupted'].includes(task.state))throw Error(task.error)
      await sleep(20)
    }
    throw Error('未到达目标状态 '+expected)
  }
  const finish=async(req,state)=>(until((await call('tasks',req)).id,state))
  const second=()=>app.store.pair(app.store.invite(),'另一部手机').token
  const allow=folder=>app.access.configure(deviceId,{folder,project:'',mail:false,calendar:false,desktop:false})
  return {app,root,call,until,finish,deviceId,second,allow}
}

test('I3 追问只送新增资料且复用已授权会话',async t=>{
  const prompts=[]
  const {call,until,finish}=await run(t,{interactive:true,engine:async({previous,prompt})=>{
    prompts.push([previous?.thread,prompt]);return {answer:'回复',thread:'sample'}
  }})
  const upload=async text=>(await call('uploads',{projectId:'personal',name:text+'.txt',base64:payload(text)})).id
  const old=await upload('最初附件'),fresh=await upload('补充内容')
  const first=await finish(inspect({uploadIds:[old]}))
  const msg={requestId:uuid(),mode:'follow',text:'请比较',uploadIds:[fresh]}
  const path='tasks/'+first.id+'/messages'
  await until((await call(path,msg)).id)
  assert.equal(prompts[1][0],'sample')
  assert.match(prompts[1][1],/补充内容/)
  assert.doesNotMatch(prompts[1][1],/最初附件/)
  await assert.rejects(call(path,{...msg,uploadIds:[old]}),{status:409})
})

test('J1 J2 仅可选择授权项目相对路径，保留目录层次供确认',async t=>{
  const {root,call,allow,finish,until,second}=await run(t,{engine:async({prompt})=>({answer:prompt})})
  const folder=join(root,'样本'),sub=join(folder,'目录')
  mkdirSync(sub,{recursive:true})
  writeFileSync(join(sub,'内容.txt'),'指定内容')
  writeFileSync(join(sub,'secret.txt'),'不读取')
  writeFileSync(join(folder,'额外.md'),'忽略文件')
  allow(folder)
  const args={projectId:'folder',path:'目录'}
  assert.deepEqual((await call('browse',args)).items.map(f=>f.path),['目录/内容.txt'])
  assert.equal((await call('browse',{...args,path:'',query:'目录'})).items[0].dir,true)
  await assert.rejects(call('browse',args,second()),{status:403})
  for(const path of ['../','目录/..','/','C:/','目录/secret.txt'])await assert.rejects(call('browse',{...args,path}))
  await assert.rejects(call('tasks',inspect({projectId:'folder',selected:['../越界.txt']})))
  const q=await finish(inspect({projectId:'folder',selected:['目录/内容.txt']}),'waiting')
  assert.match(q.pending.detail,/目录\/内容.txt/)
  await call('tasks/'+q.id+'/decisions/'+q.pending.id,{decision:'accept'})
  const done=await until(q.id)
  assert.match(done.answer,/指定内容/);assert.doesNotMatch(done.answer,/忽略文件|不读取/)
})

test('J2 拒绝授权前后不留目录副本，批准后只读取已列出的未变文件',async t=>{
  const prompts=[]
  const {root,call,finish,until,allow}=await run(t,{engine:async({prompt})=>{prompts.push(prompt);return {answer:'完成'}}})
  const folder=join(root,'批准范围'),file=join(folder,'原始.txt')
  mkdirSync(folder)
  writeFileSync(file,'最初内容')
  allow(folder)
  const wait=()=>finish(inspect({projectId:'folder'}),'waiting')
  const decide=(task,decision)=>call('tasks/'+task.id+'/decisions/'+task.pending.id,{decision})
  const staged=task=>readdirSync(join(root,'jobs',task.id))
  const declined=await wait()
  assert.deepEqual(staged(declined),[])
  await decide(declined,'decline')
  await until(declined.id,'failed')
  assert.deepEqual(staged(declined),[])
  const updated=await wait()
  writeFileSync(file,'已经被修改过的内容')
  await decide(updated,'accept')
  assert.match((await until(updated.id,'failed')).error,/文件已变化/)
  assert.equal(prompts.length,0)
  const allowed=await wait()
  writeFileSync(join(folder,'稍后新增.txt'),'审批清单未列出')
  await decide(allowed,'accept')
  await until(allowed.id)
  assert.equal(prompts.length,1)
  assert.match(prompts[0],/已经被修改过的内容/)
  assert.doesNotMatch(prompts[0],/稍后新增|审批清单未列出/)
  assert.deepEqual(staged(allowed),[])
})

test('J3 接受无序重试，断点隔离，校验上传内容并兼容已完成重放',async t=>{
  const {call,second}=await run(t)
  const data=Buffer.alloc(800000,127)
  const req={projectId:'personal',name:'大文件.txt',size:data.length,sha256:hash(data)}
  assert.equal((await call('chunks',req)).offset,0)
  const block=(offset,n)=>({...req,offset,base64:payload(data.subarray(offset,n))})
  const part=block(0,350000)
  assert.equal((await call('chunks',part)).offset,350000)
  assert.equal((await call('chunks',part)).offset,350000)
  assert.equal((await call('chunks',req,second())).offset,0)
  assert.equal((await call('chunks',block(350000,710000))).offset,710000)
  const done=await call('chunks',block(710000,data.length))
  assert.equal(done.done,true)
  assert.equal((await call('chunks',req)).id,done.id)
  assert.equal((await call('library',{})).used,data.length)
  await assert.rejects(call('chunks',{...req,size:3,base64:payload('abc')}),{status:409})
})

test('J4 历史版本隔离，恢复只创建副本且重复请求不多建',async t=>{
  const {call,until,finish,second}=await run(t)
  const first=await finish(inspect({action:'document',format:'txt',prompt:'第一版'}))
  const next=await until((await call('tasks/'+first.id+'/messages',{requestId:uuid(),mode:'follow',text:'第二版'})).id)
  const ref={taskId:first.id,fileId:first.files[0].id,requestId:uuid()}
  assert.equal((await call('versions',{taskId:next.id})).items.length,2)
  const restored=await call('versions/restore',ref)
  assert.equal(restored.items.length,3)
  assert.equal((await call('versions/restore',ref)).restoredTaskId,restored.restoredTaskId)
  const {taskId,fileId}=restored.items[0]
  assert.match((await call('library/preview',{taskId,id:fileId})).text,/第一版/)
  await assert.rejects(call('versions/restore',ref,second()),{status:404})
})

test('X1 释放已用上传前核对活跃引用，释放保留结果和追问',async t=>{
  const {call,until,finish,second}=await run(t,{engine:async({ask,task})=>({answer:task.parentId?'已追问':await ask({kind:'question',title:'核对',detail:'请答复'})})})
  const {id}=await call('uploads',{projectId:'personal',name:'文件.txt',base64:payload('内容')})
  const temp=await finish(inspect({uploadIds:[id]}),'waiting')
  await assert.rejects(call('library/release',{id}),{status:409})
  await call('tasks/'+temp.id+'/answers/'+temp.pending.id,{text:'确定'})
  await until(temp.id)
  assert.equal((await call('library',{})).files[0].canRelease,true)
  await assert.rejects(call('library/release',{id},second()),{status:404})
  assert.equal((await call('library/release',{id})).ok,true)
  assert.equal((await call('library',{})).used,0)
  assert.equal((await call('tasks/'+temp.id)).answer,'确定')
  await until((await call('tasks/'+temp.id+'/messages',{requestId:uuid(),mode:'follow',text:'继续'})).id)
})

test('L1 可设置超时，人工恢复一轮，重复同一个请求不会重跑',async t=>{
  const limits=[]
  const {call,finish,until}=await run(t,{engine:async({timeout})=>{
    limits.push(timeout)
    if(limits.length===1)throw Error('执行超时，未自动重发')
    return {answer:'恢复后'}
  }})
  await assert.rejects(call('tasks',inspect({timeoutMinutes:600})),{status:400})
  const first=await finish(inspect({timeoutMinutes:15}),'failed')
  const key={requestId:uuid(),timeoutMinutes:30},route='tasks/'+first.id+'/resume'
  const next=await call(route,key)
  assert.equal((await until(next.id)).retryOf,first.id)
  assert.equal((await call(route,key)).id,next.id)
  assert.deepEqual(limits,[900000,1800000])
  await assert.rejects(call('tasks/'+next.id+'/resume',{requestId:uuid()}),{status:409})
})

test('L2 资料确认不阻塞其他任务，同意后不能抢占执行中的模型',async t=>{
  const gate=Promise.withResolvers()
  const {call,finish,until,allow,root}=await run(t,{engine:async({task,signal})=>{
    if(task.projectId==='personal'){
      signal.addEventListener('abort',gate.resolve)
      await gate.promise
    }
    return {answer:'已完成'}
  }})
  const dir=join(root,'阅读材料')
  mkdirSync(dir)
  writeFileSync(join(dir,'资料.txt'),'待确认')
  allow(dir)
  const ask=await finish(inspect({projectId:'folder'}),'waiting')
  const running=await finish(inspect(),'running')
  const accepted=await call('tasks/'+ask.id+'/decisions/'+ask.pending.id,{decision:'accept'})
  assert.equal(accepted.state,'queued')
  assert.equal((await call('tasks/'+running.id)).state,'running')
  gate.resolve()
  await until(running.id);await until(ask.id)
})
test('L2 取消已放行但尚未恢复的任务，权限撤销会中止未放行项',async t=>{
  const {call,finish,until,allow,root,app}=await run(t)
  const dir=join(root,'资料示例')
  mkdirSync(dir)
  writeFileSync(join(dir,'示例.md'),'安全样例')
  allow(dir)
  const ask=await finish(inspect({projectId:'folder'}),'waiting')
  const wait=await finish(inspect({projectId:'folder'}),'waiting')
  app.jobs.paused=true
  await call('tasks/'+ask.id+'/decisions/'+ask.pending.id,{decision:'accept'})
  await call('tasks/'+ask.id+'/cancel',{})
  await call('permissions',{enabled:{folder:false}})
  await until(ask.id,'interrupted');await until(wait.id,'interrupted')
  assert.equal(app.jobs.preflight.size,0)
})


test('X2 使用回执仅汇总本人，缺少回执不推算，保留转换失败用量',async t=>{
  const {finish,call,second}=await run(t,{engine:async({task})=>({
    answer:'输出',usage:task.prompt==='回执'?{totalTokens:700,inputTokens:680,outputTokens:20}:null
  })})
  await finish(inspect())
  const paid=await finish(inspect({prompt:'回执'}))
  assert.equal(paid.usage.totalTokens,700)
  await finish(inspect({prompt:'回执',action:'calendar'}),'failed')
  const measure=await call('usage')
  assert.equal(measure.largest,700)
  assert.equal(measure.today.totalTokens,1400)
  assert.equal(measure.week.measured,2)
  assert.equal(measure.today.tasks,3)
  assert.equal((await call('usage',null,second())).today.tasks,0)
})
test('H2 校验失败不写入任务；K1 明确本机提取的结果不会送模型',async t=>{
  let calls=0
  const {call,finish}=await run(t,{engine:async()=>{calls++;return {answer:'不应执行'}}})
  await assert.rejects(call('recognize',{language:'zh-CN',base64:'AA=='}),{status:422})
  const {id}=await call('uploads',{name:'本地.txt',projectId:'personal',base64:payload('仅做文字提取')})
  const task=await finish(inspect({prompt:'仅本地识别',uploadIds:[id]}))
  assert.match(task.answer,/仅做文字提取/)
  assert.equal(task.canFollow,false)
  await assert.rejects(call('tasks/'+task.id+'/messages',{mode:'follow',text:'继续',requestId:uuid()}),{status:409})
  assert.equal(calls,0)
})
test('M1 M3 原邮件主题和回复对象从本人授权列表提取，不信任手机注入或模型伪造的地址',async t=>{
  let captured
  const {app,call,deviceId,until,finish,second}=await run(t,{mode:'live',
    accounts:{officeStatus:async()=>({google:true}),listMail:async()=>[
      {id:'msg1',from:'Teacher <matching@example.org>',subject:'课程草稿',date:'2026-12-22T00:12:00Z',preview:'请核对'}
    ],readSource:async()=>'原文'},
    engine:async({prompt})=>{captured=prompt;return {answer:'To: imaginary@example.org\n拟好回复'}}
  })
  app.access.configure(deviceId,{folder:'',project:'',desktop:false,mail:true,calendar:false})
  await call('office/google/mail')
  const before=await finish(inspect({preferences:'请用中文',action:'email',replyTo:{from:'bad@example.org'},source:{provider:'google',kind:'mail',id:'msg1'}}),'waiting')
  await call('tasks/'+before.id+'/decisions/'+before.pending.id,{decision:'accept'})
  const done=await until(before.id)
  assert.match(captured,/请用中文/)
  assert.equal(done.replyTo.preview,'请核对')
  assert.equal(done.replyTo.from,'Teacher <matching@example.org>')
  const output=app.store.get('task',done.id,deviceId).files[0]
  const bytes=readFileSync(output.path,'utf8')
  assert.match(bytes,/To: matching@example.org/)
  assert.doesNotMatch(bytes,/bad@example|imaginary@example/)
  assert.doesNotMatch(JSON.stringify(await call('audit')),/matching@example|请用中文/)
  await assert.rejects(call('tasks/'+before.id,null,second()),{status:404})
})
const plan=(fields={})=>({op:'add',requestId:uuid(),enabled:true,time:'now',limit:1,name:'合成工作流',steps:['整理','检查'],...fields})
test('M2 M4 立即工作流只触发一次，下一步沿用上一步结果，输出文件，幂等且跨设备隔离',async t=>{
  const invoked=[]
  const {app,call,until,second}=await run(t,{engine:async({prompt,task})=>{invoked.push(prompt);return {answer:'完成'+task.prompt}}})
  const req=plan({format:'txt'})
  const res=await call('automations',req)
  assert.equal(res.items[0].runs,1)
  assert.equal(res.items[0].active,true)
  const first=res.items[0].lastTaskId
  await until(first);app.routines.tick()
  const secondId=(await call('automations',req)).items[0].lastTaskId
  assert.notEqual(secondId,first)
  const completed=await until(secondId)
  assert.equal(completed.files.length,1)
  app.routines.tick()
  const end=(await call('automations',req)).items[0]
  assert.equal(end.active,false)
  assert.equal(end.enabled,false)
  assert.equal(invoked.length,2)
  assert.match(invoked[1],/完成整理/)
  const other=second()
  assert.deepEqual((await call('automations',null,other)).items,[])
  await assert.rejects(call('automations',{op:'remove',id:res.createdId},other),{status:404})
  await call('automations',{op:'remove',id:res.createdId})
  assert.equal((await call('automations',req)).items.length,0)
  assert.equal(invoked.length,2)
})
test('M2 定时流程明确同意、暂停、上限，错过不补发，撤销后计划清空',async t=>{
  let count=0
  const {app,call,until}=await run(t,{engine:async()=>{count++;return {answer:'完成'}}})
  for(const opts of [{enabled:false},{time:'25:00'},{limit:31},{limit:2},{steps:[]}])
    await assert.rejects(call('automations',plan(opts)),{status:400})
  const d=new Date(Date.now()+600000)
  const time=d.toTimeString().slice(0,5)
  const req=plan({time,steps:['一项'],limit:2})
  const {createdId:id}=await call('automations',req)
  await call('automations',{op:'pause',id})
  app.routines.tick(+d)
  assert.equal(count,0)
  const entry=(await call('automations',{op:'enable',id})).items[0]
  app.routines.tick(Date.parse(entry.nextAt))
  const due=(await call('automations')).items[0]
  await until(due.lastTaskId)
  app.routines.tick()
  app.routines.tick(Date.parse(due.nextAt)+120000)
  const late=(await call('automations')).items[0]
  assert.equal(late.enabled,false)
  assert.match(late.error,/错过/)
  assert.equal(count,1)
  await call('unpair',{})
  assert.equal(app.routines.all().length,0)
})
test('M2 M4 重启未核对的流程时停止，失败不执行后续，不代替用户重放',async t=>{
  let count=0
  const {app,call,until}=await run(t,{engine:async()=>{count++;throw new Error('失败测试')}})
  const first=await call('automations',plan())
  await until(first.items[0].lastTaskId,'failed')
  app.routines.tick()
  assert.equal((await call('automations')).items[0].enabled,false)
  const next=await call('automations',plan())
  app.routines.stop()
  app.routines.start()
  await until(next.items[0].lastTaskId,'failed')
  const state=(await call('automations')).items[0]
  assert.equal(state.active,false)
  assert.match(state.error,/离线/)
  app.routines.tick()
  assert.equal(count,2)
})

