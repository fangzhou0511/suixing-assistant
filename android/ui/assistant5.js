'use strict';
const Assistant5=(()=>{
  const item=(a,svg,title,note,k='')=>btn(a,tile(svg)+'<span class="grow"><b>'+esc(title)+'</b><small>'+esc(note)+'</small></span>'+ic('right',17),'entry',k);
  const prefs=()=>'<div class="list">'+item('a5-prefs','person','个人偏好',s.personalPrefs?'已启用 · 新任务按偏好处理':'语言、语气、篇幅和输出习惯')+'</div>';
  function configure(){
    openDialog('个人偏好','<div class="stack"><p class="sub">保存后会随新交办发给电脑，并可能交给 Codex。听写录音和本地识别不带偏好。请勿填写密码或个人证件。</p>'+
      '<label>希望助手怎样回答<textarea rows="5" id="a5-pref" maxlength="1000" placeholder="例如，用中文回答，先说结论，邮件简短自然。">'+esc(s.personalPrefs)+'</textarea></label>'+
      '<div class="a5-tags">'+['用简体中文','先说结论','逐步说明','邮件语气自然','专业术语附英文'].map(t=>btn('a5-tag',t,'light',t)).join('')+'</div>'+
      btn('a5-save','保存偏好','primary wide')+btn('a5-clear','清空偏好','text wide')+'<small class="sub">清空只影响之后的新交办。已创建的定时任务保留创建时确认的偏好。</small></div>');
  }
  async function save(value){
    const session=s,prev=s.personalPrefs;
    s.personalPrefs=value;
    try{await saveNow()}catch(e){if(s===session)s.personalPrefs=prev;throw e}
    if(s!==session||gated())return;
    closeDialog();paint();toast(value?'已保存个人偏好':'个人偏好已清空');
  }
  function use(d){
    if(!s.personalPrefs||d.localScan||d.pending)return '';
    return '<button class="a5-pref" type="button" data-action="a5-use" role="switch" aria-checked="'+!d.skipPrefs+'">'+ic('spark',15)+'<span>本次'+(d.skipPrefs?'不使用':'使用')+'个人偏好</span>'+ic(d.skipPrefs?'plus':'check',15)+'</button>';
  }
  function mail(){
    const m=s.status?.office||{},granted=s.status?.capabilities?.mail!==false;
    const accounts=[['google','Gmail'],['microsoft','Outlook']].filter(([key])=>granted&&m[key]);
    const last=s.tasks.filter(t=>t.action==='email').slice(0,5);
    openDialog('邮件工作台','<div class="stack"><p class="sub">选择一封来信或粘贴内容，写明要点。助手只起草，你核对收件人后自行发送。</p>'+
      '<div class="list">'+item('quick','mail','粘贴或撰写','打开邮件草稿，保留现有输入','email')+
      accounts.map(([key,n])=>item('inbox','mail',n,'从最近邮件中选择原信',key+'/mail')).join('')+'</div>'+
      (accounts.length?'<p class="note">请在 10 分钟内完成选择并交办。确认后正文会交给 Codex。</p>':'<p class="note">如需读取原信，请先在电脑连接已有邮箱并授权本机邮件权限。</p>')+
      '<b>最近的邮件任务</b>'+(last.length?taskList(last):'<div class="panel note">生成的回复可在这里回看，暂无记录。</div>')+'</div>');
  }
  function reply(t){
    if(t.action!=='email'||!t.answer)return '';
    const h=t.replyTo;
    return '<section class="panel stack"><h2>邮件草稿 · 尚未发送</h2>'+
      (h?'<div class="long">'+esc(h.provider==='microsoft'?'Outlook':'Gmail')+' · '+esc(h.date?dt(h.date,true):'')+'<br>发件人　'+esc(h.from)+'<br>原主题　'+esc(h.subject)+'</div>'+
       (h.preview?'<details><summary>查看原信摘要</summary><p class="long">'+esc(h.preview)+'</p></details>':''):
       '<p class="note">这份草稿没有关联的原信，请自行核对回复对象。</p>')+
      '<p class="sub">请核对实际回复地址、称呼、日期、附件及承诺，再到邮箱中粘贴并发送。</p>'+
      btn('copy-answer','复制草稿','light wide')+'</section>';
  }
  const office=()=>'<div class="list">'+item('a5-mail','mail','邮件工作台','选择原信、核对回复、回看草稿')+item('a5-auto','clock','定时与多步任务','选电脑时间或立即运行 · 使用现有订阅')+'</div>';
  const fmt=f=>({docx:'Word',md:'Markdown',txt:'纯文本'})[f]||'在任务中回复';
  const time=d=>d.time==='now'?'立即执行一次':'每天 '+d.time+' · 电脑时间 · 最多 '+d.limit+' 次';
  const summary=d=>time(d)+'\n'+d.steps.map((t,i)=>(i+1)+'. '+t).join('\n')+'\n结果：'+fmt(d.format)+(d.preferences?'\n个人偏好：'+d.preferences:'');
  function card(d){
    const state=d.active?'执行第 '+d.step+' 步':d.error?'已暂停':d.runs>=d.limit?'已结束':d.enabled?'待执行':'已暂停';
    return '<section class="panel stack a5-card"><div class="spread"><b class="one grow">'+esc(d.name)+'</b><small>'+state+'</small></div>'+
      '<p class="sub">'+esc(time(d))+'<br>已执行 '+d.runs+' / '+d.limit+(d.nextAt?' · 下次（手机时间）'+esc(dt(d.nextAt,true)):'')+'</p>'+
      (d.error?'<p class="note">'+esc(d.error)+'</p>':'')+
      '<details><summary>查看 '+d.steps.length+' 步要求与偏好</summary><p class="long">'+esc(summary(d))+'</p></details>'+
      '<div class="a5-tags">'+(d.lastTaskId?btn('task','查看任务','light',d.lastTaskId):'')+
      (d.enabled?btn('a5-pause','暂停','light',d.id):d.runs<d.limit&&d.time!=='now'?btn('a5-enable','启用','light',d.id):'')+
      (!d.active?btn('a5-remove','移除','text',d.id):'')+'</div></section>';
  }
  // Refresh only an open, active run. Leave expanded summaries and the user's position intact.
  function followPlans(owner,session){
    if(!owner.plans?.some(p=>p.active)||owner.refreshing)return;
    owner.refreshing=true;
    setTimeout(async()=>{
      owner.refreshing=false;
      if(owner!==shade||session!==s||gated()||!s.active||document.hidden||!$('a5-rows'))return;
      try{
        const {items}=await api('automations');
        if(owner!==shade||session!==s||gated()||!$('a5-rows'))return;
        const prev=owner.plans,el=$('a5-rows');
        if(JSON.stringify(items)!==JSON.stringify(prev)){
          const top=$('dialog').scrollTop;
          const opened=[...el.querySelectorAll('details')].map((n,i)=>n.open?prev[i]?.id:null);
          owner.plans=items;el.innerHTML=items.map(card).join('');
          el.querySelectorAll('details').forEach((n,i)=>n.open=opened.includes(items[i].id));
          $('dialog').scrollTop=top;
        }
        followPlans(owner,session);
      }catch{if(owner===shade)toast('未能更新，请点刷新重试')}
    },4500);
  }
  async function plans(body){
    const session=s,page=s.page,nowShade=shade;
    const data=await api('automations',body);
    if(session!==s||page!==s.page||gated()||shade!==nowShade)return;
    openDialog('定时与多步任务','<div class="stack" id="a5-plans"><div class="row">'+btn('a5-new','新建任务','primary grow')+btn('a5-auto','刷新','light')+'</div>'+
      '<p class="sub">电脑中转须在线，关机错过不会补发。仅使用个人办公和填入的文字，不会读取邮箱或自动发送。正式运行时每步单独占用订阅额度。</p>'+
      '<div class="stack" id="a5-rows">'+(data.items.length?data.items.map(card).join(''):'<p class="note">还没有任务。可以先试一次，再决定是否每天运行。</p>')+'</div></div>',{plans:data.items});
    followPlans(shade,session);
  }
  function creator(){
    openDialog('新建任务','<div class="stack" id="a5-form"><label>任务名称<input id="a5-name" maxlength="80" placeholder="例如，今日英语练习"></label>'+
      '<div id="a5-steps"><label>第 1 步<textarea id="a5-first" maxlength="3000" rows="3" placeholder="例如，出三道英语口语练习题。"></textarea></label></div>'+
      '<div class="a5-tags">'+btn('a5-step','＋ 添加一步','light')+btn('a5-less','移除末步','text')+'</div><small class="sub">最多 5 步，后一步接着上一步的答案做。任一步未成功就停止，只在最后一步生成所选格式。</small>'+
      '<label class="check"><input type="checkbox" id="a5-daily">按电脑时间每天运行</label>'+
      '<div id="a5-clock" class="row" hidden><label class="grow">电脑时间<input type="time" id="a5-time" value="08:00"></label><label class="grow">次数（1–30）<input type="number" min="1" max="30" value="1" id="a5-limit"></label></div>'+
      '<label>输出格式<select id="a5-format">'+['','docx','md','txt'].map(f=>'<option value="'+f+'">'+fmt(f)+'</option>').join('')+'</select></label>'+
      (s.personalPrefs?'<label class="check"><input type="checkbox" checked id="a5-include">沿用当前个人偏好</label>':'')+
      '<p class="note">默认只运行一次。仅用本页文字，不附带首页草稿或文件。点下一步核对后才会交办。</p>'+btn('a5-review','下一步，核对要求','primary wide')+'</div>');
    $('a5-daily').onchange=()=>{$('a5-clock').hidden=!$('a5-daily').checked};
  }
  function review(){
    const name=$('a5-name').value.trim(),daily=$('a5-daily').checked;
    const steps=[...$('a5-steps').querySelectorAll('textarea')].map(x=>x.value.trim());
    const d={op:'add',name,requestId:uuid(),time:daily?$('a5-time').value:'now',limit:daily?Number($('a5-limit').value):1,format:$('a5-format').value,preferences:$('a5-include')?.checked?s.personalPrefs:'',enabled:true,steps};
    if(!name||steps.some(t=>!t))return toast('请填写名称和每一步要求');
    if(!d.time||!Number.isInteger(d.limit)||d.limit<1||d.limit>30)return toast('请设置时间和 1 至 30 次的执行上限');
    $('a5-form').hidden=true;
    $('a5-form').insertAdjacentHTML('afterend','<div id="a5-check" class="stack"><b class="long">'+esc(d.name)+'</b><p class="long">'+esc(summary(d))+'</p>'+
      '<p class="note">'+(s.status?.mode==='demo'?'演示模式，不调用模型。':'将使用电脑现有 Codex 订阅，每步会占用额度。')+'共计最多 '+(d.limit*steps.length)+' 步。请确认名称、时间和次数。</p>'+
      btn('a5-create',daily?'确认定时执行':'确认立即执行','primary wide')+btn('a5-edit','返回修改','light wide')+'</div>');
    $('dialog').scrollTop=0;shade={definition:d};
  }
  async function handle(a,k){
    if(a==='a5-mail')return mail();
    if(a==='a5-auto')return plans();
    if(a==='a5-new')return creator();
    if(a==='a5-step'){
      const box=$('a5-steps'),index=box.children.length+1;
      if(index>5)return toast('一个任务最多 5 步');
      box.insertAdjacentHTML('beforeend','<label>第 '+index+' 步<textarea id="a5-step-'+index+'" rows="2" maxlength="3000" placeholder="例如，把上一步的内容整理成表格。"></textarea></label>');
      box.lastElementChild.scrollIntoView({block:'nearest'});return
    }
    if(a==='a5-less'){
      const box=$('a5-steps');
      if(box.children.length<2)return toast('请保留第一步');
      const field=box.lastElementChild.querySelector('textarea'),v=field.value;
      box.lastElementChild.remove();
      if(v){shade={undo:v};if(!$('a5-undo'))box.insertAdjacentHTML('afterend','<button class="text wide" id="a5-undo" data-action="a5-undo">撤销上次移除</button>')}
      return
    }
    if(a==='a5-undo'&&shade?.undo&&$('a5-steps').children.length<5){
      await handle('a5-step');$('a5-steps').lastElementChild.querySelector('textarea').value=shade.undo;
      $('a5-undo').remove();shade=true;return
    }
    if(a==='a5-review'){if($('a5-undo'))$('a5-undo').remove();return review()}
    if(a==='a5-edit'){$('a5-check').remove();$('a5-form').hidden=false;shade=true;return}
    if(a==='a5-create'&&shade?.definition){
      const edit=$('a5-check').querySelector('[data-action=a5-edit]');edit.disabled=true;
      try{await plans(shade.definition)}finally{edit.disabled=false}
      return
    }
    if(['a5-pause','a5-enable','a5-remove'].includes(a)){
      const op=a.slice(3),d=shade?.plans?.find(x=>x.id===k);if(!d)return;
      const label=({pause:'暂停',enable:'启用',remove:'移除'})[op];
      return confirmBox(label+'「'+d.name+'」？',op==='enable'?summary(d)+'\n剩余 '+(d.limit-d.runs)+' 次会使用电脑现有 Codex 订阅。':op==='pause'?'将停止本次和后续执行，已消耗的额度不会退回。':'已完成的任务记录保留。',label,()=>plans({op,id:k}),op!=='enable');
    }
    if(a==='a5-prefs')return configure();
    if(a==='a5-use'&&draftGuard()){s.draft.skipPrefs=!s.draft.skipPrefs;saveSoon();paint();return}
    if(a==='a5-tag'){
      const el=$('a5-pref'),old=el.value.trim();
      if(old.includes(k))return;
      const text=(old?old+'，':'')+k;
      if(text.length>1000)return toast('请先缩短偏好');
      el.value=text;return
    }
    if(a==='a5-save')return save($('a5-pref').value.trim());
    if(a==='a5-clear')return confirmBox('清空个人偏好？','此前已交办的任务和已保存的流程不受影响。','清空',()=>save(''),true);
  }
  return {prefs,use,office,reply,act:handle,resume(){if(shade?.plans)followPlans(shade,s)}};
})();
