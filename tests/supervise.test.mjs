import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {supervise} from '../tools/supervise.mjs'
import {startup,setStartup} from '../tools/startup-option.mjs'
test('登录选项仅写入明确开启的本人启动文件并拒绝覆盖同名文件',()=>{
  const dir=mkdtempSync(join(tmpdir(),'sx-startup-')),file=join(dir,'fixture.txt')
  try{
    assert.equal(startup(file),false)
    setStartup(true,file);assert.ok(startup(file))
    setStartup(false,file);assert.equal(startup(file),false)
    writeFileSync(file,'unrelated');assert.throws(()=>setStartup(true,file))
    assert.throws(()=>setStartup(false,file))
  }finally{try{unlinkSync(file)}catch{}rmdirSync(dir)}
})
test('故障有限退避，主动停机和启动冲突不再拉起',async()=>{
  const times=[]
  assert.equal(await supervise(async()=>1,async t=>times.push(t)),1)
  assert.deepEqual(times,[4000,15000,45000])
  for(const code of [0,2])assert.equal(await supervise(async()=>code,()=>assert.fail()),code)
})
