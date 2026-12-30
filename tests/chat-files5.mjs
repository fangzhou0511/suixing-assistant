import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {mkdirSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true})
const page=await browser.newPage({viewport:{width:390,height:810},locale:'zh-CN',hasTouch:true,reducedMotion:'reduce'})
const errors=[],checks=[]
page.on('pageerror',e=>errors.push(e.message))
page.setDefaultTimeout(5000)
await page.route('**/*',async r=>{
  const url=new URL(r.request().url()),name=url.pathname.slice(1)||'index.html'
  if(url.origin!=='https://assistant.invalid'||!(/^(index\.html|[\w-]+\.(?:js|css))$/.test(name)))return r.abort()
  const body=readFileSync(new URL('../android/ui/'+name,import.meta.url),'utf8')
  await r.fulfill({body,contentType:(name.endsWith('css')?'text/css':name.endsWith('js')?'application/javascript':'text/html')+';charset=utf-8'})
})
await page.addInitScript(()=>{
  const at=new Date().toISOString(),file={name:'复习方案.docx',size:36052,taskId:'task-0001',id:'file-0001',kind:'output',createdAt:at}
  const text=['## 复习计划','重点复习 **二次函数** 和图像变换。','| 时间 | 内容 |','| --- | --- |','| 周一 | 函数与图像 |','| 周二 | 练习与纠错 |','顶点横坐标 $x=-\\frac{b}{2a}$ ，判别式 $b^2-4ac$。','```python','def delta(a, b, c):','    return b*b - 4*a*c','```','> 先写步骤，再核对结果。'].join('\n')
  const item={id:'task-0001',projectId:'personal',prompt:'请排两天的复习方案，附数学公式和示例。',state:'completed',action:'document',format:'docx',createdAt:at,updatedAt:at,answer:text,files:[file],lastSeq:3,canFollow:true}
  const upload={id:'upload-0001',name:'入学材料.pdf',projectId:'personal',size:46543,kind:'upload',canRelease:true,refCount:2,createdAt:at}
  const list=[upload,file],snap={tasks:3,totalTokens:64891,inputTokens:58019,outputTokens:6872,measured:2}
  const m=window.mock={calls:[],requests:[],stored:sessionStorage.getItem('draft')||'',hold:null,fail:false}
  function answer(method,p){
    if(method==='info')return {paired:true,privacy:false,version:'0.5.0',url:'https://suixing-home.example.ts.net'}
    if(method==='readDraft')return {value:m.stored}
    if(method==='saveDraft'){if(m.noSave)throw Error('模拟无法保存设置');m.stored=p.value;sessionStorage.setItem('draft',p.value);return {ok:true}}
    if(method==='exportPrefs'){m.export=structuredClone(p);return {ok:true}}
    if(method==='importPrefs')return {...m.export,credential:'never import',draft:{prompt:'never import'},
      personalPrefs:m.invalid?'A'.repeat(1001):'请优先用中文回答，重要日期列在表格里。',
      design5:{...m.export.design5,mode:'simple'},voicePrefs:{language:'en-US',offline:true},
      voicePro:{terms:[{from:'函数图象',to:'函数图像'}],
        commands:[{phrase:'复习提纲',body:'按章节列出复习重点，最后加上两道自测题。',projectId:'personal',format:'docx',action:'document'}]}}
    if(method==='network')return {connected:true,vpn:true,validated:true,tailscaleInstalled:true}
    if(method==='pick')return {id:'tmp-attachment',name:'最新习题.pdf',size:1375601}
    if(method==='upload'){if(m.fail)throw Error('模拟传输中断');return {id:'sample-new-upload',size:1375601}}
    if(method!=='request')return {}
    const {body:b,path}=p
    if(path==='/v1/status')return {hostName:'家中电脑',mode:'live',version:'0.8.0',capabilities:{interactive:true}}
    if(path==='/v1/projects')return {projects:[{id:'personal',name:'个人办公',actions:['inspect','document','email','calendar']},{id:'folder',name:'电脑资料',actions:['inspect','document']}]}
    if(path==='/v1/reminders')return {reminders:[]}
    if(path==='/v1/tasks?summary=1')return {tasks:[item]}
    if(path==='/v1/tasks/task-0001')return item
    if(path==='/v1/tasks/task-0001/messages')return {...item,id:'task-0002',parentId:item.id,prompt:b.text,history:[item],answer:'已根据补充材料调整。'}
    if(path==='/v1/tasks')return {...item,id:'task-0003',prompt:b.prompt,answer:'资料已整理。'}
    if(path.startsWith('/v1/tasks/')&&path.includes('?after='))return {unchanged:true}
    if(path==='/v1/versions')return {items:[{...file,version:2,fileId:file.id},{...file,version:1,fileId:'older-0002',taskId:'task-0004'}]}
    if(path==='/v1/versions/restore')return {items:[],restoredTaskId:item.id}
    if(path==='/v1/library/preview')return {text:'复习方案\n周一  函数与图像\n周二  '+(b.id===file.id?'练习与纠错':'复习函数图像')+'\n每晚核对错题。'}
    if(path==='/v1/browse'){
      const items=(b.path?['函数讲义.pdf','期末模拟卷.docx','课程计划.xlsx']:['数学','课表.docx']).filter(t=>t.includes(b.query)).map(name=>({name,path:b.path?b.path+'/'+name:name,size:129814,modified:at,dir:name==='数学'}))
      return {items,path:b.path,nextOffset:null,total:items.length}
    }
    if(path==='/v1/library')return {files:list,count:1,used:upload.size,limit:268435456,maxCount:400,nextOffset:null,total:list.length}
    if(path==='/v1/library/release'){list.shift();return {ok:true}}
    if(path==='/v1/usage')return {today:snap,week:{...snap,tasks:9,totalTokens:98305,inputTokens:86255,outputTokens:12050,measured:8},largest:54227}
    return {}
  }
  window.Native={postMessage(data){
    const {id,method,params}=JSON.parse(data)
    m.calls.push({method,params});if(method==='request')m.requests.push(params)
    const reply=()=>{try{window.onNativeMessage({id,result:structuredClone(answer(method,params))})}catch(e){window.onNativeMessage({id,error:e.message,status:0})}}
    if(m.hold&&(m.hold===method||m.hold===params.path))m.resume=reply
    else setTimeout(reply,0)
  }}
})
const loc=s=>page.locator(s).first()
const click=(name,key)=>loc('[data-action="'+name+'"]'+(key===undefined?'':'[data-key="'+key+'"]')).click()
const see=s=>loc(s).waitFor({state:'visible'})
const close=async()=>{await click('close');await page.locator('#overlay').waitFor({state:'hidden'})}
const nav=k=>loc('#nav [data-action="'+k+'"]').click()
async function shot(key){
  for(const width of [320,780,390]){
    await page.setViewportSize({width,height:width===780?390:810})
    assert.deepEqual(await page.evaluate(()=>['main','dock','dialog'].filter(id=>{const x=document.getElementById(id);return x.clientWidth&&x.scrollWidth>x.clientWidth+2})),[],'overflow '+key+' '+width)
  }
  if(process.env.CHAT_SHOTS){
    await page.evaluate(()=>{document.getElementById('toast').hidden=true})
    mkdirSync(process.env.CHAT_SHOTS,{recursive:true})
    await page.screenshot({path:join(process.env.CHAT_SHOTS,key+'.png')})
  }
}
async function check(name,fn){await fn();checks.push(name);console.log('✓',name)}
try{
  await page.goto('https://assistant.invalid/')
  await see('#recent [data-action=task]')
  await click('task')
  await check('I2 表格、公式、代码和 HTML 转义',async()=>{
    await see('.answer .c5-frac')
    assert.equal(await page.locator('.answer td').count(),4)
    assert.equal(await page.locator('.answer .c5-keyword').count(),2)
    assert.equal(await loc('.answer sup').innerText(),'2')
    assert.ok(await page.evaluate(()=>{const d=document.createElement('div');d.innerHTML=Chat5.rich('<img src=x onerror=alert()>\n# <script>throw 1</script>\n$\\sqrt{a} + \\pi$');return !d.querySelector('img,script')&&d.textContent.includes('<img')&&d.textContent.includes('π')}))
    await shot('chat')
  })
  await check('I1 滚动记忆和回到最新',async()=>{
    await page.evaluate(()=>{const x=document.getElementById('main');x.scrollTop=110;x.dispatchEvent(new Event('scroll'))})
    await click('back');await click('task');await see('.c5-header')
    assert.ok(await page.evaluate(()=>Math.abs(document.getElementById('main').scrollTop-110)<4))
    await click('c5-bottom')
    assert.ok(await page.evaluate(()=>{const n=document.getElementById('main');return n.scrollHeight-n.clientHeight-n.scrollTop<4}))
  })
  await check('I4 整理、重启与分组',async()=>{
    await click('c5-edit');await page.fill('#c5-title','数学期末复习')
    await page.check('#c5-star');await page.check('#c5-pin');await shot('organize')
    await click('c5-save');await page.waitForFunction(()=>mock.stored.includes('数学期末复习'))
    await page.reload();await see('#recent .c5-star')
    await nav('tasks');await click('c5-shelf','star')
    await loc('#dialog [data-action=task]').click();await see('.c5-header .c5-pin')
  })
  await check('J4 版本比较与手动恢复',async()=>{
    await click('f5-versions');await see('.f5-revisions')
    await click('f5-toggle','0');await click('f5-toggle','1');await shot('revisions')
    await click('f5-diff');await see('.f5-line.add');await see('.f5-line.minus');await shot('comparison')
    await click('f5-return');await click('f5-restore','1');await click('confirm')
    await page.waitForFunction(()=>mock.requests.some(x=>x.path==='/v1/versions/restore'&&x.body.fileId==='older-0002'))
  })
  await check('I3 追问附件丢权后需重选',async()=>{
    await click('c5-attach');await see('.c5-files')
    await page.fill('#follow','请加一组新题。');await page.waitForFunction(()=>mock.stored.includes('请加一组新题。'))
    await page.reload();await see('#recent [data-action=task]');await click('task')
    await see('[data-action=c5-repick]');await click('c5-repick')
    await page.locator('#follow-form button[type=submit]').click();await see('.past-turn')
    assert.deepEqual(await page.evaluate(()=>mock.requests.find(x=>x.path.endsWith('/messages')).body.uploadIds),['sample-new-upload'])
    assert.equal(await page.locator('.c5-files').count(),0)
  })
  await click('back');await nav('home')
  await check('J1、J2 分层浏览、搜索与最近选择',async()=>{
    await click('project');await click('project-id','folder')
    await click('f5-start');await click('f5-item','0');await see('[data-action=f5-item][data-key="2"]')
    await page.fill('#f5-query','模拟');await click('f5-find');await page.waitForFunction(()=>document.querySelectorAll('[data-action=f5-item]').length===1)
    await click('f5-item','0');await click('f5-list');await click('f5-item','2');await shot('browse')
    await click('f5-use');await click('f5-start');await click('f5-recent')
    assert.equal(await page.locator('#f5-items [aria-pressed=true]').count(),2)
    await click('f5-use')
  })
  await check('J3 分段传输进度和定向提交',async()=>{
    await click('attach');await page.fill('#prompt','读取指定的两份资料。');await page.evaluate(()=>mock.hold='upload');await click('send')
    await page.waitForFunction(()=>!!mock.resume)
    await page.evaluate(()=>onNativeMessage({event:'fileProgress',data:{id:'tmp-attachment',sent:524288,resumed:true,size:1375601,bps:118230}}))
    await page.waitForFunction(()=>document.querySelector('#lib-transfer-0').textContent.includes('续传 38%'))
    await shot('transfer')
    await page.evaluate(()=>mock.resume());await see('.answer')
    assert.deepEqual(await page.evaluate(()=>mock.requests.find(x=>x.path==='/v1/tasks').body.selected),['数学/期末模拟卷.docx','数学/课程计划.xlsx'])
  })
  await click('back');await nav('device')
  await check('X2 周统计与提醒',async()=>{
    await click('f5-usage');await see('.f5-warning');await shot('usage');await close()
  })
  await check('X1 仅在确认后释放历史上传',async()=>{
    await click('lib-open');await click('lib-file','0');await click('f5-release')
    assert.equal(await page.evaluate(()=>mock.requests.filter(x=>x.path==='/v1/library/release').length),0)
    await click('confirm');await see('[data-action=lib-file]')
    assert.equal(await page.evaluate(()=>mock.requests.filter(x=>x.path==='/v1/library/release').length),1)
    await close()
  })
  if(await page.locator('script[src="backup5.js"]').count())await check('X3 白名单、取消导入、预览、确认和输入校验',async()=>{
    await click('bx-open');await click('bx-export')
    await page.waitForFunction(()=>!!mock.export)
    assert.deepEqual(await page.evaluate(()=>Object.keys(mock.export).sort()),['appearance','design5','personalPrefs','version','voicePrefs','voicePro'])
    await click('bx-import');await see('[data-action=bx-apply]')
    await loc('.bx-wrap details summary').click();await shot('backup')
    assert.equal(await page.evaluate(()=>s.voicePrefs.language),'zh-CN')
    await close()
    assert.equal(await page.evaluate(()=>s.voicePrefs.language),'zh-CN')
    await click('bx-open');await click('bx-import')
    await page.evaluate(()=>mock.noSave=true)
    await click('bx-apply')
    await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('模拟无法保存设置'))
    assert.equal(await page.evaluate(()=>s.voicePrefs.language),'zh-CN')
    assert.equal(await page.evaluate(()=>s.voicePro.commands.length),0)
    await page.evaluate(()=>mock.noSave=false)
    await click('bx-apply')
    await page.waitForFunction(()=>s.voicePrefs.language==='en-US'&&document.getElementById('overlay').hidden)
    assert.equal(await page.evaluate(()=>s.voicePro.commands[0].phrase),'复习提纲')
    assert.equal(await page.evaluate(()=>s.design5.mode),'simple')
    assert.equal(await page.evaluate(()=>s.credential||s.draft.prompt==='never import'||mock.stored.includes('never import')),false)
    assert.equal(await page.evaluate(()=>mock.requests.filter(x=>x.path==='/v1/tasks').length),1)
    await page.evaluate(()=>mock.invalid=true)
    await click('bx-open');await click('bx-import')
    await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('备份设置的格式'))
    assert.equal(await page.locator('[data-action=bx-apply]').count(),0)
    assert.equal(await page.evaluate(()=>s.personalPrefs),'请优先用中文回答，重要日期列在表格里。')
    await close()
    const old=await page.evaluate(()=>JSON.parse(mock.stored))
    assert.equal(old.voicePrefs.language,'en-US')
    assert.equal(old.design5.mode,'simple')
    await page.reload()
    await see('#recent [data-action=task]')
    assert.equal(await page.evaluate(()=>s.voicePro.commands[0].phrase),'复习提纲')
    assert.equal(await page.evaluate(()=>s.design5.mode),'simple')
    if(Object.hasOwn(old,'personalPrefs'))assert.equal(await page.evaluate(()=>s.personalPrefs),'请优先用中文回答，重要日期列在表格里。')
  })
  assert.deepEqual(errors,[])
  console.log(checks.length+' groups passed with synthetic native responses')
}catch(e){console.error(errors,await page.evaluate(()=>document.body.innerText.slice(-450)));throw e}
finally{await browser.close()}
