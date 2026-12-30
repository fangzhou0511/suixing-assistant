import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeServer} from '../bridge/server.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
export const input=(fields={})=>({projectId:'assistant-lab',requestId:randomUUID(),action:'inspect',prompt:'请提取验收清单的五行标题',...fields})
export async function open(t,opts={}){
  const root=mkdtempSync(join(tmpdir(),'suixing-job-'))
  const app=makeServer({mode:'demo',root,port:0,...opts})
  const base=await app.listen()
  t?.after(()=>app.close())
  const session={}
  const call=async(path,data,token=session.token)=>{
    const res=await fetch(base+'/v1/'+path,{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
      headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})}})
    const result=await res.json()
    if(!res.ok)throw Object.assign(new Error(result.error),{status:res.status})
    return result
  }
  const code=app.store.invite()
  Object.assign(session,await call('pair/claim',{code,deviceName:'自动测试'}))
  const until=async(id,states=['completed','failed','blocked','interrupted'],limit=5000)=>{
    for(let end=Date.now()+limit;Date.now()<end;){
      const v=await call('tasks/'+id)
      if(states.includes(v.state))return v
      await wait(limit>9000?300:15)
    }
    throw Error('等待任务超时')
  }
  return {root,app,call,session,code,until,base}
}
