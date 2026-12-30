import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash,randomInt,randomBytes,timingSafeEqual} from 'node:crypto'
import {join} from 'node:path'
import {mkdirSync,existsSync,readdirSync} from 'node:fs'
import {rm} from 'node:fs/promises'

export const uuid=randomUUID,now=()=>new Date().toISOString()
export const hash=v=>createHash('sha256').update(v).digest('hex')
export function reject(status,message){throw Object.assign(new Error(message),{status})}
export function need(flag,msg='参数错误',status=400){if(!flag)reject(status,msg)}
export function str(v,max=200){
  need(typeof v==='string'&&v.trim().length>0&&v.length<=max&&!v.includes('\0'),'内容为空、超长或格式错误')
  return v.trim()
}
export const isId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(s)
export const terminal=new Set(['failed','completed','interrupted','blocked','needs_review'])
export class Store {
  constructor(root){
    mkdirSync(root,{recursive:true})
    this.root=root
    const db=this.db=new DatabaseSync(join(root,'assistant.sqlite'))
    db.exec("PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON;"+
    "CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,name TEXT,token TEXT UNIQUE,created TEXT);"+
    "CREATE TABLE IF NOT EXISTS activity(seq INTEGER PRIMARY KEY,owner TEXT REFERENCES devices(id) ON DELETE CASCADE,at TEXT,text TEXT,taskId TEXT);"+
    "CREATE INDEX IF NOT EXISTS activity_device ON activity(owner,seq DESC);"+
    "CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT PRIMARY KEY,owner TEXT,data TEXT,updated TEXT);"+
    "CREATE INDEX IF NOT EXISTS listing ON records(kind,owner,updated);"+
    "CREATE TABLE IF NOT EXISTS requests(owner TEXT,key TEXT,digest TEXT,object TEXT,PRIMARY KEY(owner,key));"+
    "CREATE TABLE IF NOT EXISTS events(id TEXT,seq INTEGER,data TEXT,PRIMARY KEY(id,seq));"+
    "CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,owner TEXT,updated TEXT,state TEXT,seq INTEGER,brief TEXT);"+
    "CREATE INDEX IF NOT EXISTS recent_cards ON cards(owner,updated);")
    if(!db.prepare('PRAGMA table_info(devices)').all().some(c=>c.name==='peer')){
      db.exec("ALTER TABLE devices ADD COLUMN peer TEXT NOT NULL DEFAULT ''")
    }
    this.cardUpsert=db.prepare('INSERT INTO cards VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,state=excluded.state,seq=excluded.seq,brief=excluded.brief')
    // Backfill v1 records in small batches, without rewriting task answers.
    this.txn(()=>{
      const missing=db.prepare("SELECT r.data FROM records r LEFT JOIN cards c ON r.id=c.id WHERE r.kind='task' AND c.id IS NULL ORDER BY r.rowid LIMIT 16")
      for(;;){
        const rows=missing.all()
        if(!rows.length)break
        for(const row of rows)this.indexTask(JSON.parse(row.data))
      }
    })
  }
  txn(fn){
    this.db.exec('BEGIN IMMEDIATE')
    try{const result=fn();this.db.exec('COMMIT');return result}
    catch(e){this.db.exec('ROLLBACK');throw e}
  }
  save(kind,v){
    this.db.prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated=excluded.updated').run(kind,v.id,v.owner,JSON.stringify(v),now())
    if(kind==='task')this.indexTask(v)
    return v
  }
  indexTask(t){
    const {id,requestId,projectId,action,state,createdAt,updatedAt,lastSeq,format}=t
    const prompt=Array.from(t.prompt).slice(0,100).join('')
    const brief={summary:true,id,taskId:id,requestId,projectId,action,state,createdAt,updatedAt,lastSeq,format,prompt}
    this.cardUpsert.run(id,t.owner,updatedAt,state,lastSeq,JSON.stringify(brief))
  }
  cards(owner){
    return this.db.prepare('SELECT brief FROM cards WHERE owner=? ORDER BY updated DESC,rowid DESC LIMIT 100').all(owner).map(r=>JSON.parse(r.brief))
  }
  unchanged(owner,id,after){
    need(/^[0-9]{1,12}$/.test(after),'进度序号无效')
    return this.db.prepare('SELECT seq FROM cards WHERE owner=? AND id=?').get(owner,id)?.seq===Number(after)
  }
  get(kind,id,owner){
    const v=this.db.prepare('SELECT data FROM records WHERE kind=? AND id=? AND owner=?').get(kind,id,owner)
    need(v,'未找到或未授权',404);return JSON.parse(v.data)
  }
  list(kind,owner,limit=100){
    const stmt=owner===undefined?this.db.prepare('SELECT data FROM records WHERE kind=? ORDER BY updated DESC,rowid DESC LIMIT ?').all(kind,limit):
      this.db.prepare('SELECT data FROM records WHERE kind=? AND owner=? ORDER BY updated DESC,rowid DESC LIMIT ?').all(kind,owner,limit)
    return stmt.map(r=>JSON.parse(r.data))
  }
  seen(owner,key,parameters){
    need(isId(key),'缺少有效的请求编号')
    const old=this.db.prepare('SELECT digest FROM requests WHERE owner=? AND key=?').get(owner,key)
    need(!old||old.digest===hash(JSON.stringify(parameters)),'请求编号已用于其他内容',409)
    return !!old
  }
  once(owner,key,parameters,fn){
    need(isId(key),'缺少有效的请求编号')
    return this.txn(()=>{
      const digest=hash(JSON.stringify(parameters))
      const old=this.db.prepare('SELECT * FROM requests WHERE owner=? AND key=?').get(owner,key)
      if(old){need(old.digest===digest,'请求编号已用于其他内容',409);return {id:old.object,fresh:false}}
      const id=fn()
      this.db.prepare('INSERT INTO requests VALUES(?,?,?,?)').run(owner,key,digest,id)
      return {id,fresh:true}
    })
  }
  record(t,state,text,kind='state'){
    const prior=t.state
    Object.assign(t,{state,progress:text,updatedAt:now(),lastSeq:t.lastSeq+1})
    if(state==='running'&&!t.startedAt)t.startedAt=t.updatedAt
    if(terminal.has(state)){t.pending=null;t.finishedAt=t.updatedAt}
    const event={seq:t.lastSeq,kind,state,text,at:t.updatedAt}
    t.stages=[...(t.stages||[]).slice(-11),{state,text,at:t.updatedAt}]
    this.db.prepare('INSERT INTO events VALUES(?,?,?)').run(t.id,t.lastSeq,JSON.stringify(event))
    this.save('task',t)
    const label=({inspect:'问答',document:'文档',email:'邮件草稿',calendar:'日程文件',develop:'代码副本'})[t.action]||'任务'
    const transition={queued:prior==='queued'?'已调整排队顺序':'电脑已收到',running:prior==='queued'?'开始处理':'',waiting:'等待本人确认',
      interrupted:'已停止',completed:'已完成',failed:'未完成',blocked:'已暂停',needs_review:'服务中断，待核实'}[state]
    if(transition)this.audit(t.owner,label+' · '+transition,t.id)
  }
  // Only use predefined labels. Never copy prompts, answers, filenames, addresses or errors here.
  audit(owner,text,taskId=null){
    // In-flight work can finish after the device was revoked.
    this.db.prepare('INSERT INTO activity(owner,at,text,taskId) SELECT id,?,?,? FROM devices WHERE id=?').run(now(),text,taskId,owner)
    this.db.prepare('DELETE FROM activity WHERE owner=? AND seq<(SELECT seq FROM activity WHERE owner=? ORDER BY seq DESC LIMIT 1 OFFSET 99)').run(owner,owner)
  }
  activity(owner){return this.db.prepare('SELECT at,text,taskId FROM activity WHERE owner=? ORDER BY seq DESC LIMIT 100').all(owner)}
  events(t,after){
    need(Number.isSafeInteger(after)&&after>=0)
    return this.db.prepare('SELECT data FROM events WHERE id=? AND seq>? ORDER BY seq LIMIT 200').all(t.id,after).map(r=>JSON.parse(r.data))
  }
  invite(){
    const code=String(randomInt(100000000)).padStart(8,'0')
    this.invitation={code,attempts:5,end:Date.now()+90000}
    return code
  }
  pair(code,deviceName,peer=''){
    const i=this.invitation
    need(i&&i.attempts>0&&Date.now()<i.end,'配对码已过期，请在电脑上重新生成',401)
    i.attempts--
    need(typeof code==='string'&&/^\d{8}$/.test(code)&&timingSafeEqual(Buffer.from(code),Buffer.from(i.code)),'配对码不正确',401)
    const name=str(deviceName||'安卓手机',72).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'')||'安卓手机'
    const token=randomBytes(32).toString('base64url'),deviceId=uuid()
    this.invitation=null
    this.db.prepare('INSERT INTO devices(id,name,token,created,peer) VALUES(?,?,?,?,?)').run(deviceId,name,hash(token),now(),peer)
    this.audit(deviceId,'手机已配对')
    return {token,deviceId}
  }
  auth(value,peer=''){
    need(/^Bearer [A-Za-z0-9_-]{43}$/.test(value||''),'请重新配对',401)
    const device=this.db.prepare('SELECT id,name FROM devices WHERE token=? AND peer=?').get(hash(value.slice(7)),peer)
    need(device,'授权失效，请重新配对',401)
    return device
  }
  revoke(id){this.db.prepare('DELETE FROM devices WHERE id=?').run(id)}
  // Records of phones that were unpaired without clearing their data.
  unpaired(){
    const rows=this.db.prepare('SELECT owner,count(*) AS n FROM records WHERE owner NOT IN (SELECT id FROM devices) GROUP BY owner').all()
    return {owners:rows.map(r=>r.owner),items:rows.reduce((n,r)=>n+r.n,0)}
  }
  async purge(owner){
    need(!this.db.prepare('SELECT id FROM devices WHERE id=?').get(owner),'请先解除这台手机的配对',409)
    const rows=this.db.prepare("SELECT kind,id FROM records WHERE owner=? AND kind IN ('task','upload')").all(owner).filter(r=>isId(r.id))
    const folder=join(this.root,'uploads'),uploads=existsSync(folder)?readdirSync(folder):[]
    const paths=rows.flatMap(({kind,id})=>kind==='task'?[join(this.root,'jobs',id)]:
      uploads.filter(n=>n.startsWith(id+'.')).map(n=>join(folder,n)))
    // A stopping Codex process may briefly hold its folder. Rows go last, so a failed cleanup can be repeated.
    for(const path of paths)await rm(path,{recursive:true,force:true,maxRetries:6,retryDelay:300})
    this.db.exec('PRAGMA secure_delete=ON')
    this.txn(()=>{
      this.db.prepare('DELETE FROM events WHERE id IN (SELECT id FROM records WHERE owner=?)').run(owner)
      this.db.prepare('DELETE FROM requests WHERE owner=?').run(owner)
      this.db.prepare('DELETE FROM records WHERE owner=?').run(owner)
    })
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }
  devices(){return this.db.prepare('SELECT id,name,created FROM devices').all()}
  close(){this.db.close()}
}
