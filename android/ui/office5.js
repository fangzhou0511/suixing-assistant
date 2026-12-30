'use strict';
const Office5=(()=>{
 const choices=[
  ['scan','仅本地识别','附上图片或扫描 PDF，电脑提取文字，不请求模型。','仅本地识别'],
  ['docx','Word 报告','标题、正文、引用、列表与表格。','整理为结构清晰的 Word 报告，用标题、段落和表格组织内容。'],
  ['xlsx','Excel 汇总','提供数值列，自动求和、平均并生成图表。','按类别整理原始数值，求和、求平均，生成柱形图。'],
  ['pptx','PPT 演示','按页分段，附图可用于封面。','制作蓝色主题的演示稿，每页一个一级标题，提炼关键点。']
 ];
 const entry=()=>'<div class="list of5"><button class="entry" data-action="of-tools">'+tile('file')+'<span class="grow"><b>文档工具</b><small>本地识别、模板、图表和演示稿</small></span>'+ic('right',17)+'</button></div>';
 function tools(){
   if(!draftGuard())return;
   openDialog('文档工具','<div class="stack"><div class="list">'+choices.map(([key,title,note])=>btn('of-choose',tile(key==='scan'?'scan':fileKind('.'+key))+'<span class="grow"><b>'+title+'</b><small>'+note+'</small></span>'+ic('right',15),'entry',key)).join('')+
     '</div><label class="check"><input type="checkbox" id="of-template">沿用同格式附件的模板样式</label><p class="note">请把样本放在首份同格式附件，样本正文也可能交给模型。仅转用支持的样式，复杂母版需复核。本地识别忽略模板选项。</p></div>')
 }
 function choose(k){
   const item=choices.find(x=>x[0]===k);if(!item||!draftGuard())return;
   const d=s.draft,local=k==='scan',target=local?'personal':project()?.actions.includes('document')&&!d.source?s.draft.projectId:'personal';
   if(!s.projects.some(p=>p.id===target))return toast('请先连接电脑并核对可用项目');
   const style=!local&&$('of-template').checked?'沿用模板。':'';
   const apply=()=>{
     if(gated()||d!==s.draft||!draftGuard())return;
     const prev=pristineTemplate()?'':d.prompt;
     const text=(prev?prev+'\n':'')+style+item[3];
     if(text.length>12000)return toast('请缩短现有草稿');
     if(d.projectId!==target){delete d.selectedFiles;delete d.selectedProject}
     Object.assign(d,{projectId:target,prompt:text,action:local?'inspect':'document',source:null,sourceName:''});
     d.localScan=local;
     if(!local)d.format=k;
     delete d.template;s.dictation=null;saveNow();go('home');toast(local?'请添加要识别的文件，再点发送':'已写入要求，核对资料后发送');
   };
   if(d.source||d.prompt||d.files.length||target!==d.projectId)return confirmBox('应用到当前草稿？','切换为「'+item[1]+'」，保留已有文字与附件。原邮件或日程引用会移除，切换项目将清空电脑目录选择。','应用',apply);
   apply()
 }
 function checks(t){
   if(!t.checks?.length)return '';
   return '<details class="panel of-check"><summary>交付检查 · '+t.checks.length+' 项</summary>'+t.checks.map(x=>'<p class="long">'+esc(x)+'</p>').join('')+'<p class="note">请再核实内容是否符合原始要求。</p></details>'
 }
 const body=t=>t.checks?.length?t.answer.split('\n\n交付检查\n').slice(0,-1).join('\n\n交付检查\n')||t.answer:t.answer;
 function guard(d){
   if(!d.localScan||d.pending)return true;
   if(d.action==='inspect'&&d.projectId==='personal'&&!d.source&&d.prompt.includes('仅本地识别'))return true;
   confirmBox('退出本地识别？','当前要求或项目已更改。退出后再次点发送，附件可能交给模型。本次不会发送。','退出本地识别',()=>{
     if(d!==s.draft||!draftGuard())return;
     d.localScan=false;saveNow();paint()
   });
   return false
 }
 return {entry,checks,body,guard,act:(a,k)=>a==='of-tools'?tools():choose(k)};
})();
