import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const root=new URL('../android/ui/',import.meta.url)
const read=name=>readFileSync(new URL(name,root),'utf8')
const modules=process.argv.includes('--modules')
const libraryOnly=process.argv.includes('--library')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true})
const p=await browser.newPage({viewport:{width:390,height:810},locale:'zh-CN',hasTouch:true})
const pageErrors=[],seen=[]
p.on('pageerror',err=>pageErrors.push(err.message))
p.setDefaultTimeout(3500)
await p.route('**/*',async r=>{
  const u=new URL(r.request().url()),name=u.pathname.slice(1)||'index.html'
  if(u.origin!=='https://assistant.invalid'||!(/^(index\.html|[\w-]+\.(js|css))$/.test(name)))return r.abort()
  let body=read(name)
  if(modules&&name==='index.html'){
    for(const mod of ['library','safety'])if(!body.includes('src="'+mod+'.js"'))
      body=body.replace('<script defer src="ui.js">','<link rel="stylesheet" href="'+mod+'.css"><script defer src="'+mod+'.js"></script><script defer src="ui.js">')
  }
  await r.fulfill({body,contentType:(name.endsWith('css')?'text/css':name.endsWith('js')?'application/javascript':'text/html')+';charset=utf-8'})
})
await p.addInitScript(()=>{
  const now=new Date().toISOString()
  const task={id:'task-0001',prompt:'申请材料摘要',action:'document',answer:'已整理好材料。',state:'completed',projectId:'personal',files:[],updatedAt:now,createdAt:now,lastSeq:5}
  const item={id:'file-0001',taskId:task.id,kind:'output',name:'申请材料摘要.docx',createdAt:now,projectId:'personal',size:30900,canDelete:false}
  task.files.push(item)
  const upload={...item,taskId:null,id:'file-0002',kind:'upload',name:'材料清单.pdf',size:56000,canDelete:true}
  const files=[item,upload,{...upload,id:'file-0003',name:'收据.jpg',size:89033,canDelete:false}]
  const permissions={available:{folder:true,project:false,mail:true,calendar:false,desktop:false},enabled:{folder:true,project:false,mail:true,calendar:false,desktop:false}}
  const lock={available:false,enabled:false,systemBiometric:true}
  const status={mode:'live',version:'0.8.0',hostName:'家中电脑',office:{google:true},capabilities:{mail:true,calendar:false,desktop:false}}
  const info={paired:true,version:'0.3.4',privacy:false,name:'手机',url:'https://suixing-home.example.ts.net'}
  const health={version:'0.8.0',androidVersion:'0.5.0',androidCode:21,codexVersion:'codex-cli 0.167.0',loggedIn:true,compatible:true,paused:false,queueCount:0}
  const m=window.fixture={files,permissions,lock,status,info,health,calls:[],content:sessionStorage.getItem('mock-draft')||'',fail:true}
  const frame=(kind,index=0)=>{
    const canvas=document.createElement('canvas')
    canvas.width=680;canvas.height=700
    const g=canvas.getContext('2d')
    g.fillStyle='white';g.fillRect(0,0,680,700)
    g.fillStyle='#1769ab';g.font='bold 22px sans-serif';g.fillText('示例文档     /     材料清单',52,75)
    g.fillStyle='#1c2f48';g.font='bold 42px sans-serif';g.fillText(index?'提交前复核':'准备申请材料',52,158)
    g.fillStyle='#d6e2ef';g.fillRect(52,190,576,2)
    const items=index?['检查申请表是否签名','核对附件和证明的有效期','保存一份提交记录']:['准备申请表','整理有效证明','核对所需附件']
    for(const [i,line] of items.entries()){
      g.fillStyle='#e8f3ff';g.fillRect(52,248+i*90,48,48)
      g.fillStyle='#1769ab';g.font='bold 24px sans-serif';g.fillText(String(i+1),68,281+i*90)
      g.fillStyle='#1c2f48';g.font='30px sans-serif';g.fillText(line,130,283+i*90)
    }
    g.fillStyle='#d6e2ef';g.fillRect(52,574,576,2)
    g.fillStyle='#506886';g.font='22px sans-serif';g.fillText('个人办公    ·    第 '+(index+1)+' 页',52,635)
    return {kind,index,count:kind==='pdf'?2:1,jpeg:canvas.toDataURL('image/jpeg').split(',')[1],ticket:'page-ticket'}
  }
  function answer(method,a){
    if(method==='info')return info
    if(method==='lockInfo')return lock
    if(method==='lockSet'){lock.enabled=a.enabled;return lock}
    if(method==='readDraft')return {value:m.content}
    if(method==='saveDraft'){m.content=a.value;return {}}
    if(method==='network')return {connected:true,vpn:true,validated:true,tailscaleInstalled:true}
    if(method==='syncReminders')return {enabled:true}
    if(method==='previewPage')return frame('pdf',a.index)
    if(method==='pick')return {id:'item-B',name:'资料B.pdf',size:5023}
    if(method==='upload'){
      if(a.id==='item-B'&&m.fail)throw Error('模拟上传中断')
      return {id:'upload-'+a.id,size:5023}
    }
    if(method!=='request')return {}
    const {path,body:b}=a
    if(path==='/v1/status')return status
    if(path==='/v1/projects')return {projects:[{id:'personal',name:'个人办公',actions:['inspect','email','calendar','document']},
      ...(permissions.enabled.folder?[{id:'folder',name:'电脑资料',description:'读取已选资料',actions:['inspect','document']}]:[])]}
    if(path==='/v1/reminders')return {reminders:[]}
    if(path==='/v1/tasks?summary=1')return {tasks:[task]}
    if(path==='/v1/tasks'&&a.method==='POST'){
      if(m.expired&&b.source)throw Object.assign(Error('该资料未在本机最近列表中，请重新选择'),{status:409})
      Object.assign(task,{prompt:b.prompt,action:b.action,requestId:b.requestId})
      return task
    }
    if(path==='/v1/tasks/'+task.id)return task
    if(path.startsWith('/v1/tasks/'+task.id+'?after='))return {unchanged:true}
    if(path==='/v1/office/google/mail')return {items:[{id:'sample-mail',subject:'演示收件箱',from:'sample@example.invalid',date:now}]}
    if(path==='/v1/library'){
      const results=files.filter(f=>(b.kind==='all'||b.kind===f.kind)&&f.name.includes(b.query))
      return {files:results.slice(b.offset,b.offset+2),total:results.length,nextOffset:b.offset+2<results.length?b.offset+2:null,count:2,maxCount:400,used:145033,limit:268435456}
    }
    if(path==='/v1/library/remove'){
      if(b.ids[0]!==upload.id)throw Error('受保护的资料不能删除')
      files.splice(files.indexOf(upload),1);return {ok:true,removed:1}
    }
    if(path==='/v1/uploads/file-0002')return frame('pdf')
    if(path==='/v1/uploads/file-0003')return frame('image')
    if(path==='/v1/library/preview')return {kind:'text',text:'材料清单\n<svg onload="alert(1)">',truncated:true}
    if(path==='/v1/history')return {tasks:[task],nextOffset:null,total:1}
    if(path==='/v1/permissions'){
      if(b){
        if(b.enabled.project)throw Error('未授权的项目')
        Object.assign(permissions.enabled,b.enabled)
        Object.assign(status.capabilities,b.enabled)
      }
      return permissions
    }
    if(path==='/v1/audit')return {events:[{at:now,taskId:task.id,text:'任务已完成'},{at:now,text:'已更新权限'}]}
    if(path==='/v1/health')return health
    throw Error('未登记接口 '+path)
  }
  window.Native={postMessage(msg){
    const {id,method,params}=JSON.parse(msg)
    m.calls.push({method,params})
    const reply=()=>{
      try{window.onNativeMessage({id,result:structuredClone(answer(method,params))})}
      catch(e){window.onNativeMessage({id,error:e.message,status:e.status||0})}
    }
    if(m.hold&&m.hold===params.path)m.deliver=reply
    else setTimeout(reply,1)
  }}
})
const click=async (action,key)=>{
  const selector=`[data-action="${action}"]${key===undefined?'':'[data-key="'+key+'"]'}`
  await p.locator(selector).first().click()
}
const check=async(title,fn)=>{
  await fn();seen.push(title)
}
const visible=selector=>p.locator(selector).first().waitFor({state:'visible'})
const text=fragment=>p.getByText(fragment,{exact:false}).first().waitFor({state:'visible'})
const close=async()=>{await click('close');await p.locator('#overlay').waitFor({state:'hidden'})}
async function screen(key){
  for(const width of [320,390,780]){
    await p.setViewportSize({width,height:width===780?390:810})
    const overflow=await p.evaluate(()=>['main','dialog'].some(id=>{const n=document.getElementById(id);return n.scrollWidth>n.clientWidth+1}))
    assert.equal(overflow,false,'horizontal overflow in '+key+', '+width)
    if(width===390&&process.env.LIBRARY_SHOTS){
      await p.evaluate(()=>document.getElementById('toast').hidden=true)
      await p.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>a.effect.getComputedTiming().endTime<1000).map(a=>a.finished)))
      mkdirSync(process.env.LIBRARY_SHOTS,{recursive:true})
      await p.screenshot({path:join(process.env.LIBRARY_SHOTS,key+'.png')})
    }
  }
  await p.setViewportSize({width:390,height:810})
}
try{
  await p.goto('https://assistant.invalid/')
  await visible('#prompt')
  if(modules)await p.evaluate(()=>{
    // Independent module checks while application hooks are being integrated.
    const base=act
    act=(action,key)=>action.startsWith('lib-')?Library.act(action,key):action.startsWith('safe-')?Safety.act(action,key):base(action,key)
    document.getElementById('main').innerHTML=Library.entry()+Library.services()+Library.historyButton()+Safety.entry()
  })
  else await click('office')
  await check('E4 按已授权类别展示来源与目录',async()=>{
    await visible('[data-action="inbox"][data-key="google/mail"]')
    assert.equal(await p.locator('[data-action="inbox"][data-key="google/calendar"]').count(),0)
    await visible('[data-action="project-id"][data-key="folder"]')
    if(!modules){
      await p.evaluate(()=>{fixture.status.capabilities.calendar=true;s.status.capabilities.calendar=true;paint()})
      await visible('[data-action="inbox"][data-key="google/calendar"]')
      await screen('office')
      await p.evaluate(()=>{fixture.status.capabilities.calendar=false;s.status.capabilities.calendar=false;paint()})
      await click('project-id','folder')
      await visible('#prompt')
      await click('office');await click('inbox','google/mail');await text('演示收件箱')
      await click('source',0);await visible('[data-action="no-source"]')
      assert.deepEqual(await p.evaluate(()=>[s.draft.projectId,s.draft.action,s.draft.source.id]),['personal','email','sample-mail'])
      assert.equal(await p.evaluate(()=>fixture.calls.some(x=>x.params.path==='/v1/tasks')),false)
      await click('office')
    }
  })
  await check('E1 文件、占用、分类和检索',async()=>{
    await click('lib-open');await text('申请材料摘要.docx');await text('2 / 400 份')
    await screen('library')
    assert.equal(await p.locator('.lib-find button').evaluate(b=>getComputedStyle(b).whiteSpace),'nowrap')
    await click('lib-next');await text('收据.jpg')
    await click('lib-prev');await text('材料清单.pdf')
    await click('lib-kind','output');await text('申请材料摘要.docx')
    assert.equal(await p.locator('[data-action="lib-file"]').count(),1)
    await click('lib-kind','all');await p.locator('#lib-query').fill('摘要')
    await click('lib-search');await text('1–1 / 1')
  })
  await check('E2 纯文本转义与保存',async()=>{
    await click('lib-file',0);await click('lib-preview');await text('Office 正文摘录')
    assert.equal(await p.locator('.lib-text svg').count(),0)
    assert.match(await p.locator('.lib-text').innerText(),/svg onload/)
    await click('lib-save')
    await p.waitForFunction(()=>fixture.calls.some(x=>x.method==='download'&&x.params.path==='/v1/tasks/task-0001/files/file-0001'))
    await click('lib-close-preview');await click('lib-back')
    await p.locator('#lib-query').fill('');await click('lib-search')
  })
  await check('E2 图片及 PDF 翻页缩放界面',async()=>{
    await click('lib-kind','upload');await text('收据.jpg');await click('lib-file',1)
    assert.equal(await p.locator('[data-action=lib-remove]').count(),0)
    await click('lib-preview');await visible('.lib-canvas img')
    await p.locator('.lib-canvas button').click()
    await visible('.lib-canvas button[aria-pressed=true]')
    await click('lib-close-preview');await click('lib-back')
    await text('材料清单.pdf');await click('lib-file',0);await click('lib-preview')
    await click('lib-page',1);await text('2 / 2')
    await screen('preview')
    await click('lib-close-preview')
  })
  await check('E1 清理前确认',async()=>{
    await click('lib-remove')
    assert.equal(await p.evaluate(()=>fixture.files.length),3)
    await click('confirm')
    await p.waitForFunction(()=>fixture.files.length===2);await close()
  })
  await check('E1 检索完整历史',async()=>{
    if(!modules)await click('tasks')
    await click('lib-history');await visible('[data-action=lib-task]')
    if(modules)await close()
    else await click('lib-task',0)
  })
  if(!modules)await check('E2 从任务详情直接预览并返回',async()=>{
    await click('lib-output','file-0001');await text('Office 正文摘录')
    await click('lib-close-preview');await visible('[data-action=lib-output]')
    await click('back')
  })
  if(!modules)await check('E4 资料过期后保留输入并解除提交锁定',async()=>{
    await click('home')
    await p.evaluate(()=>fixture.expired=true)
    await p.locator('#prompt').fill('请整理演示邮件的要点')
    await click('send')
    await p.waitForFunction(()=>!s.submitting&&fixture.calls.some(x=>x.params.path==='/v1/tasks'))
    assert.equal(await p.locator('#prompt').inputValue(),'请整理演示邮件的要点')
    assert.equal(await p.evaluate(()=>s.draft.pending),null)
    assert.equal(await p.locator('#prompt').isEditable(),true)
    await p.evaluate(()=>fixture.expired=false)
  })
  if(!libraryOnly)await check('F1 未设置锁屏时禁止开启，验证后更新',async()=>{
    if(!modules)await click('device')
    await click('safe-lock');await text('无法验证')
    assert.equal(await p.locator('[data-action=safe-lock-set]').count(),0)
    await p.evaluate(()=>fixture.lock.available=true)
    await p.locator('#dialog [data-action=safe-lock]').click()
    await click('safe-lock-set');await text('离开时自动上锁')
    if(!modules)assert.equal(await p.locator('[data-action=privacy]').isDisabled(),true)
    await screen('lock')
    await click('safe-lock-set');await text('应用锁未开启');await close()
    if(!modules)assert.equal(await p.locator('[data-action=privacy]').isDisabled(),false)
  })
  if(!libraryOnly)await check('F3 记录与任务关联',async()=>{
    await click('safe-audit');await visible('[data-action=safe-event]');await text('已更新权限')
    await screen('audit')
    if(modules)await close()
    else{
      await click('safe-event',0);await visible('[data-action=lib-output]')
      assert.equal(await p.evaluate(()=>s.task.id),'task-0001')
      await click('back')
    }
  })
  if(!libraryOnly)await check('F4 升级确认、旧版与非私网地址',async()=>{
    await click('safe-health');await text('发现新版本');await screen('health')
    await click('safe-update');await text('example.ts.net/install')
    assert.equal(await p.evaluate(()=>fixture.calls.some(x=>x.method==='openUpdate')),false)
    await click('confirm');await p.waitForFunction(()=>fixture.calls.some(x=>x.method==='openUpdate'))
    await p.evaluate(()=>{s.info.url='https://external.example';fixture.health.compatible=false})
    await click('safe-health');await text('Codex 版本待核对')
    assert.equal(await p.locator('[data-action=safe-update]').count(),0)
    await p.evaluate(()=>{s.info.url=fixture.info.url;fixture.health.androidVersion='0.3.4'})
    await p.locator('#dialog [data-action=safe-health]').click();await text('版本一致');await close()
  })
  if(!libraryOnly)await check('F2 授权边界与确认收窄',async()=>{
    await click('safe-permissions')
    const blocked=p.locator('[data-action=safe-scope][data-key=project]')
    await blocked.waitFor()
    assert(await blocked.isDisabled())
    await screen('permissions')
    await click('safe-scope','mail')
    assert.equal(await p.evaluate(()=>fixture.permissions.enabled.mail),true)
    await click('confirm')
    await p.waitForFunction(()=>!fixture.permissions.enabled.mail)
    await visible('[data-action=safe-scope][data-key=mail][aria-checked=false]')
    if(!modules)assert.equal(await p.evaluate(()=>s.draft.source),null)
    await close()
  })
  await check('E3 断网、恢复、跨项目与去重',async()=>{
    const result=await p.evaluate(async()=>{
      const d=s.draft
      d.files=[{id:'item-A',name:'A.pdf',size:103},{id:'item-B',name:'B.pdf',size:102}]
      let failed=false,missing=false,wrong=false
      try{await Library.upload(d,d.projectId,s)}catch{failed=true}
      const receipt=Library.serialize(d)
      const persisted=JSON.parse(fixture.content).draft.files
      d.files=Library.restore({files:receipt})
      try{await Library.upload(d,d.projectId,s)}catch{missing=true}
      fixture.fail=false;d.files[1].id='item-B'
      const ids=await Library.upload(d,d.projectId,s)
      d.projectId='folder'
      try{await Library.upload(d,'folder',s)}catch{wrong=true}
      return {failed,receipt,persisted,missing,wrong,ids,uploads:fixture.calls.filter(x=>x.method==='upload').map(x=>x.params.id)}
    })
    assert.deepEqual(result.uploads,['item-A','item-B','item-B'])
    assert.deepEqual(result.ids,['upload-item-A','upload-item-B'])
    assert.equal(result.receipt[0].id,undefined)
    assert(result.failed&&result.wrong&&result.missing)
    if(!modules)assert.deepEqual(result.persisted,result.receipt)
  })
  if(!modules)await check('E3 应用重启、重选和仅补传一份',async()=>{
    await p.evaluate(()=>{
      s.draft={...initDraft(),prompt:'汇总这两份附件',projectId:'personal'}
      fixture.calls=[];fixture.fail=true
      addFiles([{id:'item-A',name:'材料A.pdf',size:2056},{id:'item-B',name:'资料B.pdf',size:5023}])
      go('home')
    })
    await click('send')
    await p.waitForFunction(()=>!s.submitting&&fixture.calls.filter(x=>x.method==='upload').length===2)
    assert.equal(await p.evaluate(()=>fixture.calls.some(x=>x.params.path==='/v1/tasks')),false)
    const draft=await p.evaluate(()=>{
      sessionStorage.setItem('mock-draft',fixture.content)
      return JSON.parse(fixture.content).draft
    })
    assert.equal(draft.files[0].uploadId,'upload-item-A')
    assert.equal(draft.files[1].uploadId,undefined)
    assert(draft.files.every(f=>!f.id&&!f.uri))
    await p.reload()
    await visible('[data-action=lib-reselect]')
    await text('已上传');await text('需重新选择')
    await click('send')
    assert.equal(await p.evaluate(()=>fixture.calls.some(x=>x.method==='upload'||x.params.path==='/v1/tasks')),false)
    await p.evaluate(()=>fixture.fail=false)
    await click('lib-reselect',1);await text('待上传')
    await click('send')
    await p.waitForFunction(()=>s.page==='detail'&&!s.submitting)
    const sent=await p.evaluate(()=>({
      uploaded:fixture.calls.filter(x=>x.method==='upload').map(x=>x.params.id),
      tasks:fixture.calls.filter(x=>x.params.path==='/v1/tasks').map(x=>x.params.body.uploadIds)
    }))
    assert.deepEqual(sent,{uploaded:['item-B'],tasks:[['upload-item-A','upload-item-B']]})
  })
  if(!modules)await check('E1 草稿引用保护、撤销授权后丢弃迟到响应',async()=>{
    await click('back')
    await p.evaluate(()=>{s.draft.files=[{name:'材料清单.pdf',uploadId:'file-0002',uploadProject:'personal',size:56000}]})
    await click('office');await click('lib-open');await text('材料清单.pdf')
    await click('lib-file',1)
    assert.equal(await p.locator('[data-action=lib-remove]').count(),0)
    await close()
    await p.evaluate(()=>fixture.hold='/v1/library')
    await click('lib-open')
    await p.waitForFunction(()=>typeof fixture.deliver==='function')
    await p.evaluate(()=>{securePause(401);paint();fixture.deliver()})
    await p.locator('#overlay').waitFor({state:'hidden'})
    assert.equal(await p.locator('[data-action=lib-file]').count(),0)
    assert.equal(await p.evaluate(()=>s.revoked),true)
  })
  assert.deepEqual(pageErrors,[])
  console.log('安卓资料和安全交互 '+seen.length+' 项通过',seen.join(' / '))
}catch(error){
  console.error('已完成',seen,'浏览器异常',pageErrors)
  throw error
}finally{await browser.close()}
