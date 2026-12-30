'use strict';
const Talk5=(()=>{
 const desk=()=>btn('tk-pc',ic('pc',16)+'电脑听写','text');
 const narrator=()=>btn('tk-read',ic('wave',17)+'朗读','text tk-read');
 function clarify(text){
   const t=String(text||'').trim();
   if(!t||/(不要|别|不用|无需|取消|不是|don't|do not)/i.test(t))return '';
   return t.replace(/^\s*(?:(?:麻烦你|麻烦|请你|请|帮我|替我|给我|能否|可以|现在|帮忙|please\s+|could you\s+)[，, ]*)+/i,'')
     .replace(/(?:一下|就好|好吗|可以吗|谢谢|吧|呀|呢|啊|please)[。！？,.!? ]*$/i,'').replace(/[，。？！、\s,.!?]/g,'').toLowerCase();
 }
 function find(command,text){
   const a=clarify(command),b=clarify(text);
   return a.length>=2&&a===b
 }
 function interpret(value){
   const t=String(value||'');
   if(!t||/(不要|不用|别做|不要做|取消|忽略|do not|don't)/i.test(t))return '';
   return t.replace(/给.{1,14}回(?:一封|个|一下)?(?:信|邮件)?$|回复(?:一下)?这封信|帮我回复对方/g,'写邮件')
     .replace(/做(?:一个|份|个)?(?:汇报|演讲)(?:用的)?(?:投影片|幻灯)|幻灯片|投影片|演示文稿|屁屁踢/gi,' PPT ')
     .replace(/(?:约|定|安排)(?:一下)?(?:明天|后天|周[一二三四五六日]|下周).{0,12}(?:开会|会议|见面)/g,'安排会议')
     .replace(/做(?:一份|个|一个)?(?:数据表|清单表|统计表)|电子表格/gi,' Excel ')
 }
 function facts(text){
   const t=String(text||'');
   const page=t.match(/(?:约|大概|共|不超过)?\s*[0-9一二三四五六七八九十百两]{1,5}\s*(?:页|字|分钟)/)?.[0];
   const lang=t.match(/中英双语|中英文|英文|英语|中文|日语|法语/i)?.[0];
   return [lang,page].filter(Boolean).join(' · ');
 }
 const digits='零一二三四五六七八九';
 // Standard written form, used to reject anything that reads as an approximation.
 function numeral(n){
   let out='',gap=false;
   for(const [size,unit] of [[1000,'千'],[100,'百'],[10,'十'],[1,'']]){
     const d=Math.floor(n/size)%10;
     if(!d){gap=!!out;continue}
     out+=(gap?'零':'')+digits[d]+unit;gap=false;
   }
   return out.replace(/^一十/,'十');
 }
 // Convert only numbers with a single meaning. 三五人, 七八页, 二三十人, 两百五 and 十字 keep the spoken words.
 function number(run,unit){
   const text=run.replace(/〇/g,'零');
   if(/[十百千]/.test(text)){
     if(text==='十'&&unit==='字'||!/^(?:页|人|字|分钟)$/.test(unit))return run;
     const plain=text.replace(/两(?=[百千])/g,'二').replace(/^一十/,'十');
     let total=0,digit=0;
     for(const c of plain){
       const size={十:10,百:100,千:1000}[c];
       if(size){total+=(digit||1)*size;digit=0}else digit=digits.indexOf(c);
     }
     total+=digit;
     return total<10000&&numeral(total)===plain?String(total):run;
   }
   if(text.includes('两'))return run;
   const exact=unit==='年'?text.length===4:unit==='号'?text.length>2:unit!=='分钟'&&(text.length>3||text.length===3&&text.includes('零'));
   return exact?[...text].map(x=>digits.indexOf(x)).join(''):run;
 }
 function normalized(t){
   return t.replace(/\bP[ .-]*P[ .-]*T\b|屁屁踢|批批踢/gi,'PPT').replace(/\bP[ .-]*D[ .-]*F\b/gi,'PDF')
    .replace(/扣代克斯|科戴克斯|\bco dex\b/gi,'Codex').replace(/\be[ -]?x[ -]?cel\b|爱克赛尔/gi,'Excel')
    .replace(/(?<![几数好上近成万亿点第\d零〇一二两三四五六七八九十百千])([零〇一二两三四五六七八九十百千]{1,12})(?=\s*(号|年|元|页|人|字|分钟))/g,(_,run,unit)=>run.length<2&&run!=='十'?run:number(run,unit));
 }
 function hints(t){
   const matches=t.match(/\d+(?:[.：:]\d+)?(?:点|页|日|元|年|时|分)?|[A-Za-z]{2,}(?:\d+)?|[一二三四五六七八九十百两]+(?:页|人|点|年|分钟)|(?:发给|联系人|收件人|致)[\u4e00-\u9fa5]{2,5}/g)||[];
   return matches.length?'<p class="tk-tags">请核对 '+[...new Set(matches)].slice(0,8).map(x=>'<span>'+esc(x)+'</span>').join('')+'</p>':''
 }
 const active=c=>shade===c&&c.owner===s&&!gated();
 function cancel(){
   if(!shade?.speechDesk)return;
   clearInterval(shade.clock);native('speechDesk',{op:'cancel'}).catch(()=>{})
 }
 function report(data){
   const c=shade;
   if(!c?.speechDesk||c.session!==data.session||!active(c))return;
   if(data.state==='recorded'||data.state==='error')clearInterval(c.clock);
   $('tk-status').textContent=data.message+(data.parts?' · '+data.part+' / '+data.parts:'');
   if(data.state==='recorded')$('tk-controls').innerHTML=btn('tk-restart','重录','light grow')+btn('tk-recognize','发到电脑识别','primary grow');
   if(data.state==='error'&&c.speechDesk==='mic')$('tk-controls').innerHTML=btn('tk-restart','重试','light grow');
   if(data.state==='paused'||data.state==='speaking')$('tk-controls').innerHTML=(data.state==='paused'?btn('tk-resume','继续','primary grow'):btn('tk-pause','暂停','light grow'))+btn('tk-next','下一句','light grow');
   if(data.state==='done'||data.state==='error'&&c.speechDesk==='tts')$('tk-controls').innerHTML=btn('tk-play','重新朗读','light grow');
 }
 async function show(mic){
   if(mic&&(!draftGuard()||!s.online))return toast('请先确认电脑在线');
   const c={speechDesk:mic?'mic':'tts',owner:s,session:uuid(),draft:s.draft,text:mic?'':s.task?.answer};
   openDialog(mic?'电脑听写':'朗读回复','<div class="stack tk-window"><div class="tk-wave">'+ic('wave',40)+'</div><h3 id="tk-status">'+(mic?'检查电脑语音服务…':'使用手机离线语音包')+'</h3><p class="note">'+
     (mic?'普通话或英文，按听写偏好选择。最长 30 秒，结束后由你确认传给已配对的电脑。仅在内存处理，关闭或切后台即丢弃未发送录音。':'点开始后会外放回复内容。暂停后从本句继续，关闭或离开应用会停止朗读。')+'</p>'+
     '<div class="row" id="tk-controls">'+(mic?'':btn('tk-play','开始朗读','primary grow'))+'</div>'+btn('close','关闭','text wide')+'</div>',c);
   if(!mic)return;
   try{
     const info=await api('recognize');if(!active(c))return;
     $('tk-status').textContent=info.available?'电脑已就绪 · '+(info.languages||[]).join(' / '):'电脑没有可用的离线语音包';
     $('tk-controls').innerHTML=info.available?btn('tk-record','开始录音','primary grow'):btn('tk-restart','重新检查','light grow');
   }catch(e){if(active(c))report({state:'error',message:e.message,session:c.session})}
 }
 async function act(a){
   if(a==='tk-pc')return show(true);
   if(a==='tk-read')return show(false);
   const c=shade;if(!c?.speechDesk||!active(c))return;
   if(a==='tk-restart'){closeDialog();return show(true)}
   const cmd=op=>native('speechDesk',{op,session:c.session,text:op==='read'?c.text:undefined});
   try{
     if(a==='tk-record'){
       await cmd('record');if(!active(c))return;
       const start=Date.now(),tick=()=>{if(active(c))$('tk-status').textContent='录音中 · '+Math.min(30,Math.floor((Date.now()-start)/1000))+' / 30 秒'};
       tick();c.clock=setInterval(tick,500);$('tk-controls').innerHTML=btn('tk-finish','结束录音','danger grow');return
     }
     if(a==='tk-recognize'){
       $('tk-controls').innerHTML='';$('tk-status').textContent='电脑正在识别…';
       const result=await native('recognize',{language:s.voicePrefs.language});
       if(!active(c)||s.draft!==c.draft)return;
       const before=s.draft.prompt,options=VoicePro.choices([result.text],'prompt');
       closeDialog();const sep=before?'\n':'';
       return voiceReview({field:'prompt',scope:voiceScope('prompt'),before,a:before.length,b:before.length,options:options.map(x=>sep+x),text:sep+options[0]})
     }
     if(a==='tk-finish'){clearInterval(c.clock);return await cmd('finish')}
     if(a==='tk-play')return await cmd('read');
     if(['tk-pause','tk-next','tk-resume'].includes(a))return await cmd(a.slice(3));
   }catch(e){if(active(c))report({state:'error',message:e.message,session:c.session})}
 }
 return {act,desk,narrator,find,interpret,facts,normalized,hints,report,cancel}
})();
