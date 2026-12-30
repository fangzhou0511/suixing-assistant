'use strict';
// Loaded before ui.js. All state is local to the paired device, persisted by the encrypted draft.
const VoicePro=(()=>{
  let current=null;
  const defaults=()=>({terms:[],commands:[]});
  const snapshot=()=>s.voicePro||(s.voicePro=defaults());
  const validText=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!x.includes('\0');
  function restore(value){
    s.voicePro=defaults();
    if(Array.isArray(value?.commands))s.voicePro.commands=value.commands.filter(c=>
      validText(c?.phrase,32)&&validText(c?.body,600)&&Object.hasOwn(methods,c?.action)&&
      typeof c.projectId==='string'&&c.projectId.length<=100&&(!c.format||Object.hasOwn(formats,c.format))
    ).slice(0,12).map(c=>({phrase:c.phrase,body:c.body,action:c.action,projectId:c.projectId,format:c.format||''}));
    if(Array.isArray(value?.terms))s.voicePro.terms=value.terms.filter(x=>validText(x?.from,40)&&validText(x?.to,60)).slice(0,60).map(x=>({from:x.from,to:x.to}));
  }
  function button(){
    return '<button class="vp-open" type="button" data-action="vp-open" aria-label="连续听写">'+ic('wave',19)+'<span>连续</span></button>';
  }
  function row(key,image,label,detail){
    return '<button class="entry" data-action="'+key+'">'+tile(image)+'<span class="grow"><b>'+esc(label)+'</b><small>'+esc(detail)+'</small></span>'+ic('right',17)+'</button>';
  }
  function settings(){
    return row('vp-terms','edit','个人词库',snapshot().terms.length+' 条 · 校正常用词的听写结果')+
      row('vp-commands','wave','快捷指令',snapshot().commands.length+' 条 · 用短语填入整段要求');
  }
  function choices(options,field){
    const terms=snapshot().terms;
    if(!options.length)return options;
    // One literal pass. Do not treat user vocabulary as regex syntax or as a chain of instructions.
    const ordered=[...terms].sort((a,b)=>b.from.length-a.from.length);
    function replace(text){
      let out='';
      for(let i=0;i<text.length;){
        const hit=ordered.find(r=>text.startsWith(r.from,i));
        if(hit){out+=hit.to;i+=hit.from.length}
        else out+=text[i++];
        if(out.length>12000)return text;
      }
      return out;
    }
    const adjusted=options.map(x=>Talk5.normalized(replace(x)));
    return [...new Set([adjusted[0],options[0],...adjusted.slice(1),...options.slice(1)])].slice(0,3);
  }
  const dual=(x,y)=>'<div class="row">'+x+y+'</div>';
  const listed=(action,key,first,second)=>'<button class="entry" data-action="'+action+'" data-key="'+key+'"><span class="grow"><b class="one">'+esc(first)+'</b><small class="two">'+esc(second)+'</small></span>'+ic('right',17)+'</button>';
  function termsPage(){
    const terms=snapshot().terms;
    openDialog('个人词库','<div class="stack vp-manager"><p class="sub">把经常听错的词换成惯用写法。仅在手机本地处理，保留首条原文供核对。最多 60 条。</p>'+
      btn('vp-term-new',ic('plus',18)+'添加词条','light wide')+
      (terms.length?'<div class="list">'+terms.map((x,i)=>listed('vp-term-edit',i,x.from,'替换为 '+x.to)).join('')+'</div>':'<div class="vp-empty">例如把「扣代克斯」改为 Codex</div>')+'</div>');
  }
  function termEditor(index){
    const term=snapshot().terms[index];
    openDialog(term?'编辑词条':'添加词条','<div class="stack vp-manager">'+
      '<label>常被听成<input id="vp-from" placeholder="例如 扣代克斯" maxlength="40" value="'+esc(term?.from)+'"></label>'+
      '<label>替换为<input id="vp-to" placeholder="例如 Codex" maxlength="60" value="'+esc(term?.to)+'"></label>'+
      dual(btn('vp-terms','返回','light grow'),btn('vp-term-save','保存词条','primary grow',index))+
      (term?btn('vp-term-delete','移除此条','danger wide',index):'')+'</div>');
  }
  async function persist(field,values,next){
    const session=s,old=snapshot()[field];
    snapshot()[field]=values;
    try{
      await saveNow();
      if(s===session&&!gated()){
        tapFeedback('confirm');paint();next();
      }
    }catch(e){if(s===session&&snapshot()[field]===values)snapshot()[field]=old;throw e;}
  }
  function saveTerm(i){
    const terms=snapshot().terms,from=$('vp-from').value.trim(),to=$('vp-to').value.trim();
    if(!validText(from,40)||!validText(to,60)||from===to)return toast('请填写两个不同的词');
    if(terms.some((x,j)=>x.from===from&&i!==j))return toast('已经添加过这个词，请编辑原词条');
    const next=[...terms];
    if(i===-1)next.unshift({from,to});else if(next[i])next[i]={from,to};else return;
    if(next.length>60)return toast('词库已满，请先移除旧词条');
    return persist('terms',next,termsPage);
  }
  const formats={docx:'Word',xlsx:'Excel',pptx:'PPT',md:'Markdown',txt:'纯文本'};
  const formatRules=[['docx',/word\b|docx\b|文字文档/i],['xlsx',/excel\b|xlsx\b|工作簿|电子表格/i],['pptx',/pptx?\b|powerpoint\b|幻灯片|演示稿/i],['md',/markdown\b|\.md\b/i],['txt',/纯文本|\.txt\b/i]];
  function infer(text){
    if(!text||s.draft.pending||s.draft.source)return;
    const types=[
      ['email',/邮件|回信|email|回函/i],
      ['document',/文档|报告|表格|周报|论文|简历|计划书|演示稿|纪要/],
      ['calendar',/日历|日程|安排会议|约个会/],
      ['develop',/写代码|修复代码|改代码|调试程序|修复程序|修复.{0,5}bug|写脚本|重构代码/i]
    ].filter(([,test])=>test.test(text)).map(x=>x[0]);
    const matched=formatRules.filter(([,test])=>test.test(text)).map(x=>x[0]);
    if(matched.length&&!types.includes('document'))types.push('document');
    if(types.length>1||matched.length>1)return;
    const action=types[0]||s.draft.action,format=matched[0]||'';
    const named=s.projects.filter(x=>x.name.length>=2&&text.toLowerCase().includes(x.name.toLowerCase()));
    const allowed=s.projects.filter(x=>x.actions.includes(action)&&!['assistant-lab','code-sample'].includes(x.id));
    const target=named.length?named.length===1&&named[0]:
      project()?.actions.includes(action)?project():allowed.length===1&&allowed[0];
    if(!target||!target.actions.includes(action))return;
    const newProject=target.id!==s.draft.projectId;
    if(!newProject&&s.draft.action===action&&(!format||format===s.draft.format))return;
    return {action,format,projectId:target.id,newProject};
  }
  function summary(opt){
    return [nameOf(opt.projectId),methods[opt.action]?.[0],opt.format&&formats[opt.format],opt.facts].filter(Boolean).join(' · ');
  }
  const cleanPhrase=text=>text.trim().replace(/[\s,，。.!！?？]+$/g,'').toLowerCase();
  function commandsPage(){
    const list=snapshot().commands;
    openDialog('快捷指令','<div class="stack vp-manager"><p class="sub">自定义一句口令和对应的工作要求。在首页说出或输入完整口令，就能预览并填入草稿。最多 12 条。</p>'+
      btn('vp-command-new',ic('plus',18)+'添加指令','light wide')+
      (list.length?'<div class="list">'+list.map((x,i)=>listed('vp-command-edit',i,x.phrase,x.body)).join('')+'</div>':
       '<div class="vp-empty">例子「检查作业」<br>逐项比照评分标准，列出遗漏和修改建议。</div>')+'</div>');
  }
  const pick=(id,label,choices,selection)=>'<label>'+label+'<select id="'+id+'">'+choices.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===selection?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
  function commandEditor(index){
    const c=snapshot().commands[index],available=s.projects.filter(x=>!['assistant-lab','code-sample'].includes(x.id));
    const projects=[['','当前项目'],...available.map(x=>[x.id,x.name])];
    if(c?.projectId&&!available.find(x=>x.id===c.projectId))projects.push([c.projectId,'该项目暂不可用']);
    openDialog(c?'编辑指令':'添加指令','<div class="stack vp-manager">'+
      '<label>口令<input id="vp-phrase" maxlength="32" placeholder="例如 检查作业" value="'+esc(c?.phrase)+'"></label>'+
      '<label>要填入的内容<textarea id="vp-body" maxlength="600" rows="3" placeholder="例如 按附件里的评分标准逐项检查，列出遗漏。">'+esc(c?.body)+'</textarea></label>'+
      pick('vp-project','工作项目',projects,c?.projectId)+
      dual(pick('vp-kind','任务类型',Object.entries(methods).map(([k,v])=>[k,v[0]]),c?.action),
           pick('vp-format','文档格式',Object.entries(formats),c?.format))+
      '<small class="sub">文档格式仅适用于「做文档」。需要附件时，请在发送前手动选择。</small>'+
      dual(btn('vp-commands','返回','light grow'),btn('vp-command-save','保存指令','primary grow',index))+
      (c?btn('vp-command-delete','移除指令','danger wide',index):'')+'</div>');
    const kind=$('vp-kind');
    const update=()=>{$('vp-format').disabled=kind.value!=='document'};
    kind.addEventListener('change',update);update();
  }
  function saveCommand(i){
    const next=[...snapshot().commands],phrase=$('vp-phrase').value.trim(),body=$('vp-body').value.trim();
    const projectId=$('vp-project').value,action=$('vp-kind').value,format=action==='document'?$('vp-format').value:'';
    if(!validText(phrase,32)||!cleanPhrase(phrase)||!validText(body,600)||cleanPhrase(body)===cleanPhrase(phrase))return toast('请填写口令和不同的工作要求');
    if(next.some((x,j)=>cleanPhrase(x.phrase)===cleanPhrase(phrase)&&i!==j))return toast('已有相同口令，请编辑原指令');
    if(projectId&&!s.projects.some(p=>p.id===projectId&&p.actions.includes(action)))return toast('当前项目不支持该类型，请检查授权');
    const c={phrase,body,projectId,action,format};
    if(i===-1)next.unshift(c);else if(next[i])next[i]=c;else return;
    if(next.length>12)return toast('指令已满，请先移除旧指令');
    return persist('commands',next,commandsPage);
  }
  function candidate(m){
    if(gated()||s.page!=='home'||s.submitting||s.draft.pending||s.draft.source)return;
    const active=m&&m.field==='prompt'&&voiceValid(m);
    const text=active?m.text:s.draft.prompt;
    const exact=text&&snapshot().commands.find(x=>cleanPhrase(x.phrase)===cleanPhrase(text));
    const similar=text?snapshot().commands.filter(x=>Talk5.find(x.phrase,text)):[];
    const command=exact||(similar.length===1?similar[0]:null);
    if(command){
      const projectId=command.projectId||s.draft.projectId;
      const p=s.projects.find(x=>x.id===projectId);
      return {...command,projectId,newProject:projectId!==s.draft.projectId,unavailable:!p?.actions.includes(command.action)};
    }
    const understood=Talk5.interpret(text);
    const guess=infer(understood);
    if(guess)guess.facts=Talk5.facts(text);
    return guess;
  }
  function suggest(n,m){
    if(m.field!=='prompt')return;
    $('vp-type')?.remove();
    n.querySelector('.vp-choice')?.remove();
    const opt=candidate(m),simple=n.querySelector('[data-action="voice-mode"]');
    if(simple)simple.hidden=!!opt&&(!!opt.format||opt.newProject||!!opt.phrase);
    if(!opt||(simple&&!simple.hidden))return;
    n.insertAdjacentHTML('beforeend',suggestion(opt));
  }
  function suggestion(opt){
    const title=opt.phrase?'使用指令「'+opt.phrase+'」':summary(opt);
    return btn('vp-apply',ic('spark',16)+'<span class="one">'+esc(title)+'</span>'+ic('right',15),'vp-choice light wide');
  }
  function askChange(){
    const draft=s.draft,session=s,plan=candidate(s.dictation),before=draft.prompt;
    if(!plan)return toast('内容已变更，请重新核对');
    if(plan.unavailable)return toast('目标项目暂不可用，请核对项目和权限');
    const notice=summary(plan)+(plan.phrase?'\n\n'+plan.body+'\n':'')+(plan.newProject?'\n草稿和附件会随你切换到该项目。':'')+'\n只更新草稿，仍由你点发送。';
    confirmBox('应用输入建议？',notice,'应用到草稿',()=>{
      if(s!==session||gated()||!draftGuard()||s.page!=='home'||draft!==s.draft||
        before!==draft.prompt||JSON.stringify(candidate(s.dictation))!==JSON.stringify(plan))return toast('草稿已变化，请重新核对');
      if(plan.phrase){
        const m=s.dictation;
        const replacement=m?.field==='prompt'&&voiceValid(m)?
          m.before.slice(0,m.a)+plan.body+m.before.slice(m.b):plan.body;
        if(replacement.length>12000)return toast('超过输入上限，请先缩短草稿');
        draft.prompt=replacement;delete draft.template;s.dictation=null;
      }
      draft.action=plan.action;
      draft.projectId=plan.projectId;
      if(plan.format)draft.format=plan.format;
      paint();saveNow();tapFeedback('confirm');
    });
  }
  function refreshTyped(){
    const el=$('prompt-note');if(!el)return;
    $('vp-type')?.remove();
    if(s.dictation?.field==='prompt'&&voiceValid(s.dictation))return;
    const opt=candidate(null);
    if(opt)el.insertAdjacentHTML('afterend','<div id="vp-type">'+suggestion(opt)+'</div>');
  }
  // Window receives the bubbling event after ui.js has persisted the new value in memory.
  window.addEventListener('input',e=>{
    if(e.target.id==='prompt'||e.target.id==='format')queueMicrotask(refreshTyped);
  });
  function closed(){
    if(!current)return;
    if(!current.consumed&&$('vp-words')?.value.trim()){s.dictationCache=$('vp-words').value.slice(0,12000);saveNow();if(!gated())toast('听写已暂存，下次打开可继续')}
    const {token}=current;
    current=null;
    native('dictation',{op:'cancel',token}).catch(()=>{});
  }
  function open(){
    if(!draftGuard()||shade||s.recognizing)return;
    const el=$('prompt');if(!el||el.readOnly)return;
    const end=!el.dataset.focused&&!el.selectionStart&&!el.selectionEnd;
    current={token:uuid(),phase:'idle',session:s,parts:[],partial:'',raw:'',m:{field:'prompt',scope:voiceScope('prompt'),before:el.value,
      a:end?el.value.length:el.selectionStart,b:end?el.value.length:el.selectionEnd,template:s.draft.template}};
    openDialog('连续听写','<div class="stack vp-panel">'+
       '<div class="vp-reel"><div id="vp-bars" aria-hidden="true">'+('<i></i>'.repeat(17))+'</div><b id="vp-status" role="status"></b></div>'+
       '<p class="sub" id="vp-note"></p><textarea id="vp-words" rows="5" aria-label="分段听写内容" maxlength="12000" placeholder="说完一段，可以接着说。暂停后可编辑文字。"></textarea>'+
       '<div id="vp-buttons" class="row"></div><button id="vp-short" data-action="vp-short" class="text wide">改用单句听写</button></div>',current);
    const words=$('vp-words');
    words.addEventListener('input',()=>{s.dictationCache=words.value;saveSoon()});
    if(s.dictationCache){
      words.value=s.dictationCache;current.parts=[words.value];
      phase('finished','已恢复上次的听写文字，可继续说或加入草稿。');
      words.insertAdjacentHTML('afterend',btn('vp-drop','丢弃暂存文字','text'));return;
    }
    phase('idle','首次使用需要麦克风权限。系统识别服务可能联网。仅前台收音，每次最多 3 分钟；内容不会自动发送。');
  }
  function live(){
    return current && current===shade && current.session===s && !gated() && $('vp-words');
  }
  function phase(state,note=''){
    if(!live())return;
    current.phase=state;
    const active=['starting','listening','finalizing'].includes(state);
    $('vp-words').readOnly=active;
    $('vp-status').textContent=({idle:'准备好后点开始',starting:'正在连接系统听写',listening:'正在听写',finalizing:'正在整理最后一句',paused:'已暂停',finished:'核对后加入草稿',unavailable:'分段听写不可用'})[state];
    $('vp-note').textContent=note||({
      listening:'中途可暂停，切到后台会自动停止收音。',paused:'可以修改文字，继续说或结束。',finished:'请核对姓名、数字和时间。'
    })[state]||'';
    $('vp-bars').classList.toggle('vp-active',state==='listening');
    if(state!=='listening')$('vp-bars').dataset.level='0';
    $('vp-short').hidden=active||!!$('vp-words').value;
    const action=(key,title,c='primary')=>btn('vp-'+key,title,c+' grow');
    $('vp-buttons').innerHTML=state==='idle'?action('start','开始听写'):
        state==='starting'?action('cancel','取消','light'):
        state==='listening'?action('pause','暂停','light')+action('finish','结束'):
        state==='finalizing'?action('cancel','取消听写','light'):
        state==='paused'?action('start','继续','light')+action('finish','结束'):
        (state==='unavailable'?action('start','重试','light'):action('start','继续说','light'))+action('use','加入草稿');
  }
  function join(){
    if(!live())return;
    const el=$('vp-words');
    const text=[...current.parts,current.partial].filter(Boolean).join('\n');
    if(text.length>12000){
      native('dictation',{op:'cancel',token:current.token}).catch(()=>{});
      current.token=uuid();phase('finished','听写长度已超出限制，请分段编辑。');
    }
    el.value=text;el.scrollTop=el.scrollHeight;
  }
  async function control(op){
    if(!live())return;
    const c=current;
    if(op==='start'){
      c.token=uuid();c.parts=[$('vp-words').value];c.partial='';
      phase('starting');
    }else if(c.phase==='paused'&&op==='finish'){
      phase('finished');return;
    }else phase('finalizing');
    try{await native('dictation',{op,token:c.token,...s.voicePrefs})}
    catch(e){if(current===c)phase('unavailable',e.message)}
  }
  function event(data){
    if(!live()||data.token!==current.token)return;
    const c=current, val=typeof data.text==='string'?data.text:'';
    switch(data.state){
      case 'volume':$('vp-bars').dataset.level=String(Number(data.level)||0);return;
      case 'partial':c.partial=val;join();return;
      case 'segment':case 'partialEnd':
        if(val)c.parts.push(val);
        c.partial='';join();s.dictationCache=$('vp-words').value.slice(0,12000);saveNow();return;
      case 'unavailable':case 'paused':case 'finished':case 'finalizing':case 'listening':
        phase(data.state,val);return;
    }
  }
  async function act(action,key){
    if(gated())return;
    switch(action){
      case 'vp-open':open();return;
      case 'vp-terms':return termsPage();
      case 'vp-apply':return askChange();
      case 'vp-commands':return commandsPage();
      case 'vp-command-new':return commandEditor(-1);
      case 'vp-command-edit':return commandEditor(Number(key));
      case 'vp-command-save':return saveCommand(Number(key));
      case 'vp-command-delete':{
        const index=Number(key),list=snapshot().commands;
        if(!list[index])return;
        return confirmBox('移除指令',list[index].phrase,'移除',()=>persist('commands',list.filter((_,i)=>i!==index),commandsPage),true);
      }
      case 'vp-term-new':return termEditor(-1);
      case 'vp-term-edit':return termEditor(Number(key));
      case 'vp-term-save':return saveTerm(Number(key));
      case 'vp-term-delete':{
        const index=Number(key),terms=snapshot().terms;
        if(!terms[index])return;
        return confirmBox('移除词条',terms[index].from+' → '+terms[index].to,'移除',()=>persist('terms',terms.filter((_,i)=>i!==index),termsPage),true);
      }
      case 'vp-start':case 'vp-pause':case 'vp-finish':tapFeedback();return control(action.slice(3));
      case 'vp-drop':if(live()){current.consumed=true;s.dictationCache='';saveNow();closeDialog();return open()}return;
      case 'vp-cancel':return closeDialog();
      case 'vp-short':{
        if(!live())return;
        const goShort=()=>voice('prompt'),text=$('vp-words').value;
        if(text)return toast('请先加入草稿，再继续单句听写。');
        closeDialog();
        return goShort();
      }
      case 'vp-use':{
        if(!live()||$('vp-words').readOnly)return;
        const m=current.m,raw=$('vp-words').value.trim();
        if(!raw)return toast('请先听写或输入文字');
        if(!voiceValid(m))return toast('草稿已变化，请先核对');
        if(raw.length+m.before.length+m.a-m.b>12000)return toast('内容过长，请分次加入草稿');
        const opts=choices([raw],'prompt');
        current.consumed=true;m.continuous=true;s.dictationCache=raw;saveSoon();
        closeDialog();tapFeedback('confirm');
        if(opts.length>1||m.a!==m.b)return voiceReview({...m,text:opts[0],options:opts});
        return applyVoice({...m,options:opts},raw);
      }
    }
  }
  return {button,settings,snapshot,restore,act,closed,event,choices,suggest};
})();
