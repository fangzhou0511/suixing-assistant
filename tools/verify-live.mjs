import {open,input} from '../tests/support.mjs'
import {randomBytes} from 'node:crypto'
import {writeFileSync,mkdirSync} from 'node:fs'
import {checkLogin} from '../bridge/codex.mjs'
if(!process.argv.includes('--live'))throw Error('需要 --live 确认真实订阅调用')
const login=checkLogin()
const {app,call,until,session}=await open(null,{mode:'live'})
try{
  const nonce=randomBytes(5).toString('hex')
  const job=input({prompt:'严格只输出校验文字 '+nonce+' 后面加一个半角空格，然后写表格第一列第一个任务和最后一个任务，用中文顿号连接。不要使用工具。'})
  const a=await call('tasks',job)
  const b=await call('tasks',job)
  const result=await until(a.id,undefined,110000)
  if(result.state!=='completed')throw Error(result.error)
  const metrics={...login,at:new Date().toISOString(),state:result.state,sameTask:a.id===b.id,count:app.store.list('task',session.deviceId).length,usage:app.jobs.load(session.deviceId,a.id).usage,
    exact:result.answer.trim()===nonce+' 云端办公、软件操作和断线',lastSeq:result.lastSeq}
  console.log(JSON.stringify(metrics))
  if(metrics.sameTask&&metrics.count===1&&metrics.exact){
    mkdirSync('evidence',{recursive:true})
    writeFileSync('evidence/p1.json',JSON.stringify(metrics,null,2))
  }else process.exitCode=1
}finally{await app.close()}
