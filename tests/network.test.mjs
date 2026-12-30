import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {makeServer} from '../bridge/server.mjs'
import {panel,matrix} from '../bridge/dashboard.mjs'

test('同一账号两台设备不可互用密钥，只有指定中转能接入',async t=>{
 const key=randomBytes(32).toString('base64url')
 const app=makeServer({port:0,mode:'demo',root:mkdtempSync(join(tmpdir(),'sx-remote-')),gatewayKey:key})
 const root=await app.listen()
 t.after(()=>app.close())
 const headers={'x-suixing-peer':'node-1','x-suixing-link':key,'content-type':'application/json'}
 const post=async(h,route,body)=>fetch(root+'/v1/'+route,{headers:h,method:'POST',body:JSON.stringify(body)})
 const code=app.store.invite()
 assert.equal((await post({},'pair/claim',{code})).status,403)
 assert.equal((await post({...headers,'x-suixing-link':'x'.repeat(43)},'pair/claim',{code})).status,403)
 const cred=await (await post(headers,'pair/claim',{code,deviceName:'安卓手机'})).json()
 assert.ok(cred.token)
 headers.authorization='Bearer '+cred.token
 assert.equal((await fetch(root+'/v1/status',{headers})).status,200)
 assert.equal((await fetch(root+'/v1/status',{headers:{...headers,'x-suixing-peer':'node-2'}})).status,401)
 assert.equal((await post(headers,'pair/claim',{code})).status,401)
 assert.equal((await post(headers,'unpair',{})).status,200)
 assert.equal((await fetch(root+'/v1/status',{headers})).status,401)
})
test('本机控制台拒绝跨站、无授权以及错误请求',async t=>{
 const c=panel(async action=>({action}),0),url=await c.listen()
 t.after(()=>c.close())
 const page=await fetch(url)
 const token=(await page.text()).match(/name="console" content="([^"]+)"/)[1]
 assert.ok(page.headers.get('content-security-policy').includes("frame-ancestors 'none'"))
 assert.equal((await fetch(url,{headers:{origin:'https://example.org'}})).status,403)
 const h={'x-local-ui':token,origin:url,'content-type':'application/json'}
 const run=headers=>fetch(url+'/control',{method:'POST',headers,body:JSON.stringify({action:'state'})})
 assert.equal((await run(h)).status,200)
 assert.equal((await run({...h,origin:'https://example.org'})).status,403)
 assert.equal((await run({...h,'x-local-ui':'invalid'})).status,403)
 assert.equal((await run({...h,origin:''})).status,403)
 assert.equal((await fetch(url+'/control')).status,403)
})
test('控制台将安装和配对生成不同二维码',()=>{
 const url='https://suixing-home.example.ts.net'
 const a=matrix(url+'/install'),b=matrix(JSON.stringify({url,code:'00000000'}))
 assert.ok(a.length>20&&b.length>20)
 assert.notDeepEqual(a,b)
})
