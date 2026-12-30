'use strict'
const el=id=>document.getElementById(id)
const nonce=document.querySelector('meta[name="console"]').content
let state={},expiry=0,stopped=false,pollTimer,refreshing=false,noticeTimer,opened=false
const api=async(action,id,settings)=>{
 const res=await fetch('/control',{method:'POST',cache:'no-store',headers:{'content-type':'application/json','x-local-ui':nonce},body:JSON.stringify({action,id,settings})})
 if(!res.ok)throw Error('操作未完成，请刷新页面后再试')
 return res.json()
}
function toast(text){clearTimeout(noticeTimer);el('notice').textContent=text;el('notice').hidden=false;noticeTimer=setTimeout(()=>el('notice').hidden=true,4500)}
const accessSheet=el('accessSheet')
const accessFields={folder:'accessFolder',project:'accessProject',mail:'accessMail',calendar:'accessCalendar',desktop:'accessDesktop'}
let editing=null
async function editAccess(device){
 if(editing)return
 editing=device
 try{
   const {settings,office,enabled,available}=await api('access',device.id)
   if(editing!==device||!state.devices?.some(d=>d.id===device.id))throw Error()
   for(const [key,id] of Object.entries(accessFields)){
     const field=el(id)
     if(field.type==='checkbox')field.checked=settings[key]
     else field.value=settings[key]
   }
   el('accessDevice').textContent=device.name+' · '+device.id.slice(0,6)
   const providers=[office.google?'Google':'',office.microsoft?'Microsoft':''].filter(Boolean)
   el('accountState').textContent=providers.length?'已找到授权文件 · '+providers.join('、')+'。有效性以读取结果为准。':'尚无本机授权文件，可先分享邮件或日历文件。'
   el('limited').textContent=Object.keys(enabled).some(k=>available[k]&&!enabled[k])?'这台手机另有关掉的权限。如需使用，请同时在手机开启。':''
   el('accessError').textContent=''
   accessSheet.showModal()
 }catch{editing=null;toast('暂时无法读取权限，请检查中转版本和配对状态')}
}
el('saveAccess').onclick=async()=>{
 if(!editing)return
 const settings={}
 for(const [key,id] of Object.entries(accessFields)){
   const field=el(id)
   settings[key]=field.type==='checkbox'?field.checked:field.value.trim()
 }
 const device=editing
 el('saveAccess').disabled=true
 try{
   const result=await api('saveAccess',device.id,settings)
   if(!result.ok)throw Error(result.error||'请核对目录和手机状态')
   if(device===editing)accessSheet.close()
   toast('已保存，请在手机重新检查连接')
 }catch(e){el('accessError').textContent=e.message}
 finally{el('saveAccess').disabled=false}
}
el('cancelAccess').onclick=()=>accessSheet.close()
accessSheet.onclose=()=>{
 editing=null
 el('accessDevice').textContent=el('accessFolder').value=el('accessProject').value=''
}
const wait=['正在连接','准备私网连接','正在与 Tailscale 协商，首次连接可能需要一点时间。','等待连接']
const views={
 starting:wait,connecting:wait,certificate:['正在连接','正在准备 HTTPS 证书','正在为这台电脑的私网地址申请证书，请保持联网。','等待证书'],
 login:['首次连接','在外面，也能用家里的 Codex','用你手机将要使用的同一账号登录 Tailscale，确认添加 suixing-home。无需数据线。','连接私网'],
 approve:['待批准','确认这台新设备','请在 Tailscale 设备列表批准本机 suixing-home。','查看设备'],
 dns:['需要设置','开启私网 HTTPS','在 DNS 页开启 MagicDNS 和 HTTPS Certificates。只有你能批准这项账号设置。','打开 DNS 设置'],
 certwait:['暂未就绪','证书还未签发','请检查 DNS、HTTPS 证书设置和电脑网络。约 90 秒后自动重试。','检查设置'],
 ready:['私网已就绪','手机可以连接了','打开手机上的 Tailscale，确认使用同一账号。已安装随行助手的手机可以直接配对。','生成配对码'],
 integrity:['文件校验异常','请重新解压完整包','未能核对私网组件，接入已停止。','重新检查'],
 disconnected:['已停止','电脑已停止接单','重新双击“启动随行助手.cmd”即可再次开启。','已退出'],
 failed:['暂时离线','尚未连上私网','检查网络和 Tailscale 的可用性，然后重新连接。','重新连接']
}
function hideQR(){
 el('popup').close();expiry=0;el('matrix').width=0;el('pin').textContent='';el('address').textContent='';opened=false
}
function draw(data){
 const canvas=el('matrix'),n=data.length,sz=8
 canvas.hidden=!n;canvas.width=canvas.height=(n+8)*sz
 const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='#091527'
 data.forEach((line,y)=>[...line].forEach((v,x)=>{if(v==='1')c.fillRect((x+4)*sz,(y+4)*sz,sz,sz)}))
}
function paint(){
 const s=state,phase=s.phase,v=views[phase]||views.failed,ready=phase==='ready'
 el('label').textContent=v[0];el('title').textContent=v[1];el('desc').textContent=v[2];el('link').textContent=v[3]
 el('dot').className=ready?'green':''
 el('link').disabled=v===wait||phase==='certificate'||stopped||ready&&(!s.version||s.paused)
 el('retry').hidden=stopped||!views[phase]||ready;el('retry').disabled=!!s.active
 el('note').textContent=ready?s.address:['login','dns','certwait'].includes(phase)?'签发证书时，设备完整域名会进入公开的证书透明度日志。私网服务不会对公网开放。':''
 el('apk').disabled=!ready;el('invite').disabled=!ready||!s.version||s.paused
 el('model').textContent=s.version?'ChatGPT · '+s.version.replace('codex-cli ','')+(s.compatible===false?' · 协议待核对':''):'待检查'
 el('jobs').textContent=stopped?'已退出':s.paused?'已暂停':s.active?'执行中 · 排队 '+s.queued:'空闲'
 el('pause').textContent=s.paused?'恢复':'暂停'
 el('startupRow').hidden=typeof s.startOnLogin!=='boolean'
 el('startup').setAttribute('aria-checked',String(!!s.startOnLogin))
 el('power').setAttribute('aria-checked',String(!!s.awake))
 const box=el('devices')
 el('staleRow').hidden=!s.unpaired;el('stale').textContent='已解除手机的旧数据 '+(s.unpaired||0)+' 条'
 el('accessHelp').hidden=!s.devices?.length
 if(editing&&!s.devices?.some(d=>d.id===editing.id)){
   if(accessSheet.open)accessSheet.close()
   editing=null
 }
 if(box.dataset.list!==JSON.stringify(s.devices)){
   box.replaceChildren()
   box.dataset.list=JSON.stringify(s.devices)
   for(const d of s.devices||[]){
     const cell=document.createElement('div'),title=document.createElement('span'),btn=document.createElement('button')
     cell.className='row';title.textContent=d.name+' · '+d.id.slice(0,6);btn.className='text red';btn.textContent='撤销'
     btn.onclick=()=>{if(confirm('撤销这台手机的授权并停止它未完成的任务？它的历史数据会留在电脑，撤销后可另行清理。'))act('revoke',d.id)}
     const permissions=document.createElement('button')
     permissions.className='text';permissions.textContent='权限'
     permissions.onclick=()=>editAccess(d)
     cell.append(title,permissions,btn);box.append(cell)
   }
 }
 if(opened&&(!ready||expiry&&s.expires!==expiry))hideQR()
 if(stopped)document.querySelectorAll('button').forEach(b=>b.disabled=true)
}
async function refresh(){
 clearTimeout(pollTimer)
 if(stopped||refreshing)return
 refreshing=true
 try{state=await api('state');paint()}
 catch{el('label').textContent='本机服务连接中断';if(opened)hideQR();el('invite').disabled=el('link').disabled=el('apk').disabled=true}
 finally{refreshing=false;if(!stopped&&!document.hidden)pollTimer=setTimeout(refresh,opened?1500:state.phase==='ready'?7000:3000)}
}
async function act(a,id){
 try{
  if(a==='startup'){
    if(typeof state.startOnLogin!=='boolean')return
    if(!state.startOnLogin&&!confirm('登录本人 Windows 账号后自动启动中转？将在当前用户的启动目录创建随行助手启动项，关闭开关即可移除。'))return
    a=state.startOnLogin?'startupOff':'startupOn'
  }
  if(a==='purge'&&!confirm('永久删除已解除配对手机留下的任务、附件、成品和提醒？仍在配对的手机不受影响，删除后无法恢复。'))return
  if(a==='stop'&&!confirm('停止电脑服务？正在进行的任务也会中断。'))return
  if(a==='link'){
    const phase=state.phase
    if(phase==='ready')a='invite'
    else if(['login','approve','dns','certwait'].includes(phase)){
      const popup=window.open('about:blank','_blank')
      try{
       const dest=phase==='login'?(await api('login')).link:'https://login.tailscale.com/admin/'+(phase==='approve'?'machines':'dns')
       if(!dest)throw Error()
       if(popup){popup.opener=null;popup.location.replace(dest)}else location.assign(dest)
      }catch{popup?.close();toast('请刷新控制台，再次连接')}
      return
    }else a='retry'
  }
  if(a==='pause'&&state.paused)a='resume'
  const data=await api(a,id)
  if(a==='stop'){stopped=true;state={phase:'disconnected'};paint();return}
  if(a==='apk'||a==='invite'){
    const install=a==='apk'
    expiry=data.expires||0;state.expires=expiry
    el('qrTitle').textContent=install?'安装随行助手':'在助手里扫码'
    el('qrHint').textContent=install?'在手机相机或浏览器扫码，仅限本人私网。':'打开随行助手扫码，或在手机输入下方地址及配对码。'
    draw(data.qr);el('address').textContent=data.address;el('pin').textContent=data.code||''
    el('dismiss').textContent=install?'完成':'关闭并作废'
    opened=true;tick();el('popup').showModal()
  }
  await refresh()
 }catch(e){toast('操作失败，请确认登录与网络后刷新控制台')}
}
function tick(){
 const sec=Math.max(0,Math.ceil((expiry-Date.now())/1000))
 if(expiry&&!sec)hideQR()
 el('timer').textContent=expiry?'剩余 '+sec+' 秒，仅可使用一次，请勿转发':'此码只下载应用，不会绑定设备'
}
function dismiss(){if(expiry)api('cancel').catch(()=>{});hideQR()}
el('dismiss').onclick=dismiss
el('popup').oncancel=e=>{e.preventDefault();dismiss()}
for(const id of ['link','check','pause','retry','power','startup','stop','apk','invite','purge'])el(id).onclick=()=>act(id)
setInterval(()=>{if(opened)tick()},1000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();else{clearTimeout(pollTimer);if(expiry)dismiss()}})
refresh()
