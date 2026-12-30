'use strict';
const $ = id => document.getElementById(id);
const enc = encodeURIComponent;
const esc = s => String(s ?? '').replace(/[<>"'&]/g, c => ({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'})[c]);
const uuid = () => {
  const a = crypto.getRandomValues(new Uint8Array(16));
  a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
  return Array.from(a,(b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
};
const methods = {
  inspect:['问答','spark'],document:['做文档','file'],develop:['开发','code'],email:['写邮件','mail'],calendar:['排日程','cal']
};
const templates={
  document:'请按资料中的要求整理文档，列出重点和待确认事项。\n',
  email:'请根据原邮件起草简短、礼貌的回复，只生成草稿。\n',
  develop:'请在项目副本中完成以下修改，运行相关测试并说明结果。\n',
  inspect:'请列出项目中可用的资料，并用一句话介绍每份资料。'
};
const usbAddress='http://127.0.0.1:43127';
const voiceLanguages={'zh-CN':'普通话','en-US':'英语',system:'跟随系统'};
const states = {
  queued:['排队中','busy'],running:['执行中','busy'],waiting:['待确认','warn'],validating:['核对中','busy'],stopping:['停止中','warn'],
  completed:['已完成','ok'],interrupted:['已停止',''],blocked:['已暂停','warn'],failed:['未完成','err'],needs_review:['待核查','warn']
};
const busy = t=>['queued','running','validating','stopping'].includes(t.state);
const review = t=>['waiting','needs_review','blocked'].includes(t.state);
const initDraft = ()=>({projectId:'',action:'inspect',prompt:'',format:'docx',files:[],source:null,sourceName:'',pending:null});
function model(){
  return {info:{},status:null,page:'home',origin:'home',online:false,projects:[],tasks:[],task:null,filter:'all',draft:initDraft(),
    follow:{},syncing:false,submitting:false,active:true,reminders:[],office:null,reminder:false,ready:false,refresh:0,
    quiet:0,failures:0,revoked:false,revision:0,lastResume:0,reply:null,query:'',network:null,synced:0,forbidden:false,
    voicePrefs:{language:'zh-CN',offline:false},dictation:null,recognizing:false};
}
let s = model(), serial=0, shade=null, toastTimer,pollTimer,saveTimer;
const calls=new Map();
function native(method,params={}){
  return new Promise((resolve,reject)=>{
    if(!window.Native?.postMessage){reject(Error('请在随行助手安卓应用内使用'));return}
    const id=String(++serial);
    const timer=setTimeout(()=>{calls.delete(id);reject(Error('等待超时，请检查电脑是否在线'))},['upload','exportPrefs','importPrefs'].includes(method)?300000:['download','scan','pick','voice'].includes(method)?180000:65000);
    calls.set(id,{resolve,reject,timer});
    try{window.Native.postMessage(JSON.stringify({id,method,params}))}catch(e){clearTimeout(timer);calls.delete(id);reject(e)}
  })
}
window.onNativeMessage = raw => {
  const m=typeof raw==='string'?JSON.parse(raw):raw;
  if(m.event){eventFromAndroid(m.event,m.data||{}).catch(showError);return}
  const c=calls.get(String(m.id)); if(!c)return;
  calls.delete(String(m.id)); clearTimeout(c.timer);
  if(m.error)c.reject(Object.assign(Error(String(m.error)),{status:m.status,data:m.data}));
  else c.resolve(m.result);
};
async function api(path,body){
  const session=s;
  try{return await native('request',{path:'/v1/'+path,method:body===undefined?'GET':'POST',body})}
  catch(e){
    if(s===session&&path!=='unpair'&&(e.status===401||e.status===403&&['status','projects','tasks?summary=1'].includes(path)))securePause(e.status);
    throw e
  }
}
function tapFeedback(kind='selection'){
  if(s.info.haptic&&s.active&&!document.hidden)native('haptic',{kind}).catch(()=>{})
}
function toast(msg,delay=3000){
  if(!msg)return;
  clearTimeout(toastTimer);$('toast').textContent=String(msg).slice(0,260);$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,delay);
}
function showError(e){toast(e.message||'操作没有完成，请稍后再试',4000)}
function project(){return s.projects.find(p=>p.id===s.draft.projectId)}
function nameOf(id){return s.projects.find(p=>p.id===id)?.name||'项目'}
const idOf=t=>t?.id||t?.taskId;
const taskPath=t=>'tasks/'+enc(idOf(t));
function dt(v,full=false){
  const d=new Date(v);if(!v||isNaN(d))return '';
  const pad=n=>String(n).padStart(2,'0');
  const date=d.toDateString()===new Date().toDateString()?'今天':(d.getMonth()+1)+'月'+d.getDate()+'日';
  return (full||date!=='今天'?date+' ':'')+pad(d.getHours())+':'+pad(d.getMinutes());
}
function size(n){return !Number.isFinite(n)||n<0?'':n>1048575?(n/1048576).toFixed(1)+' MB':n>1023?Math.round(n/1024)+' KB':n+' B'}
function badge(t){const [label,cls]=states[t.state]||['待核实','warn'];return `<span class="badge ${cls}">${label}</span>`}
function tile(key){return `<span class="tile ${esc(key)}">${tileGlyph(methods[key]?.[1]||({review:'shield',reminder:'bell'})[key]||key,26)}</span>`}
function icon(action,svg,label,key=''){return `<button type="button" data-action="${action}" data-key="${esc(key)}" aria-label="${esc(label)}" class="icon">${ic(svg)}</button>`}
function btn(action,label,cls='text',key=''){return `<button type="button" class="${cls}" data-action="${action}" data-key="${esc(key)}">${label}</button>`}
function section(title,extra=''){return `<div class="section"><h2>${esc(title)}</h2>${extra}</div>`}
function empty(svg,title,desc='',extra=''){return `<div class="empty">${tile(svg)}<h3>${esc(title)}</h3>${desc?`<p>${esc(desc)}</p>`:''}${extra}</div>`}
function dataSave(){
  const d=s.draft;
  return JSON.stringify({resumeIds:s.resumeIds||{},shelf:Drafts.snapshot(),dictationCache:s.dictationCache||'',restricted:s.revoked?401:s.forbidden?403:0,draft:{...d,files:Library.serialize(d)},lost:Library.lost(d),follow:s.follow,personalPrefs:s.personalPrefs||'',design5:Design5.snapshot(),chat5:Chat5.snapshot(),appearance:StylePro.snapshot(),voicePro:VoicePro.snapshot(),migrated:s.migrated,voicePrefs:s.voicePrefs});
}
let saver=Promise.resolve();
function saveNow(){
  clearTimeout(saveTimer);
  if(!s.ready||!s.info.paired)return;
  const value=dataSave(),session=s;
  if(value===session.queuedDraft)return saver;
  session.queuedDraft=value;
  saver=saver.catch(()=>{}).then(()=>native('saveDraft',{value}));
  saver.catch(()=>{
    if(session===s&&session.queuedDraft===value){delete session.queuedDraft;toast('本机草稿未能保存')}
  });return saver;
}
function saveSoon(){clearTimeout(saveTimer);saveTimer=setTimeout(saveNow,550)}
function openDialog(title,html,callback){
  shade=callback||true;
  $('dialog').innerHTML=`<div class="spread"><h2 id="dialog-title">${esc(title)}</h2>${icon('close','x','关闭')}</div>${html}`;
  $('overlay').hidden=false;$('layout').setAttribute('aria-hidden','true');
  $('dialog').scrollTop=0;
}
function closeDialog(){
  $('overlay').classList.remove('immersive');Talk5.cancel();Drafts.cancel();
  Library.closePreview();
  VoicePro.closed();
  shade=null;$('dialog').innerHTML='';$('overlay').hidden=true;$('layout').removeAttribute('aria-hidden');
}
let revealTimer;
function hideCode(){
  clearTimeout(revealTimer);
  const el=$('pair-code'),btn=$('main').querySelector('[data-action="reveal"]');
  if(!el||!btn)return;
  el.type='password';btn.setAttribute('aria-label','显示配对码');btn.setAttribute('aria-pressed','false');btn.innerHTML=ic('eye',20)
}
function reveal(){
  const el=$('pair-code'),btn=$('main').querySelector('[data-action="reveal"]');
  if(!el||!btn)return;
  if(el.type!=='password')return hideCode();
  el.type='text';btn.setAttribute('aria-label','隐藏配对码');btn.setAttribute('aria-pressed','true');btn.innerHTML=ic('conceal',20);
  clearTimeout(revealTimer);revealTimer=setTimeout(hideCode,12000)
}
function securePause(status){
  Library.reset();
  if(s.info.watch)native('haltWatch').catch(()=>{});
  s.online=false;s.revoked=status===401;s.forbidden=status===403;saveNow();
  clearTimeout(pollTimer);s.refresh=0;s.revision++;
  s.tasks=[];s.task=null;s.office=null;s.reply=null;s.dictation=null;s.reminders=[];s.query='';s.page='home';
  if(shade)closeDialog();
  clearTimeout(toastTimer);$('toast').hidden=true;
  paint(true)
}
function gated(){return s.revoked||s.forbidden}
function accessPage(){
  const lost=s.revoked;
  $('main').className='locked';$('bar').className='topbar';
  update($('bar'),brand()+'<h1>随行助手</h1>'+icon('reload','refresh','重新检查'));
  update($('nav'),'');update($('dock'),'');
  update($('main'),`<section class="panel lock-panel stack">${tile('lock')}
    <h2>${lost?'设备授权已失效':'私网身份不符'}</h2>
    <p class="sub">${lost?'电脑未接受本机身份，内容已隐藏。确认电脑上的设备列表后，可清除配对并重新连接。':'请检查 Tailscale 是否使用原账号和原设备。恢复后手动重新检查，任务不会自动重发。'}</p>
    ${btn('diagnose',ic('wifi',18)+'连接诊断','light wide')}
    ${btn('unpair',lost?'清除配对':'解除配对','danger wide')}</section>`);
}
function confirmBox(title,message,yes,callback,danger=false){
  openDialog(title,`<p class="long sub">${esc(message)}</p><div class="row">${btn('close','取消','light grow')}${btn('confirm',esc(yes),danger?'danger grow':'primary grow')}</div>`,callback);
}
function update(node,html){if(node._html!==html){node.innerHTML=html;node._html=html}}
function connection(){
  const n=s.network;
  if(!n)return {label:'检查手机网络',kind:'wifi',help:'打开 Tailscale，确认手机和电脑登录的是同一账号。'};
  if(!n.connected)return {label:'手机未联网',kind:'alert',help:'请打开移动数据或 Wi-Fi，再尝试连接。'};
  return {label:n.cellular?'移动数据':n.wifi?'Wi-Fi':n.metered?'计费网络':'手机网络',kind:n.cellular?'cell':'wifi',
    help:!n.tailscaleInstalled?'若未安装 Tailscale，请先安装并登录。':!n.vpn?'尚未检测到 VPN，请检查 Tailscale 开关。':!n.validated?'系统暂未确认网络可用，请检查移动数据或 Wi-Fi。':'系统检测到 VPN，请在 Tailscale 中确认电脑在线。'};
}
function netHint(){
  const n=s.network,c=connection();
  return btn('diagnose',ic(c.kind,17)+esc(c.label)+(n?.connected?' · '+(n.vpn?'检测到 VPN':'检查 Tailscale'):'')+ic('right',14),'status-link')
}
function updateNetwork(n){
  s.network=n||null;
  if($('net-hint'))update($('net-hint'),netHint());
}
async function readNetwork(){
  const session=s;
  try{const n=await native('network');if(session===s)updateNetwork(n)}catch{}
}
function trouble(e){
  if(e.status===403)return '电脑拒绝了这台设备，请检查是否使用原来的 Tailscale 账号和手机。';
  if(e.status===401)return '配对码无效或过期，请在电脑重新生成。';
  if(e.status===429)return '请求频繁，请稍后再试。';
  if(e.status===503||e.status===502)return '电脑中转暂不可用，请在电脑检查随行助手是否运行。';
  if(/证书|TLS|SSL|安全连接/i.test(e.message))return '无法验证电脑证书，请核对地址和手机时间，暂时不要配对。';
  if(s.network&&!s.network.connected)return connection().help;
  if(!e.status)return '未能连接电脑，请核对私网地址、Tailscale 连接和电脑电源。';
  return '连接未完成，请检查电脑中转状态。'
}
function diagnostics(){
  const c=connection(),n=s.network;
  const local=s.info.paired?s.info.url===usbAddress:$('pair-url')?.value===usbAddress;
  const pc=s.revoked?'授权失效':s.forbidden?'身份不符':s.info.paired?(s.online?'上次已连通':'暂不可达'):'尚未配对';
  const row=(k,v)=>`<div class="spread kv"><span>${k}</span><b>${esc(v)}</b></div>`;
  openDialog('连接诊断',`<div class="stack diagnosis"><section>
    ${row('手机网络',c.label+(n?.metered?' · 计费':''))}
    ${row('系统 VPN',n?(n.vpn?'已检测到':'未检测到'):'未知')}
    ${row('Tailscale',n?(n.tailscaleInstalled?'已安装':'未发现'):'请手动检查')}
    ${row(local?'本机调试':'家里电脑',pc)}
    ${s.synced?row('上次同步',dt(s.synced,true)):''}
    </section><p class="sub">${local?'当前是本机调试地址。外出前请改用自己的 Tailscale 私网地址配对。':c.help+' 检测到的 VPN 也可能来自其他应用。'}</p>
    ${s.forbidden||s.revoked?'<p class="note">检查手机是否更换了账号或私网设备身份。需要重新配对时，请先在电脑核对旧设备。</p>':''}
    <p class="note">请保持电脑联网、唤醒并运行随行助手。网络恢复后只同步状态，未确认任务不会自动重发。</p>
    ${n?.tailscaleVisible?btn('open-tailscale','打开 Tailscale','light wide'):''}
    ${btn('check-connection',s.info.paired&&!s.revoked?'重新检查并连接':'重新检查网络','primary wide')}</div>`,{diagnostic:true});
}
function pairPage(){
  $('main').className='pairing';update($('bar'),'');update($('nav'),'');update($('dock'),'');
  update($('main'),`<div class="pairtop">${brand(33)}随行助手${btn('pair-help','连接帮助')}</div>
  <div class="pair-content"><div class="pair-intro">${devices()}<h1>连接家里的电脑</h1><p>两端用同一账号连接 Tailscale，<br>在外用手机流量也能交办任务。</p><div id="net-hint">${netHint()}</div></div>
  <form id="pair-form" class="panel pair-form" autocomplete="off">
  ${s.info.scan?btn('scan',ic('scan',20)+'扫描电脑配对码','light wide'):''}
  <label>电脑私网地址<input type="text" inputmode="url" enterkeyhint="next" id="pair-url" spellcheck="false" autocapitalize="off" maxlength="320" required placeholder="suixing-home.私网名.ts.net" value="${esc(s.info.url||'')}"></label>
  <div class="code-row"><label for="pair-code">一次性配对码</label><div class="code-box"><input type="password" inputmode="numeric" enterkeyhint="done" id="pair-code" autocomplete="off" required pattern="[0-9]{8}" maxlength="8" placeholder="电脑上显示的 8 位数字"><button type="button" data-action="reveal" aria-label="显示配对码" aria-pressed="false" class="icon">${ic('eye',20)}</button></div></div>
  <p class="error" id="pair-error" role="alert" hidden></p>
  <button class="primary" type="submit">连接电脑 ${ic('arrow',19)}</button></form></div>
  <div class="safe">${ic('lock',14)}仅扫描本人电脑生成的配对码，90 秒内有效</div>`);
}
function pairingHelp(){
  openDialog('连接帮助',`<div class="stack help">
    <section><h3>1　电脑连接私网</h3><p>在电脑的随行助手中点「连接私网」，按提示登录。保持电脑唤醒。</p></section>
    <section><h3>2　手机打开 Tailscale</h3><p>登录与电脑相同的账号，允许安卓 VPN 连接，打开开关。设备列表里应能看到家里的电脑。</p></section>
    ${s.network?.tailscaleVisible?btn('open-tailscale','打开 Tailscale','light wide'):''}
    <section><h3>3　扫码或手动填写</h3><p>电脑点「生成配对码」。用随行助手扫描配对二维码，核对地址再连接。安装包的下载二维码不能用来配对。也可填写电脑地址和 8 位短码。</p></section>
    <section><h3>4　试一次手机流量</h3><p>关闭 Wi-Fi，保持 Tailscale 开启，回到「设备」查看连接状态。无需连接数据线。</p></section>
    ${btn('diagnose',ic('wifi',18)+'连接诊断','primary wide')}
    <section class="legacy"><h3>本机调试</h3><p>仅用于电脑旁的已授权测试设备，外出无需设置。</p>${btn('usb','填入 USB 调试地址','text')}</section>
  </div>`);
}
function header(){
  const page=s.page;
  let title=({tasks:'我的任务',office:'办公',device:'我的电脑',detail:'任务详情',reminders:'提醒',inbox:s.office?.kind==='mail'?'选择邮件':'选择日程'})[page];
  const sub=['detail','reminders','inbox'].includes(page);
  const up=s.online;
  $('bar').className=sub?'subbar':'topbar';
  return `${sub?icon('back','back','返回'):page==='home'?brand():''}<h1>${title||'随行助手'}</h1>
  ${page==='home'?btn('device',`<span class="dot ${up?'green':'red'}"></span>${up?'电脑已连接':s.connecting?'正在连接':'连接中断'}`,'link-state')+icon('reminders','bell','提醒'):icon('reload','refresh','刷新')}`;
}
function nav(){
  const count=s.tasks.filter(review).length;
  if(['detail','reminders','inbox'].includes(s.page))return '';
  return [['home','compose','交办'],['tasks','tasks','任务'],['office','bag','办公'],['device','pc','设备']].map(([id,svg,label])=>`<button data-action="${id}" aria-current="${s.page===id?'page':'false'}" class="${s.page===id?'sel':''}"><i>${(s.page===id?glyph:ic)(svg,25)}</i>${label}${id==='tasks'&&count?`<span class="count">${Math.min(99,count)}</span>`:''}</button>`).join('');
}
function banners(){
  let a='';
  if(s.revoked)a=`<div class="banner">${ic('alert',18)}<span class="grow">设备授权已失效，请重新配对。</span>${btn('unpair','清除配对')}</div>`;
  else if(s.forbidden)a=`<div class="banner">${ic('shield',18)}<span class="grow">私网身份不符，请检查 Tailscale。</span>${btn('diagnose','诊断')}</div>`;
  else if(s.connecting)a=`<div class="banner">${ic('wifi',18)}<span class="grow">正在连接家里电脑，可以先写要求。</span></div>`;
  else if(!s.online)a=`<div class="banner">${ic('alert',18)}<span class="grow">电脑暂不可达，任务不会自动发送。</span>${btn('diagnose','诊断')}${btn('reload','重连')}</div>`;
  else if(s.status?.paused)a=`<div class="banner">${ic('stop',17)}电脑已暂停接单，请在电脑端恢复。</div>`;
  if(s.status?.mode==='demo')a+=`<div class="banner info">${ic('pc',17)}演示模式 · 不调用模型</div>`;
  return a
}
function taskList(tasks){
  return `<div class="list">${tasks.map(t=>`<button type="button" class="entry" data-action="task" data-key="${esc(idOf(t))}">${tile(t.action)}
    <span class="grow"><b class="one">${Chat5.label(t)}</b><small class="one">${t.queuePosition?esc("第 "+t.queuePosition+" 位 · "+t.waitReason):esc(nameOf(t.projectId))+" · "+dt(t.updatedAt||t.createdAt)}</small></span>${badge(t)}</button>`).join('')}</div>`;
}
function recent(){
  const visible=Chat5.order(s.tasks);return visible.length?taskList(visible.slice(0,4)):`<div class="list"><button class="entry example" data-action="quick" data-key="inspect">${tile('spark')}<span class="grow"><b>试试第一个任务</b><small>让助手介绍当前项目里的资料</small></span>${ic('right',18)}</button></div>`;
}
function home(){
  const d=s.draft,p=project();
  const hint=({inspect:'想让电脑帮你做什么？',develop:'描述想改的功能和需要运行的测试…',document:'描述文档要求，或添加参考资料…',email:'粘贴邮件内容，说说你想怎么回…',calendar:'写下日期、时间、地点和日程安排…'})[d.action];
  const pending=s.draft.pending;
  const next=s.reminders.find(x=>!x.done&&+new Date(x.at)<=Date.now());
  return `${banners()}
  <section class="hero"><div class="row">${StylePro.greeting()}
  ${btn('project',ic('folder',16)+`<span class="one">${esc(p?.name||'选项目')}</span>`+ic('down',15),'project')}</div>
  <div class="composer">
  ${s.status?.mode==='live'&&d.projectId==='assistant-lab'?'<div class="banner">试验项目可能附带样本。日常任务请切到个人办公。</div>':''}
  ${pending?`<div class="banner"><span class="grow">上次提交未确认，请核对发送状态。</span>${btn('resolve','核对')}</div>`:''}
  <div class="row mode">${btn('action',ic(methods[d.action][1],16)+methods[d.action][0]+ic('down',14),'light')}
  ${d.action==='document'?`<select aria-label="输出格式" id="format">${[['docx','Word'],['xlsx','Excel'],['pptx','PPT'],['md','Markdown'],['txt','文本']].map(([f,n])=>`<option value="${f}" ${f===d.format?'selected':''}>${n}</option>`).join('')}</select>`:''}
  <span id="limit"></span><button type="button" data-action="clear-template" class="text" id="clear-template" hidden>清空模板</button>${pending?'':icon('expand','expand','展开编辑')}</div>
  ${d.source?`<div class="chip">${ic(d.source.kind==='mail'?'mail':'cal',16)}<span class="one grow">${esc(d.sourceName)}</span>${icon('no-source','x','移除引用')}</div>`:''}
  ${d.localScan?`<div class="banner info">仅本地识别 · 文件发到电脑处理，请保留「仅本地识别」字样。</div>`:''}${Assistant5.use(d)}${Files5.entry(d)}${Library.chips(d)}
  <textarea id="prompt" maxlength="12000" aria-label="任务要求" placeholder="${hint}" ${pending?'readonly':''}>${esc(d.prompt)}</textarea>
  <div id="prompt-note" class="dictation" hidden></div>
  <div class="spread"><div class="row"><button data-action="attach" class="icon attach" aria-label="添加附件">${ic('pin',23)}</button>
  ${btn('voice',ic('mic',19)+'说一句','voice')}${VoicePro.button()}</div>
  <button class="send" data-action="send" aria-label="发送任务" id="send">${ic('send',23)}</button></div>
  </div></section>
  <div class="ds-line">${Drafts.entry()}${Talk5.desk()}${Flow5.button()}${btn('d5-full',ic('wave',16)+'全屏听写','text ds-open')}</div>
  ${Design5.cards(next?section('到期提醒')+`<button class="panel row wide" data-action="reminders">${tile('reminder')}<span class="one grow">${esc(next.title)}</span>${ic('right',16)}</button>`:'',`${section('最近任务',btn('tasks','全部 '+ic('right',16)))}<div id="recent">${recent()}</div>`)}`;
}
function setEnabled(){
  if($('send')){
    $('send').disabled=s.submitting||!s.draft.prompt.trim()||!s.online||!project()||!!s.status?.paused||!!s.draft.pending;
    $('limit').textContent=s.submitting?'正在提交…':s.draft.prompt.length>10800?s.draft.prompt.length+'/12000':'';
    $('prompt').readOnly=!!s.draft.pending||s.submitting;
    $('clear-template').hidden=!pristineTemplate()||!!s.draft.pending||s.submitting;
  }
}
function taskPage(){
  const filters=[['all','全部'],['active','进行中'],['review','待确认'],['done','已结束']];
  return banners()+`<div class="row search">${ic('search',20)}<input id="task-search" aria-label="搜索任务" maxlength="100" placeholder="搜索最近任务或项目" autocomplete="off" enterkeyhint="search" value="${esc(s.query)}">${icon('clear-search','x','清空搜索')}</div>
    <div class="filters">${filters.map(([id,label])=>btn('filter',label,s.filter===id?'sel':'',id)).join('')}</div>
    ${Chat5.groups()}<div id="matches">${matches()}</div>${Library.historyButton()}`;
}
function matches(){
  const q=s.query.trim().toLowerCase();
  const items=Chat5.order(s.tasks).filter(t=>s.filter==='all'||s.filter==='active'&&busy(t)||s.filter==='review'&&review(t)||s.filter==='done'&&!busy(t)&&!review(t))
    .filter(t=>!q||[Chat5.title(t),Array.from(t.prompt.slice(0,200)).slice(0,100).join(''),methods[t.action]?.[0],nameOf(t.projectId)].some(x=>x?.toLowerCase().includes(q)));
  return (items.length?taskList(items):empty('tasks','暂无匹配任务',q?'可试试项目名或任务开头的关键词。':'切换分类或交办一个新任务。',q?btn('clear-search','清空搜索','light'):btn('home','交办任务','light')))+(q?'<div class="safe">仅在本机搜索最近 100 条任务的前 100 字、类型和项目名</div>':'');
}
function composeExpanded(){
  if(!draftGuard())return;
  const source=$('prompt'),el=source.value,a=source.selectionStart,b=source.selectionEnd;
  openDialog('编辑任务要求',`<div class="stack"><textarea id="editor" aria-label="编辑任务要求" maxlength="12000">${esc(el)}</textarea><div class="spread"><small id="editor-count">${el.length} / 12000</small>${btn('editor-done','完成','primary')}</div></div>`,{editor:true});
  $('editor').focus();$('editor').setSelectionRange(a,b);
}
const watchModes={off:'极致省电',smart:'智能跟进',fast:'实时跟进'};
function watchSettings(){
  const w=s.info.watch;
  if(!w)return '';
  return section('任务通知')+'<div class="list"><button class="entry" data-action="watch-config">'+tile('bell')+
    '<span class="grow"><b>'+esc(watchModes[w.mode])+'</b><small>'+(!w.allowed?'请点此开启通知':w.tracking?'正在跟进，结束后停止':'有任务时临时跟进')+'</small></span>'+ic('right',16)+'</button></div>';
}
function watchConfig(){
  const w=s.info.watch;
  openDialog('任务通知','<p class="sub">只检查任务状态，锁屏不展示正文。每次最长跟进一小时，系统省电策略可能延迟提醒。</p><div class="list">'+
    Object.entries(watchModes).map(([k,v])=>btn('watch-set','<span class="grow"><b>'+v+'</b><small>'+({off:'仅打开应用时查看进度',smart:'约 12–45 秒，按电量、流量和进度调整，结束即停止',fast:'约 4 秒检查一次，适合短时等待'})[k]+'</small></span>'+(w.mode===k?ic('check',18):''),'entry',k)).join('')+'</div>'+
    (!w.allowed?'<p class="note">选择智能或实时后请允许通知。若曾拒绝，可在系统设置中开启随行助手的全部任务通知。</p>':''));
}
function refreshWidget(){
  if(!s.info.widget5||gated()||!s.info.paired)return;
  native('widget',{online:!!s.online,states:s.tasks.slice(0,100).map(t=>t.state)}).catch(()=>{});
}
function trackTasks(force=false){
  const session=s,w=s.info.watch;
  if(!s.active||!w||!w.allowed||w.mode==='off'||gated()||!s.info.paired)return;
  const tasks=s.tasks.filter(t=>busy(t)||t.state==='waiting').map(t=>({id:idOf(t),state:t.state}));
  const key=tasks.map(t=>t.id).sort().join('/');
  if(!tasks.length){s.watchKey='';return}
  if(s.watchKey===key&&!force)return;
  s.watchKey=key;
  native('watch',{tasks}).then(v=>{if(session===s)s.info.watch=v}).catch(()=>{if(session===s)toast('跟进未能启动，请回应用查看进度')});
}
function devicePage(){
  function kv(label,val){return `<div class="spread kv"><span>${label}</span><span>${esc(val)}</span></div>`}
  const t=s.status||{};
  return banners()+`<div class="panel"><div class="row">${tile('pc')}<div class="grow"><h2>${esc(t.hostName||'我的电脑')}</h2><p class="note">${esc(s.info.url)}</p></div></div>
    <button class="diagnose-button wide" data-action="diagnose">${ic(connection().kind,18)}<span class="grow one">${esc(connection().label)} · ${s.online?'上次已连通':'未连通'}</span>连接诊断${ic('right',15)}</button>
    ${typeof s.info.privacy==='boolean'?`<button data-action="privacy" role="switch" aria-checked="${!!(s.info.privacy||s.info.appLocked)}" ${s.info.appLocked?'disabled':''} class="privacy wide"><span class="grow"><b>屏幕保护</b><small>${s.info.appLocked?'应用锁开启期间始终保护':'限制截屏、录屏和最近任务预览'}</small></span><i aria-hidden="true"></i></button>`:''}
    ${kv('中转版本',t.version||'未知')}${kv('执行方式',t.mode==='demo'?'演示模式':t.mode==='live'?'本机 Codex':'未知')}
    ${kv('交互会话',t.capabilities?.interactive?'已启用':'未启用')}${kv('桌面预览',t.capabilities?.desktop?'已启用':'未启用')}
    ${kv('安卓客户端',s.info.version||'未知')}</div>
    ${Design5.entry()}${Assistant5.prefs()}${StylePro.settings()}${watchSettings()}
    ${Library.entry()}
    ${Files5.usageEntry()}${Safety.entry()}${SettingsBackup.entry()}
    ${section('可用项目')}<div class="list">${s.projects.map(p=>`<button class="entry" data-action="project-id" data-key="${esc(p.id)}">${tile('folder')}<span class="grow"><b>${esc(p.name)}</b><small>${esc(p.description)}</small></span>${p.id===s.draft.projectId?ic('check'):ic('right',16)}</button>`).join('')||'<div class="entry">暂未取得可用项目</div>'}</div>
    ${section('语音输入')}<div class="list"><button class="entry" data-action="voice-config">${tile('mic')}<span class="grow"><b>听写偏好</b><small>${esc(voiceLanguages[s.voicePrefs.language])} · ${s.voicePrefs.offline?'优先离线':'系统默认识别'}</small></span>${ic('right',17)}</button>${VoicePro.settings()}</div>
    ${section('设备授权')}<div class="panel stack"><p class="note">后台跟进只查询状态。系统听写可能使用网络，发送前请检查姓名和数字。</p>${btn('unpair',ic('out',17)+'解除配对','danger wide')}</div>`;
}
function paint(reset=false){
  if(!s.info.paired){pairPage();return}
  if(gated()){accessPage();return}
  const el=document.activeElement;
  const marked=el?.id&&el.selectionStart!=null?{id:el.id,a:el.selectionStart,b:el.selectionEnd,top:el.scrollTop}:null;
  const scroll=$('main').scrollTop;
  $('main').className=s.page;
  update($('bar'),header());update($('nav'),nav());
  update($('main'),({home,tasks:taskPage,office:officePage,device:devicePage,detail:detailPage,reminders:reminderPage,inbox:inboxPage})[s.page]());
  update($('dock'),s.page==='detail'?followDock():'');
  setEnabled();showDictation();runClock();
  if(!reset&&marked&&$(marked.id)&&el!==$(marked.id)){
    const n=$(marked.id);n.focus({preventScroll:true});n.setSelectionRange(marked.a,marked.b);n.scrollTop=marked.top;
  }
  $('main').scrollTop=reset?0:scroll;
  if(reset&&s.page==='detail'&&$('current-turn')&&s.task?.history?.length){
    $('main').scrollTop=Math.max(0,$('current-turn').getBoundingClientRect().top-$('main').getBoundingClientRect().top-12);
  }
  Chat5.paintChat(reset);StylePro.arrive(reset);
}
function planPoll(){
  clearTimeout(pollTimer);
  if(!s.active||document.hidden||!s.ready||!s.info.paired||s.syncing||s.revoked||s.forbidden)return;
  const visible=s.tasks;
  const running=visible.some(busy),waiting=visible.some(t=>t.state==='waiting');
  if(s.online&&!running&&!waiting&&(!s.draft.pending||s.page==='detail'||(s.pendingChecks||0)>=3))return;
  const delay=!s.online?[15000,30000,60000,120000][Math.min(3,Math.max(0,s.failures-1))]:
    s.page==='detail'&&busy(s.task)&&['inspect','email'].includes(s.task.action)&&
      (s.status?.capabilities?.streaming||s.status?.capabilities?.interactive||s.status?.mode==='demo'&&s.info.watch)?
      [850,1500,5000,12000][Math.min(3,s.quiet)]:running?[3000,5000,8000,12000][Math.min(3,s.quiet)]:12000;
  pollTimer=setTimeout(()=>{if(s.active&&!document.hidden)sync(false,true)},delay);
}
function resumeSync(){
  if(!s.ready||!s.info.paired||!s.active||document.hidden||gated())return;
  const now=Date.now();
  if(s.online&&now-s.lastResume<1000){planPoll();return}
  if(s.syncing){s.refresh=2;return}
  s.lastResume=now;sync(true)
}
function rowsChanged(rows){
  return rows.length!==s.tasks.length||rows.some((t,i)=>{
    const prev=s.tasks[i];
    return idOf(t)!==idOf(prev)||prev.lastSeq!==t.lastSeq||prev.queuePosition!==t.queuePosition||prev.queueCount!==t.queueCount||prev.waitReason!==t.waitReason||prev.state!==t.state||prev.updatedAt!==t.updatedAt
  })
}
function putDetail(t){
  const i=s.tasks.findIndex(x=>idOf(x)===idOf(t));
  if(i===-1)s.tasks.unshift(t);else s.tasks[i]=t;
  s.task=t;
}
async function sync(full=false,poll=false){
  if(!s.info.paired)return;
  if(s.syncing){if(!poll)s.refresh=Math.max(s.refresh,full?2:1);return s.syncing}
  clearTimeout(pollTimer);
  const session=s,page=s.page,original=s.task,revision=s.revision;
  const detail=page==='detail',include=full||!s.online||!s.status;
  let complete;
  session.syncing=new Promise(resolve=>complete=resolve);
  const busyBar=!poll&&setTimeout(()=>{if(s===session)$('bar').setAttribute('aria-busy','true')},240);
  let render=include,changed=false,onlyRows=false;
  try{
    if(include){
      // Probe once when disconnected. Do not fan out while the computer is unreachable.
      const probe=!s.online?await api('status'):null;
      if(session!==s)return;
      const [st,pr,rm]=await Promise.all([probe||api('status'),api('projects'),api('reminders').catch(()=>null)]);
      if(session!==s)return;
      s.status=st;s.projects=pr.projects;s.connecting=false;
      if(rm)syncReminderData(rm.reminders);
      if(!s.draft.projectId&&s.projects.length){
        s.draft.projectId=(st.mode!=='demo'&&s.projects.find(p=>p.id==='personal')||s.projects[0]).id;
      }else if(st.mode==='live'&&!s.migrated&&s.draft.projectId==='assistant-lab'&&!hasUserContent()&&!s.draft.pending&&s.projects.some(p=>p.id==='personal')){
        s.draft.projectId='personal';s.draft.prompt='';delete s.draft.template;
      }
      s.migrated=true;
    }
    if(detail){
      const seq=original.lastSeq;
      const after=!include&&!original.summary&&Number.isSafeInteger(seq)&&seq>=0?'?after='+seq:'';
      const t=await api(taskPath(original)+after);
      if(session!==s||page!==s.page||s.task!==original||s.revision!==revision)return;
      if(!t.unchanged){putDetail(t);changed=true}
      if(include||s.tasks.some(x=>idOf(x)!==idOf(original)&&(busy(x)||x.state==='waiting'))){
        const {tasks}=await api('tasks?summary=1');
        if(session!==s||s.page!=='detail'||s.revision!==revision)return;
        const other=tasks.find(x=>x.state==='waiting'&&idOf(x)!==idOf(original));
        if(other&&s.otherConfirm!==idOf(other))toast('还有任务等待确认，请打开任务列表');
        s.otherConfirm=other?idOf(other):'';
        s.tasks=tasks.map(x=>idOf(x)===idOf(original)?s.task:x);
      }
    }else{
      const {tasks}=await api('tasks?summary=1');
      if(session!==s||s.page==='detail'||s.revision!==revision)return;
      changed=rowsChanged(tasks);
      s.tasks=tasks;
      onlyRows=!include;
      if(s.draft.pending)s.pendingChecks=(s.pendingChecks||0)+1;
      if(s.draft.pending&&tasks.some(t=>t.requestId===s.draft.pending.requestId)){
        clearSent();toast('上次任务已送达');onlyRows=false;render=true
      }
    }
    s.online=true;s.revoked=false;s.forbidden=false;s.failures=0;s.synced=Date.now();
    trackTasks();
    s.quiet=poll&&!changed?Math.min(3,s.quiet+1):0;
    render=render||changed;
  }catch(e){
    if(session!==s)return;
    s.connecting=false;render=s.online||full||!s.status;
    if(e.status===401){s.online=false;s.revoked=true;toast('设备授权失效，请重新配对')}
    else if(e.status===403){if(!gated())securePause(403);render=true}
    else if(!e.status||e.status>=500){s.online=false;s.failures++}
    if(full&&!s.revoked)toast(trouble(e));
  }finally{
    if(busyBar){clearTimeout(busyBar);$('bar').removeAttribute('aria-busy')}
    session.syncing=false;complete();
    if(session===s){
      refreshWidget();
      if(render&&!s.submitting){
        if(onlyRows&&s.page==='home'&&$('recent')){
          update($('nav'),nav());update($('recent'),recent());if($('work-focus'))update($('work-focus'),StylePro.focus());$('main')._html=null;
        }else paint()
      }
      const queued=s.refresh;s.refresh=0;
      if(queued&&s.active&&!document.hidden&&!s.revoked)sync(queued===2);else planPoll();
    }
  }
}
function go(page){
  if(!s.info.paired||gated())return;
  if(shade)closeDialog();
  if(['detail','inbox','reminders'].includes(page)&&s.page!==page)s.origin=s.page==='detail'?'tasks':s.page;
  s.page=page;s.quiet=0;paint(true);planPoll();
}
function putTask(t){
  s.revision++;s.quiet=0;
  if(!t.pending||s.reply?.id!==t.pending.id)s.reply=null;
  const id=idOf(t);
  s.tasks=[t,...s.tasks.filter(x=>idOf(x)!==id)];
  s.task=t;trackTasks();refreshWidget();
}
function clearSent(){
  if(s.dictation?.field==='prompt')s.dictation=null;
  const projectId=s.draft.projectId;
  for(const f of s.draft.files)if(f.id)native('release',{id:f.id}).catch(()=>{});
  s.draft={...initDraft(),projectId};saveNow();
}
async function submit(){
  if(s.submitting||!s.online||s.status?.paused)return;
  const d=s.draft,p=project();
  if(!Office5.guard(d))return;
  if(!d.pending&&(!d.prompt.trim()||!p?.actions.includes(d.action)))return toast('请检查任务要求和项目权限');
  const session=s;
  try{
    s.submitting=true;setEnabled();
    if(!d.pending){
      const uploadIds=await Library.upload(d,p.id,session);
      if(session!==s||d!==s.draft||!Office5.guard(d))return;
      s.pendingChecks=0;
      d.pending={requestId:uuid(),projectId:p.id,action:d.action,prompt:d.prompt.trim(),uploadIds};
      if(d.action==='document')d.pending.format=d.format;
      if(d.source)d.pending.source=d.source;
      Files5.prepare(d);
      if(s.personalPrefs&&!d.skipPrefs&&!d.localScan)d.pending.preferences=s.personalPrefs;
      d.pending.timeoutMinutes=Flow5.minutes(d);
      await saveNow();
    }
    const result=await api('tasks',d.pending);
    if(session!==s)return;
    clearSent();putTask(result);go('detail');tapFeedback('confirm');
  }catch(e){
    if(session!==s)return;
    if(e.status===404&&d.pending&&d.files.length)Library.stale(d);
    const expired=e.status===409&&!!d.source&&/该资料未在本机最近列表中|来源已变化/.test(e.message);
    if(expired||(e.status&&e.status>=400&&e.status<500&&![408,409].includes(e.status))){d.pending=null;saveNow()}
    if(!e.status){s.online=false;s.failures=1}
    if(e.status===401){s.online=false;s.revoked=true}
    showError(e);
  }finally{s.submitting=false;paint();planPoll()}
}
function pairAddress(value){
  let text=value.trim();
  if(text===usbAddress)return text;
  if(!text.includes('://'))text='https://'+text;
  if(!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/install)?\/?$/i.test(text))throw Error('请只填电脑的 HTTPS 私网地址，不要带账号、密码或参数。');
  let u;
  try{u=new URL(text)}catch{}
  if(!u||u.port==='0'||u.hostname.endsWith('.')||u.hostname.includes('..'))throw Error('地址有误，请从电脑复制完整私网地址。');
  return u.origin;
}
function privateName(url){
  return /^https:\/\/(?:[a-z0-9][a-z0-9-]*\.){2,}ts\.net(?::8443)?$/i.test(url)
}
async function pair(e,confirmed=''){
  e.preventDefault();const b=e.target.querySelector('[type=submit]'),err=$('pair-error');
  if(s.pairing||s.info.paired)return;
  const code=$('pair-code').value.trim();
  let url;
  try{url=pairAddress($('pair-url').value)}catch(e){err.textContent=e.message;err.hidden=false;return}
  $('pair-url').value=url;
  if(!/^\d{8}$/.test(code)){toast('请输入 8 位配对码');return}
  hideCode();
  if(url!==usbAddress&&!privateName(url)&&confirmed!==url){
    return confirmBox('确认自定义地址？','这不是常用的 Tailscale 私网地址。配对码将发往下方服务器，只有确认它由你控制时才继续。\n\n'+url,'信任此地址',()=>pair(e,url),true)
  }
  const form=e.target;
  err.hidden=true;s.pairing=true;
  for(const field of form.querySelectorAll('input,button'))field.disabled=true;
  b.textContent='正在连接…';
  try{
    const info=await native('pair',{url,code,name:s.info.name||'安卓手机'});
    if(!info.paired)throw Error('未完成配对，请检查地址和配对码');
    $('pair-code').value='';s.info=info;tapFeedback('confirm');await sync(true);
    if(s.deferred){
      const incoming=s.deferred;delete s.deferred;
      await eventFromAndroid(incoming.event,incoming.data)
    }
  }catch(e){if(e.status===401)$('pair-code').value='';err.textContent=trouble(e);err.hidden=false;tapFeedback('reject')}
  finally{s.pairing=false;for(const field of form.querySelectorAll('input,button'))field.disabled=false;b.textContent='连接电脑'}
}
function unpair(){
  confirmBox('解除本机配对','将清除手机上的配对信息和草稿。电脑收到撤销请求后，将停止本机尚未结束的任务。','解除配对',async()=>{
    // The dialog is already closed here. The detached checkbox keeps its state.
    const purge=!!box?.checked;
    try{
      const result=await api('unpair',purge?{purge}:{});await localReset();
      if(purge)toast(result?.purged?'已解除配对，电脑数据已删除':'已解除配对，但电脑数据未确认删除，请在电脑控制台清理',6000)
    }catch(e){
      confirmBox('电脑未确认撤销','本机可以先清除配对。请稍后在电脑上撤销这台手机的访问权限。','仅清除本机',localReset,true)
    }
  },true);
  if(!gated())$('dialog').querySelector('.long').insertAdjacentHTML('afterend','<label class="check"><input type="checkbox" id="unpair-purge">同时永久删除电脑上由这台手机产生的任务、附件、成品和提醒</label><p class="note">不勾选则保留在电脑，重新配对后手机也无法再查看。</p>');
  const box=$('unpair-purge');
}
async function localReset(){
  Library.reset();
  clearTimeout(saveTimer);clearTimeout(pollTimer);
  await saver.catch(()=>{});await native('unpair');
  s=model();s.info=await native('info');StylePro.apply();s.ready=true;paint(true);readNetwork();toast('已清除配对');
}
function duration(t){
  const start=Date.parse(t.startedAt||t.createdAt),end=t.finishedAt?Date.parse(t.finishedAt):busy(t)||t.state==='waiting'?Date.now():Date.parse(t.updatedAt);
  if(!Number.isFinite(end-start))return '';
  const sec=Math.max(0,Math.floor((end-start)/1000));
  return (t.state==='queued'?'等待 ':'用时 ')+(sec<60?sec+' 秒':Math.floor(sec/60)+' 分 '+sec%60+' 秒');
}
function progressTrack(t){
  if(!t.stages?.length)return '';
  const steps=t.stages.filter((v,i,arr)=>v.text!==arr[i-1]?.text).slice(-4);
  return '<div class="process-track"><div class="spread"><small>处理过程</small><small id="elapsed">'+esc(duration(t))+'</small></div>'+
    steps.map(v=>'<div class="track-step"><i></i><span class="grow">'+esc(v.text)+'</span><small>'+esc(new Date(v.at).toLocaleTimeString('zh-CN',{hour12:false}))+'</small></div>').join('')+'</div>';
}
let clockTick;
function runClock(){
  clearTimeout(clockTick);
  if(!s.active||document.hidden||gated()||s.page!=='detail'||!$('elapsed')||!s.task||!busy(s.task)&&s.task.state!=='waiting')return;
  $('elapsed').textContent=duration(s.task);clockTick=setTimeout(runClock,1000)
}
function previousTurns(t){
  const items=t.history||[];
  if(!items.length)return '';
  return '<section class="prior-turns">'+(t.historyMore?btn('task','更早的对话','light wide',items[0].id):'')+items.map(item=>
    '<article class="past-turn"><p class="request long">'+esc(item.prompt)+'</p><div class="panel"><div class="spread"><small>'+esc(dt(item.createdAt,true))+'</small>'+
    btn('task',item.truncated?'查看完整回复':'查看本轮','text',item.id)+'</div><div class="long">'+Chat5.rich(item.answer)+'</div></div></article>').join('')+'</section>';
}
function detailPage(){
  const t=s.task,p=t.pending;
  const files=(t.files||[]).map(f=>`<div class="row output">${tile(fileKind(f.name))}<div class="grow"><b class="two">${esc(f.name)}</b><small>${size(f.size)}</small></div>${s.status?.capabilities?.desktop?btn('preview','电脑预览','text',f.id):''}${Library.previewButton(f,t)}${icon('download','save','保存到手机',f.id)}</div>`).join('');
  const pending=p&&t.state==='waiting'?`<section class="panel approval" aria-label="等待确认">
    <div class="row">${ic('shield',20)}<h3>${esc(p.title)}</h3></div><p class="long">${esc(p.detail)}</p>
    <small>${dt(p.expiresAt,true)} 前有效 · 超时不会批准</small>
    ${p.kind==='question'?`<textarea aria-label="回答" id="answer" rows="2" maxlength="4000" placeholder="请输入补充信息…">${esc(s.reply?.id===p.id?s.reply.text:'')}</textarea><div id="answer-note" class="dictation" hidden></div><div class="row">${icon('voice','mic','听写回答','answer')}${btn('answer','提交回答','primary grow',p.id)}</div>`:
      p.kind==='approval'?`<div class="row">${btn('decline','拒绝','danger grow',p.id)}${btn('accept','允许一次','primary grow',p.id)}</div>`:''}
    </section>`:'';
  return `${banners()}${previousTurns(t)}${Chat5.tools(t)}<div class="task-meta" id="current-turn">${badge(t)}<span class="grow one">${esc(nameOf(t.projectId))} · ${dt(t.createdAt,true)}</span>${t.parentId?btn('task','上一轮','text',t.parentId):''}</div>
    <div class="request"><div class="spread"><small>${esc(methods[t.action]?.[0]||'任务')}</small>${btn('copy-prompt',ic('copy',16)+'复制')}</div><p class="long">${esc(t.prompt)}</p></div>
    ${pending}
    ${t.partial&&!t.answer&&t.state==='running'?`<section class="panel partial-reply"><div class="row">${brand(24)}<b>正在回复</b></div><div class="long">${esc(t.partial)}<i class="pulse-tip"></i></div></section>`:''}
    ${t.answer?`<section class="panel answer"><div class="spread"><div class="row">${brand(26)}<b>助手回复</b></div>${Talk5.narrator()}${btn('copy-answer',ic('copy',16)+'复制','text copy')}</div><div class="long">${Chat5.rich(Office5.body(t))}</div></section>`:''}
    ${Assistant5.reply(t)}${Office5.checks(t)}${files}${Files5.versionsButton(t)}${Files5.count(t)}
    ${t.error?`<p class="panel red long">${esc(t.error)}</p>`:''}
    <div class="panel history"><div class="spread"><b>${esc(t.progress||states[t.state]?.[0])}</b>${btn('events','查看记录')}</div>
    ${t.state==='queued'&&t.queuePosition?`<div class="queue-panel"><b>我的队列 · 第 ${t.queuePosition} / ${t.queueCount} 位</b><p class="note">${esc(t.waitReason)}</p><div class="row">
    ${t.queuePosition>1?btn('move','移到最前','light grow','1'):''}
    ${t.queuePosition<t.queueCount?btn('move','后移一位','light grow',t.queuePosition+1):''}</div></div>`:''}
    ${progressTrack(t)}${Flow5.detail(t)}
    ${(busy(t)||t.state==='waiting')&&t.state!=='stopping'?btn('stop',ic('stop',18)+'停止任务','danger wide'):''}
    ${!busy(t)&&!pending?btn('reuse',ic('edit',16)+'复制到新任务','light wide'):''}</div>`;
}
function followDock(){
  const t=s.task;
  if(!t?.canFollow&&!t?.canSteer)return Chat5.dock();
  return `${Chat5.dock()}${Chat5.followFiles(t)}<div id="follow-note" class="dictation" hidden></div><form id="follow-form">${Chat5.attachButton(t)}<button type="button" class="icon attach" data-action="voice" aria-label="语音输入">${ic('mic',23)}</button>
    <textarea id="follow" aria-label="补充要求" placeholder="${t.canSteer?'追加本轮要求…':'继续追问…'}" maxlength="12000">${esc(s.follow[idOf(t)]?.text)}</textarea>
    <button class="send" aria-label="发送补充" type="submit">${ic('send')}</button></form>`;
}
async function taskAction(t,op,body){
  if(idOf(s.task)!==idOf(t)||s.page!=='detail'||gated())return;
  if(op.startsWith('decisions/')||op.startsWith('answers/')){
    const now=s.task?.pending,expiry=Date.parse(now?.expiresAt);
    if(!now||now.id!==t.pending?.id||op.split('/')[1]!==enc(now.id)||s.task.state!=='waiting'||!Number.isFinite(expiry)||expiry<=Date.now()){
      toast('确认已过期或变更，请先刷新状态');return
    }
  }
  const current=s;
  try{
    const n=await api(taskPath(t)+'/'+op,body);
    if(current!==s)return;
    if(idOf(s.task)===idOf(t)&&s.page==='detail'){
      putTask(n);paint(true);
    }
    return n;
  }finally{if(current===s)sync()}
}
async function follow(e){return Chat5.follow(e)}
async function events(){
  const t=s.task;
  const response=await api(taskPath(t)+'/events?after=0');
  if(idOf(t)!==idOf(s.task)||s.page!=='detail')return;
  openDialog('执行记录',`<div class="history">${response.events.map(e=>`<p><small>${dt(e.at,true)}　#${esc(e.seq)}</small><br><span class="long">${esc(e.text)}</span></p>`).join('')||'没有更多记录'}</div>`);
}
function pristineTemplate(){return s.draft.template&&s.draft.prompt===templates[s.draft.template]}
function hasUserContent(){return s.draft.prompt&&!pristineTemplate()||s.draft.files.length||s.draft.selectedFiles?.length||s.draft.source}
function selectProject(key,next){
  const p=s.projects.find(x=>x.id===key);if(!p)return;
  const change=()=>{
    const d=s.draft;
    if(d.projectId!==p.id){delete d.selectedFiles;delete d.selectedProject}
    d.projectId=p.id;if(!p.actions.includes(d.action))d.action=p.actions.find(x=>methods[x])||'inspect';
    if(pristineTemplate()&&d.template!==d.action){d.prompt='';delete d.template}
    d.source=null;d.sourceName='';
    if(next)mode(next.key,next.source,next.sourceName,next.template);else go('home');saveNow()
  };
  if(s.draft.pending)return toast('请先核对上次提交状态');
  if(key!==s.draft.projectId&&hasUserContent())return confirmBox('更换工作项目','草稿和附件会保留，已引用的云端资料会移除。请确认适合发送给新项目。','切换项目',change);
  change();
}
function draftGuard(){
  if(s.draft.pending||s.submitting){toast('请先核对上次提交状态');return false}return true;
}
function mode(key,source=null,sourceName='',template=false){
  if(!draftGuard())return;
  if(key==='review'){s.query='';s.filter='review';return go('tasks')}
  const p=project();
  if(!p?.actions.includes(key)){
    const options=s.projects.filter(x=>x.actions.includes(key));
    if(!options.length)return toast('没有获准的此类项目，请在电脑端配置');
    const next={key,source,sourceName,template};
    if(options.length===1&&!hasUserContent())return selectProject(options[0].id,next);
    return openDialog('选择可用项目','<div class="list">'+options.map(x=>btn('for-mode',tile('folder')+esc(x.name),'entry',x.id)).join('')+'</div>',next);
  }
  const d=s.draft;
  if(pristineTemplate()&&d.template!==key){d.prompt='';delete d.template}
  if(template&&templates[key]&&!d.prompt){d.template=key;d.prompt=templates[key]}
  if(d.action!==key||source){d.source=source;d.sourceName=sourceName}
  d.action=key;go('home');saveSoon();$('prompt').focus();
  $('prompt').setSelectionRange(d.prompt.length,d.prompt.length);
}
async function attach(){
  if(!draftGuard())return;
  if(s.draft.files.length>=4)return toast('每次最多 4 个附件');
  const f=await native('pick');if(f)addFiles([f]);
}
function addFiles(files){
  const accepted=[];
  for(const f of files){
    if(s.draft.files.length>=4||f.size>8388608||!/\.(txt|md|csv|pdf|docx|pptx|xlsx|eml|ics|png|jpe?g)$/i.test(f.name)||
      (/\.(png|jpe?g)$/i.test(f.name)&&s.draft.files.some(x=>/\.(png|jpe?g)$/i.test(x.name)))){
      native('release',{id:f.id}).catch(()=>{});continue
    }
    s.draft.files.push(f);accepted.push(f)
  }
  if(files.length!==accepted.length)toast('部分附件未添加。最多 4 份，每份 8 MB，含一张图片。');
  saveSoon();paint()
}
function insert(el,text){
  if(!el||!text)return;
  const a=el.selectionStart,b=el.selectionEnd,room=el.maxLength-el.value.length+b-a;
  if(text.length>room){toast('文字太长，请缩短后再添加');return}
  el.setRangeText(text,a,b,'end');el.dispatchEvent(new Event('input',{bubbles:true}));
}
function voiceConfig(){
  openDialog('听写偏好',`<div class="stack">
    <label>识别语言<select id="voice-language">${Object.entries(voiceLanguages).map(([value,label])=>`<option value="${value}" ${value===s.voicePrefs.language?'selected':''}>${label}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" id="voice-offline" ${s.voicePrefs.offline?'checked':''}>优先使用离线识别</label>
    <p class="sub">听写由手机系统的语音服务处理。部分服务可能忽略语言或离线偏好，仍使用网络。也可以用键盘的麦克风输入。</p>
    ${btn('voice-save','保存偏好','primary wide')}
  </div>`)
}
function voiceMode(m){
  if(!m||m.field!=='prompt'||s.draft.action!=='inspect'||s.draft.source||s.draft.pending)return;
  const matches=[
    ['email',/邮件|回信|email/i],
    ['document',/文档|报告|表格|演示稿|\b(word|excel|ppt)\b/i],
    ['calendar',/日历|日程|安排会议/]
  ].filter(([,pattern])=>pattern.test(m.text));
  const key=matches.length===1?matches[0][0]:null;
  if(key&&project()?.actions.includes(key))return key;
}
function voiceScope(field){
  if(field==='prompt')return 'prompt';
  return field+'/'+idOf(s.task)+(field==='answer'?'/'+s.task?.pending?.id:'');
}
function voiceValid(m){
  const el=$(m.field);
  return el&&voiceScope(m.field)===m.scope&&el.value===(m.after??m.before)&&!el.disabled&&!el.readOnly;
}
function showDictation(){
  const m=s.dictation;
  for(const name of ['prompt','answer','follow']){
    const n=$(name+'-note');if(!n)continue;
    n.hidden=!m||m.field!==name||!voiceValid(m);
    if(n.hidden)continue;
    const intent=voiceMode(m);
    const hint=/[\d０-９]|今天|明天|后天|上午|下午|星期|周[一二三四五六日天]|[一二三四五六七八九十两][点时分月日号]/.test(m.text)?'核对时间、数字':'已加入听写';
    update(n,`<div class="row"><small class="grow">${hint}</small>${btn('voice-edit',m.options.length>1?'换选 / 编辑':'编辑')}${btn('voice-undo','撤销')}</div>${intent?btn('voice-mode',ic(methods[intent][1],16)+({email:'改为邮件草稿',document:'改为做文档',calendar:'改为排日程'})[intent],'light wide',intent):''}`)
    VoicePro.suggest(n,m);
  }
}
function voiceReview(m){
  if(!voiceValid(m))return toast('草稿已改变，请重新听写');
  const value=m.text??m.options[0];
  const options=m.options.length>1?`<div class="voice-options">${m.options.map((t,i)=>`<button type="button" class="long" aria-pressed="${value===t}" data-action="voice-option" data-key="${i}"><b>${i+1}</b><span>${esc(t)}</span></button>`).join('')}</div>`:'';
  openDialog('核对听写',`<div class="stack">
    <p class="sub">${m.a!==m.b?'将替换选中的文字，请核对后确认。':options?'点选或修改，核对人名、时间和数字。':'可直接修改，请核对人名、时间和数字。'}</p>
    ${Talk5.hints(value)}${options}
    <label>听写内容<textarea id="voice-edit" rows="3">${esc(value)}</textarea></label>
    <div class="row">${btn('voice-retry',ic('mic',17)+'重新说','light grow')}${btn('voice-use',m.after!=null?'替换听写':m.a!==m.b?'替换选中':'加入草稿','primary grow')}</div>
  </div>`,m);
}
function applyVoice(m,text){
  if(!voiceValid(m))return toast('输入位置已改变，未写入听写');
  if(!text.trim())return toast('没有可用文字，请重新输入');
  const el=$(m.field),value=m.before.slice(0,m.a)+text+m.before.slice(m.b);
  if(value.length>el.maxLength)return toast('超过输入上限，请缩短听写内容再试');
  if(shade===m)closeDialog();
  if(m.field==='prompt'&&m.continuous)s.dictationCache='';
  s.dictation={...m,text,after:value};
  el.value=value;el.setSelectionRange(m.a+text.length,m.a+text.length);
  el.dispatchEvent(new Event('input',{bubbles:true}));showDictation();
  const n=$(m.field+'-note');
  if(m.field!=='follow'&&n)n.scrollIntoView({block:'nearest'});
}
function undoVoice(){
  const m=s.dictation;if(!m||!voiceValid(m))return toast('文字已变化，已保留当前内容');
  const el=$(m.field);s.dictation=null;
  if(m.field==='prompt'&&m.template)s.draft.template=m.template;
  el.value=m.before;el.setSelectionRange(m.a,m.b);el.dispatchEvent(new Event('input',{bubbles:true}));
  showDictation();toast('已撤销上次听写')
}
async function voice(field,retry){
  if(s.recognizing||shade)return;
  field=field||(s.page==='detail'?'follow':'prompt');
  if(field==='prompt'&&!draftGuard())return;
  const el=$(field);
  if(!el||el.disabled||el.readOnly)return;
  const fallback=msg=>{$(field)?.focus();toast(msg+'，可用键盘或输入法麦克风')};
  if(s.info.voice===false)return fallback('未找到系统听写');
  const atEnd=!el.dataset.focused&&!el.selectionStart&&!el.selectionEnd;
  const m=retry||{field,scope:voiceScope(field),before:el.value,a:atEnd?el.value.length:el.selectionStart,b:atEnd?el.value.length:el.selectionEnd,template:s.draft.template};
  const session=s;session.recognizing=true;
  try{
    const result=await native('voice',s.voicePrefs);
    if(s!==session||!voiceValid(m)||shade)return;
    const choices=[result?.text,...(Array.isArray(result?.candidates)?result.candidates:[])];
    let options=[...new Set(choices.filter(x=>typeof x==='string'&&x.trim()))].slice(0,3);
    options=VoicePro.choices(options,field);
    if(!options.length)return fallback('未听清');
    const next={...m,text:options[0],options};
    if(retry||options.length>1||m.a!==m.b||m.before.length+next.text.length>el.maxLength)return voiceReview(next);
    applyVoice(next,options[0]);
  }catch(e){
    if(s===session&&voiceValid(m)&&!String(e.message).includes('取消'))fallback('听写未完成')
  }finally{session.recognizing=false}
}
function officePage(){

  return banners()+`<div class="panel"><h2>邮件与日程</h2><p class="note">从手机分享文件，或直接粘贴内容。回复只生成草稿，日程可下载后导入。</p>
  <div class="row">${btn('quick',ic('mail',18)+'写邮件','light grow','email')}${btn('quick',ic('cal',18)+'排日程','light grow','calendar')}</div></div>
  ${Office5.entry()}${Assistant5.office()}${Library.entry()}${Library.services()}
  ${section('提醒',btn('reminders','全部 '+ic('right',16)))}${remindersList(s.reminders.filter(r=>!r.done).slice(0,4))}`;
}
function inboxPage(){
  const box=s.office;
  if(!box)return '';
  const cal=box.kind==='calendar';
  return banners()+`<div class="note">${box.provider==='google'?'Google':'Microsoft'} · 选择一项作为新任务的资料</div>`+
    (box.items.length?`<div class="list">${box.items.map((x,i)=>`<button class="entry" data-action="source" data-key="${i}">${tile(box.kind)}<span class="grow"><b class="two">${esc(cal?x.title:x.subject)}</b><small>${cal?dt(x.start,true)+' — '+dt(x.end,true):esc(x.from)+' · '+dt(x.date,true)}</small>${x.preview?`<span class="two note">${esc(x.preview)}</span>`:''}</span>${ic('right',17)}</button>`).join('')}</div>`:empty('mail','没有可选内容'))
}
function chooseSource(i){
  const {kind,provider,items}=s.office,item=items[i],label=item.subject||item.title||'云端资料';
  if(!item)return;
  const use=()=>Library.useSource(kind,provider,item,label);
  if(s.draft.prompt||s.draft.files.length||s.draft.source)
    confirmBox('把资料加入现有草稿？','将保留已输入的文字和附件，替换上次引用的邮件或日程。','加入草稿',use);
  else use();
}
function remindersList(rs){
  if(!rs.length)return empty('bell','暂无提醒','到点提示，不会自动调用 Codex。',btn('new-reminder','添加提醒','light'));
  return `<div class="list">${rs.map(r=>`<div class="entry">${tile('reminder')}<span class="grow"><b>${esc(r.title)}</b><small>${dt(r.at,true)}</small></span>${r.done?'<small>已完成</small>':btn('finish-reminder','完成','light',r.id)}</div>`).join('')}</div>`;
}
function reminderPage(){
  return banners()+`<div class="panel stack"><div class="spread"><h2>到点提醒</h2>${btn('new-reminder',ic('plus',16)+'新建','light')}</div><p class="note">${s.notifications===false?'系统提醒未开启，可在手机设置中允许通知。':'系统可能延后通知，重要事项请另设闹钟。'}</p></div>`+section('待办')+remindersList(s.reminders.filter(r=>!r.done))+
    (s.reminders.some(r=>r.done)?section('已完成')+remindersList(s.reminders.filter(r=>r.done)):'');
}
function syncReminderData(list,requestPermission=false){
  s.reminders=list.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const key=JSON.stringify(list.map(x=>[x.id,x.at,x.done]));
  if(!requestPermission&&key===s.reminderKey)return;
  s.reminderKey=key;
  native('syncReminders',{reminders:list,requestPermission}).then(r=>{if(r)s.notifications=r.enabled}).catch(()=>{s.notifications=false});
}
function reminderDialog(){
  const d=new Date(Date.now()+3600000),local=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  openDialog('新建提醒',`<form id="new-reminder" class="stack"><label>提醒内容<input id="reminder-title" maxlength="120" required placeholder="例如，查看验收报告"></label><label>手机本地时间<input id="reminder-date" type="datetime-local" value="${local}" required></label><button type="submit" class="primary">保存提醒</button></form>`);
  $('new-reminder').dataset.request=uuid();
}
async function remindersReload(requestPermission=false){
  const {reminders}=await api('reminders');syncReminderData(reminders,requestPermission);paint()
}
async function addReminder(e){
  e.preventDefault();
  const form=e.target,submit=form.querySelector('button'),when=new Date($('reminder-date').value),title=$('reminder-title').value.trim();
  if(!title||!Number.isFinite(+when)||when<=Date.now())return toast('请输入内容并选择未来的时间');
  submit.disabled=true;
  try{
    await api('reminders',{title,at:when.toISOString(),requestId:form.dataset.request});
    closeDialog();toast('提醒已保存');await remindersReload(true)
  }finally{submit.disabled=false}
}
function chooseProject(){
  if(!draftGuard())return;
  if(!s.projects.length)return toast('尚无项目，请先重连电脑');
  openDialog('选择项目','<div class="list">'+s.projects.map(p=>`<button class="entry" data-action="project-id" data-key="${esc(p.id)}">${tile('folder')}<span class="grow"><b>${esc(p.name)}</b><small>${esc(p.description)}</small></span>${p.id===s.draft.projectId?ic('check'):''}</button>`).join('')+'</div>');
}
function chooseAction(){
  if(!draftGuard())return;
  const p=project();if(!p)return chooseProject();
  const notes={inspect:'阅读资料、回答问题',document:'生成文档、表格或演示稿',develop:'仅在授权的工作副本修改',email:'只生成回复草稿',calendar:'生成可导入的日程'};
  openDialog('选择任务类型','<div class="list">'+p.actions.filter(k=>methods[k]).map(k=>`<button class="entry" data-action="quick" data-key="${k}">${tile(k)}<span class="grow"><b>${methods[k][0]}</b><small>${notes[k]}</small></span>${k===s.draft.action?ic('check'):''}</button>`).join('')+'</div>');
}
function resolvePending(){
  openDialog('核对上次提交',`<p class="sub">首页刷新后会查找相同编号的任务。重试只会使用原编号。放弃核对后请勿重复发送已被电脑接收的任务。</p><div class="row">${btn('forget-pending','放弃核对','danger grow')}${btn('retry','原编号重试','primary grow')}</div>`);
}
async function act(action,key){
  if(action.startsWith('bx-'))return SettingsBackup.act(action);
  if(action.startsWith('a5-'))return Assistant5.act(action,key);
  if(action.startsWith('d5-'))return Design5.act(action,key);
  if(action.startsWith('of-'))return Office5.act(action,key);
  if(action.startsWith('tk-'))return Talk5.act(action);
  if(action.startsWith('fl-'))return Flow5.act(action,key);
  if(action.startsWith('f5-'))return Files5.act(action,key);
  if(action.startsWith('c5-'))return Chat5.act(action,key);
  if(action.startsWith('ds-'))return Drafts.act(action,key);
  if(action.startsWith('safe-'))return Safety.act(action,key);
  if(action.startsWith('lib-'))return Library.act(action,key);
  if(action.startsWith('sp-'))return StylePro.act(action,key);
  if(action.startsWith('vp-'))return VoicePro.act(action,key);
  const t=s.task;
  switch(action){
    case 'back':return back();
    case 'expand':return composeExpanded();
    case 'editor-done':closeDialog();return;
    case 'clear-search':{
      s.query='';$('task-search').value='';update($('matches'),matches());$('main')._html=null;$('task-search').focus();return
    }
    case 'close':return closeDialog();
    case 'confirm':{const f=shade;closeDialog();if(typeof f==='function')await f();return}
    case 'pair-help':return pairingHelp();
    case 'reveal':return reveal();
    case 'watch-config':return watchConfig();
    case 'watch-set':{
      if(!Object.hasOwn(watchModes,key))return;
      closeDialog();s.info.watch=await native('watch',{mode:key});trackTasks(true);paint();return
    }
    case 'privacy':{
      const session=s;
      const pref=await native('privacy',{enabled:!s.info.privacy});
      if(session!==s||typeof pref?.enabled!=='boolean')return;
      s.info.privacy=pref.enabled;paint();tapFeedback('confirm');
      toast(pref.enabled?'已打开屏幕保护':'已关闭屏幕保护');return
    }
    case 'diagnose':{
      const session=s;await readNetwork();
      if(session===s)diagnostics();
      return
    }
    case 'check-connection':{
      const session=s;await readNetwork();
      if(session!==s)return;
      if(s.info.paired&&!s.revoked)await sync(true);
      if(session===s&&shade?.diagnostic)diagnostics();
      return
    }
    case 'open-tailscale':await native('openTailscale');return;
    case 'usb':{
      if(shade)closeDialog();
      $('pair-url').value=usbAddress;$('pair-error').hidden=true;
      $('pair-code').focus();$('pair-code').select();return
    }
    case 'scan':{
      const r=await native('scan');
      if(r?.url&&$('pair-url')){
        if(!/^\d{8}$/.test(r.code||''))return toast('请扫描配对码，安装包二维码只用于下载');
        if(!privateName(r.url))return toast('请使用电脑生成的 Tailscale 私网配对二维码');
        hideCode();$('pair-url').value=pairAddress(r.url);$('pair-code').value=r.code;$('pair-error').hidden=true;
        toast('已填入配对信息，请核对地址后连接');
      }return
    }
    case 'unpair':return unpair();
    case 'home':case 'device':case 'office':case 'tasks':case 'reminders':
      s.filter='all';s.query='';go(action);return sync(action==='device'||action==='office'||action==='reminders');
    case 'reload':if(s.page==='inbox')return act('inbox',s.office.provider+'/'+s.office.kind);return sync(true);
    case 'filter':s.filter=key;return paint(true);
    case 'project':return chooseProject();
    case 'project-id':return selectProject(key);
    case 'for-mode':return selectProject(key,shade);
    case 'action':return chooseAction();
    case 'quick':
      if(key==='inspect'&&!shade&&hasUserContent())return toast('已有草稿，请先处理当前内容');
      return mode(key,null,'',!shade);
    case 'clear-template':
      if(!pristineTemplate()||!draftGuard())return;
      s.draft.prompt='';delete s.draft.template;paint();saveSoon();$('prompt').focus();return;
    case 'no-source':if(draftGuard()){s.draft.source=null;s.draft.sourceName='';paint();saveSoon()}return;
    case 'voice':return voice(key);
    case 'voice-config':return voiceConfig();
    case 'voice-save':{
      s.voicePrefs={language:$('voice-language').value,offline:$('voice-offline').checked};
      closeDialog();paint();await saveNow();toast('已更新听写偏好');return
    }
    case 'voice-edit':if(s.dictation)return voiceReview(s.dictation);return;
    case 'voice-undo':return undoVoice();
    case 'voice-option':{
      $('voice-edit').value=shade.options[Number(key)];
      for(const el of $('dialog').querySelectorAll('[data-action="voice-option"]'))el.setAttribute('aria-pressed',String(el.dataset.key===key));
      return
    }
    case 'voice-use':return applyVoice(shade,$('voice-edit').value);
    case 'voice-retry':{
      const {field,...m}=shade;closeDialog();return voice(field,{...m,field})
    }
    case 'voice-mode':{
      const k=voiceMode(s.dictation);
      if(k===key&&k)return mode(k);return
    }
    case 'attach':return attach();
    case 'remove-file':{
      if(!draftGuard())return;
      const [f]=s.draft.files.splice(Number(key),1);
      if(f?.id)native('release',{id:f.id}).catch(()=>{});paint();saveSoon();return
    }
    case 'send':return submit();
    case 'resolve':return resolvePending();
    case 'forget-pending':closeDialog();s.draft.pending=null;saveNow();paint();return;
    case 'retry':closeDialog();if(!s.online)await(s.syncing||sync(true));if(s.online&&s.draft.pending)await submit();return;
    case 'task':{
      const session=s,page=s.page;
      s.opening=key;
      const n=await api('tasks/'+enc(key));
      if(s!==session||s.page!==page||s.opening!==key)return;
      s.opening=null;putDetail(n);go('detail');return
    }
    case 'copy-prompt':case 'copy-answer':await native('copy',{text:action==='copy-answer'?t.answer:t.prompt});toast('已复制');return;
    case 'reuse':{
      if(!draftGuard())return;
      const use=()=>{
        const p=s.projects.find(x=>x.id===t.projectId);
        if(!p||!p.actions.includes(t.action))return toast('项目或操作已不可用');
        clearSent();Object.assign(s.draft,{action:t.action,prompt:t.prompt,projectId:p.id,format:t.format||'docx'});
        saveNow();go('home');toast('已复制要求，引用和附件请重新选择');
      };
      if(s.draft.source||s.draft.prompt||s.draft.files.length)return confirmBox('替换未提交的草稿？','将清空当前草稿及附件，只复制该任务的文字要求。','替换',use,true);
      return use();
    }
    case 'events':return events();
    case 'move':if(t?.state==='queued'&&Number(key)>=1&&Number(key)<=t.queueCount){
      const r=await taskAction(t,'move',{position:Number(key)});
      if(r?.state==='queued')toast('队列顺序已更新');
    }return;
    case 'stop':return confirmBox('停止本次任务？','已完成的操作不会被撤销。','停止任务',()=>taskAction(t,'cancel',{}),true);
    case 'accept':case 'decline':{
      const decide=()=>taskAction(t,'decisions/'+enc(key),{decision:action});
      if(action==='accept')return confirmBox('仅批准这一次',t.pending.title+'\n'+t.pending.detail,'确认允许',decide);
      return decide();
    }
    case 'answer':{
      const text=$('answer').value.trim();
      if(!text)return toast('请先填写回答');
      return taskAction(t,'answers/'+enc(key),{text});
    }
    case 'download':case 'preview':{
      const f=t.files.find(x=>x.id===key);if(!f)return;
      const path=taskPath(t)+'/files/'+enc(key);
      if(action==='preview')return confirmBox('在电脑预览摘要？','将在电脑记事本打开「'+f.name+'」的文本摘要，电脑前的人可能看到内容。','打开预览',async()=>{await api(path+'/preview',{});toast('已请求电脑预览')});
      await native('download',{path:'/v1/'+path,name:f.name});toast('已保存文件');return;
    }
    case 'inbox':{
      const [provider,kind]=key.split('/');
      const {items}=await api('office/'+key);
      s.office={provider,kind,items};go('inbox');return
    }
    case 'source':return chooseSource(key);
    case 'new-reminder':return reminderDialog();
    case 'finish-reminder':await api('reminders/'+enc(key)+'/done',{});await remindersReload();return;
  }
}
function back(){
  if(shade){closeDialog();return}
  if(['detail','inbox','reminders'].includes(s.page)){go(s.origin);return}
  if(s.page!=='home'){go('home');return}
  saveNow();return native('exit');
}
async function eventFromAndroid(event,data){
  if(event==='fileProgress')return Files5.progress(data);
  if(event==='speechStatus')return Talk5.report(data);
  if(event==='systemTheme')return StylePro.system(data);
  if(event==='dictation')return VoicePro.event(data);
  if(event==='watchUpdate'){
    s.info.watch=data;
    if(!s.info.paired||gated())return;
    if(s.page==='device')paint();
    trackTasks();return
  }
  if(event==='taskNotice'&&s.info.paired&&!gated()&&/^[a-f0-9-]{36}$/.test(data.id)){
    return act('task',data.id)
  }
  if(event==='back')return back();
  if(event==='pause'){if(shade?.speechDesk)closeDialog();s.active=false;hideCode();clearTimeout(pollTimer);saveNow();return}
  if(event==='resume'){
    s.active=true;runClock();Assistant5.resume();resumeSync();const session=s;await readNetwork();
    if(session===s&&shade?.diagnostic)diagnostics();return
  }
  if(event==='networkChanged'){
    updateNetwork(data);
    if(shade?.diagnostic)diagnostics();
    if(s.active&&!document.hidden&&!s.pairing&&s.info.paired&&!s.revoked){
      if(!data.connected&&s.info.url!==usbAddress){s.online=false;paint();planPoll()}
      else if(data.connected)resumeSync();
    }
    return
  }
  if(gated()){
    if(event==='share')for(const f of data.files||[])native('release',{id:f.id}).catch(()=>{});
    return
  }
  if(!s.info.paired){s.deferred={event,data};toast('请先连接电脑');return}
  if(event==='shortcut'){
    if(data.action==='voice'){go('home');return voice()}
    if(['doc','mail'].includes(data.action))return mode(data.action==='doc'?'document':'email',null,'',true);
    if(['tasks','reminders'].includes(data.action))return act(data.action);
  }
  if(event==='share')return Drafts.incoming(data);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){hideCode();clearTimeout(pollTimer);saveNow()}else resumeSync()});
// adjustResize shrinks the WebView. Keep the field and its submit action in the same viewport.
let inputFrame=0;
function revealInput(){
  cancelAnimationFrame(inputFrame);
  inputFrame=requestAnimationFrame(()=>{
    const el=document.activeElement,main=$('main'),layout=$('layout');
    if(innerHeight>510)layout.classList.remove('typing');
    if(!el?.matches('input,textarea')||!main.contains(el))return;
    if(innerHeight<=510)layout.classList.add('typing');
    const end=el.id==='prompt'?$('send'):el.id==='pair-code'?$('pair-form').querySelector('[type=submit]'):
      el.id==='answer'?main.querySelector('[data-action="answer"]'):el;
    const bounds=main.getBoundingClientRect(),first=el.getBoundingClientRect(),last=end.getBoundingClientRect();
    if(first.top<bounds.top+4)main.scrollTop+=first.top-bounds.top-4;
    else if(last.bottom>bounds.bottom-6)main.scrollTop+=Math.min(first.top-bounds.top-4,last.bottom-bounds.bottom+6);
  })
}
document.addEventListener('focusin',e=>{
  if(e.target.matches('textarea'))e.target.dataset.focused='1';
  revealInput();
});
document.addEventListener('focusout',()=>setTimeout(()=>{
  if(!document.activeElement?.matches('input,textarea'))$('layout').classList.remove('typing')
},180));
window.addEventListener('resize',revealInput);
document.addEventListener('keydown',e=>{
  if(e.target.id==='pair-url'&&e.key==='Enter'&&!e.isComposing){e.preventDefault();$('pair-code').focus()}
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  const handler={'pair-form':pair,'follow-form':follow,'new-reminder':addReminder}[e.target.id];
  if(handler)handler(e).catch(showError)
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='task-search'){
    s.query=el.value;update($('matches'),matches());$('main')._html=null;return
  }
  if(el.id==='editor'){
    if(!$('prompt')||s.draft.pending||s.submitting)return;
    $('prompt').value=el.value;$('prompt').dispatchEvent(new Event('input',{bubbles:true}));$('editor-count').textContent=el.value.length+' / 12000';return
  }
  if(s.dictation?.field===el.id&&el.value!==s.dictation.after){s.dictation=null;showDictation()}
  if(el.id==='voice-edit')for(const opt of $('dialog').querySelectorAll('[data-action="voice-option"]'))opt.setAttribute('aria-pressed','false');
  if(el.id==='prompt'){s.draft.prompt=el.value;if(!pristineTemplate())delete s.draft.template;setEnabled();saveSoon()}
  if(el.id==='follow'){s.follow[idOf(s.task)]={text:el.value};saveSoon()}
  if(el.id==='answer'&&s.task?.pending)s.reply={id:s.task.pending.id,text:el.value};
  if(el.id==='format'&&draftGuard()){s.draft.format=el.value;saveSoon()}
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');
  if(!b){if(e.target===$('overlay'))closeDialog();return}
  if(b.disabled||b.dataset.working||s.submitting||s.pairing)return;
  if(b.closest('#nav')||['voice-use','voice-undo','quick','filter','expand','editor-done','voice-option','clear-search'].includes(b.dataset.action))tapFeedback();
  b.dataset.working='1';
  try{await act(b.dataset.action,b.dataset.key)}
  catch(err){showError(err)}
  finally{delete b.dataset.working}
});
async function boot(){
  try{
    s.info=await native('info');
    const {value}=await native('readDraft').catch(()=>({}));
    if(value){
      try{
        const data=JSON.parse(value);VoicePro.restore(data.voicePro);StylePro.restore(data.appearance);Design5.restore(data.design5);s.personalPrefs=String(data.personalPrefs||'').slice(0,1000);
        if(methods[data.draft?.action])s.draft={...initDraft(),...data.draft,files:Library.restore(data.draft)};
        s.follow=data.follow||{};Chat5.restore(data.chat5);s.migrated=data.migrated===true;
        if(Object.hasOwn(voiceLanguages,data.voicePrefs?.language))s.voicePrefs={language:data.voicePrefs.language,offline:data.voicePrefs.offline===true};
        s.resumeIds=data.resumeIds||{};Drafts.restore(data.shelf);s.dictationCache=String(data.dictationCache||'').slice(0,12000);
        s.queuedDraft=value;s.revoked=data.restricted===401;s.forbidden=data.restricted===403;
        if(data.lost)toast('上次的临时附件需要重新选择');
      }catch{toast('无法恢复本机草稿')}
    }
    StylePro.apply();s.ready=true;readNetwork();
    s.connecting=!!s.info.paired;
    paint(true);
    const ready=native('ready');
    if(s.info.paired)sync(true).catch(showError);
    await ready;
  }catch(e){$('main').textContent='打开失败。'+e.message}
}
boot();
