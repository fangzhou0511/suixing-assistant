import {input,open} from '../tests/support.mjs'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const n=30,chars=5000
const {app,call,until,base,session}=await open(null,{engine:async()=>({answer:'测'.repeat(chars)})})
try{
  let last
  for(let i=0;i<n;i++){
    last=await until((await call('tasks',input({prompt:'把资料整理成中文摘要 '+(i+1)}))).id)
    assert.equal(last.state,'completed')
  }
  const bytes=async path=>{
    const res=await fetch(base+'/v1/tasks'+path,{headers:{authorization:'Bearer '+session.token}})
    assert.equal(res.status,200)
    return (await res.arrayBuffer()).byteLength
  }
  const full=await bytes(''),summary=await bytes('?summary=1')
  const detail=await bytes('/'+last.id),unchanged=await bytes('/'+last.id+'?after='+last.lastSeq)
  const result={mode:'demo',measuredAt:new Date().toISOString(),taskCount:n,hanCharactersPerAnswer:chars,unit:'HTTP response body bytes, uncompressed',
    full,summary,detail,unchanged,listReductionPercent:+((1-summary/full)*100).toFixed(1),repeatReductionPercent:+((1-unchanged/detail)*100).toFixed(1)}
  assert.ok(summary<full*.1&&unchanged<detail*.05)
  writeFileSync(new URL('../evidence/sync.json',import.meta.url),JSON.stringify(result,null,2)+'\n')
  console.log(result)
}finally{await app.close()}
