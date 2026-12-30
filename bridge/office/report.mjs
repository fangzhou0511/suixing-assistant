// Deterministic checks only. Unrecognized requirements stay explicitly unverified.
function number(value){
  if(/^\d+$/.test(value))return Number(value);
  const digits='零一二三四五六七八九';
  if(value.includes('十')){
    const [a,b]=value.split('十');
    return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0);
  }
  return digits.indexOf(value.replace('两','二'));
}
function target(prompt,unit){
  const token='([0-9]{1,6}|[零一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])';
  const rule=new RegExp('(不少于|不低于|至少|不多于|不超过|至多|最多|约|大约|at least|at most|around)?\\s*'+token+'\\s*(?:'+unit+')(左右|以内|以上)?','i');
  const match=prompt.match(rule);
  if(!match)return;
  const n=number(match[2]);
  if(n<1)return;
  const op=(match[1]||match[3]||'').toLowerCase();
  if(/^(至少|以上|不少于|不低于|at least)$/.test(op))return ['至少 '+n,x=>x>=n];
  if(/^(不超过|以内|最多|至多|不多于|at most)$/.test(op))return ['最多 '+n,x=>x<=n];
  if(/约|左右|around/.test(op))return ['约 '+n+'（±10%）',x=>Math.abs(x-n)<=n*.1];
  return [String(n),x=>x===n];
}
export function deliveryChecks(fmt,request,body,stats,checks){
  const report=['程序已核对 '+fmt.toUpperCase()+' 成品格式及保存内容'];
  const verify=(metric,value,unit)=>{
    const expected=target(request,unit);
    if(!expected)return;
    const [wanted,ok]=expected;
    report.push((ok(value)?'数量符合':'需核对')+' · '+metric+'要求 '+wanted+'，实际 '+value);
  };
  if(fmt==='docx'||fmt==='txt'||fmt==='md'){
    const count=stats.characters??Array.from(body.replace(/\s/gu,'')).length;
    const words=stats.words??(body.match(/[a-zA-Z]+(?:['-][a-zA-Z]+)*/g)||[]).length;
    report.push('含标题和表格，共 '+count+' 个非空白字符，英文单词 '+words+' 个');
    verify('非空白字符数',count,'字(?!母|段|符串)');
    verify('英文单词数',words,'(?:个)?(?:英文)?单词|words?\\b');
    if(target(request,'页|pages?\\b'))report.push('需核对 · Word 或文本的实际分页请在目标设备确认');
  }
  if(fmt==='pptx'){
    report.push('成品含 '+stats.slides+' 页幻灯片、'+stats.images+' 张配图');
    verify('幻灯片页数',stats.slides,'页|张幻灯片|slides?\\b');
    verify('配图数量',stats.images,'(?:张|幅|个)?(?:配图|图片|插图)|images?\\b');
    if(!stats.images&&/插入图片|加入配图|图文并茂/.test(request))report.push('需核对 · 未找到配图，请补充图片附件');
  }
  if(fmt==='xlsx'){
    report.push('成品含 '+stats.rows+' 行（含表头和汇总）、'+stats.formulas+' 个公式、'+stats.charts+' 张原生图表');
    verify('公式数量',stats.formulas,'(?:个)?公式|formulas?\\b');
  }
  if(fmt==='xlsx'||fmt==='docx'||fmt==='pptx'){
    verify('图表数量',stats.charts,'(?:个|张|幅)?(?:图表|柱形图|柱状图|折线图|饼图)|charts?\\b');
    verify('表格数量',stats.tables,'(?:个|张)?表格|tables?\\b');
    if(fmt==='docx'){
      report.push('程序读到 '+stats.tables+' 张表格');
      if(!stats.tables&&/(?:需要|请加|包含|加上|插入|制作)表格/.test(request))report.push('需核对 · 文档中未找到表格');
    }
    if(/沿用模板|套用模板|使用模板|按模板/.test(request)&&!checks.some(x=>x.includes('同格式')))report.push('需核对 · 没有提供同格式模板，成品使用内置样式');
  }
  const phrases=[...request.matchAll(/(?:必须包含|包含|包括|需要列出|必须出现)[「“"]([^」”"\n]{1,36})[」”"]/g)].slice(0,6);
  for(const [,phrase] of phrases)report.push((body.includes(phrase)?'正文匹配':'需核对 · 正文未匹配')+'「'+phrase.replace(/[\x00-\x1f]/g,' ')+'」');
  if(/\b(?:APA|MLA|Harvard|IEEE)\b|引文|引用|出处|参考文献/i.test(request))report.push('人工复核 · 参考来源、引用准确性与格式');
  return [...report,...checks,'人工复核 · 内容是否满足其余要求、事实准确性与最终版面。以上仅核对列出的项目。'];
}
