import {mkdtempSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {runSession} from '../bridge/interactive.mjs'
if(!process.argv.includes('--live'))throw Error('请用 --live 确认将进行一次两轮订阅测试')
const root=mkdtempSync(join(tmpdir(),'sx-rpc-'))
const signal=new AbortController().signal
const nonce=randomBytes(5).toString('hex')
const opts={signal,onStep:s=>console.log(s),onSteer:()=>{},ask:async()=>{throw Error('不接受工具请求')},timeout:60000}
try{
  const first=await runSession({...opts,cwd:root,prompt:'请只回复这个校验号，不使用任何工具：'+nonce})
  if(first.answer.trim()!==nonce)throw Error('对话首轮校验不一致')
  const second=await runSession({...opts,cwd:root,previous:{thread:first.thread},prompt:'请只回复你刚才返回的校验号，不使用任何工具。'})
  const report={firstMatched:true,secondMatched:second.answer.trim()===nonce,sameThread:first.thread===second.thread,at:new Date().toISOString()}
  console.log(report)
  if(report.secondMatched&&report.sameThread){mkdirSync('evidence',{recursive:true});writeFileSync('evidence/p3.json',JSON.stringify(report,null,2))}
  else process.exitCode=1
}catch(e){console.error(e.message);process.exitCode=1}
