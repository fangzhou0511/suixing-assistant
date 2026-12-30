import {createRequire} from 'node:module'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {strict as assert} from 'node:assert'
import {panel,matrix} from '../bridge/dashboard.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const state={phase:'login',version:'codex-cli 0.167.0',devices:[],active:false,queued:0,awake:true,paused:false,expires:0}
const srv=panel(async a=>{
  if(a==='cancel')state.expires=0
  if(a==='invite'||a==='apk'){
    // No valid QR codes or secrets in documentation screenshots.
    state.expires=a==='invite'?Date.now()+90000:0
    return {qr:matrix('Illustration only'),address:state.address+(a==='apk'?'/install':''),expires:state.expires,code:state.expires?'•••• ••••':''}
  }
  if(a==='power')state.awake=!state.awake
  if(a==='pause')state.paused=true
  if(a==='resume')state.paused=false
  if(a==='purge')state.unpaired=0
  return state
},0)
const base=await srv.listen()
const chrome=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true})
try{
 const page=await chrome.newPage({viewport:{width:1210,height:816}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 const folder='evidence/panel'
 mkdirSync(folder,{recursive:true})
 const shot=async label=>page.screenshot({path:join(folder,label+'.png'),fullPage:true})
 await page.goto(base);await page.waitForSelector('#link:enabled')
 assert.equal(await page.locator('#link').innerText(),'连接私网')
 await shot('login')
 for (const width of [320,390,820,1210]){
   await page.setViewportSize({width,height:816})
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
 }
 state.phase='dns'
 await page.click('#check')
 await page.getByText('开启私网 HTTPS',{exact:true}).waitFor()
 await shot('dns')
 state.phase='ready';state.address='https://suixing-home.example.ts.net'
 await page.click('#check')
 await page.waitForSelector('#invite:enabled')
 await shot('ready')
 await page.click('#apk');await page.waitForSelector('dialog[open]')
 assert.match(await page.locator('#address').innerText(),/\/install$/)
 await page.click('#dismiss')
 await page.click('#invite')
 await page.waitForSelector('dialog[open]')
 assert.ok(await page.locator('#matrix').evaluate(e=>e.width>100))
 await page.click('#dismiss')
 await page.click('#pause');await page.waitForSelector('#invite:disabled')
 await page.click('#pause');await page.waitForSelector('#invite:enabled')
 await page.click('#power')
 await page.waitForSelector('#power[aria-checked=false]')
 assert.equal(await page.locator('#staleRow').isVisible(),false)
 state.unpaired=3;await page.click('#check');await page.getByText('已解除手机的旧数据 3 条').waitFor()
 page.once('dialog',d=>d.dismiss());await page.click('#purge');assert.equal(state.unpaired,3)
 page.once('dialog',d=>d.accept());await page.click('#purge');await page.waitForSelector('#staleRow',{state:'hidden'})
 assert.equal(state.unpaired,0)
 assert.deepEqual(errors,[])
 console.log('Control panel: 4 viewports, login, DNS, ready, install, invite, cancel, pause/resume, AC toggle passed.')
}finally{await chrome.close();srv.close()}
