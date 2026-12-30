'use strict';
const Files5=(()=>{
  const visible=c=>!!c&&c===shade&&c.owner===s&&s.info.paired&&!gated();
  const dir=p=>p==='folder'||p==='project';
  const valid=p=>typeof p==='string'&&p.length>0&&p.length<=600&&!p.split('/').some(part=>!part||part.startsWith('.')||/[\\:<>|\x00-\x1f]/.test(part));
  const selected=d=>dir(d.projectId)&&d.selectedProject===d.projectId&&Array.isArray(d.selectedFiles)?d.selectedFiles.filter(valid).slice(0,12):[];
  function entry(d){
    const rows=selected(d);
    if(!dir(d.projectId))return '';
    return '<div class="f5-intro">'+btn('f5-start',ic('folder',17)+'<span class="grow one">'+
      (rows.length?'已选 '+rows.length+' 份 · '+esc(rows[0]):'浏览电脑，勾选指定文件')+'</span>'+ic('right',14),'entry')+
      (!rows.length?'<small>不勾选将请求整个授权目录顶层，请在电脑读取前核对。</small>':'')+'</div>';
  }
  function openFiles(){
    if(!draftGuard()||!dir(s.draft.projectId)||!project())return;
    const c={owner:s,draft:s.draft,project:s.draft.projectId,path:'',chosen:new Set(selected(s.draft)),offset:0,seq:0,items:[]};
    openDialog('选取电脑文件','<div class="f5-browser">'+
      '<div class="row">'+btn('f5-up',ic('back',17)+'上级','text')+'<b id="f5-path" class="grow two"></b></div>'+
      '<div class="row"><input class="grow" id="f5-query" type="search" maxlength="155" placeholder="在当前目录查找" aria-label="搜索文件名" enterkeyhint="search">'+btn('f5-find','搜索','light')+'</div>'+
      '<div class="row f5-tabs">'+btn('f5-list','目录','text')+btn('f5-recent','最近使用','text')+btn('f5-view','已选','text')+'</div>'+
      '<div id="f5-items" aria-live="polite"></div><div class="spread f5-foot">'+btn('f5-clear','清空','text')+btn('f5-use','使用选择','primary')+'</div></div>',c);
    $('f5-query').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();handle('f5-find').catch(showError)}});
    return browse(c,'');
  }
  const sameFolder=c=>visible(c)&&s.draft===c.draft&&s.draft.projectId===c.project&&project();
  async function browse(c,path,query='',offset=0){
    if(!sameFolder(c))return;
    const n=++c.seq;
    c.path=path;c.query=query;c.offset=offset;c.mode='list';c.items=[];
    $('f5-query').value=query;$('f5-query').blur();
    $('f5-path').textContent=path||nameOf(c.project);
    $('f5-items').innerHTML='<p class="note">正在读取目录…</p>';
    try{
      const result=await api('browse',{projectId:c.project,path,offset,query});
      if(!sameFolder(c)||c.seq!==n)return;
      if(!Array.isArray(result.items)||result.path!==path)throw Error('请更新电脑中转后重试');
      c.items=result.items.filter(f=>valid(f.path)&&typeof f.name==='string').slice(0,40);
      c.next=result.nextOffset;c.total=result.total;render(c)
    }catch(e){
      if(!visible(c)||c.seq!==n)return;
      $('f5-items').innerHTML='<p class="note">'+esc(e.message)+'</p>'+btn('f5-list','重新读取');
    }
  }
  function render(c,keep=false){
    if(!sameFolder(c))return;
    for(const el of document.querySelectorAll('.f5-tabs button'))el.setAttribute('aria-pressed',String(el.dataset.action==='f5-'+c.mode));
    const rows=$('f5-items'),top=keep?rows.scrollTop:0;
    $('f5-path').textContent=c.path||nameOf(c.project);
    const paged=c.mode==='list';
    document.querySelector('[data-action=f5-up]').disabled=!c.path&&!c.query&&paged;
    document.querySelector('[data-action=f5-view]').textContent='已选 '+c.chosen.size;
    const use=document.querySelector('[data-action=f5-use]');use.textContent=c.chosen.size?'使用 '+c.chosen.size+' 份文件':'使用顶层文件';
    rows.innerHTML=c.items.map((f,i)=>{
      const checked=c.chosen.has(f.path);
      return '<button class="entry" data-action="f5-item" data-key="'+i+'" '+(f.dir?'':'aria-pressed="'+checked+'"')+'>'+
        tile(f.dir?'folder':fileKind(f.name))+'<span class="grow"><b class="two">'+esc(f.name)+'</b><small class="two">'+
        (paged?(f.dir?'文件夹':size(f.size))+' · '+dt(f.modified,true):esc(f.path))+'</small></span>'+
        ic(f.dir?'right':checked?'check':'plus',18)+'</button>';
    }).join('')||(paged?'<p class="note">没有匹配的目录或可用文件</p>':'<p class="note">这里暂时没有文件</p>');
    if(paged&&c.total>40)rows.innerHTML+='<div class="spread">'+(c.offset?btn('f5-prev','上一页'):'')+
      '<small>'+esc(c.offset+1)+'–'+esc(c.offset+c.items.length)+' / '+esc(c.total)+'</small>'+(c.next!=null?btn('f5-next','下一页'):'')+'</div>';
    if(c.mode==='recent')rows.insertAdjacentHTML('afterbegin','<p class="note">本机本次使用过的相对路径，读取时会重新核对电脑权限和文件清单。</p>');
    rows.scrollTop=top;
  }
  function local(c,mode){
    c.seq++;c.mode=mode;
    const all=mode==='view'?[...c.chosen]:s.recentPaths?.[c.project]||[];
    c.items=all.map(path=>({path,name:path.split('/').pop()}));render(c)
  }
  function flip(c,item){
    if(!item)return;
    if(item.dir)return browse(c,item.path);
    if(c.chosen.has(item.path))c.chosen.delete(item.path);
    else{
      if(c.chosen.size>=12)return toast('最多选择 12 份文件');
      if([...c.chosen].some(v=>v.split('/').pop().toLowerCase()===item.name.toLowerCase()))return toast('请先移除另一个目录中同名的文件');
      c.chosen.add(item.path);
    }
    if(c.mode==='view')local(c,'view');else render(c,true);
  }
  function use(c){
    if(!sameFolder(c)||!draftGuard())return;
    const paths=[...c.chosen];
    c.draft.selectedFiles=paths;c.draft.selectedProject=c.project;
    const recent=s.recentPaths||={};
    recent[c.project]=[...new Set([...paths,...(recent[c.project]||[])])].slice(0,12);
    closeDialog();paint();saveNow();
    toast(paths.length?'发送时仍需核对电脑文件清单':'将请求顶层文件，提交前请留意');
  }
  function prepare(d){
    const paths=selected(d);
    if(paths.length)d.pending.selected=paths;
  }
  function progress(p){
    if(gated()||!p.id||!(p.size>0))return;
    const home=s.draft.files.findIndex(f=>f.id===p.id),follow=s.chat5?.uploads?.get(idOf(s.task))||[];
    const el=home>=0?$('lib-transfer-'+home):$('c5-transfer-'+follow.findIndex(f=>f.id===p.id));
    if(el)el.textContent=(p.resumed?'续传 ':'')+Math.min(100,Math.floor(100*p.sent/p.size))+'%'+(p.bps>0?' · '+size(p.bps)+'/s':'');
  }
  const versionsButton=t=>t.files?.length?btn('f5-versions',ic('clock',17)+' 成品版本与对比','light wide'):'';
  async function versions(taskId){
    const c={owner:s,taskId,items:[],compare:new Set(),restores:new Map()};
    openDialog('成品版本','<p class="note" id="f5-versions">正在读取版本…</p>',c);
    try{
      const res=await api('versions',{taskId});
      if(!visible(c))return;
      c.items=res.items||[];c.more=res.more;
      renderVersions(c);
    }catch(e){if(visible(c))$('f5-versions').textContent=e.message}
  }
  function renderVersions(c){
    if(!visible(c))return;
    openDialog('成品版本','<div class="stack"><p class="note">来自同一组追问，按生成时间倒序。'+(c.more?'仅显示最近 200 份。':'')+'选两份比较提取的文字，恢复会另存副本。</p>'+
      (c.items.length>1?btn('f5-diff','对比所选版本 · '+c.compare.size+'/2','primary wide'):'')+
      '<div class="f5-revisions">'+c.items.map((f,i)=>'<section><button class="entry" aria-pressed="'+c.compare.has(i)+'" data-action="f5-toggle" data-key="'+i+'">'+
      '<span class="grow"><b class="two">V'+esc(f.version)+' · '+esc(f.name)+'</b><small>'+dt(f.createdAt,true)+' · '+size(f.size)+(f.restoredFrom?' · 恢复副本':'')+'</small></span>'+
      ic(c.compare.has(i)?'check':'plus',16)+'</button><div class="spread">'+btn('f5-open','查看原任务','text',i)+btn('f5-download','下载','text',i)+btn('f5-restore','恢复副本','text',i)+'</div></section>').join('')+'</div></div>',c)
  }
  const diffLine=(type,item)=>'<div class="f5-line '+type+'"><b>'+(type==='minus'?'−':type==='add'?'+':'·')+'</b><span>'+esc(item)+'</span></div>';
  // Bounded line matching. A 450x450 comparison uses less than half a megabyte.
  function differences(older,newer){
    const a=String(older).split(/\r?\n/),b=String(newer).split(/\r?\n/);
    let i=0,j=0,extra='';
    if(a.length>450||b.length>450){
      extra='<p class="note">内容较长，分别比较前 450 行。</p>';
      a.splice(450);b.splice(450);
    }
    const n=a.length,m=b.length;
    const table=Array.from({length:n+1},()=>new Uint16Array(m+1));
    for(i=n-1;i>=0;i--)for(j=m-1;j>=0;j--)
      table[i][j]=a[i]===b[j]?1+table[i+1][j+1]:Math.max(table[i][j+1],table[i+1][j]);
    const rows=[];let add=0,del=0;
    i=0;j=0;
    while(i<n||j<m){
      if(i<n&&j<m&&a[i]===b[j]){rows.push(diffLine('same',a[i++]));j++}
      else if(j===m||i<n&&table[i+1][j]>=table[i][j+1]){del++;rows.push(diffLine('minus',a[i++]))}
      else {add++;rows.push(diffLine('add',b[j++]))}
    }
    return extra+'<p class="note">新增 '+add+' 行 · 移除 '+del+' 行 · 只对比文字</p>'+rows.join('');
  }
  async function diff(c){
    if(c.compare.size!==2)return toast('请选择两份不同版本');
    const [b,a]=[...c.compare].sort((x,y)=>x-y).map(i=>c.items[i]);
    const seq=c.diffId=uuid();
    const [left,right]=await Promise.all([a,b].map(f=>api('library/preview',{taskId:f.taskId,id:f.fileId})));
    if(!visible(c)||seq!==c.diffId)return;
    openDialog('V'+a.version+' → V'+b.version,btn('f5-return','回到版本列表','text')+
      (left.truncated||right.truncated?'<p class="note">文字预览有截断，请下载原件核对。</p>':'')+
      '<div class="f5-diff">'+differences(left.text,right.text)+'</div>',c);
  }
  function restore(c,f){
    const requestId=c.restores.get(f.fileId)||uuid();
    c.restores.set(f.fileId,requestId);
    confirmBox('恢复为新副本？','将复制 V'+f.version+' 的「'+f.name+'」，原件保留，不调用模型。','确认恢复',async()=>{
      if(c.owner!==s||gated())return;
      const res=await api('versions/restore',{taskId:f.taskId,fileId:f.fileId,requestId});
      if(c.owner!==s||gated())return;
      toast('副本已创建');
      if(!shade&&s.page==='detail'&&idOf(s.task)===c.taskId)await act('task',res.restoredTaskId);
      else sync(true);
    });
  }
  const inUse=f=>[s.draft,...(s.shelf||[])].some(d=>d.files?.some(x=>x.uploadId===f.id)||d.pending?.uploadIds?.includes(f.id))||
    [...(s.chat5?.uploads?.values()||[])].some(items=>items.some(x=>x.uploadId===f.id));
  const releasable=f=>f.kind==='upload'&&f.canRelease&&f.refCount>0&&!inUse(f);
  function release(c){
    const f=c.file;
    if(!releasable(f))return;
    confirmBox('释放历史上传副本？','「'+f.name+'」被 '+f.refCount+' 个已结束任务引用。仅删除电脑上的这份上传，保留对话、成品和手机原件。之后若需读取原件请重新上传。','确认释放',async()=>{
      if(c.session!==s||gated()||!releasable(f))return;
      await api('library/release',{id:f.id});
      if(c.session!==s||gated())return;
      toast('已释放 '+size(f.size));
      if(!shade)await Library.act('lib-open')
    },true)
  }
  function usageEntry(){
    return '<div class="list"><button class="entry" data-action="f5-usage">'+tile('chart')+
      '<span class="grow"><b>本机任务用量</b><small>今日与本周 · 仅统计已记录的数据</small></span>'+ic('right',17)+'</button></div>';
  }
  const number=x=>Number.isSafeInteger(x)&&x>=0?x.toLocaleString('zh-CN'):'—';
  const count=t=>t.usage?'<small class="f5-count">本轮记录 '+number(t.usage.totalTokens)+' tokens</small>':'';
  async function usage(){
    const ctx={owner:s};
    openDialog('本机任务用量','<div id="f5-stats" class="stack"><p class="note">正在读取本机记录…</p></div>',ctx);
    try{
      const u=await api('usage');
      if(!visible(ctx))return;
      if(!u.today||!u.week)throw Error('请更新电脑中转后重试');
      const card=(title,item)=>'<section class="f5-stat"><div class="spread"><b>'+title+'</b><small>'+number(item.tasks)+' 份任务 · '+number(item.measured)+' 份有记录</small></div>'+
        '<p><strong>'+(item.measured?number(item.totalTokens):'—')+'</strong> tokens</p>'+
        (item.measured?'<small>输入 '+number(item.inputTokens)+'　输出 '+number(item.outputTokens)+'</small>':'<small>没有可用的计量数据</small>')+'</section>';
      const warn=u.largest>50000;
      $('f5-stats').innerHTML=card('今日',u.today)+card('本周',u.week)+
        (u.largest?'<p class="'+(warn?'f5-warning':'note')+'">今日单次最高 '+number(u.largest)+' tokens。'+(warn?'超过 50,000 的本地提醒线，建议核对长对话与大附件。':'')+'</p>':'')+
        '<p class="note">按电脑本地日期计算，周一开始。仅含本机有计量回执的记录，不代表账号剩余额度或账单。查询不调用模型。</p>'+btn('f5-usage','刷新统计','light wide');
    }catch(e){if(visible(ctx))$('f5-stats').textContent=e.message}
  }
  async function handle(action,key){
    if(gated()||!s.info.paired)return;
    const c=shade;
    if(action==='f5-start')return openFiles();
    if(action==='f5-usage')return usage();
    if(action==='f5-versions'&&s.page==='detail'&&s.task?.files?.length)return versions(idOf(s.task));
    if(action==='f5-release'&&c?.library&&c.file&&c.session===s)return release(c);
    if(!visible(c))return;
    if(c.taskId){
      const f=c.items[Number(key)];
      if(action==='f5-diff')return diff(c);
      if(action==='f5-return')return renderVersions(c);
      if(!f)return;
      switch(action){
        case 'f5-toggle':{
          const i=Number(key);c.diffId=null;
          if(c.compare.has(i))c.compare.delete(i);
          else if(c.compare.size===2)return toast('请先取消一个版本');
          else c.compare.add(i);
          const top=$('dialog').scrollTop;renderVersions(c);$('dialog').scrollTop=top;return
        }
        case 'f5-restore':return restore(c,f);
        case 'f5-open':closeDialog();return act('task',f.taskId);
        case 'f5-download':await native('download',{path:'/v1/tasks/'+enc(f.taskId)+'/files/'+enc(f.fileId),name:f.name});if(visible(c))toast('已保存到手机');return;
      }
      return;
    }
    if(!c.chosen||!sameFolder(c))return;
    switch(action){
      case 'f5-up':return browse(c,c.query||c.mode!=='list'?c.path:c.path.split('/').slice(0,-1).join('/'));
      case 'f5-next':return browse(c,c.path,c.query,c.next);
      case 'f5-prev':return browse(c,c.path,c.query,Math.max(0,c.offset-40));
      case 'f5-find':return browse(c,c.path,$('f5-query').value.trim());
      case 'f5-list':return browse(c,c.path);
      case 'f5-view':return local(c,'view');
      case 'f5-recent':return local(c,'recent');
      case 'f5-item':return flip(c,c.items[Number(key)]);
      case 'f5-clear':c.chosen.clear();return c.mode==='view'?local(c,'view'):render(c,true);
      case 'f5-use':return use(c);
    }
  }
  return {entry,progress,prepare,versionsButton,usageEntry,act:handle,inUse,releasable,count};
})();
