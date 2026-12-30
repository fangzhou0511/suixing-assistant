import http from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {hostname} from 'node:os'
import {Store,need,reject,uuid,str} from './store.mjs'
import {browse,upload,download,preview as openPreview} from './files.mjs'
import {versions,restoreVersion} from './editions.mjs'
import {Routines} from './routines.mjs'
import {usage} from './usage.mjs'
import {Transfers} from './transfers.mjs'
import {Jobs} from './jobs.mjs'
import {healthCheck,BRIDGE_VERSION} from './codex.mjs'
import {Workspace} from './workspace.mjs'
import {history,library,removeUnused,uploadDownload,previewFile,releaseUsed} from './library.mjs'
function binary(res,{bytes,name}){
  res.writeHead(200,{'content-type':'application/octet-stream','content-length':bytes.length,'cache-control':'no-store',
    'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name),'x-content-type-options':'nosniff'})
  res.end(bytes)
}
const json=(res,status,data)=>{
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'})
  res.end(JSON.stringify(data))
}
async function body(req,max=64000){
  need(/^application\/json(?:;|$)/i.test(req.headers['content-type']||''),'仅支持 JSON',415)
  let size=0,buf=[]
  for await(const chunk of req){size+=chunk.length;need(size<=max,'请求太大',413);buf.push(chunk)}
  let val
  try{val=JSON.parse(Buffer.concat(buf).toString())}catch{reject(400,'JSON 格式错误')}
  need(val&&typeof val==='object'&&!Array.isArray(val))
  return val
}
export function makeServer(options){
  const {root,mode='live',port=43127}=options
  const store=new Store(root)
  const transfers=new Transfers(store)
  const workspace=options.workspace||new Workspace(store,options)
  const jobs=new Jobs(store,{...options,workspace,mode})
  const routines=new Routines(store,jobs)
  const access=workspace.access
  const health=healthCheck(mode,options.loginProbe)
  if(access)access.onChange=(owner,keys)=>jobs.changedAccess(owner,keys)
  async function handle(req,res){
    let peer=''
    if(options.gatewayKey){
      const key=Buffer.from(req.headers['x-suixing-link']||'')
      const expected=Buffer.from(options.gatewayKey)
      peer=req.headers['x-suixing-peer']
      need(key.length===expected.length&&timingSafeEqual(key,expected)&&typeof peer==='string'&&/^[a-zA-Z0-9_-]{4,96}$/.test(peer),'请通过本人私网设备连接',403)
    }
    const url=new URL(req.url,'http://localhost')
    need(!req.headers.origin&&!req.headers['sec-fetch-site'],'仅接受客户端请求',403)
    const method=req.method
    need(method==='GET'||method==='POST','不支持该操作',405)
    const path=url.pathname,post=method==='POST'
    const ok=(v,status=200)=>json(res,status,v)
    if(post&&path==='/v1/pair/claim'){
      const a=await body(req,1024)
      return ok(store.pair(a.code,a.deviceName,peer))
    }
    const {id:owner,name}=store.auth(req.headers.authorization,peer)
    const b=post?await body(req,path==='/v1/uploads'?12*1024*1024:path==='/v1/chunks'?720000:path==='/v1/recognize'?1400000:80000):{}
    if(post)store.auth(req.headers.authorization,peer)
    if(path==='/v1/automations')return ok(post?routines.edit(owner,b):routines.list(owner))
    if(post&&path==='/v1/unpair'){
      need(b.purge===undefined||typeof b.purge==='boolean')
      jobs.revoke(owner)
      return ok(b.purge?{ok:true,purged:await jobs.purge(owner)}:{ok:true})
    }
    if(path==='/v1/recognize'){
      const recognition=await import('./recognizer.mjs').catch(()=>null)
      if(!recognition&&!post)return ok({available:false,engine:'Windows 离线语音',languages:[]})
      need(recognition,'电脑听写组件未安装',503)
      store.auth(req.headers.authorization,peer)
      const result=await (post?recognition.recognize(b):recognition.recognizerInfo())
      store.auth(req.headers.authorization,peer)
      return ok(result)
    }
    if(!post&&path==='/v1/usage')return ok(usage(store,owner))
    if(!post&&path==='/v1/audit')return ok({events:store.activity(owner)})
    if(!post&&path==='/v1/health'){
      const result=await health()
      store.auth(req.headers.authorization,peer)
      return ok({...result,paused:jobs.paused,queueCount:jobs.queue.filter(q=>q.owner===owner).length})
    }
    if(path==='/v1/permissions')return ok(post?access.restrict(owner,b.enabled):access.view(owner))
    if(!post&&path==='/v1/status'){
      const office=await workspace.officeStatus?.(owner)||{google:false,microsoft:false}
      store.auth(req.headers.authorization,peer)
      const {desktop,mail,calendar}=access.view(owner).enabled
      return ok({version:BRIDGE_VERSION,mode,paused:jobs.paused,deviceName:name,hostName:hostname(),
        capabilities:{interactive:!!options.interactive,streaming:mode==='demo'||!!options.interactive,desktop,mail,calendar},office:mail||calendar?office:{google:false,microsoft:false}})
    }
    if(!post&&path==='/v1/projects')return ok({projects:workspace.projectsFor(owner)})
    if(!post&&path==='/v1/watch')return ok({tasks:store.db.prepare(
      'SELECT id,state,seq AS lastSeq FROM cards WHERE owner=? ORDER BY updated DESC,rowid DESC LIMIT 100'
    ).all(owner)})
    if(post&&path==='/v1/chunks')return ok(transfers.receive(owner,b,workspace.projectsFor(owner)))
    if(post&&path==='/v1/uploads'){
      const file=upload(store,owner,b,workspace.projectsFor(owner))
      store.audit(owner,'已接收手机附件')
      return ok(file,201)
    }
    if(post&&path==='/v1/browse'){
      const data=browse(access,owner,b)
      store.audit(owner,'浏览已授权的电脑目录')
      return ok(data)
    }
    if(post&&path==='/v1/versions')return ok(versions(store,owner,b))
    if(post&&path==='/v1/versions/restore')return ok(restoreVersion(store,owner,b))
    if(post&&path==='/v1/library')return ok(library(store,owner,b))
    if(post&&path==='/v1/library/preview'){
      const data=await previewFile(store,owner,b)
      store.auth(req.headers.authorization,peer)
      store.audit(owner,'手机预览文件',b.taskId||null)
      return ok(data)
    }
    if(post&&path==='/v1/library/release')return ok(releaseUsed(store,owner,b))
    if(post&&path==='/v1/library/remove'){
      const result=removeUnused(store,owner,b)
      store.audit(owner,'已清理未使用的上传 · '+result.removed+' 份')
      return ok(result)
    }
    if(post&&path==='/v1/history')return ok(history(store,owner,b))
    const original=path.match(/^\/v1\/uploads\/([A-Za-z0-9_-]{8,80})$/)
    if(!post&&original){
      const file=uploadDownload(store,owner,original[1])
      store.audit(owner,'手机读取上传副本')
      return binary(res,file)
    }
    const office=path.match(/^\/v1\/office\/(google|microsoft)\/(mail|calendar)$/)
    if(!post&&office){
      const items=await workspace.list(owner,office[1],office[2])
      store.auth(req.headers.authorization,peer)
      store.audit(owner,office[2]==='mail'?'已读取邮件列表':'已读取日程列表')
      return ok({items})
    }
    if(path==='/v1/reminders'){
      const brief=({id,title,at,done})=>({id,title,at,done})
      if(!post)return ok({reminders:store.list('reminder',owner,500).map(brief)})
      const title=str(b.title,120),at=str(b.at,50)
      need(/T.*(?:Z|[+-]\d\d:\d\d)$/.test(at)&&Number.isFinite(Date.parse(at)),'请选择含时区的时间')
      const {id}=store.once(owner,b.requestId,{action:'reminder',title,at},()=>{
        need(Date.parse(at)>Date.now(),'提醒时间已过')
        store.audit(owner,'已添加提醒')
        return store.save('reminder',{id:uuid(),owner,title,at,done:false}).id
      })
      return ok(brief(store.get('reminder',id,owner)))
    }
    const done=path.match(/^\/v1\/reminders\/([a-zA-Z0-9_-]+)\/done$/)
    if(post&&done){
      const r=store.get('reminder',done[1],owner)
      if(!r.done)store.audit(owner,'已完成提醒')
      store.save('reminder',{...r,done:true})
      return ok({ok:true})
    }
    if(path==='/v1/tasks'){
      if(post)return ok(jobs.create(owner,b),202)
      if(url.searchParams.get('summary')==='1')return ok({tasks:jobs.cards(owner)})
      return ok({tasks:store.list('task',owner).map(t=>jobs.view(t,false))})
    }
    const match=path.match(/^\/v1\/tasks\/([a-zA-Z0-9_-]+)(?:\/([a-z]+)(?:\/([a-zA-Z0-9_-]+)(\/preview)?)?)?$/)
    if(match){
      const [,id,op,key,preview]=match
      const after=url.searchParams.get('after')
      if(!op&&!post&&after!==null&&jobs.unchanged(owner,id,after))return ok({unchanged:true,id,lastSeq:Number(after)})
      const t=jobs.load(owner,id)
      if(op==='files'&&key){
        if(post&&preview){
          access.check(owner,'desktop')
          await openPreview(root,t,key)
          store.audit(owner,'已请求在电脑打开预览',id)
          return ok({ok:true})
        }
        if(!post&&!preview){
          const file=download(root,t,key)
          store.audit(owner,'手机读取成品',id)
          return binary(res,file)
        }
      }
      if(!op&&!post)return ok(jobs.view(t))
      if(op==='events'&&!post&&!key)return ok({events:store.events(t,Number(url.searchParams.get('after')||0)),lastSeq:t.lastSeq,state:t.state})
      if(post&&op==='cancel'&&!key)return ok(jobs.cancel(owner,id))
      if(post&&op==='resume'&&!key)return ok(jobs.resume(owner,id,b),202)
      if(post&&op==='move'&&!key)return ok(jobs.move(owner,id,b.position))
      if(post&&op==='messages'&&!key)return ok(await jobs.message(owner,id,b))
      if(post&&['answers','decisions'].includes(op)&&key&&!preview)return ok(jobs.respond(owner,id,key,b,op==='answers'?'question':'approval'))
    }
    reject(404,'未找到该功能')
  }
  const server=http.createServer({requestTimeout:45000,headersTimeout:10000,keepAliveTimeout:9000},(req,res)=>{
    handle(req,res).catch(e=>{
      if(res.headersSent)return res.destroy()
      const status=Number.isInteger(e.status)&&e.status>=400&&e.status<600?e.status:500
      json(res,status,{error:status===500?'中转处理失败，请在电脑核对配置':e.message,code:'E'+status})
    })
  })
  server.maxConnections=40
  return {jobs,store,workspace,access,server,routines,
    async listen(){
      await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)})
      jobs.recover()
      routines.start()
      return 'http://127.0.0.1:'+server.address().port
    },
    async close(){
      routines.stop()
      const closed=new Promise(ok=>server.close(ok))
      server.closeAllConnections()
      await jobs.stop();await closed;workspace.forget?.();store.close()
    }}
}
