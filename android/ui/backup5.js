'use strict';
const SettingsBackup=(()=>{
  const blocks=['focus','quick','recent'];
  const actions=['inspect','document','email','calendar','develop','review'];
  const val=(x,ok)=>{if(!ok)throw Error('备份设置的格式或版本不受支持');return x};
  const one=(x,allowed)=>val(x,allowed.includes(x));
  const text=(x,n,empty=false)=>val(x,typeof x==='string'&&x.length<=n&&!x.includes('\0')&&(empty||x.trim()));
  const list=(x,n)=>val(x,Array.isArray(x)&&x.length<=n);
  function items(x,allowed){
    list(x,allowed.length);
    return Array.from(new Set(x.map(v=>one(v,allowed))));
  }
  // Pick only preference fields. Never serialize the user session or on-device draft container.
  function clean(value){
    const {appearance:a,voicePrefs:v,voicePro:vp,design5:layout}=value||{};
    val(value,value?.version===1&&a&&v&&vp&&layout);
    const terms=list(vp.terms,60).map(t=>({from:text(t.from,40),to:text(t.to,60)}));
    const commands=list(vp.commands,12).map(c=>({phrase:text(c.phrase,32),body:text(c.body,600),
      projectId:val(c.projectId,typeof c.projectId==='string'&&/^[a-zA-Z0-9_-]{0,100}$/.test(c.projectId)),
      action:one(c.action,Object.keys(methods)),format:one(c.format||'',['','docx','xlsx','pptx','md','txt'])}));
    return {version:1,
      voicePro:{terms,commands},voicePrefs:{language:one(v.language,Object.keys(voiceLanguages)),offline:one(v.offline,[true,false])},
      appearance:{mode:one(a.mode,['auto','dark','light']),shown:items(a.shown,actions),order:items(a.order,actions)},
      design5:{mode:one(layout.mode,['pro','simple']),size:one(layout.size,['compact','large']),
        order:Array.from(new Set([...items(layout.order,blocks),...blocks])),hidden:items(layout.hidden,blocks)},
      personalPrefs:text(value.personalPrefs,1000,true)};
  }
  const snapshot=()=>clean({version:1,appearance:StylePro.snapshot(),voicePro:VoicePro.snapshot(),
    personalPrefs:s.personalPrefs||'',voicePrefs:s.voicePrefs,
    design5:s.design5||{mode:'pro',size:'compact',order:blocks,hidden:[]}});
  function apply(x){
    VoicePro.restore(x.voicePro);StylePro.restore(x.appearance);
    s.personalPrefs=x.personalPrefs;s.voicePrefs=x.voicePrefs;s.design5=x.design5;
  }
  function entry(){
    return '<div class="list"><button class="entry" data-action="bx-open">'+tile('transfer')+
      '<span class="grow"><b>设置备份与换机</b><small>加密导出或导入个人设置</small></span>'+ic('right',17)+'</button></div>';
  }
  function summary(x){
    const row=(key,val)=>'<div class="spread"><span>'+key+'</span><b>'+esc(val)+'</b></div>';
    return '<div class="bx-settings">'+
      row('主题与首页',({auto:'跟随系统',dark:'深色',light:'浅色'})[x.appearance.mode]+' · '+(x.design5.mode==='pro'?'完整':'简洁'))+
      row('语音偏好',voiceLanguages[x.voicePrefs.language]+(x.voicePrefs.offline?' · 优先离线':''))+
      row('词库与口令',x.voicePro.terms.length+' 条词库 · '+x.voicePro.commands.length+' 个口令')+
      row('个人偏好',x.personalPrefs.length+' 字')+'</div>';
  }
  const valid=c=>!!c?.backup&&c===shade&&s===c.session&&!gated()&&s.info.paired;
  const notice='<p class="note">不包含账号、配对、授权、聊天、任务、附件和草稿。请妥善保管含词库与指令的备份，忘记密码无法找回。新手机需单独配对。</p>';
  function open(){
    openDialog('设置备份与换机','<div class="stack bx-wrap">'+summary(snapshot())+notice+
      btn('bx-export',ic('save',17)+'加密导出设置','primary wide')+
      btn('bx-import',ic('folder',17)+'选择备份文件','light wide')+
      '<small>只打开自己信任的 .sxp 备份。导入前可查看设置内容。</small></div>',{backup:true,session:s});
  }
  function preview(c,x){
    const rows=(title,content)=>content?'<details><summary>'+title+'</summary>'+content+'</details>':'';
    const details=rows('检查个人偏好',x.personalPrefs?'<p class="long">'+esc(x.personalPrefs)+'</p>':'')+
      rows('查看快捷指令',x.voicePro.commands.map(t=>'<p class="long"><b>'+esc(t.phrase)+'</b> · '+esc(methods[t.action][0])+' · '+
        esc(!t.projectId?'当前项目':nameOf(t.projectId))+'<br>'+esc(t.body)+'</p>').join(''))+
      rows('查看词库',x.voicePro.terms.map(t=>'<p class="long">'+esc(t.from)+' → '+esc(t.to)+'</p>').join(''));
    openDialog('核对导入设置','<div class="stack bx-wrap">'+summary(x)+details+
      '<p class="note">应用后将替换本机上述设置。请先展开检查偏好和口令，任务记录与设备权限保持原样。不会自动执行任何指令。</p>'+
      btn('bx-apply','确认应用设置','primary wide')+btn('close','取消','light wide')+'</div>',{backup:true,session:c.session,pending:x});
  }
  async function actBackup(action){
    if(!s.info.paired||gated())return;
    if(action==='bx-open')return open();
    const c=shade;
    if(!valid(c)||c.working)return;
    c.working=true;
    try{
      if(action==='bx-export'){
        const r=await native('exportPrefs',snapshot());
        if(valid(c)&&r?.ok)toast('设置已加密保存，请妥善保管密码');
      }else if(action==='bx-import'){
        const data=await native('importPrefs');
        if(valid(c))preview(c,clean(data));
      }else if(action==='bx-apply'&&c.pending){
        const old=snapshot();apply(c.pending);
        try{await saveNow()}catch(e){if(c.session===s)apply(old);throw e}
        if(!valid(c))return;
        StylePro.apply();closeDialog();paint();toast('本机设置已更新');
      }
    }finally{c.working=false}
  }
  return {entry,act:actBackup};
})();
