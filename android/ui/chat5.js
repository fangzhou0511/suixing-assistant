'use strict';
const Chat5=(()=>{
  const session=()=>s.chat5||= {marks:new Map(),positions:new Map(),uploads:new Map()};
  const positionKey=()=>s.page==='detail'?idOf(s.task):'';
  function memory(){
    const key=positionKey(),main=$('main');
    if(!key||!main.classList.contains('detail')||gated())return;
    const map=session().positions;
    map.delete(key);
    map.set(key,{top:main.scrollTop,bottom:main.scrollHeight-main.scrollTop-main.clientHeight<38});
    if(map.size>100)map.delete(map.keys().next().value)
  }
  function scroll(){
    const btn=$('chat-newest'),main=$('main');
    if(btn)btn.hidden=main.scrollHeight-main.scrollTop-main.clientHeight<85;
    memory();
  }
  document.addEventListener('scroll',e=>{if(e.target.id==='main')scroll()},true);
  function paintChat(reset){
    if(!positionKey())return;
    const main=$('main'),pos=session().positions.get(positionKey());
    if(pos?.bottom)main.scrollTop=main.scrollHeight;
    else if(reset&&pos)main.scrollTop=pos.top;
    scroll();
  }
  function dock(){
    return '<div class="c5-jump"><button type="button" id="chat-newest" aria-label="跳到最新" data-action="c5-bottom" hidden>'+ic('down',16)+' 最新</button></div>';
  }
  function jump(){
    const main=$('main');main.scrollTop=main.scrollHeight;scroll();
  }
  // Never allow an input URL, element, user-supplied attribute or active HTML in a reply.
  const symbols={alpha:'α',beta:'β',gamma:'γ',theta:'θ',sigma:'σ',pi:'π',mu:'μ',lambda:'λ',Delta:'Δ',sum:'∑',int:'∫',times:'×',cdot:'·',le:'≤',ge:'≥',leq:'≤',geq:'≥',ne:'≠',neq:'≠',infty:'∞',pm:'±',approx:'≈',rightarrow:'→'};
  function math(x,level=0){
    if(level>3||x.length>2400)return esc(x);
    const atom=/\\frac\{([^{}]+)\}\{([^{}]+)\}|\\sqrt\{([^{}]+)\}|([_^])(?:\{([^{}]+)\}|([\w+-]))|\\([A-Za-z]+)/g;
    let out='',p=0;
    for(const m of x.matchAll(atom)){
      out+=esc(x.slice(p,m.index));p=m.index+m[0].length;
      if(m[1])out+='<span class="c5-frac"><span>'+math(m[1],level+1)+'</span><span>'+math(m[2],level+1)+'</span></span>';
      else if(m[3])out+='√<span class="c5-root">'+math(m[3],level+1)+'</span>';
      else if(m[4]){const tag=m[4]==='_'?'sub':'sup';out+='<'+tag+'>'+math(m[5]||m[6],level+1)+'</'+tag+'>'}
      else out+=Object.prototype.hasOwnProperty.call(symbols,m[7])?symbols[m[7]]:esc(m[0]);
    }
    return out+esc(x.slice(p))
  }
  function inline(x){
    let out='',i=0;
    const tokens=/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\$\$([^$\n]+)\$\$|\$([^$\n]{1,500})\$|\\\((.{1,500}?)\\\)/g;
    for(const m of x.matchAll(tokens)){
      out+=esc(x.slice(i,m.index));i=m.index+m[0].length;
      if(m[1])out+='<code>'+esc(m[1])+'</code>';
      else if(m[2])out+='<strong>'+esc(m[2])+'</strong>';
      else out+='<span class="c5-math">'+math(m[3]||m[4]||m[5])+'</span>';
    }
    return out+esc(x.slice(i));
  }
  function highlight(x){
    const words=/(?:\/\/|#)[^\n]*|"(?:[^"\n\\]|\\.)*"|'(?:[^'\n\\]|\\.)*'|\b(?:function|def|return|export|const|let|var|class|if|else|for|in|of|while|try|except|catch|throw|import|from|print|new|this|async|await|true|false|null|None|True|False|SELECT|FROM|WHERE|AS|JOIN|AND|OR|ORDER|BY)\b|\b\d+\b/g;
    let out='',i=0;
    for(const m of x.matchAll(words)){
      const t=m[0],cls=/^[#\/]/.test(t)?'comment':/^['"]/.test(t)?'string':/^\d/.test(t)?'number':'keyword';
      out+=esc(x.slice(i,m.index))+'<span class="c5-'+cls+'">'+esc(t)+'</span>';i=m.index+t.length;
    }
    return out+esc(x.slice(i));
  }
  const cells=x=>x.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim());
  function rich(raw){
    const text=String(raw??'');
    if(text.length>90000)return esc(text);
    const lines=text.replaceAll('\r\n','\n').split('\n');
    if(lines.length>3500)return esc(text);
    const out=[];
    for(let i=0;i<lines.length;i++){
      const line=lines[i],fence=line.match(/^\s*```([\w.+#-]{0,24})\s*$/),head=line.match(/^(#{1,4})\s+(.+)/);
      if(fence){
        const code=[];
        while(++i<lines.length&&!/^\s*```\s*$/.test(lines[i]))code.push(lines[i]);
        out.push('<div class="c5-code"><small>'+esc(fence[1]||'代码')+'</small><pre>'+highlight(code.join('\n'))+'</pre></div>');
      }else if(line.includes('|')&&lines[i+1]?.includes('|')&&cells(lines[i+1]).every(v=>/^:?-{2,}:?$/.test(v))&&cells(line).length<=30){
        const row=(r,t)=>'<tr>'+cells(r).map(a=>'<'+t+'>'+inline(a)+'</'+t+'>').join('')+'</tr>';
        let table='<div class="c5-table"><table><thead>'+row(line,'th')+'</thead><tbody>';i++;
        while(lines[i+1]?.includes('|')&&cells(lines[i+1]).length<=30)table+=row(lines[++i],'td');
        out.push(table+'</tbody></table></div>');
      }else if(head)out.push('<b class="c5-head c5-h'+head[1].length+'">'+inline(head[2])+'</b>');
      else if(/^> /.test(line))out.push('<span class="c5-quote">'+inline(line.slice(2))+'</span>');
      else if(line.trim()==='$$'||line.trim()==='\\['){
        const end=line.trim()==='$$'?'$$':'\\]';
        let j=i+1;while(j<Math.min(i+30,lines.length)&&lines[j].trim()!==end)j++;
        if(lines[j]?.trim()===end){out.push('<span class="c5-math c5-block">'+math(lines.slice(i+1,j).join('\n'))+'</span>');i=j}
        else out.push(esc(line));
      }else out.push(inline(line.replace(/^(\s*)[-*]\s+/,'$1• ')));
    }
    return out.join('\n');
  }
  const uploaded=(f,t)=>!!f.uploadId&&f.uploadProject===t.projectId;
  function followFiles(t){
    const list=session().uploads.get(idOf(t))||[];
    if(!t.canFollow)return '';
    return list.length?'<div class="c5-files">'+list.map((f,i)=>'<div class="row">'+ic('file',16)+'<span class="grow one">'+esc(f.name)+'</span><small id="c5-transfer-'+i+'">'+(uploaded(f,t)?'已上传':!f.id?'需重选':size(f.size))+'</small>'+
      (!f.id&&!uploaded(f,t)?btn('c5-repick','重选','text',i):'')+icon('c5-omit','x','移除此附件',i)+'</div>').join('')+'</div>':'';
  }
  function attachButton(t){
    return t.canFollow?icon('c5-attach','pin','给追问添加附件'):'';
  }
  const free=f=>{if(f?.id)native('release',{id:f.id}).catch(()=>{})};
  async function attach(i,remove){
    const current=s,t=s.task,key=idOf(t);
    if(s.sendingFollow||!t?.canFollow||s.page!=='detail'||gated())return;
    const {uploads}=session(),list=uploads.get(key)||[];
    const old=list[i];
    if(remove){
      if(!old)return;
      list.splice(i,1);free(old);
    }else{
      if(list.length>=4&&!old)return toast('每轮最多添加 4 份新附件');
      const f=await native('pick');
      if(!f)return;
      if(s!==current||key!==idOf(s.task)||s.page!=='detail'||!s.task?.canFollow||gated()||s.sendingFollow||list[i]!==old){free(f);return}
      if(f.size>8388608||!(/\.(?:txt|md|csv|pdf|docx|pptx|xlsx|eml|ics|png|jpe?g)$/i.test(f.name))||
        (/\.(png|jpe?g)$/i.test(f.name)&&list.some(x=>x!==old&&/\.(png|jpe?g)$/i.test(x.name)))){
          free(f);return toast('请使用支持的文档或图片，每份最多 8 MiB，一轮最多一张图')
      }
      if(old){list[i]=f;free(old)}else list.push(f);
    }
    if(list.length)uploads.set(key,list);else uploads.delete(key);
    if(s.follow[key])s.follow[key]={text:s.follow[key].text};
    paint();saveNow();
  }
  async function follow(e){
    e.preventDefault();
    const owner=s,t=s.task,key=idOf(t),el=$('follow'),text=el?.value.trim(),mode=t?.canSteer?'steer':'follow';
    if(!text||gated()||s.sendingFollow||!t?.canSteer&&!t?.canFollow)return;
    const old=s.follow[key],set=session().uploads,files=mode==='follow'?set.get(key)||[]:[];
    if(files.some(f=>!f.id&&!uploaded(f,t)))return toast('请重新选择缺失的附件或点移除');
    const current=()=>owner===s&&!gated()&&s.page==='detail'&&idOf(s.task)===key;
    const msg=old?.text===text&&old.mode===mode&&old.requestId?old:{text,mode,requestId:uuid()};
    s.sendingFollow=true;el.disabled=true;s.follow[key]=msg;
    try{
      await saveNow();
      const ids=[];
      for(const [index,f] of files.entries()){
        if(!current())return;
        if(!uploaded(f,t)){
          const label=$('c5-transfer-'+index);if(label)label.textContent='上传中';
          let result;
          try{result=await native('upload',{id:f.id,projectId:t.projectId})}
          catch(e){
            if(current()&&e.status===401)securePause(401);
            else if(/失效|重新选择/.test(e.message))delete f.id;
            throw e
          }
          if(owner!==s||gated())return;
          if(!/^[\w-]{1,80}$/.test(result?.id||''))throw Error('附件上传未确认，请再试');
          f.uploadId=result.id;f.uploadProject=t.projectId;
          await saveNow();
        }
        ids.push(f.uploadId);
      }
      if(!current())return;
      if(ids.length){
        if(new Set(ids).size!==ids.length)return toast('请移除重复的追问附件');
        msg.uploadIds=ids;await saveNow();
      }
      if(!current())return;
      const result=await taskAction(t,'messages',msg);
      if(!result||s!==owner)return;
      if(files.length){files.forEach(free);set.delete(key)}
      delete s.follow[key];if(s.dictation?.field==='follow')s.dictation=null;
      saveNow();toast('已提交补充要求');
    }catch(e){
      if(e.status===404&&owner===s)for(const f of files){delete f.uploadId;delete f.uploadProject}
      throw e
    }finally{
      owner.sendingFollow=false;el.disabled=false;
      if(owner===s&&!gated()){saveSoon();paint()}
    }
  }
  function snapshot(){
    const {marks,uploads}=session();
    return {marks:[...marks],uploads:[...uploads].map(([id,files])=>[id,Library.serialize({files})])};
  }
  function restore(data){
    if(!data)return;
    const state=session(),safe=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);
    if(Array.isArray(data.marks))for(const row of data.marks.slice(0,240)){
      if(!Array.isArray(row)||!safe(row[0])||!row[1])continue;
      const [id,m]=row;
      state.marks.set(id,{title:String(m.title||'').slice(0,50),pin:!!m.pin,star:!!m.star,archive:!!m.archive,label:String(m.label||'').slice(0,50)});
    }
    if(Array.isArray(data.uploads))for(const row of data.uploads.slice(0,100)){
      if(!Array.isArray(row)||!safe(row[0]))continue;
      const files=Library.restore({files:row[1]});
      if(files.length)state.uploads.set(row[0],files);
    }
  }
  const mark=t=>session().marks.get(idOf(t))||{};
  function title(t){
    const m=mark(t);
    return m.title||String(t.prompt||'').replace(/^[\s#>*-]+/,'').split(/[。！!？?\n]/)[0].trim().slice(0,50)||t.prompt||'未命名任务';
  }
  function label(t){
    const m=mark(t);
    return (m.pin?'<span class="c5-pin">置顶</span>':'')+(m.star?'<span class="c5-star" aria-label="已收藏">★</span>':'')+esc(title(t));
  }
  function order(rows){
    return rows.filter(t=>!mark(t).archive||review(t)||busy(t))
      .sort((a,b)=>Number(!!mark(b).pin)-Number(!!mark(a).pin));
  }
  function tools(t){
    return '<div class="c5-header row"><b class="grow one">'+label(t)+'</b>'+btn('c5-edit','整理'+ic('more',18),'text')+'</div>';
  }
  function groups(){
    const marks=[...session().marks.values()];
    return '<div class="c5-groups">'+[['pin','置顶'],['star','收藏'],['archive','归档']].map(([k,name])=>btn('c5-shelf',name+' '+marks.filter(m=>m[k]).length,'text',k)).join('')+'</div>';
  }
  function shelf(k){
    const list=[...session().marks].reverse().filter(([,v])=>v[k]);
    const name={pin:'置顶',star:'收藏',archive:'归档'}[k];
    openDialog(name+'的对话',list.length?'<div class="list">'+list.map(([id,m])=>
      btn('task','<span class="grow two">'+esc(m.title||m.label)+'</span>'+ic('right',16),'entry',id)).join('')+'</div>':
      '<p class="sub">在任务详情中点「整理」即可加入这里。</p>');
  }
  function edit(){
    const t=s.task;
    if(!t||s.page!=='detail')return;
    const m=mark(t),canArchive=!busy(t)&&!review(t);
    openDialog('整理对话','<div class="stack c5-edit"><label>对话标题<input maxlength="50" id="c5-title" value="'+esc(m.title||'')+'" placeholder="'+esc(title(t))+'"></label>'+
      [['pin','置顶到任务列表'],['star','加入收藏'],['archive','归档并从最近任务隐藏']].map(([key,n])=>
        '<label class="check"><input type="checkbox" id="c5-'+key+'" '+(m[key]?'checked':'')+' '+(key==='archive'&&!canArchive?'disabled':'')+'>'+n+'</label>').join('')+
      '<small>只整理本机的这一轮及其上文。归档不删除任务，进行中或待核对的任务保持可见。</small>'+
      btn('c5-save','保存','primary wide')+'</div>',{chatId:idOf(t)});
  }
  async function save(){
    const t=s.task,key=idOf(t),map=session().marks;
    if(!t||key!==shade?.chatId||!$('c5-title'))return;
    const m={title:$('c5-title').value.trim().slice(0,50),pin:$('c5-pin').checked,star:$('c5-star').checked,
      archive:$('c5-archive').checked&&!busy(t)&&!review(t),label:String(t.prompt||'本轮任务').trim().slice(0,50)};
    if(m.archive)m.pin=false;
    const prior=map.get(key);
    if(m.title||m.pin||m.star||m.archive){
      if(!prior&&map.size>=240)return toast('请先取消部分整理标记，最多记录 240 轮');
      map.set(key,m)
    }else map.delete(key);
    const dialog=shade;
    try{await saveNow()}catch(e){if(prior)map.set(key,prior);else map.delete(key);throw e}
    if(shade!==dialog||gated())return;
    closeDialog();paint();toast('本机已保存');
  }
  async function act(action,key){
    if(gated())return;
    switch(action){
      case 'c5-bottom':return jump();
      case 'c5-edit':return edit();
      case 'c5-save':return save();
      case 'c5-shelf':return shelf(key);
      case 'c5-attach':return attach(-1,false);
      case 'c5-omit':return attach(Number(key),true);
      case 'c5-repick':return attach(Number(key),false);
    }
  }
  return {rich,paintChat,dock,act,tools,groups,title,label,order,followFiles,attachButton,follow,restore,snapshot};
})();
