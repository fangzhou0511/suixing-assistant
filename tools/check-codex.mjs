import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {checkLogin,runExec} from '../bridge/codex.mjs'

const info=checkLogin()
console.log('身份检查',info.version,info.login)
if(!process.argv.includes('--live')){
  console.log('未发出模型请求。指定 --live 可以使用当前订阅做一次限时真实检查。')
  process.exit(0)
}
const root=resolve('.local/probes')
mkdirSync(root,{recursive:true})
const cwd=mkdtempSync(join(root,'中文试验-')),file=join(cwd,'验收样本.md')
const src=readFileSync('安卓手机个人助手方案调研.md','utf8').split('## 第一次试用的验收清单').pop()
const sample=src.split(/\r?\n/).filter(s=>s.startsWith('|')).join('\n')
if(!sample.includes('云端办公')||sample.split('\n').length!==7)throw new Error('试验表格有变化，请核对。')
writeFileSync(file,sample)
const nonce=randomBytes(6).toString('hex')
const prompt='这是订阅链路验证。不要使用工具，按表格顺序提取五行的第一列。只返回一行，用中文顿号分隔，最前面加校验号 '+nonce+' 和一个空格。\n'+readFileSync(file,'utf8')
const t=Date.now()
try{
  const r=await runExec({cwd,prompt,timeout:90000,onStep:s=>console.log(s)})
  const exact=r.answer.trim()===nonce+' 云端办公、电脑派活、跨来源处理、邮件回复、软件操作和断线'
  const ok=exact&&readFileSync(file,'utf8')===sample&&readdirSync(cwd).length===1
  const result={...info,checkedAt:new Date().toISOString(),elapsedMs:Date.now()-t,events:r.events,usage:r.usage,nonceMatched:r.answer.includes(nonce),exact,unchanged:readFileSync(file,'utf8')===sample,ok}
  console.log(JSON.stringify(result))
  if(!ok)process.exitCode=2
  else {mkdirSync('evidence',{recursive:true});writeFileSync('evidence/p0.json',JSON.stringify(result,null,2))}
}catch(e){console.error(e.message);process.exitCode=1}
