import {extname,join,resolve} from 'node:path'
import {readFileSync,unlinkSync} from 'node:fs'
import {need,isId,hash,reject} from './store.mjs'
import {regular,uploadLimits,download} from './files.mjs'
import {extractBytes} from './office/index.mjs'

const pageSize=40
function page({query='',offset=0}){
  need(typeof query==='string'&&query.length<=200&&!query.includes('\0'),'请输入不超过 200 字的搜索词')
  need(Number.isSafeInteger(offset)&&offset>=0&&offset<=100000000,'页码无效')
  return {query:query.trim(),offset}
}
function results(total,offset){return {total,nextOffset:offset+pageSize<total?offset+pageSize:null}}

// Use SQL to match full text, but only send the existing short cards to the phone.
export function history(store,owner,b){
  const {query,offset}=page(b)
  const from=" FROM cards c JOIN records r ON r.id=c.id WHERE c.owner=? AND r.owner=c.owner AND r.kind='task' "+
    "AND (?='' OR instr(lower(json_extract(r.data,'$.prompt')),lower(?))>0 OR "+
    "instr(lower(json_extract(r.data,'$.answer')),lower(?))>0)"
  const args=[owner,query,query,query]
  const {total}=store.db.prepare('SELECT count(*) AS total'+from).get(...args)
  const rows=store.db.prepare('SELECT c.brief'+from+' ORDER BY c.updated DESC,c.rowid DESC LIMIT ? OFFSET ?').all(...args,pageSize,offset)
  return {tasks:rows.map(r=>JSON.parse(r.brief)),...results(total,offset)}
}

function referenced(store,owner){
  const rows=store.db.prepare("SELECT f.value AS id,count(*) AS refCount,"+
    "sum(CASE WHEN c.state IN ('completed','interrupted','failed','blocked') THEN 0 ELSE 1 END) AS locked "+
    "FROM records r JOIN cards c ON c.id=r.id JOIN json_each(r.data,'$.uploadIds') f "+
    "WHERE r.kind='task' AND r.owner=? GROUP BY f.value").all(owner)
  return new Map(rows.map(r=>[r.id,r]))
}
export function library(store,owner,b){
  const {query,offset}=page(b)
  const kind=b.kind??'all'
  need(['all','upload','output'].includes(kind),'未知文件类别')
  const {count,used}=store.db.prepare("SELECT count(*) AS count,ifnull(sum(json_extract(data,'$.size')),0) AS used "+
    "FROM records WHERE owner=? AND kind='upload'").get(owner)
  const select=" WITH items AS ("+
    "SELECT id,NULL AS taskId,'upload' AS kind,json_extract(data,'$.name') AS name,json_extract(data,'$.size') AS size,"+
    "json_extract(data,'$.projectId') AS projectId,json_extract(data,'$.createdAt') AS createdAt "+
    "FROM records WHERE kind='upload' AND owner=? UNION ALL "+
    "SELECT json_extract(f.value,'$.id'),r.id,'output',json_extract(f.value,'$.name'),json_extract(f.value,'$.size'),"+
    "json_extract(r.data,'$.projectId'),json_extract(r.data,'$.updatedAt') "+
    "FROM records r JOIN cards c ON r.id=c.id JOIN json_each(r.data,'$.files') f "+
    "WHERE r.kind='task' AND r.owner=? AND c.owner=r.owner AND c.state='completed') "
  const filter=" FROM items WHERE (?='all' OR kind=?) AND instr(lower(name),lower(?))>0"
  const args=[owner,owner,kind,kind,query]
  const {total}=store.db.prepare(select+'SELECT count(*) AS total'+filter).get(...args)
  const files=store.db.prepare(select+'SELECT *'+filter+' ORDER BY createdAt DESC,id DESC LIMIT ? OFFSET ?').all(...args,pageSize,offset)
  const refs=files.some(f=>f.kind==='upload')?referenced(store,owner):null
  for(const f of files){
    const usage=f.kind==='upload'?refs.get(f.id):null
    f.canDelete=f.kind==='upload'&&!usage
    if(usage){f.refCount=usage.refCount;f.canRelease=!usage.locked}
  }
  return {files,...results(total,offset),count,used,...uploadLimits}
}
function verifiedUpload(store,owner,id){
  need(isId(id),'附件编号无效')
  const f=store.get('upload',id,owner)
  const root=join(store.root,'uploads')
  const path=join(root,id+extname(f.name).toLowerCase())
  need(f.id===id&&f.owner===owner&&resolve(f.path)===resolve(path),'附件记录异常',409)
  const st=regular(root,path)
  const bytes=readFileSync(path)
  need(st.size===f.size&&hash(bytes)===f.digest,'附件已变化，请重新上传',409)
  return {name:f.name,bytes,path}
}
export function uploadDownload(store,owner,id){
  const {bytes,name}=verifiedUpload(store,owner,id)
  return {bytes,name}
}
export async function previewFile(store,owner,{id,taskId}){
  need(isId(id)&&(taskId==null||isId(taskId)),'文件编号无效')
  const {name,bytes}=taskId?download(store.root,store.get('task',taskId,owner),id):uploadDownload(store,owner,id)
  need(!/\.(?:pdf|jpe?g|png)$/i.test(name),'请使用手机原生预览',422)
  let text
  try{text=await extractBytes(bytes,name)}catch{reject(422,'无法提取预览文字，请保存后查看')}
  return {kind:'text',text:text.slice(0,32000).replace(/[\ud800-\udbff]$/,''),truncated:text.length>32000||text.includes('已截断]')}
}
export function removeUnused(store,owner,{ids}){
  need(Array.isArray(ids)&&ids.length>0&&ids.length<=50&&ids.every(isId)&&new Set(ids).size===ids.length,'请勾选 1 至 50 个不同附件')
  const refs=referenced(store,owner)
  // Check the complete selection before touching any file. No task, output or user path is accepted.
  const paths=ids.map(id=>{
    need(!refs.has(id),'附件已被任务引用，请刷新后再选',409)
    return verifiedUpload(store,owner,id).path
  })
  const drop=store.db.prepare("DELETE FROM records WHERE kind='upload' AND owner=? AND id=?")
  // All operations are synchronous; no other bridge request can reference an item mid-cleanup.
  for(const [i,path] of paths.entries()){
    regular(join(store.root,'uploads'),path)
    unlinkSync(path)
    drop.run(owner,ids[i])
  }
  return {ok:true,removed:paths.length}
}

export function releaseUsed(store,owner,{id}){
  // Historical upload IDs are retained for accountability, not for future reads.
  const {path}=verifiedUpload(store,owner,id)
  const usage=referenced(store,owner).get(id)
  need(usage&&!usage.locked,'引用状态已变化，请先处理未结束的任务并刷新',409)
  unlinkSync(path)
  store.db.prepare("DELETE FROM records WHERE owner=? AND kind='upload' AND id=?").run(owner,id)
  store.audit(owner,'已释放已结束任务的上传副本')
  return {ok:true,refCount:usage.refCount}
}
