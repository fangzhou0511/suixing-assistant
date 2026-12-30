import {join,relative,basename,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {realpathSync,existsSync,writeFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {makeServer} from '../bridge/server.mjs'
import {runSession} from '../bridge/interactive.mjs'
import {checkLogin} from '../bridge/codex.mjs'
import {need} from '../bridge/store.mjs'
import {pathToFileURL} from 'node:url'

// Only a single synthetic challenge from the release APK may reach the actual model.
export function liveCheck(nonce,execute=runSession){
  need(/^[a-f0-9]{10}$/.test(nonce),'实测标记不合规')
  let attempts=0
  return async ctx=>{
    const t=ctx.task
    need(!attempts&&t.prompt==='ReplyOnlyWith_'+nonce&&t.action==='inspect'&&['assistant-lab','personal'].includes(t.projectId)
      &&!t.parentId&&!t.source&&!t.uploadIds.length&&!ctx.image,'仅允许本轮应用内单次合成文字验证',403)
    attempts++
    const run=await execute({...ctx,
      prompt:ctx.prompt+'\n本次是安卓连通性检查。请仅输出用户需求中下划线之后的原始校验字符串，不加引号、标点或说明，不要执行任何操作。'})
    need(run.answer?.trim()===nonce,'未匹配手机输入的随机串，不重试',422)
    return run
  }
}
async function start(){
  const [flag,path,nonce]=process.argv.slice(2)
  need(flag==='--live'&&!!path,'未显式选择实测')
  const base=realpathSync(resolve(path))
  need(relative(dirname(base),realpathSync(tmpdir()))===''&&/^assistant-mumu-[\w-]{6,18}$/.test(basename(base)),'需要独立的模拟器临时目录')
  const root=join(base,'SuiXingAssistant','live')
  need(!existsSync(root),'必须首次运行，不可以重试复用目录')
  const {version,login}=checkLogin()
  const engine=liveCheck(nonce,async ctx=>{
    const began=Date.now()
    const result=await runSession(ctx)
    const safeUsage=Object.fromEntries(Object.entries(result.usage||{}).filter(([k,v])=>/^(inputTokens|cachedInputTokens|outputTokens|totalTokens|reasoningOutputTokens)$/.test(k)&&Number.isSafeInteger(v)))
    const record={version,login,completedAt:new Date().toISOString(),elapsedMs:Date.now()-began,matchingReply:result.answer?.trim()===nonce,threadCreated:!!result.thread,usage:safeUsage}
    writeFileSync(join('evidence','mumu','live-v2','codex.json'),JSON.stringify(record,null,2),{flag:'wx'})
    return result
  })
  const app=makeServer({root,mode:'live',interactive:true,engine})
  await app.listen()
  const rl=createInterface({input:process.stdin})
  let invited=false,closing=false
  const timeout=setTimeout(close,240000)
  async function close(){
    if(closing)return
    closing=true;clearTimeout(timeout);rl.close()
    await app.close()
  }
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,close)
  rl.on('line',s=>{
    if(s==='p'&&!invited){invited=true;console.log('配对码 '+app.store.invite())}
    if(s==='q')close()
  })
  rl.on('close',close)
  console.log('p 生成配对码')
}
if(import.meta.url===pathToFileURL(process.argv[1]).href)start().catch(e=>{console.error(e.status?e.message:'实测启动失败');process.exit(1)})
