import {hash,need} from './store.mjs'
import {cap,upload,regular} from './files.mjs'
import {readFileSync} from 'node:fs'

// Only the paired phone can resume its own transfer. Expiry is based on the last
// accepted block. Reading the offset never extends the retention period.
const lifetime=12*60*60*1000
export class Transfers {
  constructor(store){
    this.store=store
    this.db=store.db
    this.db.exec('CREATE TABLE IF NOT EXISTS transfers(owner TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,'+
      'key TEXT NOT NULL,bytes BLOB NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(owner,key))')
    this.trim()
  }
  trim(){this.db.prepare('DELETE FROM transfers WHERE expires<=?').run(Date.now())}
  receive(owner,b,projects){
    const {projectId,name,size,sha256,base64,offset=0}=b
    need(projects.some(p=>p.id===projectId),'项目未授权',403)
    need(typeof name==='string'&&name.trim()===name&&name.length>0&&name.length<=155,'文件名无效')
    need(Number.isSafeInteger(size)&&size>0&&size<=cap,'每份最多 8 MiB',413)
    need(typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256),'请先读取整个文件')
    need(Number.isSafeInteger(offset)&&offset>=0&&offset<=size,'上传位置无效')
    this.trim()
    const key=hash(JSON.stringify([projectId,name,size,sha256]))
    const remove=()=>this.db.prepare('DELETE FROM transfers WHERE owner=? AND key=?').run(owner,key)
    const prior=this.db.prepare("SELECT data FROM records WHERE owner=? AND kind='upload' AND json_extract(data,'$.digest')=?"+
      " AND json_extract(data,'$.projectId')=? AND json_extract(data,'$.name')=?").get(owner,sha256,projectId,name)
    if(prior){
      const f=JSON.parse(prior.data)
      regular(this.store.root,f.path)
      need(f.size===size&&hash(readFileSync(f.path))===sha256,'上传副本有变化，请在电脑检查',409)
      remove()
      return {offset:size,done:true,id:f.id,name,size}
    }
    const row=this.db.prepare('SELECT length(bytes) AS n FROM transfers WHERE owner=? AND key=?').get(owner,key)
    const next=row?.n??0
    if(!base64||offset!==next)return {offset:next,done:false}
    need(typeof base64==='string'&&base64.length<=699052,'每段最多 512 KiB')
    const block=Buffer.from(base64,'base64')
    need(block.length>0&&block.length<=524288&&next+block.length<=size&&block.toString('base64')===base64,'无效分段')
    const end=next+block.length
    if(end===size){
      const data=row?Buffer.concat([this.db.prepare('SELECT bytes FROM transfers WHERE owner=? AND key=?').get(owner,key).bytes,block]):block
      if(hash(data)!==sha256){remove();need(false,'文件核对失败，请从头上传',409)}
      const file=upload(this.store,owner,{projectId,name,base64:data.toString('base64')},projects)
      remove()
      this.store.audit(owner,'分段上传已完成')
      return {offset:size,done:true,...file}
    }
    if(!row){
      const count=this.db.prepare('SELECT count(*) AS n FROM transfers WHERE owner=?').get(owner).n
      need(count<8,'未传完的附件过多，请先继续上传已有文件或等待过期',429)
      this.db.prepare('INSERT INTO transfers VALUES (?,?,?,?)').run(owner,key,block,Date.now()+lifetime)
    }else this.db.prepare('UPDATE transfers SET bytes=CAST(bytes||? AS BLOB),expires=? WHERE owner=? AND key=?').run(block,Date.now()+lifetime,owner,key)
    return {offset:end,done:false}
  }
}
