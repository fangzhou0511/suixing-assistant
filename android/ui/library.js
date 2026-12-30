'use strict';
// Data held in an open sheet is scoped to the same pairing and discarded on close.
const Library=(()=>{
  const valid=id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id);
  const entry=()=>`<div class="list lib-start"><button class="entry" data-action="lib-open">${tile('folder')}<span class="grow"><b>文件中心</b><small>成品、上传与空间管理</small></span>${ic('right',17)}</button></div>`;
  const historyButton=()=>btn('lib-history',ic('search',17)+'查询更早的任务','text wide');
  const label=kind=>kind==='upload'?'上传':'成品';
  const canRemove=f=>f.kind==='upload'&&f.canDelete===true&&valid(f.id)&&
      !Files5.inUse(f);
  const stillOpen=ctx=>shade===ctx&&ctx.session===s&&s.info.paired&&!gated();
  const filePath=f=>f.taskId?`tasks/${enc(f.taskId)}/files/${enc(f.id)}`:'uploads/'+enc(f.id);
  function openSheet(history=false){
    const ctx={library:true,history,session:s,query:'',kind:'all',offset:0,previous:[],items:[],seq:0};
    const placeholder=history?'搜索历史任务':'搜索文件名';
    openDialog(history?'历史任务':'文件中心',`<div class="lib-sheet">
      <div class="row lib-find"><input id="lib-query" aria-label="${placeholder}" placeholder="${placeholder}" maxlength="100" enterkeyhint="search" autocomplete="off">${btn('lib-search','搜索','light')}</div>
      ${history?'':`<div class="filters">${[['all','全部'],['output','成品'],['upload','上传']].map(([id,title])=>btn('lib-kind',title,id==='all'?'sel':'',id)).join('')}</div>`}
      <div id="lib-result"></div></div>`,ctx);
    $('lib-query').addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('lib-query').blur();load(ctx,0,true).catch(showError)}
    });
    return load(ctx,0,true);
  }
  function capacity(data){
    const fraction=Math.min(1,Math.max(0,Number(data.used)/Number(data.limit)||0));
    return `<div class="lib-meter">
       <div class="spread"><b>已上传到电脑</b><small>${esc(data.count)} / ${esc(data.maxCount)} 份</small></div>
       <progress aria-label="上传空间" value="${fraction}" max="1"></progress>
       <small>${size(data.used)} / ${size(data.limit)} · 仅统计这台手机的上传</small>
       ${fraction>=.9||data.count>=data.maxCount*.9?'<p class="note">可用空间或数量不足一成，请先检查可清理的上传。</p>':''}
     </div>`;
  }
  function renderRows(ctx,data){
    const {history,items}=ctx;
    const pager=`<div class="spread lib-pager">
        ${ctx.previous.length?btn('lib-prev','上一页','text'):''}
        <small>${items.length?`${ctx.offset+1}–${ctx.offset+items.length} / ${esc(data.total)}`:'0 条结果'}</small>
        ${ctx.next!=null?btn('lib-next','下一页','text'):''}
      </div>`;
    let rows=items.length?'<div class="lib-files">'+items.map((f,i)=>history?
      `<button class="entry" data-action="lib-task" data-key="${i}">${tile(f.action)}<span class="grow"><b class="two">${esc(f.prompt)}</b><small>${dt(f.createdAt,true)} · ${esc(nameOf(f.projectId))}</small></span>${badge(f)}</button>`:
      `<button class="entry" data-action="lib-file" data-key="${i}">${tile(fileKind(f.name))}<span class="grow"><b class="two">${esc(f.name)}</b>
        <small>${label(f.kind)} · ${size(f.size)} · ${dt(f.createdAt,true)}${canRemove(f)?' · 可清理':''}</small></span>${ic('right',18)}</button>`
      ).join('')+'</div>':empty(history?'list':'folder',ctx.query?'没有匹配项':history?'暂无历史任务':'这里还没有文件',ctx.query?'试试更短的关键词。':history?'已交办的任务会出现在这里。':'上传资料或生成成品后可在这里查看。');
    if(!history)rows=capacity(data)+rows;
    return rows+pager;
  }
  async function load(ctx,offset,reset=false){
    if(!stillOpen(ctx))return;
    if(reset){ctx.query=$('lib-query').value.trim();ctx.previous=[]}
    const args={query:ctx.query,offset};
    if(!ctx.history)args.kind=ctx.kind;
    const n=++ctx.seq;
    $('lib-result').innerHTML='<p class="note" role="status">正在从电脑读取…</p>';
    try{
      const data=await api(ctx.history?'history':'library',args);
      if(n!==ctx.seq||!stillOpen(ctx))return;
      const items=ctx.history?data.tasks:data.files;
      if(!Array.isArray(items))throw Error('请更新电脑中转后再查询');
      ctx.items=items;ctx.offset=offset;
      ctx.next=Number.isSafeInteger(data.nextOffset)&&data.nextOffset>offset?data.nextOffset:null;
      $('lib-result').innerHTML=renderRows(ctx,data);$('dialog').scrollTop=0;
    }catch(e){
      if(n===ctx.seq&&stillOpen(ctx))$('lib-result').innerHTML=`<p class="sub">${esc(e.message)}</p>${btn('lib-search','重新查询','text wide')}`;
    }
  }
  function describe(file,ctx){
    const text=Files5.releasable(file)?'被 '+file.refCount+' 个已结束任务引用，可单独释放上传副本。':canRemove(file)?'当前未被任务或本机草稿使用。':file.kind==='upload'?'此文件被引用或正在使用，不能直接清理。':'这里只保存电脑生成的副本。';
    openDialog('文件详情',`<div class="stack">
       <div class="row">${tile(fileKind(file.name))}<div class="grow"><b>${esc(file.name)}</b><p class="note">${label(file.kind)} · ${size(file.size)}</p></div></div>
       <p class="note">${esc(nameOf(file.projectId))} · ${dt(file.createdAt,true)}</p>
       ${previewable(file.name)?btn('lib-preview','在手机预览','primary wide'):''}
       ${btn('lib-save',ic('save',18)+'保存到手机','light wide')}
       ${file.taskId?btn('lib-origin','查看原任务','light wide'):''}
       <p class="note">${text}</p>
       ${Files5.releasable(file)?btn('f5-release','释放历史上传副本','danger wide'):''}
       ${canRemove(file)?btn('lib-remove','清理这个上传副本','danger wide'):''}
       ${btn('lib-back','回到文件列表','text wide')}
     </div>`, {library:true,file,ctx,session:s});
  }
  async function returnList(ctx){
    if(ctx.session!==s||gated())return;
    openDialog('文件中心',ctx.content,ctx);
    $('lib-query').value=ctx.query;
    $('lib-query').addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('lib-query').blur();load(ctx,0,true).catch(showError)}
    });
    return load(ctx,ctx.offset);
  }
  async function navigate(id){
    if(!valid(id))return;
    closeDialog();
    return act('task',id);
  }
  async function actLibrary(action,key){
    if(!s.info.paired||gated())return;
    if(action==='lib-open'||action==='lib-history')return openSheet(action==='lib-history');
    if(action==='lib-reselect')return reselect(Number(key));
    const ctx=shade;
    if(action==='lib-output')return openOutput(key);
    if(!ctx?.library||!stillOpen(ctx))return;
    if(action==='lib-kind'&&['all','upload','output'].includes(key)){
      ctx.kind=key;
      for(const b of $('dialog').querySelectorAll('[data-action="lib-kind"]'))b.classList.toggle('sel',b.dataset.key===key);
      return load(ctx,0,true)
    }
    if(action==='lib-search')return load(ctx,0,true);
    if(action==='lib-next'&&ctx.next!=null){ctx.previous.push(ctx.offset);return load(ctx,ctx.next)}
    if(action==='lib-prev'&&ctx.previous.length)return load(ctx,ctx.previous.pop());
    if(action==='lib-task'&&ctx.items?.[key])return navigate(idOf(ctx.items[key]));
    if(action==='lib-file'&&ctx.items?.[key]){
      const file=ctx.items[key];
      if(!valid(file.id)||file.taskId&&!valid(file.taskId))return toast('这个文件编号不可用');
      const template=$('dialog').querySelector('.lib-sheet').cloneNode(true);
      template.querySelector('#lib-result').textContent='';
      ctx.content=template.outerHTML;
      return describe(file,ctx)
    }
    const f=ctx.file;
    if(!f)return;
    if(action==='lib-save'){
      await native('download',{path:'/v1/'+filePath(f),name:f.name});
      if(stillOpen(ctx))toast('文件已保存到手机');
    }else if(action==='lib-origin'&&f.taskId)return navigate(f.taskId);
    else if(action==='lib-back'&&ctx.ctx)return returnList(ctx.ctx);
    else if(action==='lib-remove'&&canRemove(f)){
      confirmBox('清理上传副本？',`将从电脑删除本机上传的「${f.name}」${size(f.size)}。原始文件保留，未提交的草稿可能需要重新选择附件。`,'确认清理',async()=>{
        if(ctx.session!==s||gated()||!canRemove(f))return;
        await api('library/remove',{ids:[f.id]});
        if(ctx.session!==s||gated())return;
        toast('已清理上传副本');return returnList(ctx.ctx);
      },true);
    }else if(action==='lib-preview')return preview(f,ctx);
    else if(action==='lib-page')return page(ctx,Number(key));
    else if(action==='lib-close-preview'){
      if(ctx.origin){closePreview();return describe(ctx.file,ctx.origin.ctx)}
      closeDialog()
    }
  }
  const previewable=name=>/\.(txt|csv|md|docx|xlsx|pptx|eml|ics|pdf|jpe?g|png)$/i.test(name);
  function previewButton(f,t){
    return previewable(f.name)?icon('lib-output','eye','在手机预览 '+f.name,f.id):'';
  }
  function openOutput(key){
    const t=s.task,f=t?.files?.find(x=>x.id===key);
    if(!f||!valid(f.id)||!valid(idOf(t))||!previewable(f.name))return;
    return preview({...f,taskId:idOf(t)});
  }
  function closePreview(){
    if(shade?.libPreview&&shade.binary)native('closePreview').catch(()=>{});
  }
  function reset(){
    if(shade?.library)closeDialog();
  }
  async function preview(file,origin){
    if(!previewable(file.name))return;
    const binary=/\.(pdf|png|jpe?g)$/i.test(file.name);
    const ctx={library:true,libPreview:true,session:s,file,binary,origin,request:0};
    openDialog('手机预览',`<div class="stack lib-preview">
      <b class="two">${esc(file.name)}</b><div id="lib-frame" role="status">正在读取文件…</div>
      <div class="row">${btn('lib-close-preview',origin?'返回详情':'完成','light grow')}${btn('lib-save','保存到手机','primary grow')}</div>
    </div>`,ctx);
    return page(ctx,0);
  }
  async function page(ctx,index){
    if(!stillOpen(ctx)||!ctx.libPreview||!Number.isSafeInteger(index)||index<0)return;
    const f=ctx.file,n=++ctx.request;
    try{
      const data=ctx.ticket?await native('previewPage',{ticket:ctx.ticket,index}):ctx.binary?
        await api(filePath(f)):await api('library/preview',{id:f.id,taskId:f.taskId||undefined});
      if(n!==ctx.request||!stillOpen(ctx))return;
      if(!ctx.binary&&data.kind==='text'){
        const note=/\.(docx|xlsx|pptx)$/i.test(f.name)?'Office 正文摘录，原始排版请保存后查看。':'原文预览';
        $('lib-frame').innerHTML=`<p class="note">${note}${data.truncated?' 内容较长，仅显示前一部分。':''}</p><div class="long lib-text" dir="auto">${esc(data.text)}</div>`;
      }else{
        if(!ctx.binary||!['pdf','image'].includes(data.kind)||typeof data.jpeg!=='string'||!/^[A-Za-z0-9+/]+=*$/.test(data.jpeg))throw Error('文件预览失败');
        ctx.ticket=data.ticket;
        const pager=data.count>1?`<div class="spread">
          ${index>0?btn('lib-page','上一页','text',index-1):'<span></span>'}
          <small>${index+1} / ${esc(data.count)}</small>${index+1<data.count?btn('lib-page','下一页','text',index+1):'<span></span>'}
        </div>`:'';
        $('lib-frame').innerHTML=`${pager}<div class="lib-canvas"><button type="button" aria-label="切换预览大小" aria-pressed="false"><img alt="第 ${index+1} 页" src="data:image/jpeg;base64,${data.jpeg}"></button></div><small>点按画面放大或还原，放大后可滑动查看。</small>`;
        const zoom=$('lib-frame').querySelector('.lib-canvas button');
        zoom.onclick=()=>zoom.setAttribute('aria-pressed',zoom.getAttribute('aria-pressed')!=='true');
      }
      $('dialog').scrollTop=0;
    }catch(e){
      if(n===ctx.request&&stillOpen(ctx))$('lib-frame').innerHTML=`<div class="note">${esc(e.message)}。也可先保存到手机，再用本机应用查看。</div>`;
    }
  }
  // Resumable attachment set
  const usable=(f,projectId)=>valid(f.uploadId)&&f.uploadProject===projectId;
  const missing=(f,projectId)=>!f.id&&!usable(f,projectId);
  const lost=d=>!d.pending&&d.files.some(f=>!usable(f,d.projectId));
  function serialize(d){
    return d.files.map(f=>({
      name:f.name,size:f.size,
      ...(valid(f.uploadId)&&valid(f.uploadProject)?{uploadId:f.uploadId,uploadProject:f.uploadProject}:{})
    }));
  }
  function restore(d){
    if(!Array.isArray(d?.files))return [];
    return serialize({files:d.files.slice(0,4).filter(f=>typeof f?.name==='string'&&f.name.length<=155)});
  }
  function stale(d){
    if(!d.pending)return;
    for(const f of d.files)if(d.pending.uploadIds?.includes(f.uploadId)){
      delete f.uploadId;delete f.uploadProject;
    }
  }
  function chips(d){
    return d.files.map((f,i)=>{
      const saved=usable(f,d.projectId),lost=missing(f,d.projectId);
      const hint=lost?'需重新选择':saved?'已上传':f.id?'待上传':'';
      return `<div class="chip lib-chip">${ic('file',16)}<span class="grow"><span class="one">${esc(f.name)}</span>
        <small class="${lost?'red':saved?'green':''}">${size(f.size)} · <span id="lib-transfer-${i}">${hint}</span></small></span>
        ${lost&&!d.pending?btn('lib-reselect','重选','text',i):''}
        ${d.pending?'':icon('remove-file','x','移除附件',i)}</div>`
    }).join('');
  }
  function progress(index,text){
    const el=$('lib-transfer-'+index);
    if(el)el.textContent=text;
  }
  async function reselect(i){
    if(!draftGuard())return;
    const d=s.draft,old=d.files[i];
    if(!old||!missing(old,d.projectId))return;
    const f=await native('pick');
    if(!f)return;
    const release=()=>native('release',{id:f.id}).catch(()=>{});
    if(d!==s.draft||d.files[i]!==old||gated()||!draftGuard())return release();
    if(f.size>8388608||(/\.(png|jpe?g)$/i.test(f.name)&&d.files.some((x,j)=>j!==i&&/\.(png|jpe?g)$/i.test(x.name)))){
      release();return toast('每份最多 8 MiB，一次只能添加一张图片')
    }
    d.files[i]=f;
    paint();saveNow();
    toast(f.name===old.name?'已重选，请核对后再发送':'已改为「'+f.name+'」，请核对后再发送');
  }
  const badDraft=message=>Object.assign(Error(message),{status:400});
  async function upload(d,projectId,session){
    const ids=[],snapshot=d.files.slice();
    const current=()=>s===session&&s.draft===d&&!gated()&&d.projectId===projectId&&
      d.files.length===snapshot.length&&snapshot.every((f,i)=>d.files[i]===f);
    if(snapshot.some(f=>missing(f,projectId)))throw badDraft('请重选标红的附件，或明确移除后再发送');
    if(snapshot.length)await saveNow();
    for(const [i,f] of snapshot.entries()){
      if(!current())throw badDraft('草稿已更改，请核对附件');
      if(!usable(f,projectId)){
        progress(i,`正在上传 ${i+1}/${snapshot.length}`);
        let file;
        try{file=await native('upload',{id:f.id,projectId})}
        catch(e){
          if(e.status===401&&s===session)securePause(401);
          if(e.status===0&&/失效|重新选择/.test(e.message))delete f.id;
          throw e
        }
        if(!current())throw badDraft('草稿已更改，未提交任务');
        if(!valid(file?.id))throw badDraft('未收到有效的附件编号，请重试');
        f.uploadId=file.id;f.uploadProject=projectId;
        if(Number.isSafeInteger(file.size))f.size=file.size;
        await saveNow();
      }
      progress(i,'已上传');
      if(ids.includes(f.uploadId))throw badDraft('请移除重复的附件「'+f.name+'」后再试');
      ids.push(f.uploadId);
    }
    if(!current())throw badDraft('草稿已更改，未提交任务');
    return ids;
  }
  // Approved sources
  function services(){
    const {office={},capabilities:cap={}}=s.status||{};
    const folders=s.projects.filter(p=>['folder','project'].includes(p.id));
    const manage=typeof Safety==='undefined'?'':btn('safe-permissions','权限管理','text');
    const account=(provider,label,mail,calendar)=>{
      const allowed=office[provider];
      const blocked=cap.mail===false&&cap.calendar===false;
      const kinds=[['mail',mail],['calendar',calendar]].filter(([kind])=>allowed&&cap[kind]!==false);
      return kinds.length?kinds.map(([kind,title])=>`<button class="entry" data-action="inbox" data-key="${provider}/${kind}">${tile(kind)}
        <span class="grow"><b>${title}</b><small>${kind==='mail'?'选一封邮件起草回复':'选一项日程整理安排'}</small></span>${ic('right',17)}</button>`).join(''):
        `<div class="entry">${tile('lock')}<span class="grow"><b>${label}</b><small>${allowed||blocked?'请在权限管理中检查本机范围':'请先在电脑端配置已有账号'}</small></span><span class="badge">${blocked?'未开放':'未连接'}</span></div>`;
    };
    return section('已连接的服务',manage)+`<div class="list">
        ${account('google','Google','Gmail','Google 日历')}
        ${account('microsoft','Microsoft','Outlook 邮箱','Outlook 日历')}
      </div><p class="note lib-note">打开服务后，请在 10 分钟内选好资料并提交，超时请重选。任务中确认后才会将正文交给 Codex。邮件只起草回复，日程由你决定是否导入。</p>`+
      section('电脑资料')+`<div class="list">${folders.map(p=>`<button class="entry" data-action="project-id" data-key="${esc(p.id)}">
        ${tile('folder')}<span class="grow"><b>${esc(p.name)}</b><small>${esc(p.description)}</small></span>${ic('right',17)}</button>`).join('')||
        `<div class="entry">${tile('folder')}<span class="grow"><b>暂无授权目录</b><small>在电脑控制台选择允许的资料或项目目录，再刷新本页。</small></span></div>`}</div>`;
  }
  function useSource(kind,provider,item,label){
    if(!draftGuard())return;
    const source={kind,provider,id:item.id},key=kind==='mail'?'email':'calendar';
    if(['personal','assistant-lab','demo'].includes(project()?.id))return mode(key,source,label);
    if(!s.projects.some(p=>p.id==='personal'))return toast('请先选择个人办公项目');
    return selectProject('personal',{key,source,sourceName:label});
  }
  return {entry,historyButton,act:actLibrary,previewButton,closePreview,reset,serialize,lost,restore,stale,chips,upload,services,useSource};
})();
