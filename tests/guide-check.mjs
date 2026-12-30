import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const sections=['pc','get','join','pair','check','usage','upgrade','tasks','files','security','drafts','workspace','editions','power','display','assistant','help']
const counts=[2,0,0,4,0,3,6,1,3,4,3,2,3,2,3,4,0]
const imageCount=counts.reduce((a,b)=>a+b,0)
const widths=[320,390,412,540,640,768,1024,1440]
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_LIB||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const chrome=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true})
try{
  for(const width of widths){
    const tab=await chrome.newPage({viewport:{width,height:width<=390?720:900},reducedMotion:'reduce'})
    const errors=[]
    tab.on('pageerror',e=>errors.push(e.message))
    await tab.route(/^https?:/,r=>{errors.push('离线教程意外联网');return r.abort()})
    await tab.goto(new URL('../第一次使用.html',import.meta.url).href)
    const result=await tab.evaluate(async()=>{
      await Promise.all(Array.from(document.images,img=>img.decode()))
      const chapters=Array.from(document.querySelectorAll('main>section'))
      const links=Array.from(document.querySelectorAll('#contents a'))
      const toc=links.map(a=>a.hash.slice(1))
      const anchors=Array.from(document.querySelectorAll('a[href^="#"]'))
      const wrongLink=anchors.filter(a=>!a.innerText.trim()||!document.getElementById(a.hash.slice(1)))
      const duplicateIds=[...document.querySelectorAll('[id]')].filter(n=>document.getElementById(n.id)!==n)
      const unsafe=[...document.querySelectorAll('script,iframe,object,embed,a[href]:not([href^="#"]):not([href^="https://"])')]
      const boxes=Array.from(document.querySelectorAll('details'))
      const figures=Array.from(document.images)
      const issues=[]
      if(!document.querySelector('header a[href="#contents"]')?.getClientRects().length)issues.push('顶栏不能返回目录')
      for(const link of links)if(link.clientHeight<44)issues.push('目录点击区偏小 '+link.hash)
      const checkFit=mode=>{
        if(document.documentElement.scrollWidth>innerWidth)issues.push(mode+' 页面横向溢出')
        for(const el of document.querySelectorAll('header,.bar,nav,main,section,article,.contents,details,summary,img,figure,.box,.wf-grid,.ug-grid')){
          const box=el.getBoundingClientRect()
          if(box.width&&(box.x<-1||box.right>innerWidth+1||el.scrollWidth>el.clientWidth+1))issues.push(mode+' '+(el.id||el.className||el.tagName))
        }
      }
      checkFit('初始')
      const zooms=boxes.filter(d=>d.querySelector('summary img'))
      for(const d of boxes)if(!d.open)d.querySelector('summary').click()
      checkFit('展开')
      for(const img of figures){
        if(!img.naturalWidth||!img.clientWidth||!img.alt.trim()||!img.src.startsWith('data:image/png;base64,'))issues.push('图片缺失 '+img.alt)
        const w=img.clientWidth,h=img.clientHeight
        if(Math.abs(h-w*img.naturalHeight/img.naturalWidth)>4)issues.push('全图比例 '+img.alt)
      }
      for(const link of anchors){
        link.click()
        if(location.hash!==link.hash)issues.push('锚点跳转失败 '+link.hash)
      }
      for(const d of boxes)if(d.open)d.querySelector('summary').click()
      checkFit('收起')
      return {sections:chapters.map(n=>n.id),toc,counts:chapters.map(n=>n.querySelectorAll('img').length),
        titles:chapters.map(n=>n.querySelector('h2').textContent.slice(0,2)),visibleTitle:document.title,
        bad:wrongLink.length+duplicateIds.length+unsafe.length+boxes.filter(d=>d.open).length,
        debug:/127\.0\.0\.1|localhost|43127|43128|0\.2\.2|0\.3\.5|0\.7\.0/.test(document.body.textContent),
        missing:['0.8.0','0.5.1','仅本地识别','发到电脑识别','核对并重新处理','释放历史上传副本','设置备份与换机','定时任务','登录 Windows 时启动','成品版本与对比','全屏听写','定时与多步任务','邮件工作台','个人偏好','确认应用设置','4.5 秒'].filter(term=>!document.body.textContent.includes(term)),
        images:figures.length,anchors:anchors.length,zooms:zooms.length,issues}
    })
    assert.deepEqual(result.sections,sections)
    assert.deepEqual(result.toc,sections)
    assert.deepEqual(result.titles,sections.map((_,i)=>String(i+1).padStart(2,'0')))
    assert.match(result.visibleTitle,/0\.5\.1/)
    assert.deepEqual(result.missing,[])
    assert.deepEqual(result.counts,counts)
    assert.equal(result.images,imageCount)
    assert.equal(result.zooms,imageCount-9)
    assert.equal(result.bad,0)
    assert.equal(result.debug,false)
    assert.deepEqual(result.issues,[],width+' 像素布局、图片与链接')
    assert.deepEqual(errors,[])
    console.log('图文教程通过',width+' px',result.images+' 张图',result.anchors+' 个页内链接',result.zooms+' 张可展开截图')
    await tab.close()
  }
}finally{await chrome.close()}
