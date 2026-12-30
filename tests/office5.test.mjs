import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {extractBytes,renderVerified,pythonPath} from '../bridge/office/index.mjs';

async function inPython(script, bytes=Buffer.alloc(0)){
  return execFileSync(await pythonPath(),['-I','-B','-X','utf8','-c','import sys,io\nout=io.BytesIO()\n'+script+'\nsys.stdout.buffer.write(out.getvalue())'],
    {input:bytes,timeout:18000,windowsHide:true,maxBuffer:12<<20});
}
async function directory(t){
  const base=await realpath(tmpdir());
  const folder=await mkdtemp(join(base,'sx-office5-'));
  t.after(async()=>{
    const actual=await realpath(folder);
    assert.equal(dirname(actual),base);
    assert.equal(actual,folder);
    assert.match(basename(folder),/^sx-office5-[A-Za-z0-9]{6}$/);
    await rm(actual,{recursive:true});
  });
  return folder;
}
const image=async()=>inPython(String.raw`
from PIL import Image,ImageDraw,ImageFont
im=Image.new('RGB',(1400,400),'white')
d=ImageDraw.Draw(im)
f=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',64)
d.text((68,148),'项目计划 2027 Project Plan',fill='black',font=f)
im.save(out,'PNG')`);
test('K1 | Windows 离线 OCR，照片、PDF 文本页和扫描页混排',{skip:process.platform!=='win32'},async()=>{
  const png=await image();
  const direct=await extractBytes(png,'plan.png');
  assert.match(direct,/OCR/); assert.match(direct,/2027/);
  const pdf=await inPython(`
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
d=Canvas(out,pagesize=(750,500))
d.drawString(40,400,'Original text layer'); d.showPage()
d.drawImage(ImageReader(io.BytesIO(sys.stdin.buffer.read())),25,160,700,200)
d.showPage();d.save()`,png);
  const result=await extractBytes(pdf,'scan.pdf');
  assert.match(result,/Original text layer[\s\S]*第 2 页[\s\S]*OCR[\s\S]*2027/);
  console.log(result);
});
test('K1 | 图片伪装和超限扫描件不交付不完整结果',async()=>{
  await assert.rejects(extractBytes(Buffer.from('ABC'),'plan.jpg'),/附件损坏/);
  const pdf=await inPython("from reportlab.pdfgen.canvas import Canvas\nd=Canvas(out)\nfor _ in range(13):d.showPage()\nd.save()");
  await assert.rejects(extractBytes(pdf,'scan.pdf'),/12 页/);
});

test('M3 | 来源邮件主题、单个地址、未发送标记及头部注入隔离',async t=>{
  const root=await directory(t);
  const replyTo={from:'Alex <alex@example.invalid>',provider:'google',subject:'周会项目'.repeat(18)};
  const {bytes}=await renderVerified('eml','Bcc: fake@example.invalid\n这周的项目已完成。',root,{replyTo});
  const head=bytes.toString('ascii').split('\r\n\r\n')[0];
  assert.match(head,/^X-Unsent: 1$/m);assert.match(head,/^To: alex@example.invalid$/m);
  assert.doesNotMatch(head,/^(From|Cc|Bcc|Reply-To):/mi);
  assert.ok(head.split('\r\n').every(l=>l.length<79));
  assert.match(await extractBytes(bytes,'draft.eml'),/Re: 周会项目/);
  for(const from of ['A <bad@example.invalid>\r\nCc: bad@example.invalid','one@example.invalid,two@example.invalid','a..b@example.invalid','地址未知']){
    const all=await renderVerified('eml','正文',root,{replyTo:{...replyTo,from,subject:'测试\r\nBcc: bad@example.invalid'}});
    assert.doesNotMatch(all.bytes.toString('ascii'),/^(?:From|To|Cc|Bcc):/mi);
  }
});

for(const [fmt,create,verify] of [
 ['docx',`
import docx
from docx.shared import Pt, Cm
d=docx.Document()
d.styles['Normal'].font.name='Cambria'
d.styles['Normal'].font.size=Pt(13)
d.sections[0].header.paragraphs[0].text='课程安排'
d.sections[0].footer.paragraphs[0].text='示例'
d.sections[0].left_margin=Cm(3)
d.add_paragraph('EXCLUDED')
d.save(out)`,`
import docx
d=docx.Document(src)
assert d.styles['Normal'].font.name=='Cambria'
assert d.styles['Normal'].font.size.pt==13
assert round(d.sections[0].left_margin.cm,1)==3
assert d.sections[0].header.paragraphs[0].text=='课程安排'
assert '示例' in d.sections[0].footer.paragraphs[0].text`],
 ['xlsx',`
import openpyxl
from openpyxl.styles import PatternFill,Font
w=openpyxl.Workbook(); a=w.active
a.title='支出'
a.column_dimensions['B'].width=31.5
a['A1']='EXCLUDED'
a['A1'].fill=PatternFill('solid',fgColor='342C45')
a['A1'].font=Font(name='Calibri',size=14,color='FFFFFF')
w.save(out)`,`
import openpyxl
a=openpyxl.load_workbook(src).active
assert a.title=='支出'
assert a['A1'].fill.fgColor.rgb.endswith('342C45')
assert a['A1'].font.name=='Calibri' and a['A1'].font.sz==14
assert a.column_dimensions['B'].width==31.5`],
 ['pptx',`
import pptx
from pptx.util import Inches
from pptx.dml.color import RGBColor
d=pptx.Presentation()
p=d.slides.add_slide(d.slide_layouts[6])
f=p.background.fill; f.solid(); f.fore_color.rgb=RGBColor.from_string('F1F3F5')
p.shapes.add_textbox(0,0,Inches(6),Inches(2)).text='EXCLUDED'
d.save(out)`,`
import pptx
d=pptx.Presentation(src)
assert abs(d.slide_width/d.slide_height-4/3)<.01
assert str(d.slides[0].background.fill.fore_color.rgb)=='F1F3F5'
assert str(d.slides[0].shapes[1].text_frame.paragraphs[0].font.color.rgb)=='183734'`]
])test('K2 | '+fmt+' 仅读取模板样式，旧正文不进入新成品',async t=>{
  const template=await inPython(create),copy=Buffer.from(template);
  const text=fmt==='xlsx'?'项目,金额\n安排,85':'# 项目安排\n确认结果';
  const {bytes,checks}=await renderVerified(fmt,text,await directory(t),{request:'沿用模板',template});
  assert.deepEqual(template,copy);
  assert.ok(checks.length>=2);
  assert.doesNotMatch(await extractBytes(bytes,'result.'+fmt),/EXCLUDED/);
  await inPython('src=io.BytesIO(sys.stdin.buffer.read())\n'+verify,bytes);
});

test('K3 | Excel 原生公式和图表固定范围，输入公式始终作为文字',async t=>{
  const data='|编号|金额|项目|备注|\n|---|---|---|---|\n|001|42|甲|=1+1|\n|002|85|乙|完成|';
  const {bytes,checks}=await renderVerified('xlsx',data,await directory(t),{request:'计算合计和平均值，生成折线图'});
  assert.match(checks.join(' '),/合计、平均/);
  await inPython(`
import openpyxl
s=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read())).active
assert s['A2'].value=='001' and s['B2'].value==42
assert s['D2'].data_type=='s' and s['D2'].value=='=1+1'
assert s['B4'].value=='=SUM(B2:B3)' and s['B5'].value=='=AVERAGE(B2:B3)'
assert len(s._charts)==1 and s._charts[0].__class__.__name__=='LineChart'
assert '$B$2:$B$3' in s._charts[0].series[0].val.numRef.f
`,bytes);
});
test('K3 | Excel 明确禁用汇总和图表',async t=>{
  const {bytes}=await renderVerified('xlsx','项目,金额\n甲,9\n乙,12',await directory(t),{request:'不要计算合计，不要插入图表'});
  await inPython(`
import openpyxl
s=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read())).active
assert not s._charts and s.max_row==3
`,bytes);
});
test('K3 | PPT 深色主题、右侧真实配图和超出内容续页',{skip:process.platform!=='win32'},async t=>{
  const {bytes,checks}=await renderVerified('pptx','# 项目计划\n'+('项目说明和边界。'.repeat(18)+'\n').repeat(4)+'# 总结\n事项',await directory(t),
    {request:'深色主题，附图',image:await image()});
  assert.match(checks.join(' '),/封面已插入/);
  await inPython(`
import pptx
d=pptx.Presentation(io.BytesIO(sys.stdin.buffer.read()))
assert len(d.slides)>=3
pic=d.slides[0].shapes[-1]
assert pic.shape_type==13 and abs(pic.width/pic.height-3.5)<.001
for i,shape in enumerate(d.slides[0].shapes):
 if i>0 and shape.has_text_frame:assert shape.left+shape.width < pic.left
assert str(d.slides[1].background.fill.fore_color.rgb)=='162737'
`,bytes);
});
test('K3 | Word 标题、加粗、项目符号与引文',async t=>{
  const {bytes}=await renderVerified('docx','# 示例\n**日期** 明天\n1. 交付\n> 核对结论',await directory(t),{request:'做一份说明'});
  await inPython(`
import docx
d=docx.Document(io.BytesIO(sys.stdin.buffer.read()))
assert d.paragraphs[0].style.name=='Title' and d.paragraphs[1].runs[0].bold
assert d.paragraphs[2].style.name=='List Number' and d.paragraphs[3].style.name=='Quote'
`,bytes);
});

test('K4 | 回读成品页数和要求对照，明确未达标和待人工核查部分',async t=>{
  const {checks}=await renderVerified('pptx','# 第一页\n规划\n# 第二页\n总结',await directory(t),{request:'制作三页，包含「规划」，必须包含「风险」，用 APA 引用，至少1张配图'});
  const output=checks.join('\n');
  assert.match(output,/需核对 · 幻灯片页数要求 3，实际 2/);
  assert.match(output,/需核对 · 配图数量要求 至少 1，实际 0/);
  assert.match(output,/正文匹配「规划」/);assert.match(output,/未匹配「风险」/);
  assert.match(output,/人工复核 · 参考来源/);
});
test('K4 | Word 的真实可见文本计数和成品表格统计',async t=>{
  const {checks}=await renderVerified('docx','# 清单\n|姓名|备注|\n|---|---|\n|甲|通过|',await directory(t),{request:'至少 8 字，1张表格，需有2个图表'});
  assert.match(checks.join(' '),/数量符合 · 非空白字符数要求 至少 8，实际 9/);
  assert.match(checks.join(' '),/数量符合 · 表格数量要求 1，实际 1/);
  assert.match(checks.join(' '),/需核对 · 图表数量要求 2，实际 0/);
});
