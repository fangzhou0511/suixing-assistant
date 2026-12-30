'use strict';
const Flow5=(()=>{
 const times=[5,15,30,60];
 const minutes=d=>times.includes(d.timeoutMinutes)?d.timeoutMinutes:5;
 const button=()=>btn('fl-limit',ic('clock',15)+minutes(s.draft)+' 分钟','text');
 const resume=t=>['interrupted','needs_review','failed','blocked'].includes(t.state)&&!t.pending;
 function detail(t){
   const info=resume(t)?btn('fl-recover','核对并重新处理','light wide'):
     t.state==='waiting'&&t.pending?.kind==='approval'?'<p class="note">资料授权前的等待不会占用电脑执行位置。请核对资料，超时后不会自动批准。</p>':'';
   return '<div class="fl-meta"><small>本轮执行时限 · '+minutes(t)+' 分钟</small>'+info+'</div>'
 }
 function options(){
   if(!draftGuard())return;
   openDialog('执行时限','<div class="stack"><p class="note">按这次任务的复杂度选择。只计算电脑调用 Codex 的阶段，上传和排队另计。延长时限可能增加订阅消耗。</p><div class="list">'+times.map(i=>btn('fl-time','<span class="grow">'+i+' 分钟 · '+({5:'日常问答',15:'报告与文档',30:'复杂整理',60:'长任务'})[i]+'</span>'+(minutes(s.draft)===i?ic('check'):' '),'entry',i)).join('')+'</div></div>',{flowDraft:s.draft});
 }
 async function act(a,k){
   if(a==='fl-limit')return options();
   if(a==='fl-time'&&draftGuard()&&shade?.flowDraft===s.draft&&times.includes(Number(k))){
     s.draft.timeoutMinutes=Number(k);closeDialog();paint();saveNow();return
   }
   const t=s.task;
   if(a==='fl-recover'&&s.page==='detail'&&t&&resume(t)){
     const id=idOf(t),owner=s,requests=s.resumeIds||(s.resumeIds={}),key=requests[id]||(requests[id]=uuid());
     await saveNow();
     return confirmBox('确认重新处理？','请先检查上次的文件和任务记录。将按原要求与附件创建新一轮，可能消耗订阅。已过期的资料需要重新选择。\n\n'+t.prompt.slice(0,300),'重新处理',async()=>{
       if(owner!==s||gated()||s.page!=='detail'||idOf(s.task)!==id)return;
       const next=await api(taskPath(t)+'/resume',{requestId:key,timeoutMinutes:minutes(t)});
       if(owner!==s||gated())return;delete requests[id];saveNow();putTask(next);go('detail')
     })
   }
 }
 return {button,detail,act,minutes}
})();
