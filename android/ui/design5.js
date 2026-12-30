'use strict';
const Design5=(()=>{
  const names={focus:'待处理',quick:'快捷操作',recent:'最近任务'}, keys=Object.keys(names);
  function clean(raw){
    const valid=v=>Array.isArray(v)?[...new Set(v.filter(k=>keys.includes(k)))]:[];
    return {mode:raw?.mode==='simple'?'simple':'pro',size:raw?.size==='large'?'large':'compact',
      order:[...new Set([...valid(raw?.order),...keys])],hidden:valid(raw?.hidden)};
  }
  function restore(raw){s.design5=clean(raw)}
  const snapshot=()=>clean(s.design5);
  function cards(next,recentBlock){
    const d=snapshot(),map={
      focus:'<div id="work-focus">'+StylePro.focus()+'</div>',
      quick:StylePro.quick(),recent:recentBlock};
    return next+'<div class="d5-home '+d.size+'">'+d.order.map(k=>
      '<div class="d5-card" data-card="'+k+'" '+((d.mode==='simple'?k!=='recent':d.hidden.includes(k))?'hidden':'')+'>'+map[k]+'</div>').join('')+'</div>';
  }
  function entry(){
    const d=snapshot();
    return '<div class="list"><button data-action="d5-edit" class="entry">'+tile('grid')+
      '<span class="grow"><b>自定义首页</b><small>'+(d.mode==='simple'?'简洁':'完整')+'模式 · '+(d.size==='large'?'舒展':'紧凑')+'布局</small></span>'+ic('right',17)+'</button></div>'
  }
  function editor(){
    const d=snapshot(),simple=d.mode==='simple';
    const opt=(field,title,v)=>'<button data-action="d5-'+field+'" data-key="'+v+'" aria-pressed="'+(d[field]===v)+'">'+title+'</button>';
    openDialog('自定义首页','<div class="stack"><div class="d5-pick">'+opt('mode','简洁','simple')+opt('mode','完整','pro')+'</div>'+
      '<p class="sub">'+(simple?'保留交办、提醒与最近任务。切回完整模式即可恢复原来的排列。':'点卡片名称显示或隐藏，用箭头调整顺序。提醒和交办区始终保留。')+'</p>'+
      (simple?'':'<div class="list">'+d.order.map((k,i)=>'<div class="entry d5-controls"><button class="grow" data-action="d5-toggle" data-key="'+k+'" aria-pressed="'+!d.hidden.includes(k)+'">'+
      (d.hidden.includes(k)?'隐藏':ic('check',17))+' '+names[k]+'</button>'+
      ['up','down'].map((a,n)=>'<button aria-label="'+(n?'下移':'上移')+names[k]+'" data-action="d5-'+a+'" data-key="'+k+'" '+(i===(n?2:0)?'disabled':'')+'>'+ic('down',18)+'</button>').join('')+'</div>').join('')+'</div>')+
      '<div class="d5-pick">'+opt('size','紧凑','compact')+opt('size','舒展','large')+'</div>'+
      btn('d5-see','查看首页','primary wide')+btn('d5-reset','恢复默认布局','text wide')+'</div>');
  }
  function act(a,k){
    if(a==='d5-full'){
      if(shade)return;
      VoicePro.act('vp-open');
      if($('vp-words')){$('overlay').classList.add('immersive');$('dialog-title').textContent='全屏听写'}
      return;
    }
    if(a==='d5-edit')return editor();
    if(a==='d5-see')return go('home');
    const d=snapshot(),i=d.order.indexOf(k);
    if(a==='d5-mode')d.mode=k;
    else if(a==='d5-size')d.size=k;
    else if(a==='d5-reset')restore(null);
    else if(i>=0&&a==='d5-toggle')d.hidden=d.hidden.includes(k)?d.hidden.filter(v=>v!==k):[...d.hidden,k];
    else if(i>=0&&['d5-up','d5-down'].includes(a)){
      const j=i+(a==='d5-up'?-1:1);
      if(j>=0&&j<d.order.length)[d.order[i],d.order[j]]=[d.order[j],d.order[i]];
    }else return;
    if(a!=='d5-reset')restore(d);saveSoon();paint();editor();
  }
  return {entry,cards,act,restore,snapshot};
})();
// Horizontal navigation is opt-in by gesture on inert content only.
(()=>{
  let start;
  const tabs=['home','tasks','office','device'],main=document.getElementById('main');
  main.addEventListener('touchstart',e=>{
    start=null;const p=e.touches[0];
    if(e.touches.length!==1||shade||!s.info.paired||gated()||!tabs.includes(s.page)||s.submitting||s.recognizing||
       document.activeElement?.matches('input,textarea,select')||e.target.closest('button,a,label,input,textarea,select,summary,pre,code,table,[role=button]')||
       p.clientX<30||p.clientX>innerWidth-30)return;
    for(let n=e.target;n&&n!==main;n=n.parentElement)if(n.scrollWidth>n.clientWidth+4&&/auto|scroll/.test(getComputedStyle(n).overflowX))return;
    start={page:s.page,x:p.clientX,y:p.clientY,t:e.timeStamp};
  },{passive:true});
  main.addEventListener('touchcancel',()=>start=null,{passive:true});
  main.addEventListener('touchend',e=>{
    const a=start;start=null;
    if(!a||shade||s.page!==a.page||e.timeStamp-a.t>600||e.touches.length||String(getSelection()||'').trim())return;
    const p=e.changedTouches[0],dx=p.clientX-a.x,dy=p.clientY-a.y;
    const next=tabs[tabs.indexOf(a.page)-Math.sign(dx)];
    if(next&&Math.abs(dx)>Math.max(78,Math.abs(dy)*2.5)){
      if(e.cancelable)e.preventDefault();
      tapFeedback('confirm');act(next);
    }
  },{passive:false});
})();
