import test from 'node:test'
import assert from 'node:assert/strict'
import {liveCheck} from '../tools/mumu-live-bridge.mjs'
import {open,input} from './support.mjs'

test('模拟器校验只接受预定文字，拒绝夹带附件、重复发送和错误回显',async t=>{
  const nonce='1cdee33fab'
  let calls=0
  const engine=liveCheck(nonce,async ctx=>{
    calls++
    assert.equal(ctx.prompt.split(nonce).length,2)
    return {answer:nonce}
  })
  const {call,until}=await open(t,{engine})
  const task=async fields=>until((await call('tasks',input(fields))).id)
  assert.equal((await task({prompt:'其他要求'})).state,'failed')
  const prompt='ReplyOnlyWith_'+nonce
  const up=await call('uploads',{projectId:'assistant-lab',name:'test.txt',base64:'dGVzdA=='})
  assert.equal((await task({prompt,uploadIds:[up.id]})).state,'failed')
  assert.equal(calls,0)
  assert.equal((await task({prompt})).answer,nonce)
  assert.equal((await task({prompt})).state,'failed')
  assert.equal(calls,1)
  const mismatch=liveCheck(nonce,async()=>({answer:'anything'}))
  await assert.rejects(mismatch({task:input({prompt,uploadIds:[]}),prompt}),{status:422})
})
