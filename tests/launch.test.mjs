import test from 'node:test'
import assert from 'node:assert/strict'
import {connectUsb,devices,privateOrigin} from '../tools/launch.mjs'
test('向导只列出可用设备，拒绝非 HTTPS 及含凭据地址',()=>{
  assert.deepEqual(devices('List of devices attached\nabcd\tdevice\npending\tunauthorized\n127.0.0.1:16384 device\nusb offline'),['abcd','127.0.0.1:16384'])
  assert.equal(privateOrigin('  https://pc.demo.ts.net:443/ '),'https://pc.demo.ts.net')
  for(const x of ['http://lan','https://test/abc','https://test:73737','https://test/?token=abc','https://example@test'])assert.throws(()=>privateOrigin(x))
})
test('手机转发限定设备和端口，退出时只撤销自己建立的绑定',()=>{
  let current='usb tcp:43127 tcp:8080',changes=0
  function adb(args){
    assert.deepEqual(args.slice(0,3),['-s','serial','reverse'])
    if(args[3]==='--list')return current
    changes++
    if(args[3]==='--no-rebind'){current='usb tcp:43127 tcp:43127';return ''}
    assert.deepEqual(args.slice(3),['--remove','tcp:43127'])
    current=''
  }
  assert.throws(()=>connectUsb(adb,'serial'))
  assert.equal(changes,0)
  current='';const cleanup=connectUsb(adb,'serial')
  cleanup();cleanup()
  assert.equal(changes,2)
  const again=connectUsb(adb,'serial')
  current='usb tcp:43127 tcp:8080'
  again()
  assert.equal(changes,3)
})
