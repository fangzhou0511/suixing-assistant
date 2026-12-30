'use strict';
const Drafts=(()=>{
  const list=()=>s.shelf||(s.shelf=[]);
  const has=d=>!!(d.prompt?.trim()||d.source||d.files.length||d.selectedFiles?.length);
  const drop=f=>{if(f.id)native('release',{id:f.id}).catch(()=>{})};
  function store(d){return {...d,files:Library.serialize(d),pending:null}}
  function snapshot(){return list().map(store)}
  function restore(data){s.shelf=(Array.isArray(data)?data:[]).slice(0,8).filter(d=>d&&Object.hasOwn(methods,d.action)&&typeof d.prompt==='string')
    .map(d=>({...initDraft(),...d,pending:null,files:Library.restore(d)}))}
  function park(){
    if(!draftGuard())return false;
    if(has(s.draft)){
      if(list().length>=8){toast('草稿箱已满，请先处理或删除一份');return false}
      list().unshift({...s.draft,savedAt:Date.now()});
    }
    s.draft={...initDraft(),projectId:s.draft.projectId};
    s.dictation=null;return true
  }
  function cancel(){
    if(shade?.incoming){for(const f of shade.incoming.files||[])drop(f);delete shade.incoming}
  }
  function incoming(data){
    const release=()=>{for(const f of data.files||[])drop(f)};
    if(!draftGuard()){release();return}
    if(shade?.incoming){release();toast('请先处理上一次分享，再重新分享');return}
    if(shade)closeDialog();
    if(!has(s.draft)&&!data.rejected)return accept(data,false);
    openDialog('把分享内容放在哪里？','<div class="stack"><p class="long two">'+esc(data.text||'')+'</p>'+
      (data.files||[]).map(f=>'<p class="note long">'+esc(f.name)+' · '+size(f.size)+'</p>').join('')+
      '<p class="sub">新建会保留原草稿，追加会合并到当前任务。内容需要你确认后才会发送。</p>'+
      btn('ds-new-share','新建任务','primary wide')+btn('ds-append','追加到当前草稿','light wide')+btn('close','取消','text wide')+'</div>',{incoming:data});
  }
  function accept(data,fresh){
    if(!draftGuard()||fresh&&!park())return;
    if(shade)delete shade.incoming;
    const d=s.draft, old=d.prompt,files=data.files||[],errors=data.rejected||[];
    go('home');
    if(data.text){
      const text=old+(old?'\n':'')+data.text;
      if(text.length>12000)errors.push('文字超出 12000 字，未追加');
      else d.prompt=text
    }
    const good=[];
    for(const f of files){
      const cause=d.files.length>=4?'最多 4 个附件':f.size>8388608?'超过 8 MiB':
        !/\.(txt|md|csv|pdf|docx|pptx|xlsx|eml|ics|png|jpe?g)$/i.test(f.name)?'格式不支持':
        /\.(png|jpe?g)$/i.test(f.name)&&d.files.some(x=>/\.(png|jpe?g)$/i.test(x.name))?'一次只能添加一张图片':'';
      if(cause){drop(f);errors.push(f.name+' · '+cause)}
      else {good.push(f);d.files.push(f)}
    }
    const textAdded=old!==d.prompt;
    s.dictation=null;delete d.template;saveNow();paint();
    const summary=(textAdded?'文字已加入。':'')+(files.length||errors.length?'已加入 '+good.length+' 个附件。':'');
    if(errors.length)openDialog('请核对分享结果','<div class="stack"><b>'+esc(summary)+'</b>'+errors.map(x=>'<p class="long red">'+esc(x)+'</p>').join('')+btn('close','知道了','primary wide')+'</div>');
    else toast(summary+'请核对后发送');
  }
  function view(){
    const buttons=list().map((d,i)=>'<div class="row">'+btn('ds-load','<span class="grow"><b class="two long">'+esc(d.prompt||d.sourceName||d.files[0]?.name||'草稿')+'</b><small>'+esc(methods[d.action][0])+' · '+d.files.length+' 个附件 · '+dt(d.savedAt,true)+'</small></span>','entry grow',i)+icon('ds-delete','x','删除这份草稿',i)+'</div>').join('');
    openDialog('草稿箱','<div class="stack"><p class="note">在本机加密保存，最多 8 份。切换时保留当前草稿，未上传的附件在重启后需重选。</p>'+
      btn('ds-new','暂存并新建','primary wide')+(buttons?'<div class="list">'+buttons+'</div>':'<p class="note">暂存后可在这里切换任务。</p>')+'</div>')
  }
  function act(a,k){
    if(a==='ds-open')return view();
    if((a==='ds-append'||a==='ds-new-share')&&shade?.incoming)return accept(shade.incoming,a==='ds-new-share');
    if(!draftGuard())return;
    if(a==='ds-new'&&park()){saveNow();go('home');return}
    const d=list()[k];if(!d)return;
    if(a==='ds-load'){
      list().splice(Number(k),1);park();s.draft=d;saveNow();go('home');return;
    }
    if(a==='ds-delete')return confirmBox('删除这份草稿？','不会移除原始文件或电脑成品。','删除',()=>{
      const i=list().indexOf(d);if(i>=0){list().splice(i,1);d.files.forEach(drop);saveNow()}view()
    },true)
  }
  return {snapshot,restore,act,incoming,cancel,entry:()=>btn('ds-open',ic('folder',15)+'草稿箱'+(list().length?' · '+list().length:''),'text ds-open')};
})();
