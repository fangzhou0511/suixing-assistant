'use strict';
const StylePro=(()=>{
  const actionLabels={document:'做文档',email:'写邮件',develop:'开发',review:'待确认',calendar:'排日程',inspect:'问答'};
  const initial=['document','email','develop','review'];
  const defaults=()=>({mode:'auto',order:Object.keys(actionLabels),shown:initial.slice()});
  const snapshot=()=>s.appearance||(s.appearance=defaults());
  const modes={auto:'跟随系统',light:'浅色',dark:'深色'};
  function restore(raw){
    s.appearance=defaults();
    if(raw&&Object.hasOwn(modes,raw.mode))s.appearance.mode=raw.mode;
    const keys=Object.keys(actionLabels),clean=arr=>Array.from(new Set(arr.filter(x=>typeof x==='string'&&keys.includes(x))));
    if(Array.isArray(raw?.order))s.appearance.order=clean([...raw.order,...keys]);
    if(Array.isArray(raw?.shown))s.appearance.shown=clean(raw.shown);
  }
  function greeting(){
    const h=new Date().getHours(),title=h<5?'夜深了':h<11?'早上好':h<14?'中午好':h<18?'下午好':'晚上好';
    return '<h2 class="sp-greeting">'+title+'</h2>';
  }
  const pending=t=>t.state==='waiting',urgent=t=>pending(t)||busy(t);
  function focus(){
    const all=s.tasks.filter(urgent);
    if(!all.length)return '';
    const next=all.find(pending)||all.find(t=>t.state==='running')||all[0];
    const waiting=pending(next),title=waiting?'等你确认':states[next.state]?.[0]||'进行中';
    const more=all.length-1;
    return '<div class="sp-work '+(waiting?'sp-ask':'')+'"><button class="entry" data-action="task" data-key="'+esc(idOf(next))+'">'+
      '<span class="sp-disc">'+ic(waiting?'shield':next.state==='queued'?'list':'wave',22)+'</span>'+
      '<span class="grow"><b class="one">'+esc(next.prompt||methods[next.action]?.[0]||'查看任务')+'</b><small class="one">'+
      esc(title)+' · '+esc(nameOf(next.projectId))+' · '+esc(dt(next.createdAt))+'</small></span>'+
      '<span class="sp-more">'+(waiting?'核对':'查看')+ic('right',15)+'</span></button>'+
      (more?btn('tasks','另有 '+more+' 项进行中或待确认'+ic('right',14),'text wide'):'')+'</div>';
  }
  function quick(){
    const {order,shown}=snapshot(),visible=order.filter(k=>shown.includes(k));
    if(!visible.length)return '';
    return section('快捷任务',btn('sp-arrange','编辑','text'))+
      '<div class="quick sp-'+visible.length+'">'+visible.map(id=>btn('quick',tile(id)+actionLabels[id],'',id)).join('')+'</div>';
  }
  function settings(){
    return section('外观与首页')+'<div class="list"><button class="entry" data-action="sp-theme">'+tile('contrast')+
      '<span class="grow"><b>外观</b><small>'+modes[snapshot().mode]+'</small></span>'+ic('right',17)+'</button>'+
      '<button class="entry" data-action="sp-arrange">'+tile('grid')+
      '<span class="grow"><b>首页快捷任务</b><small>已显示 '+snapshot().shown.length+' 项 · 自定义顺序</small></span>'+ic('right',17)+'</button></div>';
  }
  function themes(){
    const options=Object.entries(modes).map(([key,name])=>
      '<button data-action="sp-mode" data-key="'+key+'" aria-pressed="'+(key===snapshot().mode)+'">'+
      '<span class="sp-swatch sp-'+key+'"><i></i><i></i><i></i></span>'+name+
      '<span class="sp-check">'+(key===snapshot().mode?ic('check',14):'')+'</span></button>').join('');
    openDialog('外观','<div class="sp-modes">'+options+'</div><p class="sub">跟随系统会在手机切换深浅色时同步调整。</p>');
  }
  const scheme=window.matchMedia('(prefers-color-scheme: dark)');
  function apply(){
    const choice=snapshot().mode;
    const dark=choice==='dark'||choice==='auto'&&(s.info.darkSystem??scheme.matches);
    document.documentElement.dataset.appearance=dark?'dark':'light';
    const tag=document.querySelector('meta[name="theme-color"]');
    if(tag)tag.content=dark?'#000000':'#f2f2f7';
    native('appearance',{dark}).catch(()=>{});
  }
  function system(data){s.info.darkSystem=!!data.dark;apply()}
  scheme.addEventListener('change',()=>{if(s.ready&&s.info.darkSystem==null)apply()});
  let page='',session,tracked=new Map(),pendingSend=false;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const animate=(node,frames,duration)=>{
    if(!node||motion.matches||document.hidden||!s.active||typeof node.animate!=='function')return;
    node.animate(frames,{duration,easing:'cubic-bezier(.22,.78,.26,1)'});
  };
  function arrive(reset){
    if(session!==s){
      page='';tracked.clear();session=s;pendingSend=false;
    }
    const key=s.page==='detail'?s.page+'/'+idOf(s.task):s.page;
    if(reset&&page!==key){
      animate($('main'),[{opacity:.45,transform:'translateY(7px)'},{opacity:1,transform:'none'}],180);
      page=key;
    }
    // Derive success from an actual state transition, never a timer or a historical record.
    const t=s.task,id=idOf(t),was=tracked.get(id);
    if(s.page==='detail'&&t){
      if(was&&was!=='completed'&&t.state==='completed'){
        const badge=$('main').querySelector('.task-meta .badge.ok');
        animate(badge,[{transform:'scale(.94)'},{transform:'scale(1.08)'},{transform:'none'}],310);
        animate($('main').querySelector('.answer'),[{opacity:.4},{opacity:1}],250);
        tapFeedback('confirm');
      }
      tracked.set(id,t.state);
      if(tracked.size>32)tracked.delete(tracked.keys().next().value);
    }
    pendingSend=s.submitting;
  }
  document.addEventListener('click',e=>{
    const target=e.target.closest('button[data-action]');
    if(!target||target.disabled||gated())return;
    const action=target.dataset.action;
    if(action==='send'&&!pendingSend){
      animate(target.querySelector('svg'),[{transform:'none'},{transform:'translateY(-6px)',opacity:.38},{transform:'none',opacity:1}],240);
    }else if(['vp-open','sp-theme','sp-arrange','vp-terms','vp-commands'].includes(action))tapFeedback();
  });
  function arrange(){
    const {shown,order}=snapshot();
    openDialog('编辑快捷任务','<div class="stack"><p class="sub">点选要在首页显示的任务，轻点箭头排序。全部隐藏后可以在设备页恢复。</p>'+
      '<div id="sp-list" class="list"></div><div class="row">'+btn('sp-reset','还原默认','light grow')+btn('sp-save','保存布局','primary grow')+'</div></div>',
      {arranging:true,shown:shown.slice(),order:order.slice(),session:s});
    refreshOrder();
  }
  function refreshOrder(){
    const {shown,order}=shade;
    const arrow=(id,dir,disabled)=>'<button class="icon" data-action="sp-'+dir+'" data-key="'+id+'" aria-label="'+(dir==='up'?'上移':'下移')+actionLabels[id]+'"'+(disabled?' disabled':'')+'>'+ic('down',18)+'</button>';
    $('sp-list').innerHTML=order.map((id,i)=>
      '<div class="row sp-item"><button class="grow" role="checkbox" aria-checked="'+shown.includes(id)+'" data-action="sp-toggle" data-key="'+id+'">'+
      '<span class="sp-check">'+(shown.includes(id)?ic('check',14):'')+'</span>'+actionLabels[id]+'</button>'+
      arrow(id,'up',i===0)+arrow(id,'down',i===order.length-1)+'</div>').join('');
  }
  async function act(action,key){
    if(gated())return;
    if(action==='sp-theme')return themes();
    if(action==='sp-arrange')return arrange();
    if(shade?.arranging&&shade.session===s){
      const {shown,order}=shade,i=order.indexOf(key);
      if(action==='sp-save'){
        const session=s,original=snapshot();
        s.appearance={mode:original.mode,order:order.slice(),shown:shown.slice()};
        const value=s.appearance;closeDialog();paint();
        try{
          await saveNow();
          if(session===s&&!gated()){tapFeedback('confirm');toast('首页已更新')}
        }catch(e){if(s===session&&s.appearance===value){s.appearance=original;paint()}throw e}
        return;
      }
      if(action==='sp-reset')Object.assign(shade,{shown:initial.slice(),order:Object.keys(actionLabels)});
      else if(i!==-1){
        if(action==='sp-toggle')shade.shown=shown.includes(key)?shown.filter(v=>v!==key):[...shown,key];
        else {
          const j=i+(action==='sp-up'?-1:action==='sp-down'?1:0);
          if(j>=0&&j<order.length)[order[i],order[j]]=[order[j],order[i]];
        }
      }else return;
      refreshOrder();tapFeedback();
      $('sp-list').querySelector('[data-action="'+action+'"][data-key="'+key+'"]:not(:disabled)')?.focus({preventScroll:true});
      return;
    }
    if(action==='sp-mode'&&Object.hasOwn(modes,key)){
      snapshot().mode=key;apply();closeDialog();paint();tapFeedback();
      await saveNow();
    }
  }
  return {greeting,focus,quick,settings,apply,system,snapshot,restore,arrive,act};
})();
