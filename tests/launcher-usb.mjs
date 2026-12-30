// Only the local test emulator, never an attached phone. Starts in demo mode.
import {execFileSync,spawn} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const serial='127.0.0.1:16384'
const adb=(...args)=>execFileSync('C:/Program Files/YXArkNights-12.0/shell/adb.exe',['-s',serial,'reverse',...args],{windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:5000})
const bound=()=>adb('--list').includes('tcp:43127')
assert.equal(bound(),false)
const tmp=mkdtempSync(join(tmpdir(),'sx-usb-'))
const cp=spawn(process.env.ComSpec,['/d','/c','本地调试与演示.cmd'],{windowsHide:true,env:{...process.env,LOCALAPPDATA:tmp},stdio:['pipe','pipe','pipe']})
cp.stderr.resume()
let step=0,s='',wasBound=false
const next=v=>{s='';step++;console.log('向导步骤',step,Math.round(performance.now()),'ms');cp.stdin.write(v+'\r\n')}
const timeout=setTimeout(()=>{process.exitCode=1;cp.stdin.end('\r\nq\r\n')},18000)
cp.stdout.setEncoding('utf8')
cp.stdout.on('data',chunk=>{
  s+=chunk
  if(step===0&&s.includes('选择连接'))next('1')
  if(step===1&&s.includes('输入设备序号')){
    const index=s.match(/(?:^|\n)(\d+) 127\.0\.0\.1:16384\r?\n/)?.[1]
    if(!index)return cp.stdin.end('\r\n\r\n')
    next(index)
  }
  if(step===2&&s.includes('选择模式'))next('2')
  if(step===3&&s.includes('p 生成配对码')&&s.includes('演示模式')){
    wasBound=bound()
    next('q')
  }
})
cp.once('exit',code=>{
  clearTimeout(timeout)
  const removed=!bound()
  console.log({step,code,wasBound,removed})
  assert.equal(code,0)
  assert.equal(step,4)
  assert.ok(wasBound&&removed)
})
