import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {uuid,isId,need,now} from './store.mjs'
import {dir,artifact,download} from './files.mjs'

// Group by ancestry rather than by filename. Do not expose unrelated tasks
// with the same generic output name, or the paths underlying those files.
export function versions(store,owner,{taskId}){
  need(isId(taskId))
  let current=store.get('task',taskId,owner)
  const visited=new Set([taskId])
  while(current.parentId){
    need(!visited.has(current.parentId)&&visited.size<1000,'请查看较早的版本',409)
    visited.add(current.parentId)
    current=store.get('task',current.parentId,owner)
  }
  const rows=store.db.prepare(`WITH RECURSIVE
    owned AS MATERIALIZED (
      SELECT id,json_extract(data,'$.parentId') AS parent FROM records WHERE owner=? AND kind='task'
    ), chain(id) AS (
      SELECT ? UNION SELECT a.id FROM owned a JOIN chain b ON a.parent=b.id
    )
    SELECT r.id AS taskId,json_extract(f.value,'$.id') AS fileId,json_extract(f.value,'$.name') AS name,
      json_extract(f.value,'$.size') AS size,json_extract(r.data,'$.createdAt') AS createdAt,
      json_extract(r.data,'$.restoredFrom') AS restoredFrom
      FROM chain c JOIN records r ON c.id=r.id JOIN cards t ON t.id=r.id JOIN json_each(r.data,'$.files') f
      WHERE r.owner=? AND t.state='completed' ORDER BY r.rowid DESC,f.key DESC LIMIT 201`).all(owner,current.id,owner)
  const more=rows.length>200
  if(more)rows.pop()
  return {items:rows.map((row,index)=>({...row,version:rows.length-index})),more}
}
export function restoreVersion(store,owner,{taskId,fileId,requestId}){
  need(isId(taskId)&&isId(fileId))
  const {id}=store.once(owner,requestId,{op:'restore',taskId,fileId},()=>{
    const original=store.get('task',taskId,owner)
    const {bytes,name}=download(store.root,original,fileId)
    const id=uuid(),root=join(store.root,'jobs',id)
    const path=join(dir(join(root,'out')),uuid()+'.copy')
    writeFileSync(path,bytes,{flag:'wx',mode:0o600})
    const {projectId,action,format,answer,source,accessEpoch,selected,replyTo}=original
    const revision={owner,id,requestId,projectId,action,format,answer,source,accessEpoch,selected,replyTo,
      restoredFrom:fileId,parentId:original.id,prompt:'恢复此前保存的版本 · '+name,
      uploadIds:[],files:[artifact(root,path,name)],lastSeq:0,pending:null,createdAt:now(),error:''}
    store.record(revision,'completed','已从原版本恢复独立副本，未调用模型')
    return id
  })
  return {...versions(store,owner,{taskId}),restoredTaskId:id}
}
