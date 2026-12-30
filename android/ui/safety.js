'use strict';
const Safety=(()=>{
  const row=(action,glyph,title,desc)=>`<button class="entry" data-action="safe-${action}">${tile(glyph)}
    <span class="grow"><b>${esc(title)}</b><small>${esc(desc)}</small></span>${ic('right',17)}</button>`;
  function entry(){
    return section('安全与维护')+`<div class="list safe-links">
      ${row('lock','lock','应用锁','离开后使用系统验证解锁')}
      ${row('permissions','shield','权限管理','控制这台手机可使用的资料')}
      ${row('audit','clock','操作记录','查看电脑记录的操作')}
      ${row('health','power','健康检查与更新','登录状态、版本与安装包')}
    </div>`;
  }
  const same=ctx=>!!ctx&&shade===ctx&&ctx.session===s&&s.info.paired&&!gated();
  function panel(title,view){
    const ctx={safety:true,view,session:s};
    openDialog(title,'<div class="stack safe-body" id="safe-body" aria-live="polite"><p class="note">正在检查…</p></div>',ctx);
    return ctx;
  }
  async function view(title,key,loader){
    const ctx=panel(title,key);
    try{await loader(ctx)}
    catch(e){
      if(same(ctx))$('safe-body').innerHTML=`<p class="note">${esc(e.message)}</p>${btn('safe-'+key,'重新检查','light wide')}`;
    }
  }
  function showLock(ctx,info){
    if(!same(ctx))return;
    ctx.info=info;
    $('safe-body').innerHTML=`<div class="safe-hero">${tile('lock')}
      <div><h3>${info.enabled?'离开时自动上锁':'应用锁未开启'}</h3><p class="note">${info.systemBiometric?'使用系统支持的指纹、人脸或锁屏凭据':'使用手机锁屏凭据'}</p></div></div>
      <p class="sub">开启后，切换应用或锁屏返回时会重新验证，同时限制截屏与最近任务预览。不会保存你的生物识别信息。</p>
      <p class="note">开启或关闭都需要系统验证。电脑上正在执行的任务和已开启的后台跟进不受影响。</p>
      ${info.available?btn('safe-lock-set',info.enabled?'验证并关闭应用锁':'验证并开启应用锁',info.enabled?'danger wide':'primary wide'):
        '<p class="safe-hint">这台设备暂时无法验证。请先在手机系统设置中启用安全锁屏。</p>'+btn('safe-lock','重新检查','light wide')}`;
  }
  const scopes={
    folder:['电脑资料','只使用电脑指定的资料目录'],
    project:['代码副本','只使用电脑指定的项目副本'],
    mail:['邮箱','读取邮件列表和你确认的正文'],
    calendar:['日历','读取日程列表和你确认的详情'],
    desktop:['电脑预览','在电脑上打开成品文字摘要']
  };
  function permissions(ctx,data){
    if(!same(ctx))return;
    if(!data.enabled||!data.available)throw Error('请更新电脑中转后再检查权限');
    ctx.data=data;
    $('safe-body').innerHTML=`<p class="sub">只能调整这台电脑已开放给本机的项目。电脑未开放的项目，需要在电脑控制台设置。</p>
      <div class="safe-scopes">${Object.entries(scopes).map(([key,[title,detail]])=>{
        const available=data.available[key]===true,enabled=available&&data.enabled[key]===true;
        return `<button role="switch" class="privacy wide" aria-checked="${enabled}" data-action="safe-scope" data-key="${key}" ${available?'':'disabled'}>
          <span class="grow"><b>${title}</b><small>${available?detail:'电脑未开放'}</small></span>${available?'<i aria-hidden="true"></i>':'<span class="badge">未授权</span>'}</button>`;
      }).join('')}</div>
      <p class="note">关闭权限仅限制后续使用，已有的任务记录和文件仍保留。变更后如需再次读取，请重新选择资料。</p>
      ${btn('safe-permissions',ic('refresh',17)+'刷新权限','light wide')}`;
  }
  function changePermission(ctx,key){
    if(!same(ctx)||ctx.view!=='permissions'||!Object.prototype.hasOwnProperty.call(scopes,key)||ctx.data?.available[key]!==true)return;
    const enabled=!ctx.data.enabled[key],scope=scopes[key][0];
    const title=(enabled?'开启':'关闭')+scope;
    const detail=enabled?scopes[key][1]+'。本机将能使用电脑已开放的范围。':'相关操作可能中断。现有资料不会被删除。';
    confirmBox(title+'？',detail,title,async()=>{
      if(ctx.session!==s||gated())return;
      return view('权限管理','permissions',async fresh=>{
        const data=await api('permissions',{enabled:{[key]:enabled}});
        if(ctx.session!==s||gated())return;
        if(!enabled){
          if(s.office?.kind===key)s.office=null;
          const d=s.draft;
          if(!d.pending&&d.source?.kind===key){d.source=null;d.sourceName='';saveNow()}
        }
        await sync(true);
        permissions(fresh,data);
      });
    },!enabled);
  }
  function audit(ctx,data){
    if(!same(ctx))return;
    if(!Array.isArray(data.events))throw Error('请检查电脑中转版本');
    const rows=[...data.events].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
    ctx.rows=rows;
    $('safe-body').innerHTML=`<div class="spread"><p class="note">由电脑记录，仅显示当前设备。</p>${btn('safe-audit',ic('refresh',16)+'刷新','text')}</div>
      ${rows.length?'<div class="safe-audit">'+rows.map((item,n)=>{
        const date=dt(item.at,true),jump=/^[a-zA-Z0-9_-]{8,80}$/.test(item.taskId||'');
        const detail=`<span class="grow"><small>${date}</small><span class="long">${esc(item.text)}</span></span>`;
        return jump?`<button data-action="safe-event" data-key="${n}" class="entry">${detail}${ic('right',16)}</button>`:
          `<div class="entry">${detail}</div>`;
      }).join('')+'</div>':empty('clock','暂无操作记录','完成操作后在这里查看。')}`;
  }
  function versionOrder(local,latest){
    const valid=v=>typeof v==='string'&&/^\d{1,5}(?:\.\d{1,5}){2}$/.test(v);
    if(!valid(local)||!valid(latest))return null;
    const a=local.split('.').map(Number),b=latest.split('.').map(Number);
    return a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
  }
  function health(ctx,h){
    if(!same(ctx))return;
    if(!h.version||!h.androidVersion)throw Error('尚未取得版本，请检查电脑中转');
    const demo=h.mode==='demo'||s.status?.mode==='demo',order=versionOrder(s.info.version,h.androidVersion);
    const standard=privateName(s.info.url||'');
    ctx.upgradable=order!=null&&order<0&&standard;
    const kv=(title,value,alert=false)=>`<div class="spread kv"><span>${title}</span><b class="${alert?'red':''}">${esc(value)}</b></div>`;
    const ready=h.loggedIn&&h.compatible&&!h.paused;
    const headline=demo?'演示模式':!h.loggedIn?'请在电脑登录 ChatGPT':!h.compatible?'Codex 版本待核对':h.paused?'电脑已暂停接单':'电脑已就绪';
    const advice=demo?'演示服务不会调用 Codex。':!h.loggedIn?'登录后，在电脑控制台重新检查。':!h.compatible?'请先在电脑检查适配版本，避免任务失败。':h.paused?'在电脑确认暂停原因后再恢复接单。':'已检查本机登录与版本，不会发出模型请求。此处无法核对剩余额度。';
    const update=order==null?'无法比较版本，请到电脑控制台核对。':order>0?'手机版本较新，请同步更新电脑端。':order<0?
      standard?'发现新版本，保留旧应用并直接覆盖安装。':'发现新版本，请用系统相机扫描电脑控制台的安装码。':'手机和电脑上的安装包版本一致。';
    $('safe-body').innerHTML=`<div class="safe-hero">
      ${tile(ready||demo?'pc':'alert')}<div><h3>${headline}</h3><p class="note">${advice}</p></div></div>
      <div class="safe-checks">
        ${kv('电脑中转',h.version)}
        ${kv('Codex 版本',h.codexVersion||'未取得')}
        ${kv('ChatGPT 登录',demo?'演示':h.loggedIn?'已登录':'未确认',!h.loggedIn&&!demo)}
        ${kv('交互协议',demo?'演示':h.compatible?'已核对':'未匹配',!h.compatible&&!demo)}
        ${kv('排队任务',Number.isSafeInteger(h.queueCount)?h.queueCount+' 个':'未知')}
        ${kv('手机应用版本',s.info.version||'未知')}
        ${kv('电脑安装包',h.androidVersion)}
      </div>
      <p class="note">${update}</p>
      ${ctx.upgradable?btn('safe-update','前往私网下载','primary wide'):''}
      ${btn('safe-health',ic('refresh',17)+'重新检查','light wide')}`;
  }
  async function handle(action,key){
    if(!s.info.paired||gated())return;
    if(action==='safe-lock')return view('应用锁','lock',async ctx=>showLock(ctx,await native('lockInfo')));
    const ctx=shade;
    if(action==='safe-lock-set'&&ctx?.view==='lock'&&same(ctx)&&ctx.info?.available){
      const info=await native('lockSet',{enabled:!ctx.info.enabled});
      if(!same(ctx))return;
      s.info.appLocked=!!info.enabled;
      paint();
      showLock(ctx,info);
      toast(info.enabled?'应用锁已开启':'应用锁已关闭');
      return;
    }
    if(action==='safe-permissions')return view('权限管理','permissions',async current=>permissions(current,await api('permissions')));
    if(action==='safe-scope')return changePermission(ctx,key);
    if(action==='safe-audit')return view('操作记录','audit',async current=>audit(current,await api('audit')));
    if(action==='safe-event'&&ctx?.view==='audit'&&same(ctx)){
      const task=ctx.rows?.[key]?.taskId;
      if(!/^[a-zA-Z0-9_-]{8,80}$/.test(task||''))return;
      closeDialog();return act('task',task);
    }
    if(action==='safe-health')return view('健康检查与更新','health',async current=>health(current,await api('health')));
    if(action==='safe-update'&&ctx?.view==='health'&&same(ctx)&&ctx.upgradable){
      const url=s.info.url;
      if(!privateName(url))return;
      return confirmBox('前往手机浏览器？',`将从已配对的电脑下载新版安装包。请核对地址，手动完成覆盖安装。\n\n${url}/install`,'打开浏览器',async()=>{
        if(gated()||s!==ctx.session||url!==s.info.url)return;
        await native('openUpdate');
      });
    }
  }
  return {entry,act:handle};
})();
