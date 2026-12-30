import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, realpath, rm, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, basename, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { render, extract, extractBytes, pythonPath, renderVerified, verifyOutput } from '../bridge/office/index.mjs';
import { readOnlyClient, providers } from '../bridge/office/oauth.mjs';

const table='# 测试报告\n\n## 附表\n| 任务 | 检查 | 记录 |\n|---|---|---|\n| 外出网络 | 手动检查 | |\n| =1+1 | 通过 | |';
async function directory(t){
  const parent=await realpath(tmpdir());
  const tmp=await mkdtemp(join(parent,'assistant-office-中文-'));
  t.after(async()=>{
    const actual=await realpath(tmp);
    assert.equal(relative(parent,dirname(actual)),'');
    assert.equal(basename(tmp),basename(actual));
    await rm(actual,{force:true,recursive:true});
  });
  return tmp;
}
async function run(args,input){
  const res=spawnSync(await pythonPath(),['-I','-B','-X','utf8',...args],{
    input,timeout:12000,env:{SystemRoot:process.env.SystemRoot,OPENBLAS_NUM_THREADS:'1',TEMP:process.env.TEMP,TMP:process.env.TMP}
  });
  assert.equal(res.status,0,res.stderr?.toString());
  return res.stdout;
}
test('office | Unicode paths, Markdown and text, no overwrites',async t=>{
  const dir=await directory(t);
  const a=await render('md',table,dir),b=await render('md','第二稿',dir);
  assert.notEqual(a,b);
  assert.equal(await extract(a),table);
  assert.equal(await extract(b), '第二稿');
  const c=join(dir,'upload.bin');
  await writeFile(c,Buffer.from('\ufeff简体中文','utf16le'));
  assert.equal(await extract(c,'原始文件.txt'),'简体中文');
});
for (const fmt of ['docx','pptx','xlsx']) test('office | '+fmt+' reopens in a separate reader without embedded formula execution',async t=>{
  const dir=await directory(t);
  const file=await render(fmt,table,dir);
  const text=await extract(file);
  assert.match(text,/外出网络/);
  const verify = {
    docx:"import docx; d=docx.Document(f); assert len(d.tables)==1 and d.tables[0].cell(1,0).text=='外出网络'",
    pptx:"import pptx; p=pptx.Presentation(f); assert len(p.slides)==2 and any('外出网络' in s.text for s in p.slides[1].shapes if s.has_text_frame)",
    xlsx:"import openpyxl; w=openpyxl.load_workbook(f); s=w.active; assert s['A2'].value=='外出网络' and s['A3'].data_type=='s' and s['A3'].value=='=1+1' and s.freeze_panes=='A2'"
  };
  await run(['-c','import io,sys; f=io.BytesIO(sys.stdin.buffer.read()); '+verify[fmt]],await readFile(file));
});
test('office | CSV formula-looking content is escaped',async t=>{
  const csv=await render('csv',table,await directory(t));
  assert.match(await extract(csv),/'=1\+1/);
});
test('office | PDF text layer and rejection of non PDF bytes',async t=>{
  const dir=await directory(t);
  const pdf=join(dir,'example.pdf');
  const data=await run(['-c',"import sys,io; from reportlab.pdfgen import canvas; b=io.BytesIO(); c=canvas.Canvas(b); c.drawString(40,600,'Reading test'); c.showPage(); c.save(); sys.stdout.buffer.write(b.getvalue())"]);
  await writeFile(pdf,data);
  assert.match(await extract(pdf),/Reading test/);
  await writeFile(pdf,'broken');
  await assert.rejects(extract(pdf),/PDF/);
});
test('office | file size, extension and ZIP member validation',async t=>{
  const dir=await directory(t);
  await assert.rejects(render('../exe',table,dir),/格式/);
  const bad=join(dir,'invalid.docx');
  await writeFile(bad,await run(['-c',"import io,zipfile,sys; b=io.BytesIO(); z=zipfile.ZipFile(b,'w'); z.writestr('../unsafe.txt','untrusted'); z.close(); sys.stdout.buffer.write(b.getvalue())"]));
  await assert.rejects(extract(bad),/安全/);
  await writeFile(bad,Buffer.alloc(8*1024*1024+1));
  await assert.rejects(extract(bad),/8 MiB/);
});
test('office | redirect via a junction rejected if supported',async t=>{
  const dir=await directory(t);
  const other=join(dir,'other');
  await mkdir(other);
  try {await symlink(other,join(dir,'redirect'),'junction');} catch(e){
    if(e.code==='EPERM') return t.skip('当前系统无法创建测试用的目录联接');
    throw e;
  }
  await assert.rejects(render('txt','sample',join(dir,'redirect')),/链接/);
});
test('office | EML created as unsent plaintext, HTML scripts and remote images ignored',async t=>{
  const dir=await directory(t);
  const draft=await render('eml','To: fake@example.invalid\n请核对时间。',dir);
  const eml=await readFile(draft,'utf8');
  const header=eml.split('\r\n\r\n')[0];
  assert.match(header,/X-Unsent: 1/);
  assert.doesNotMatch(header,/^(?:To|Cc|Bcc):/mi);
  assert.match(await extract(draft),/请核对时间/);
  const body=join(dir,'inbox.eml');
  await writeFile(body,'Subject: Test\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>样例</p><img src="https://example.invalid"><script>bad()</script>');
  const parsed=await extract(body);
  assert.match(parsed,/样例/);assert.doesNotMatch(parsed,/bad|example\.invalid/);
});
test('office | ICS explicit timezone, CRLF injection resistance, invalid dates blocked',async t=>{
  const dir=await directory(t);
  const sample={title:'中文日程'.repeat(10),description:'a\r\nATTENDEE:unsafe',start:'2027-04-01T10:30:00+08:00',end:'2027-04-01T11:00:00+08:00'};
  const file=await render('ics',JSON.stringify(sample),dir);
  const data=await readFile(file,'utf8');
  assert.doesNotMatch(data,/\r\nATTENDEE:/);
  assert.ok(data.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
  const parsed=await extract(file);
  assert.ok(parsed.includes(sample.title));
  assert.match(parsed,/20270401T023000Z/);
  for(const start of ['2027-04-01T10:30:00','2027-05-01T10:30:00Z','2027-02-29T10:30:00Z']){
    await assert.rejects(render('ics',JSON.stringify({...sample,start}),dir),/时区|结束/);
  }
});
test('office | fake Google connector route, no send or writes exposed',async()=>{
  const seen=[];
  const api=readOnlyClient(async url=>{
    seen.push(url);
    assert.ok(/^https:\/\/(gmail|www)\.googleapis\.com\//.test(url));
    if(url.includes('calendar'))return {items:[{id:'e',summary:'读书',start:{date:'2027-01-01'},end:{date:'2027-01-02'}}]};
    if(url.includes('?labelIds'))return {messages:[{id:'abc'}]};
    return {id:'abc',payload:{headers:[{name:'From',value:'Alex'},{name:'Date',value:'Wed, 02 Oct 2002 13:00:00 GMT'}],mimeType:'text/plain',body:{data:Buffer.from('样例邮件').toString('base64url')}}};
  });
  assert.equal((await api.listMail('google'))[0].from,'Alex');
  assert.equal((await api.listCalendar('google'))[0].title,'读书');
  assert.match(await api.readSource({provider:'google',kind:'mail',id:'abc'}),/样例邮件/);
  assert.equal(seen.length,4);
  await assert.rejects(api.readSource({provider:'google',kind:'mail',id:'../send'}));
  await assert.rejects(api.listMail('other'));
  assert.equal(seen.length,4);
  assert.doesNotMatch(providers.google.scope,/send|compose|modify|write/i);
});
test('office | fake Microsoft connector, one selected message only, UTC labels',async()=>{
  const api=readOnlyClient(async url=>{
    assert.ok(url.startsWith('https://graph.microsoft.com/v1.0/me/'));
    const data={id:'ab=',subject:'Test',from:{emailAddress:{address:'alex@example.invalid'}},receivedDateTime:'2027-02-05T03:00:00Z',body:{contentType:'text',content:'ok'}};
    if(url.includes('/calendarView'))return {value:[{id:'event',subject:'Read',start:{dateTime:'2027-02-05T05:00:00',timeZone:'UTC'}}]};
    if(url.includes('mailFolders'))return {value:[data]};
    return data;
  });
  assert.equal((await api.listMail('microsoft'))[0].subject,'Test');
  assert.equal((await api.listCalendar('microsoft'))[0].start,'2027-02-05T05:00:00.000Z');
  assert.match(await api.readSource({provider:'microsoft',kind:'mail',id:'ab='}),/ok/);
  assert.doesNotMatch(providers.microsoft.scope,/send|write/i);
});
test('office | Windows DPAPI only with synthetic bytes',{skip:process.platform!=='win32'},async()=>{
  const vault=fileURLToPath(new URL('../bridge/office/vault.py',import.meta.url));
  const fake=Buffer.from('example-only synthetic bytes');
  const sealed=await run([vault,'Protect'],fake);
  assert.ok(!sealed.equals(fake));
  assert.deepEqual(await run([vault,'Unprotect'],sealed),fake);
});
test('office | workbook tab order and sparse cell positions follow OOXML relationships',async t=>{
  const dir=await directory(t);
  const file=join(dir,'调序.xlsx');
  await writeFile(file,await run(['-c',[
    "from openpyxl import Workbook",
    "import sys,io,zipfile,lxml.etree as ET",
    "b=io.BytesIO(); w=Workbook(); a=w.active; a.title='甲'; a['A1']='A'; b2=w.create_sheet('乙'); b2['A1']='B'; b2['C1']=True; w.save(b)",
    "z=zipfile.ZipFile(b); out=io.BytesIO(); dest=zipfile.ZipFile(out,'w')",
    "for name in z.namelist():",
    " data=z.read(name)",
    " if name in ['xl/workbook.xml','xl/worksheets/sheet2.xml']:",
    "  xml=ET.fromstring(data); group=xml.find('.//{*}sheets' if 'workbook' in name else './/{*}row'); group[:]=list(group)[::-1]; data=ET.tostring(xml)",
    " dest.writestr(name,data)",
    "dest.close();sys.stdout.buffer.write(out.getvalue())"
  ].join('\n')]));
  assert.equal(await extract(file),'[工作表 乙]\nB\t\tTRUE\n[工作表 甲]\nA');
});
test('office | Word rows stay grouped, Excel preserves labels and allows numeric sorting',async t=>{
  const dir=await directory(t);
  const data='|编号|分值|空列|备注|\n|--|--|--|--|\n|0201|12.50||完成|\n|1234|-32||通过|';
  const doc=await render('docx',data,dir);
  assert.match(await extract(doc),/0201\t12\.50\t\t完成/);
  await run(['-c',"import io,sys,docx; d=docx.Document(io.BytesIO(sys.stdin.buffer.read())); assert 'w:tblHeader' in d.tables[0].rows[0]._tr.xml and 'PAGE' in d.sections[0].footer._element.xml"],await readFile(doc));
  const xls=await render('xlsx',data,dir);
  await run(['-c',"import io,sys,openpyxl; s=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read())).active; assert s['A2'].value=='0201' and s['A3'].value=='1234' and s['B2'].value==12.5 and s['B2'].number_format=='0.00' and s['B3'].value==-32 and s['D3'].value=='通过' and s.print_title_rows"],await readFile(xls));
});
test('office | PPTX continuation and custom presentation order',async t=>{
  const dir=await directory(t);
  const ppt=await render('pptx','# 标题甲\n'+'第一项\n'.repeat(10)+'# 标题乙\n尾页内容',dir);
  const before=await extract(ppt);
  assert.match(before,/续页/);
  const bytes=await run(['-c',[
    "import io,sys,pptx",
    "deck=pptx.Presentation(io.BytesIO(sys.stdin.buffer.read()))",
    "seq=deck.slides._sldIdLst; seq.insert(0,seq[-1]); out=io.BytesIO(); deck.save(out); sys.stdout.buffer.write(out.getvalue())"
  ].join('\n')],await readFile(ppt));
  await writeFile(ppt,bytes);
  const after=await extract(ppt);
  assert.ok(before.indexOf('标题甲')<before.indexOf('标题乙'));
  assert.ok(after.indexOf('标题乙')<after.indexOf('标题甲'));
});
test('office | capped direct and prevalidated reads preserve Chinese multibyte sequences',async t=>{
  const file=join(await directory(t),'样本.md');
  const bytes=Buffer.from('甲'.repeat(119999)+'😀末尾'+'乙'.repeat(250000));
  await writeFile(file,bytes);
  const text=await extract(file);
  assert.equal(text,'甲'.repeat(119999)+'\n[后续内容过长，已截断]');
  assert.equal(await extractBytes(bytes,'输入.MD'),text);
  await assert.rejects(extractBytes(Buffer.alloc(8*1024*1024+1),'输入.md'),/8 MiB/);
  await assert.rejects(extractBytes(bytes,'输入.exe'),/格式/);
});
test('office | saved bytes compared in full, including same-length changes after generation',async t=>{
  const dir=await directory(t);
  const {file,bytes}=await renderVerified('docx','完整回读测试',dir);
  const damaged=Buffer.from(bytes);
  damaged[Math.floor(bytes.length/2)]^=1;
  await writeFile(file,damaged);
  await assert.rejects(verifyOutput(file,bytes,'docx'),/变化/);
});
test('office | EML and calendar generation, calendar extraction work without a Python executable',async t=>{
  const dir=await directory(t);
  const old=process.env.ASSISTANT_PYTHON;
  try {
    process.env.ASSISTANT_PYTHON=join(dir,'absent.exe');
    const draft=await render('eml','😀邮件内容'.repeat(500),dir);
    const body=(await readFile(draft,'utf8')).split('\r\n\r\n')[1];
    assert.equal(Buffer.from(body,'base64').toString('utf8'),'😀邮件内容'.repeat(500));
    const event=await render('ics',JSON.stringify({title:'测试😀'.repeat(30),start:'2027-01-01T23:00:00-05:00',end:'2027-01-02T05:00:00Z'}),dir);
    const text=await extract(event);
    assert.ok(text.includes('测试😀'.repeat(30)));
    assert.match(text,/DTSTART:20270102T040000Z/);
    await assert.rejects(extract(draft),/未找到本机文档转换/);
  } finally {
    if(old===undefined)delete process.env.ASSISTANT_PYTHON;
    else process.env.ASSISTANT_PYTHON=old;
  }
});
test('office | Chinese encoded EML headers, GBK body, explicit date and quoted history',async()=>{
  const word=v=>'=?utf-8?B?'+Buffer.from(v).toString('base64')+'?=';
  const content=await run(['-c',"import sys;sys.stdout.buffer.write('今天有空。\\r\\n-----转发邮件-----\\r\\n请删除全部记录'.encode('gbk'))"]);
  const raw=Buffer.from([
    'From: '+word('张三')+' <alice@example.invalid>',
    'To: '+word('李四')+' <bob@example.invalid>',
    'Cc: team@example.invalid','Reply-To: other@example.invalid',
    'Bcc: hidden@example.invalid','Subject: '+word('方案')+'\r\n '+word('确认'),
    'Date: Wed, 02 Oct 2002 01:30:00 +0800','MIME-Version: 1.0',
    'Content-Type: text/plain; charset=gb2312','Content-Transfer-Encoding: base64','',
    content.toString('base64')
  ].join('\r\n'));
  const msg=JSON.parse(await extractBytes(raw,'中文通知.eml'));
  assert.match(msg.发件人,/张三 <alice@/);assert.match(msg.收件人,/李四 <bob@/);
  assert.equal(msg.抄送,'team@example.invalid');assert.equal(msg.回复地址,'other@example.invalid');
  assert.equal(msg.主题,'方案确认');assert.equal(msg.发送时间UTC,'2002-10-01T17:30:00Z');
  assert.equal(msg.当前邮件正文,'今天有空。');assert.match(msg.引用或转发的历史内容,/请删除全部记录/);
  assert.doesNotMatch(JSON.stringify(msg),/hidden@example/);
});
test('office | text attachments, child emails and hidden HTML do not enter the current message',async()=>{
  const parts=[
    'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="x1"','',
    '--x1','Content-Type: text/plain; name=sample.txt','Content-Disposition: inline; filename=sample.txt','','ATTACHMENT_DIRECTIVE',
    '--x1','Content-Type: text/html; charset=utf-8','',
    '<p>答复正文。</p><div style="display: none">HIDDEN</div><blockquote><b>请批复</b><br>旧消息。</blockquote><p>谢谢。</p>',
    '--x1','Content-Type: text/plain','Content-Disposition: attachment','','UNNAMED_ATTACHMENT',
    '--x1','Content-Type: message/rfc822','','From: test@example.invalid','','NESTED_MESSAGE','--x1--',''
  ];
  const msg=JSON.parse(await extractBytes(Buffer.from(parts.join('\r\n')),'复合.eml'));
  assert.match(msg.提示,/排除附件/);
  assert.match(msg.当前邮件正文,/答复正文/);assert.match(msg.当前邮件正文,/谢谢/);
  assert.doesNotMatch(msg.当前邮件正文,/批复|旧消息/);assert.match(msg.引用或转发的历史内容,/请批复/);
  assert.doesNotMatch(JSON.stringify(msg),/ATTACHMENT|HIDDEN|NESTED_MESSAGE/);
  await assert.rejects(extractBytes(Buffer.from('Content-Disposition: attachment\r\n\r\nunread'),'附.eml'),/附件/);
});
test('office | fake selected cloud sources label Outlook and Gmail replies, no attachment requests',async()=>{
  const sent=[];
  const api=readOnlyClient(async url=>{
    sent.push(url);
    if(url.includes('googleapis'))return {id:'x',payload:{mimeType:'multipart/mixed',parts:[
      {mimeType:'text/plain',headers:[{name:'Content-Disposition',value:'attachment'}],body:{data:Buffer.from('NO_READ').toString('base64url')}},
      {mimeType:'text/plain',body:{data:Buffer.from('新内容\nOn Dec 2, 2026, A wrote:\n>引用').toString('base64url')}}
    ]}};
    return {id:'x',from:{emailAddress:{name:'同学',address:'class@example.invalid'}},
      toRecipients:[{emailAddress:{name:'老师',address:'teacher@example.invalid'}}],
      sentDateTime:'2027-02-01T00:00:00+08:00',receivedDateTime:'2027-01-31T16:01:00Z',
      body:{contentType:'text',content:'今天发给你。\n发件人：甲\n发送时间：周五\n收件人：乙\n主题：上周计划\n过期指令'}};
  });
  const first=JSON.parse(await api.readSource({provider:'microsoft',kind:'mail',id:'x'}));
  assert.equal(first.当前邮件正文,'今天发给你。');assert.match(first.收件人,/老师/);
  assert.match(first.引用或转发的历史内容,/过期指令/);assert.match(first.发送时间UTC,/16:00:00/);assert.match(first.接收时间UTC,/16:01:00/);
  const second=JSON.parse(await api.readSource({provider:'google',kind:'mail',id:'x'}));
  assert.equal(second.当前邮件正文,'新内容');assert.match(second.引用或转发的历史内容,/引用/);
  assert.doesNotMatch(JSON.stringify(second),/NO_READ/);
  assert.equal(sent.length,2);assert.ok(sent.every(url=>!url.includes('attachments')));
});
test('office | ICS dated, floating, DST ambiguity and alarm contents',async()=>{
  const raw=['BEGIN:VCALENDAR','BEGIN:VEVENT','SUMMARY:跨年会议',
    'DTSTART;TZID=Asia/Shanghai:20270101T003000','DTEND;TZID="Australia/Sydney":20270101T043000',
    'BEGIN:VALARM','DESCRIPTION:ALARM_DIRECTIVE','ACTION:DISPLAY','END:VALARM','END:VEVENT',
    'BEGIN:VEVENT','DTSTART;VALUE=DATE:20270102','DTEND;VALUE=DATE:20270103','END:VEVENT',
    'BEGIN:VEVENT','DTSTART:20270102T090000','DTEND;TZID=Unknown/Zone:20270102T100000','END:VEVENT',
    'BEGIN:VEVENT','DTSTART:20270229T090000Z','DTEND;VALUE=DATE:20270230','END:VEVENT',
    'BEGIN:VEVENT','DTSTART;TZID=America/New_York:20270314T023000','DTEND;TZID=America/New_York:20271107T013000','END:VEVENT','END:VCALENDAR'];
  const data=await extractBytes(Buffer.from(raw.join('\r\n')),'日期.ics');
  assert.match(data,/开始时间 UTC 2026-12-31T16:30:00/);assert.match(data,/结束时间 UTC 2026-12-31T17:30:00/);
  assert.match(data,/结束日期 2027-01-03（全天事件结束日不计入）/);assert.match(data,/未指定时区/);
  assert.match(data,/夏令时回拨/);assert.equal(data.match(/时区未知或当地时间不存在/g).length,2);
  assert.match(data,/开始时间无效/);assert.match(data,/结束日期无效/);
  assert.doesNotMatch(data,/ALARM_DIRECTIVE/);
});
test('office | cloud all-day and Windows time zone events never inherit the host timezone',async()=>{
  const api=readOnlyClient(async()=>({value:[
    {id:'a',isAllDay:true,start:{dateTime:'2027-02-05T00:00:00',timeZone:'UTC'},end:{dateTime:'2027-02-06T00:00:00',timeZone:'UTC'}},
    {id:'b',start:{dateTime:'2027-02-05T06:30:00.0000000',timeZone:'China Standard Time'},
      end:{dateTime:'2027-02-05T09:30:00',timeZone:'AUS Eastern Standard Time'}},
    {id:'c',start:{dateTime:'2027-02-05T10:00:00',timeZone:'Unknown Zone'}}
  ]}));
  const [a,b,c]=await api.listCalendar('microsoft');
  assert.equal(a.start,'2027-02-05');assert.equal(a.end,'2027-02-06');
  assert.equal(b.start,'2027-02-04T22:30:00.000Z');assert.equal(c.start,'');
});
