"""Isolated stdin -> stdout helper. No file paths, network requests or external references."""
import csv
import datetime
import io
import posixpath
import re
import sys
import unicodedata
import zipfile
from html.parser import HTMLParser


class Invalid(ValueError):
    pass


def guard(condition, reason):
    if not condition:
        raise Invalid(reason)


def memory_guard():
    # The parent also enforces a wall clock timeout and an output byte limit.
    if sys.platform == "win32":
        import ctypes as c
        from ctypes import wintypes as w
        from ctypes.wintypes import HANDLE
        kernel = c.WinDLL("kernel32", use_last_error=True)
        kernel.CreateJobObjectW.restype = HANDLE
        kernel.GetCurrentProcess.restype = HANDLE
        kernel.SetInformationJobObject.argtypes = [HANDLE, c.c_int, c.c_void_p, w.DWORD]
        kernel.AssignProcessToJobObject.argtypes = [HANDLE, HANDLE]
        class Limits(c.Structure):
            _fields_ = [("rate", c.c_int64 * 2), ("flags", w.DWORD),
                        ("minmax", c.c_size_t * 2), ("limit", w.DWORD), ("affinity", c.c_size_t),
                        ("priority", w.DWORD), ("scheduling", w.DWORD),
                        ("io", c.c_uint64 * 6), ("process", c.c_size_t), ("rest", c.c_size_t * 3)]
        job = kernel.CreateJobObjectW(None, None)
        limits = Limits()
        limits.flags = 0x100
        limits.process = 512 << 20
        # Keep the job handle for the lifetime of the isolated helper.
        guard(job and kernel.SetInformationJobObject(job, 9, c.byref(limits), c.sizeof(limits))
              and kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess()),
              "无法限制解析进程的内存，请确认 Windows 运行环境")
    elif sys.platform == 'linux':
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (768 << 20, 768 << 20))


def decode(data):
    for encoding in (['utf-16'] if data.startswith((b'\xff\xfe', b'\xfe\xff')) else ['utf-8-sig', 'gb18030']):
        try:
            text = data.decode(encoding)
            guard('\0' not in text, '疑似二进制文件，请改用文本')
            return text
        except UnicodeError:
            pass
    raise Invalid('不支持的文本编码，请转为 UTF-8')


def stream_text(parts, cap=120000):
    used = 0
    out = []
    for part in parts:
        if not part:
            continue
        if len(part) + used > cap:
            out.append(part[:max(cap-used, 0)])
            out.append('[后续内容过长，已截断]')
            break
        out.append(part)
        used += len(part) + 1
    result = '\n'.join(out).strip()
    guard(result, '文件没有可提取的文本，请检查内容或先做 OCR')
    return result


class BodyParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.stack = [], []
        self.omit, self.quoted = 0, 0

    def handle_data(self, data):
        if not self.omit and data:
            if self.quoted:
                if not self.parts or self.parts[-1].endswith('\n'):
                    data='> '+data
                data=re.sub(r'\r\n?|\n','\n> ',data)
            self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in ('br','hr') and not self.omit:
            self.parts.append('\n')
        if tag in ('area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'):
            return
        props=dict(attrs)
        omit=(tag in ('head','style','script','noscript','template','iframe','svg','object')
              or 'hidden' in props or (props.get('aria-hidden') or '').lower()=='true'
              or re.search(r'(?:display\s*:\s*none|visibility\s*:\s*hidden)',props.get('style') or '',re.I) is not None)
        quoted=(tag=='blockquote' or 'gmail_quote' in (props.get('class') or '').split())
        guard(len(self.stack)<200, '邮件 HTML 嵌套层级过深')
        self.stack.append((tag,omit,quoted))
        self.omit+=int(omit)
        self.quoted+=int(quoted)
        if not self.omit:
            if (props.get('id') or '').lower() in ('divrplyfwdmsg','appendonsend'):
                self.parts.append('\n-----Original Message-----\n')
            elif tag in ('p','tr','div','li','blockquote') or quoted:
                self.parts.append('\n')

    def handle_endtag(self, tag):
        index=next((i for i in range(len(self.stack)-1,-1,-1) if self.stack[i][0]==tag),None)
        if index is None:
            return
        while len(self.stack)>index:
            _,omit,quoted=self.stack.pop()
            self.omit-=int(omit)
            self.quoted-=int(quoted)
        if not self.omit and tag in ('p','tr','div','li','blockquote'):
            self.parts.append('\n')


def email_body(part,depth=0):
    guard(depth<=20,'邮件嵌套层级过深')
    # Skip even unnamed attachments, text files with inline disposition and nested messages.
    if part.get_content_disposition() not in (None,'inline') or part.get_filename() is not None:
        return None
    if part.get_content_maintype()=='multipart':
        children=list(part.iter_parts())
        if part.get_content_subtype()=='related':
            start=part.get_param('start')
            children=[p for p in children if p.get('Content-ID')==start] if start else children[:1]
        candidate=None
        for child in children:
            body=email_body(child,depth+1)
            if body:
                if body.get_content_type()=='text/plain' or part.get_content_subtype()!='alternative':
                    return body
                candidate=body
        return candidate
    if part.get_content_type() in ('text/plain','text/html') and (part.get_payload(decode=True) or b'').strip():
        return part
    return None


def email_text(data):
    import json
    from datetime import timezone
    from email import policy
    from email.parser import BytesParser
    from email.utils import parsedate_to_datetime
    mail = BytesParser(policy=policy.default).parsebytes(data)
    body = email_body(mail)
    guard(body, "邮件没有独立可读的正文，附件或嵌套转发邮件请单独选择")
    raw=body.get_payload(decode=True)
    charset=(body.get_content_charset() or 'utf-8').lower()
    if charset in ('gb2312','gbk','cp936','x-gbk'):
        charset='gb18030'
    try:
        text=raw.decode(charset,errors='strict')
    except (LookupError,UnicodeError):
        text=decode(raw)
    if body.get_content_type() == 'text/html':
        parser = BodyParser()
        parser.feed(text)
        parser.close()
        text = ''.join(parser.parts)
    def header(key):
        return ', '.join(str(value)[:1800] for value in mail.get_all(key,[])[:4])[:1800]
    date=header('Date')
    sent=''
    try:
        parsed=parsedate_to_datetime(date)
        if parsed.tzinfo:
            sent=parsed.astimezone(timezone.utc).isoformat().replace('+00:00','Z')
    except (TypeError,ValueError,OverflowError):
        pass
    meta={'from':header('From'),'to':header('To'),'cc':header('Cc'),'replyTo':header('Reply-To'),
          'subject':header('Subject'),'date':date,'sentAt':sent,'body':stream_text([text.strip()]),
          'omitted':any(p.get_content_disposition()=='attachment' or p.get_filename() is not None or
                        p.get_content_maintype()=='message' for p in mail.walk())}
    return json.dumps(meta,ensure_ascii=False)


def scaled_image(image):
    from PIL import ImageOps, Image
    guard(0 < image.width and 0 < image.height and image.width * image.height <= 24000000,
          '图片像素过多，请缩小到 2400 万像素以内')
    image = ImageOps.exif_transpose(image)
    if 'A' in image.getbands() or 'transparency' in image.info:
        rgba = image.convert('RGBA')
        image = Image.new('RGB', rgba.size, 'white')
        image.paste(rgba, mask=rgba.getchannel('A'))
    else:
        image = image.convert('RGB')
    image.thumbnail((2200, 2200), Image.Resampling.LANCZOS)
    return image


def read_image(data):
    from PIL import Image
    with Image.open(io.BytesIO(data), formats=('PNG', 'JPEG')) as source:
        return scaled_image(source)


# Only bounded, re-encoded images are sent to the native offline recognizer via stdin.
def ocr_lines(images):
    import os
    import base64
    import subprocess
    guard(sys.platform == 'win32', '当前电脑没有 Windows OCR 组件，请改用含文字层的 PDF')
    guard(0 < len(images) <= 12, '每次最多识别 12 页扫描件，请拆分后上传')
    guard(sum(map(len, images)) < 16 << 20, '扫描内容过大，请分开识别')
    powershell = os.path.join(os.environ['SystemRoot'], 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    script = r"""$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetGenericArguments().Count -eq 1 } | Select-Object -First 1)
function Read-TaskResult ($operation,[Type]$type) {
  $task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation))
  if (!$task.Wait(7000)){throw 'OCR timed out'}
  return $task.Result
}
$lang=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag.StartsWith('zh') } | Select-Object -First 1
if (!$lang){$lang=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Select-Object -First 1}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
while ($null -ne ($raw=[Console]::In.ReadLine())) {
  if (!$raw) { break }
  $mem=[IO.MemoryStream]::new([Convert]::FromBase64String($raw))
  $stream=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($mem)
  try {
    $decoder=Read-TaskResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp=Read-TaskResult ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
      $result=Read-TaskResult ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
      $text=($result.Lines | ForEach-Object { $_.Text }) -join [Char]10
      [Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$text)))
      [Console]::Out.Flush()
    } finally { $bmp.Dispose() }
  } finally { $stream.Dispose(); $mem.Dispose() }
}"""
    try:
        result = subprocess.run([powershell, '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
                                input=b''.join(base64.b64encode(v) + b'\n' for v in images),
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=36, check=True,
                                creationflags=subprocess.CREATE_NO_WINDOW)
    except (OSError, subprocess.SubprocessError):
        raise Invalid('Windows OCR 不可用，请检查系统的文字识别语言包，或拆分为更少页面')
    rows = result.stdout.splitlines()
    guard(len(rows) == len(images), '扫描页未能全部识别，请拆分后重试')
    # Windows OCR inserts spaces between individual Chinese characters.
    return [re.sub(r'(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])','',
                   base64.b64decode(line, validate=True).decode('utf8')).strip() for line in rows]


def jpeg(image):
    out = io.BytesIO()
    image.save(out, 'JPEG', quality=90)
    return out.getvalue()


def read_pdf(data):
    guard(data.startswith(b'%PDF-'), '无效的 PDF 文件')
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(data), strict=False)
    guard(not reader.is_encrypted, '请先在本机解密 PDF 副本')
    guard(len(reader.pages) <= 180, 'PDF 超过 180 页，请拆分后上传')
    texts, scan, size = [], [], 0
    for index, page in enumerate(reader.pages):
        text = (page.extract_text() or '').strip()
        texts.append(text)
        size += len(text)
        if not text:
            scan.append(index)
        if size > 120000:
            break
    if scan:
        guard(len(scan) <= 12, '每份 PDF 最多识别 12 页无文本页面，请拆分扫描件后上传')
        import pypdfium2 as pdfium
        images=[]
        with pdfium.PdfDocument(data) as pdf:
            for index in scan:
                page = pdf[index]
                try:
                    longest = max(page.get_size())
                    guard(0 < longest < 100000, '扫描页尺寸异常')
                    bitmap = page.render(scale=min(3, 2200 / longest))
                    try:
                        images.append(jpeg(bitmap.to_pil().convert('RGB')))
                        guard(sum(map(len, images)) < 16 << 20, '扫描内容过大，请分开识别')
                    finally:
                        bitmap.close()
                finally:
                    page.close()
        recognized = ocr_lines(images)
        for index, text in zip(scan, recognized):
            if text:
                texts[index] = '[电脑 OCR，数字与专名请复核]\n' + text
    guard(any(texts), 'PDF 文字层及本地 OCR 均未读到文字，请选择清晰扫描件')
    return stream_text(f'[第 {i} 页]\n' + (text or '本页无文字或 OCR 未识别，请核对原件')
                       for i, text in enumerate(texts, 1))


def tag(node):
    return node.tag.split('}')[-1] if isinstance(node.tag, str) else ''


def content_text(node):
    separators = {'tab':'\t','br':'\n','cr':'\n'}
    return ''.join((x.text or '') if tag(x)=='t' else separators.get(tag(x),'') for x in node.iter())


def number_kind(number_id, custom):
    code = custom.get(number_id)
    if code is None:
        n = int(number_id) if number_id.isdigit() else 0
        return ('date' if 14<=n<=17 or 27<=n<=31 or n in (36,57,58) or 50<=n<=54 else
                'datetime' if n==22 else 'time' if n in (18,19,20,21,32,33,34,35,45,47,55,56) else
                'elapsed' if n==46 else 'percent' if n in (9,10) else '')
    # Drop literal text, padding, colours and locale tags. Only the format for positive numbers matters.
    code = re.sub(r'"[^"]*"|\\.|[_*].','',code).split(';')[0].lower()
    if re.search(r'\[(?:h+|m+|s+)\]',code):
        return 'elapsed'
    code = re.sub(r'\[[^\]]*\]','',code)
    if 'general' in code or '通用' in code:
        return ''
    clock = bool(re.search(r'[hs]',code))
    day = bool(re.search(r'[yd]',code)) or 'm' in code and not clock
    return 'datetime' if day and clock else 'date' if day else 'time' if clock else 'percent' if '%' in code else ''


def shown_number(value, kind, date1904=False):
    # Unknown or impossible values stay as stored instead of becoming a wrong date.
    if not kind:
        return value
    try:
        n = float(value)
    except ValueError:
        return value
    if kind=='percent':
        return format(n*100,'.15g')+'%' if abs(n)<1e12 else value
    if not 0<=n<2958466:
        return value
    seconds = round(n*86400)
    hours, rest = divmod(seconds,3600)
    if kind=='elapsed':
        return f'{hours}:{rest//60:02}:{rest%60:02}'
    days = seconds//86400
    clock = f'{hours%24:02}:{rest//60:02}'+(f':{rest%60:02}' if rest%60 else '')
    if kind=='time' and not days:
        return clock
    # Excel's 1900 calendar has a day 0 and a 29 February that never existed.
    if not date1904 and days in (0,60):
        return clock if not days and seconds else value
    base = datetime.date(1904,1,1) if date1904 else datetime.date(1899,12,30 if days>60 else 31)
    try:
        day = (base+datetime.timedelta(days=days)).isoformat()
    except OverflowError:
        return value
    return day+(' '+clock if kind!='date' or seconds%86400 else '')


def office_text(kind, data, validate_only=False, template=False):
    # Parse selected XML members in memory. Nothing is extracted to a directory.
    from lxml import etree
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        members = z.infolist()
        guard(len(members) <= 1500, '压缩包文件数量过多')
        names = {m.filename.casefold() for m in members}
        guard(len(names) == len(members), '文件含有重复压缩条目')
        guard(sum(m.file_size for m in members) <= 48 << 20, '文档解压体积过大')
        for m in members:
            f = m.filename.replace('\\', '/')
            guard('..' not in f.split('/') and not f.startswith('/') and ':' not in f
                  and not m.flag_bits & 1 and m.compress_type in (0, 8)
                  and 'vbaproject' not in f.lower(), '拒绝不安全、加密或宏文档')

        def xml(name):
            guard(z.getinfo(name).file_size <= 12 << 20, '单个文档组件过大')
            payload = z.read(name)
            guard(b'<!DOCTYPE' not in payload and b'<!ENTITY' not in payload, '拒绝含外部声明的 XML')
            clean = etree.XMLParser(resolve_entities=False, load_dtd=False, no_network=True, huge_tree=False)
            root = etree.fromstring(payload, parser=clean)
            guard(not root.getroottree().docinfo.doctype, '不支持自定义文档类型')
            return root

        def ordered_parts(path, child, relation, folder):
            # Office may reorder the visible tabs/slides without changing their file names.
            base, name = posixpath.split(path)
            rels = xml(f'{base}/_rels/{name}.rels')
            targets = {}
            for rel in rels:
                if rel.get('TargetMode','Internal') != 'Internal' or not rel.get('Type','').endswith('/'+relation):
                    continue
                target = rel.get('Target','')
                filename = posixpath.normpath(posixpath.join(base,target)).lstrip('/')
                if (posixpath.dirname(filename) == folder and filename.endswith('.xml')
                        and ':' not in target and '\\' not in target):
                    targets[rel.get('Id')] = filename
            for ref in xml(path).iter():
                if tag(ref) != child:
                    continue
                rid = next((val for key,val in ref.attrib.items() if key.endswith('}id')), None)
                if rid and rid in targets:
                    yield ref.get('name',''), targets[rid]

        def number_styles():
            # Map each cell style to how its number is shown. Only dates, times and percentages need it.
            if 'xl/styles.xml' not in names:
                return []
            root = xml('xl/styles.xml')
            custom = {x.get('numFmtId'): x.get('formatCode','') for x in root.iter() if tag(x)=='numFmt'}
            cells = next((x for x in root if tag(x)=='cellXfs'), ())
            return [number_kind(x.get('numFmtId','0'), custom) for x in cells if tag(x)=='xf']

        def sheets():
            styles = number_styles()
            date1904 = any(tag(x)=='workbookPr' and x.get('date1904') in ('1','true') for x in xml('xl/workbook.xml'))
            shared = []
            if 'xl/sharedstrings.xml' in names:
                shared = [content_text(i) for i in xml('xl/sharedStrings.xml') if tag(i)=='si']
            files = ordered_parts('xl/workbook.xml','sheet','worksheet','xl/worksheets')
            for i, (name, filename) in enumerate(files):
                yield '[工作表 ' + (name or str(i+1)) + ']'
                for row in xml(filename).iter():
                    if tag(row) != 'row':
                        continue
                    cells, next_col = {}, 1
                    for cell in row:
                        if tag(cell) != 'c':
                            continue
                        col = 0
                        ref=cell.get('r','').upper()
                        guard(len(ref)<=12, '单元格位置无效')
                        for letter in re.match(r'[A-Z]*',ref).group():
                            col = col*26 + ord(letter) - 64
                        col = col or next_col
                        guard(col <= 16384 and col not in cells, '单元格列号重复或超出范围')
                        next_col = col+1
                        v = next((x.text for x in cell if tag(x)=='v'),None) or ''
                        if cell.get('t') == 's':
                            guard(v.isdigit() and int(v)<len(shared),'表格文本引用无效')
                            v = shared[int(v)]
                        elif cell.get('t') == 'inlineStr':
                            v = content_text(cell)
                        elif cell.get('t') == 'b' and v in ('0','1'):
                            v = 'TRUE' if v=='1' else 'FALSE'
                        elif not v and any(tag(x)=='f' for x in cell):
                            v = '[公式无缓存值]'
                        elif v and cell.get('t','n') == 'n' and cell.get('s','0').isdigit() and int(cell.get('s','0'))<len(styles):
                            v = shown_number(v, styles[int(cell.get('s','0'))], date1904)
                        cells[col] = v.replace('\t',' ').replace('\n',' / ')
                    yield '\t'.join(cells.get(n,'') for n in range(1,max(cells,default=0)+1))

        def layout(node):
            if tag(node)=='p':
                yield content_text(node)
            elif tag(node)=='tr':
                yield '\t'.join(' / '.join(layout(c)) for c in node if tag(c)=='tc')
            else:
                for part in node:
                    yield from layout(part)

        def paragraphs():
            if kind == 'docx':
                files = ['word/document.xml']
            else:
                files = (f for _,f in ordered_parts('ppt/presentation.xml','sldId','slide','ppt/slides'))
            for i, filename in enumerate(files):
                if kind == 'pptx':
                    yield f'[第 {i+1} 张幻灯片]'
                yield from layout(xml(filename))
        guard('[content_types].xml' in names, '无效的 Office 文档')
        if template:
            # Transfer a small set of typed design values. Never copy relationships,
            # macros, other source documents, fields, or arbitrary source XML.
            def part(name):
                return xml(name) if name.casefold() in names else None

            def first(node, key):
                return next((x for x in node.iter() if tag(x) == key), None) if node is not None else None

            def attr(node, key='val'):
                if node is None:
                    return ''
                return next((value for name, value in node.attrib.items() if name.split('}')[-1] == key), '')

            def rgb(value):
                return value[-6:].upper() if re.fullmatch(r'(?:[0-9a-fA-F]{2})?[0-9a-fA-F]{6}', value) else ''

            def font(value):
                return value if re.fullmatch(r'[\w .-]{1,60}', value) else ''

            def num(value, lo, hi):
                try:
                    n = float(value)
                except (ValueError, TypeError):
                    return None
                return n if lo <= n <= hi else None

            style = {}
            if kind == 'docx':
                root = xml('word/document.xml')
                layout = first(root, 'sectPr')
                size, margin = first(layout, 'pgSz'), first(layout, 'pgMar')
                for key, prop in [('w', 'page_width'), ('h', 'page_height')]:
                    value = num(attr(size, key), 5000, 32000)
                    if value:
                        style[prop] = int(value)
                for side in ('top', 'bottom', 'left', 'right'):
                    value = num(attr(margin, side), 0, 3000)
                    if value is not None:
                        style[side + '_margin'] = int(value)
                # Only header/footer references belonging to the selected section.
                rels = part('word/_rels/document.xml.rels')
                for element in ([] if rels is None else rels):
                    direction = attr(element, 'Type').split('/')[-1]
                    if direction not in ('header', 'footer') or attr(element, 'TargetMode') == 'External':
                        continue
                    if not any(tag(r)==direction+'Reference' and attr(r,'id')==attr(element,'Id')
                               and attr(r,'type')=='default' for r in ([] if layout is None else layout)):
                        continue
                    target = attr(element,'Target').removeprefix('/word/')
                    if not re.fullmatch(direction + r'\d+\.xml', target):
                        continue
                    lines = [content_text(p).strip() for p in xml('word/'+target).iter() if tag(p)=='p']
                    data = '\n'.join(x for x in lines if x)
                    if data:
                        style[direction] = clean(data[:500])
                styles = part('word/styles.xml')
                for node in ([] if styles is None else styles):
                    if tag(node)!='style' or attr(node,'type')!='paragraph':
                        continue
                    key = attr(node, 'styleId').replace(' ', '').lower()
                    name = {'normal':'Normal','title':'Title','heading1':'Heading 1',
                            'heading2':'Heading 2','heading3':'Heading 3'}.get(key)
                    if not name:
                        continue
                    prop = first(node, 'rPr')
                    fonts = first(prop, 'rFonts')
                    size = num(attr(first(prop, 'sz')), 14, 100)
                    bold = first(prop, 'b')
                    fields = {'face':font(attr(fonts, 'ascii')), 'east':font(attr(fonts, 'eastAsia')),
                              'size':size/2 if size else None, 'color':rgb(attr(first(prop,'color'))),
                              'bold':None if bold is None else attr(bold).lower() not in ('false','0','off')}
                    if any(v is not None and v != '' for v in fields.values()):
                        style.setdefault('styles', {})[name] = fields
            elif kind == 'xlsx':
                name,path = next(ordered_parts('xl/workbook.xml','sheet','worksheet','xl/worksheets'))
                sheet = xml(path)
                clean_name = re.sub(r'[\[\]:*?/\\\x00-\x1f]', '', name)[:31]
                if clean_name:
                    style['sheet'] = clean_name
                for column in sheet.iter():
                    if tag(column) != 'col':
                        continue
                    a,b = num(attr(column,'min'),1,120),num(attr(column,'max'),1,16384)
                    width = num(attr(column,'width'),8,72)
                    if a and b and width:
                        for item in range(int(a),min(int(b),120)+1):
                            style.setdefault('widths',{})[item]=width
                styles = part('xl/styles.xml')
                def item(parent, index):
                    vals = first(styles, parent)
                    if vals is not None and index.isdigit() and len(index)<6 and int(index)<len(vals):
                        return vals[int(index)]
                    return None
                cell = first(sheet, 'c')
                ref = item('cellXfs', attr(cell,'s'))
                if ref is not None:
                    fill = item('fills', attr(ref,'fillId'))
                    f = item('fonts', attr(ref,'fontId'))
                    style['accent']=rgb(attr(first(fill, 'fgColor'), 'rgb'))
                    style['head_color']=rgb(attr(first(f,'color'),'rgb'))
                    style['head_font']=font(attr(first(f,'name')))
                    style['head_size']=num(attr(first(f,'sz')), 8, 22)
            else:
                root = xml('ppt/presentation.xml')
                size=first(root,'sldSz')
                x,y = num(attr(size,'cx'),1,52000000), num(attr(size,'cy'),1,52000000)
                if x and y and 1.25<=x/y<=2.0:
                    style['aspect'] = x/y
                theme = part('ppt/theme/theme1.xml')
                colors = first(theme, 'clrScheme')
                style['accent']=rgb(attr(first(first(colors,'accent1'),'srgbClr')))
                style['font']=font(attr(first(first(theme,'majorFont'),'latin'),'typeface'))
                first_slide=next(ordered_parts('ppt/presentation.xml','sldId','slide','ppt/slides'),None)
                if first_slide:
                    first_xml=xml(first_slide[1])
                    bg = first(first_xml, 'bgPr')
                    style['cover']=rgb(attr(first(first(bg,'solidFill'),'srgbClr')))
                    title = first(first_xml,'rPr')
                    style['font']=font(attr(first(title,'latin'),'typeface')) or style['font']
            return {k:v for k,v in style.items() if v or v==0}
        if validate_only:
            guard(z.testzip() is None, '成品校验失败')
        return stream_text(sheets() if kind == 'xlsx' else paragraphs())


def clean(text):
    return re.sub('[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]', '', text)


def simple(text):
    return re.sub(r'(\*\*|__)(.+?)\1', r'\2', text.strip())


def is_separator(row):
    return all(re.fullmatch(r':?-{2,}:?', c.strip()) for c in row)


def split_cells(s):
    row=s.strip().removeprefix('|')
    if row.endswith('|') and not row.endswith('\\|'):
        row=row[:-1]
    return [simple(x.replace('\\|','|')) for x in re.split(r'(?<!\\)\|',row)]


def table(text):
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    pipe = [split_cells(line) for line in lines if '|' in line]
    if len(pipe)>=2 and any(is_separator(row) for row in pipe):
        rows = [row for row in pipe if not is_separator(row)]
    else:
        rows = [row for row in csv.reader(io.StringIO(text),delimiter='\t' if any('\t' in s for s in lines) else ',') if row]
    cols = max((len(row) for row in rows),default=0)
    guard(cols and cols<=120 and len(rows)<=5000 and cols*len(rows)<=120000, '表格过大或没有可用数据')
    guard(all(len(cell)<=32767 for row in rows for cell in row), '单元格文本过长')
    return [row+['']*(cols-len(row)) for row in rows]


def requested(text, pattern):
    # Negative directives take precedence within the same short clause.
    clauses = re.split(r'[,，。；;！!\n]', text.lower())
    for clause in clauses:
        for match in re.finditer(pattern, clause, re.I):
            if not re.search(r'(?:不要|无需|不用|不需|不加|无需|不含|不做|不显示|取消|去掉|避免|禁用|不生成|不插入|不放|不使用|不带|不要求|不绘制|\bno|\bwithout|\bdo not)\s*.{0,9}$', clause[:match.start()]):
                return True
    return False


def make_excel(text, fmt, design, request, checks):
    rows = table(text)
    if fmt == 'csv':
        stream = io.StringIO()
        out = csv.writer(stream)
        for row in rows:
            out.writerow(["'"+v if re.match(r'^\s*[=+\-@]',v) else v for v in row])
        return stream.getvalue().encode('utf-8-sig')

    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    book = Workbook()
    sheet = book.active
    sheet.title = design.get('sheet','数据')
    sheet.freeze_panes = 'A2'
    sheet.sheet_view.showGridLines = False
    sheet.print_title_rows = '1:1'
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    widths = [min(56,max(13, max(width(x) for x in col)+3)) for col in zip(*rows)]
    widths = [design.get('widths',{}).get(i,w) for i,w in enumerate(widths,1)]
    for i, value in enumerate(widths,1):
        sheet.column_dimensions[get_column_letter(i)].width = value
    sheet.page_setup.orientation = 'landscape' if sum(widths)>88 else 'portrait'
    numeric = re.compile(r'-?(?:0|[1-9]\d*)(?:\.\d+)?$')
    is_code = [bool(re.search(r'编号|学号|邮编|账号|证号|电话|手机|编码|代码|\bid\b|code|phone|zip',h,re.I)) for h in rows[0]]
    # Reuse the workbook's six styles instead of building three style objects per cell.
    from openpyxl.styles import NamedStyle
    for mode, bg in (('head','126B61'),('even','FFFFFF'),('odd','EEF7F6')):
        is_header = mode == 'head'
        if is_header:
            bg = design.get('accent',bg)
            font = Font(name=design.get('head_font','Microsoft YaHei'),size=design.get('head_size',11),
                        bold=True,color=design.get('head_color','FFFFFF'))
        else:
            font = Font(name='Microsoft YaHei',size=11,color='1C3541')
        fill = PatternFill('solid',fgColor=bg)
        for align in ('left','right'):
            book.add_named_style(NamedStyle(name=mode+'_'+align,font=font,fill=fill,
                alignment=Alignment(wrap_text=True,vertical='center',horizontal=align)))
    for number, row in enumerate(rows,1):
        lines = 1
        style = 'head' if number==1 else 'odd' if number%2 else 'even'
        for index, v in enumerate(row,1):
            # Preserve identifiers, long digit strings and formula-like input as literal text.
            as_number = number>1 and not is_code[index-1] and len(v)<=15 and numeric.fullmatch(v)
            if as_number:
                cell = sheet.cell(number,index,float(v) if '.' in v else int(v))
                cell.style = style+'_right'
                if '.' in v:
                    cell.number_format = '0.'+'0'*len(v.partition('.')[2])
            else:
                cell = sheet.cell(number,index,v)
                cell.data_type = 's'
                cell.style = style+'_left'
            lines = max(lines,sum(1+width(piece)//max(5,widths[index-1]-5) for piece in v.split('\n')))
        sheet.row_dimensions[number].height = min(380,18*lines+11)
    sheet.auto_filter.ref = sheet.dimensions
    if design:
        checks.append('已应用模板中的可用工作表名、列宽或表头样式')
    # Any formula text supplied by the user/model stays literal. We create only the
    # small set of fixed operations below, using cell references calculated here.
    measures = []
    for col in range(1,len(rows[0])+1):
        contents = [sheet.cell(i,col) for i in range(2,len(rows)+1)]
        present = [c for c in contents if c.value not in (None, '')]
        if present and all(c.data_type == 'n' for c in present):
            measures.append(col)
    operations = [
        ('SUM','合计',r'求和|总和|合计|汇总|求总|\b(?:sum|totals?)\b'),
        ('AVERAGE','平均',r'平均|均值|\b(?:average|mean)\b'),
        ('MAX','最大',r'最大值|\bmax\b'),
        ('MIN','最小',r'最小值|\bmin\b')]
    wanted = [row for row in operations if requested(request,row[2])]
    if requested(request,r'公式|\bformulas?\b') and not wanted:
        wanted=operations[:1]
    if wanted and not measures:
        checks.append('需核对 · 未找到可计算的纯数值列，没有插入公式')
    if measures and wanted:
        offset=1 if 1 in measures else 0
        for i,(op,label,_) in enumerate(wanted):
            row=len(rows)+1+i
            labelcell=sheet.cell(row,len(rows[0])+1 if offset else 1,label)
            labelcell.style='head_left'
            for col in measures:
                letter=get_column_letter(col)
                value=sheet.cell(row,col,f'={op}({letter}2:{letter}{len(rows)})')
                value.style='head_right'
                value.number_format='#,##0.00'
            sheet.row_dimensions[row].height=25
        checks.append('已插入'+'、'.join(w[1] for w in wanted)+'公式，覆盖 '+str(len(measures))+' 个数值列。请在 Excel 中检查计算结果')
    if requested(request, r'图表|折线|柱状|柱形|饼图|条形图|曲线图|\b(?:chart|charts|graph|graphs)\b'):
        from openpyxl.chart import BarChart, LineChart, PieChart, Reference
        from openpyxl.chart.label import DataLabelList
        labels = next((n for n in range(1,len(rows[0])+1) if n not in measures), None)
        if labels is None and len(measures)>1:
            labels=measures[0]
        numeric=[n for n in measures if n!=labels]
        pie = requested(request,r'饼图|\bpie\b')
        if not numeric or len(rows)<3:
            checks.append('需核对 · 图表至少需要两行有效的数据和一个数值列')
        elif pie and (not any((sheet.cell(i,numeric[0]).value or 0)>0 for i in range(2,len(rows)+1))
                      or any((sheet.cell(i,numeric[0]).value or 0)<0 for i in range(2,len(rows)+1))):
            checks.append('需核对 · 饼图需要非负数且合计大于零，未绘制')
        else:
            if pie:
                chart,kind=PieChart(),'饼图'
                chart.dataLabels=DataLabelList()
                chart.dataLabels.showPercent=True
            elif requested(request,r'折线|曲线|\bline\b'):
                chart,kind=LineChart(),'折线图'
                chart.marker=True
            else:
                chart,kind=BarChart(),'柱形图'
                chart.type='col'
                if requested(request,r'条形|\bhorizontal\b'):
                    chart.type='bar'
                    kind='条形图'
            selected=numeric[:1 if pie else 6]
            for col in selected:
                chart.add_data(Reference(sheet,min_col=col,min_row=1,max_row=len(rows)),titles_from_data=True)
            if labels:
                chart.set_categories(Reference(sheet,min_col=labels,min_row=2,max_row=len(rows)))
            chart.height=9
            chart.width=16
            chart.title=' · '.join((rows[0][n-1] or '数值')[:18] for n in selected[:2])
            chart.style=10
            if len(selected)==1 and not pie:
                chart.legend=None
            sheet.add_chart(chart, get_column_letter(len(rows[0])+3)+'2')
            checks.append('已创建 Excel '+kind+'，含 '+str(len(selected))+' 个数列，未将汇总行重复绘制')
    stream = io.BytesIO()
    book.save(stream)
    return stream.getvalue()


def make_doc(text,design,checks):
    from docx import Document
    from docx.shared import Pt,Cm,RGBColor
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.top_margin, section.bottom_margin = Cm(2.0), Cm(2.0)
    section.left_margin, section.right_margin = Cm(2.3), Cm(2.3)
    for name in ('Normal','Title','Heading 1','Heading 2','Heading 3','List Bullet','List Number'):
        style = doc.styles[name]
        style.font.name = 'Calibri'
        style.element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Microsoft YaHei')
        style.font.color.rgb = RGBColor.from_string('000000' if name=='Title' else '0E665E' if 'Heading' in name else '142D38')
    doc.styles['Normal'].font.size = Pt(11)
    doc.styles['Normal'].paragraph_format.line_spacing = 1.35
    doc.styles['Normal'].paragraph_format.widow_control = True
    if design:
        from docx.shared import Twips
        for key, min_size, sides in [('page_width',8000,('left_margin','right_margin')), ('page_height',8000,('top_margin','bottom_margin'))]:
            span = design.get(key, getattr(section,key).twips)
            margins = [design.get(side,getattr(section,side).twips) for side in sides]
            if span>=min_size and span-sum(margins)>=4200:
                setattr(section,key,Twips(span))
                for side,margin in zip(sides,margins):
                    setattr(section,side,Twips(margin))
        for name,val in design.get('styles',{}).items():
            style=doc.styles[name]
            if val['face']:
                style.font.name=val['face']
            if val['east']:
                style.element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),val['east'])
            if val['color']:
                style.font.color.rgb=RGBColor.from_string(val['color'])
            if val['size']:
                style.font.size=Pt(val['size'])
            if val['bold'] is not None:
                style.font.bold=val['bold']
        if design.get('header'):
            section.header.paragraphs[0].text=design['header']
        if design.get('footer'):
            section.footer.paragraphs[0].text=design['footer']+'  '
        checks.append('已应用 Word 可用页面设置、标题与正文样式，页眉页脚仅保留文字')
    page_no = section.footer.paragraphs[0]
    page_no.alignment=2
    field=OxmlElement('w:fldSimple')
    field.set(qn('w:instr'),'PAGE')
    page_no._p.append(field)
    # Each list gets its own numbering instance, starting from the number in the source text.
    lists = {}
    def numbered(content,number,level,adjacent):
        style='List Number 2' if level else 'List Number'
        p=doc.add_paragraph(content,style)
        if not level:
            lists.pop(1,None)
        active=lists.get(level)
        # Markdown may write every item as 1. Consecutive ones are still one list.
        if not active or number!=active['last']+1 and not (adjacent and number==active['first']==active['source']):
            numbering=doc.part.numbering_part.element
            base=doc.styles[style].element.pPr.numPr.numId.val
            source=next(n for n in numbering.num_lst if n.numId==base)
            num=numbering.add_num(source.abstractNumId.val)
            num.add_lvlOverride(ilvl=0).add_startOverride(number)
            active=lists[level]={'id':num.numId,'first':number,'last':number}
        else:
            active['last']+=1
        active['source']=number
        ref=p._p.get_or_add_pPr().get_or_add_numPr()
        ref.get_or_add_ilvl().val=0
        ref.get_or_add_numId().val=active['id']
    lines = text.splitlines()
    i = 0
    in_list = False
    while i<len(lines):
        t = lines[i].strip()
        i += 1
        if not t:
            continue
        adjacent, in_list = in_list, False
        if '|' in t and i<len(lines) and '|' in lines[i] and is_separator(split_cells(lines[i])):
            start = i-1
            i+=1
            while i<len(lines) and '|' in lines[i]:
                i+=1
            rows = table('\n'.join(lines[start:i]))
            guard(len(rows)*len(rows[0])<=1200 and len(rows[0])<=15,'Word 表格过大，请改用 Excel')
            tab = doc.add_table(rows=0,cols=len(rows[0]))
            tab.style='Light Shading Accent 1'
            for number,row in enumerate(rows):
                tr = tab.add_row()
                if number==0:
                    tr._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))
                cells=tr.cells
                for c,v in zip(cells,row):
                    c.text=v
                    p=c.paragraphs[0]
                    p.paragraph_format.space_before=Pt(4)
                    p.paragraph_format.space_after=Pt(4)
                    p.paragraph_format.line_spacing=1.15
                    for run in p.runs:
                        run.font.size=Pt(10)
                        if number==0:
                            run.bold=True
                            run.font.color.rgb=RGBColor.from_string('FFFFFF')
                    if number==0:
                        fill=OxmlElement('w:shd')
                        fill.set(qn('w:fill'),'126B61')
                        c._tc.get_or_add_tcPr().append(fill)
            doc.add_paragraph()
            continue
        title = re.match(r'^(#{1,6})\s+(.+)$',t)
        if title:
            doc.add_heading(simple(title.group(2)),level=0 if not doc.paragraphs and len(title.group(1))==1
                            else min(3,max(1,len(title.group(1))-1)))
        elif re.match(r'^[-+*]\s+',t):
            doc.add_paragraph(simple(t[2:]),'List Bullet')
            # A bullet indented below a numbered item does not end the numbered list.
            in_list = adjacent and lines[i-1][:1].isspace()
        elif re.match(r'^\d{1,3}[.)、]\s+',t):
            raw = lines[i-1].expandtabs(4)
            numbered(simple(re.sub(r'^\d{1,3}[.)、]\s+','',t)),int(re.match(r'\d+',t).group()),
                     int(bool(lists) and len(raw)-len(raw.lstrip())>=2),adjacent)
            in_list = True
        else:
            quoted=t.startswith('> ')
            p=doc.add_paragraph(style='Quote' if quoted else 'Normal')
            for piece in re.split(r'(\*\*[^*]+\*\*|__[^_]+__)', t[2:] if quoted else t):
                if not piece:
                    continue
                if re.fullmatch(r'(\*\*[^*]+\*\*|__[^_]+__)',piece):
                    p.add_run(piece[2:-2]).bold=True
                else:
                    p.add_run(piece)
    stream=io.BytesIO()
    doc.save(stream)
    return stream.getvalue()


def width(s):
    return sum(2 if unicodedata.east_asian_width(c) in 'WF' else 1 for c in s)


def wrap(s, cap):
    buf, n = '', 0
    for c in s:
        if n+width(c)>cap:
            yield buf
            buf,n='',0
        buf += c
        n+=width(c)
    if buf:
        yield buf


def make_slides(text,design,request,image,checks):
    from pptx import Presentation
    from pptx.util import Inches,Pt
    from pptx.dml.color import RGBColor
    deck=Presentation()
    ratio=design.get('aspect',16/9)
    width_in=7.5*ratio
    k=width_in/13.3333
    deck.slide_width,deck.slide_height=Inches(width_in),Inches(7.5)
    if design:
        checks.append('已应用演示模板可用比例、主题颜色或字体')
    if requested(request,r'深色|夜间|\bdark\b'):
        theme,base,light,accent=('深色','102131','162737','9DD4FE')
    elif requested(request,r'蓝色|蓝白|商务蓝|\bblue\b'):
        theme,base,light,accent=('蓝色','103566','F3F7FE','135DAD')
    elif requested(request,r'暖色|橙色|暖调|\bwarm\b'):
        theme,base,light,accent=('暖色','6F3524','FFF8F1','A04316')
    else:
        theme,base,light,accent=('模板' if design else '松绿','10483E','F6F9F8','087465')
    cover=design.get('cover',design.get('accent',base)) if theme=='模板' else base
    bright=sum(weight*int(cover[n:n+2],16) for n,weight in [(0,.299),(2,.587),(4,.114)])>150
    fig=read_image(image) if image and not re.search(r'(?:不要|取消|不加|不放|不用|不放入|不插入|无)(?:任何)?(?:图|配图|图片)',request) else None
    if fig:
        source=io.BytesIO(jpeg(fig))
        scale=min(4.75*k/fig.width,5.5/fig.height)
        ww,hh=scale*fig.width,scale*fig.height
    def box(slide, x,y,w,h,txt,size,color,bold=False):
        shape=slide.shapes.add_textbox(Inches(x*k),Inches(y),Inches(w*k),Inches(h))
        tf=shape.text_frame
        tf.word_wrap=False
        tf.margin_top=tf.margin_bottom=tf.margin_left=tf.margin_right=0
        p=tf.paragraphs[0]
        p.text=txt
        p.font.name=design.get('font','Microsoft YaHei')
        p.font.size=Pt(size*min(1,k))
        p.font.bold=bold
        p.font.color.rgb=RGBColor.from_string(color)
    def add(title,lines,continuation):
        guard(len(deck.slides)<80,'幻灯片超过 80 页，请分批制作')
        slide=deck.slides.add_slide(deck.slide_layouts[6])
        first = len(deck.slides)==1
        fill=slide.background.fill
        fill.solid()
        fill.fore_color.rgb=RGBColor.from_string(cover if first else light)
        roomy=not (first and fig)
        dark=(first and not bright) or (not first and theme=='深色')
        page=f'{len(deck.slides):02d}'+('   /   续页' if continuation else '')
        box(slide,.75,.43,11,.42,page,15,'9DD4FE' if dark else ('087465' if theme=='深色' else accent),True)
        box(slide,.75,1.02 if lines else 2.90,11.85 if roomy else 6.48,.85,title,30 if roomy else 27,'FFFFFF' if dark else '183734',True)
        for n,line in enumerate(lines):
            box(slide,.78,2.13+n*.55,11.7 if roomy else 6.38,.5,line,19 if roomy else 17,'E6F5EF' if dark else '2A4746')
        if not roomy:
            slide.shapes.add_picture(source,Inches(10.13*k-ww/2),Inches(3.75-hh/2),width=Inches(ww),height=Inches(hh))
            checks.append('封面已插入用户图片，按原宽高比放在文字右侧')
    title,body='',[]
    def finish():
        if not title and not body:
            return
        narrow=bool(fig and len(deck.slides)==0)
        head=list(wrap(title or '摘要',28 if narrow else 43))
        rows=head[1:]+[row for line in body for row in wrap(line,43 if narrow else 68)]
        for start in range(0,max(len(rows),1),8):
            add(head[0],rows[start:start+8],start>0)
    for line in text.splitlines():
        line=simple(line)
        if not line:
            continue
        heading=re.match(r'^#{1,6}\s+(.+)$',line)
        if heading or line=='---':
            finish()
            title=heading.group(1) if heading else ''
            body=[]
        elif not title:
            title=line
        else:
            body.append(re.sub(r'^[-*]\s+','•  ',line))
    finish()
    checks.append('已应用'+theme+'主题，长段落按版面自动续页')
    stream=io.BytesIO()
    deck.save(stream)
    return stream.getvalue()


def render(fmt,text,design=None,request='',image=None,checks=None):
    design=design or {}
    if checks is None:
        checks=[]
    text=clean(text.strip())
    if text.startswith(chr(96)*3) and text.endswith(chr(96)*3):
        text='\n'.join(text.splitlines()[1:-1]).strip()
    guard(text, '无法生成空文档')
    if fmt in ('xlsx','csv'):
        out=make_excel(text,fmt,design,request,checks)
    elif fmt=='docx':
        out=make_doc(text,design,checks)
    elif fmt=='pptx':
        out=make_slides(text,design,request,image,checks)
    else:
        raise Invalid('未知输出格式')
    if fmt!='csv':
        office_text(fmt,out,validate_only=True)
    return out


def summary(fmt, payload):
    # Read only the fresh, integrity-checked archive we just created.
    from lxml import etree
    stats={'tables':0,'slides':0,'charts':0,'formulas':0,'images':0,'rows':0}
    words=[]
    with zipfile.ZipFile(io.BytesIO(payload)) as z:
        for path in z.namelist():
            if re.fullmatch(r'(?:word|ppt|xl)/charts/chart\d+\.xml',path):
                stats['charts']+=1
            slide=bool(re.fullmatch(r'ppt/slides/slide\d+\.xml',path))
            if slide:
                stats['slides']+=1
            if path!='word/document.xml' and not slide and not re.fullmatch(r'xl/worksheets/sheet\d+\.xml', path):
                continue
            node=etree.fromstring(z.read(path),parser=etree.XMLParser(resolve_entities=False,load_dtd=False,no_network=True))
            for part in node.iter():
                field=tag(part)
                if field=='tbl':
                    stats['tables']+=1
                elif field=='pic':
                    stats['images']+=1
                elif field=='f':
                    stats['formulas']+=1
                elif field=='row':
                    stats['rows']+=1
                elif field=='p' and fmt=='docx':
                    words.append(content_text(part))
    if fmt=='docx':
        raw='\n'.join(words)
        stats['characters']=sum(1 for x in raw if not x.isspace())
        stats['words']=len(re.findall(r"[a-zA-Z]+(?:['-][a-zA-Z]+)*",raw))
    if fmt=='xlsx' and stats['rows']:
        stats['tables']=1
    return stats


def enhanced(fmt, data):
    import json
    encoded, rest = data.split(b'\n',1)
    guard(len(encoded)<130000, '请求描述过长')
    info = json.loads(encoded)
    n, m = info['template'], info['image']
    guard(0<=n<=8<<20 and 0<=m<=8<<20 and n+m<len(rest),'模板或配图长度错误')
    request = info['request'][:12000]
    design = office_text(fmt,rest[:n],template=True) if n else {}
    image = rest[n:n+m] if m else None
    checks=[]
    if n:
        guard(design,'没有找到可沿用的模板样式，请提供相同格式的模板')
        checks.append('已读取同格式的模板样式，原文件未修改')
    output=render(fmt,decode(rest[n+m:]),design,request,image,checks)
    return json.dumps({'checks':checks,'stats':summary(fmt,output)},ensure_ascii=False).encode('utf8')+b'\n'+output


def main():
    memory_guard()
    act,fmt=sys.argv[1:]
    limit=(18 if act=='enhanced' else 8) << 20
    data=sys.stdin.buffer.read(limit+1)
    guard(len(data) <= limit, '附件过大')
    if act=='enhanced':
        out=enhanced(fmt,data)
    elif act=='render':
        out=render(fmt,decode(data))
    else:
        if fmt in ('docx','xlsx','pptx'):
            text=office_text(fmt,data)
        elif fmt in ('png','jpg','jpeg'):
            recognized = ocr_lines([jpeg(read_image(data))])[0]
            guard(recognized, '图片中没有读到文字，请换用清晰的截图')
            text = stream_text(['[电脑 OCR，数字与专名请复核]', recognized])
        elif fmt=='pdf':
            text=read_pdf(data)
        elif fmt=='eml':
            text=email_text(data)
        else:
            text=stream_text([decode(data)])
        out=text.encode('utf8')
    sys.stdout.buffer.write(out)


if __name__=='__main__':
    try:
        main()
    except Invalid as err:
        print('OFFICE:'+str(err),file=sys.stderr)
        sys.exit(2)
    except ImportError:
        print('OFFICE:缺少 Python 文档转换依赖，请查看办公模块手册',file=sys.stderr)
        sys.exit(3)
    except (Exception, MemoryError):
        print('OFFICE:附件损坏、格式不符、过大或无法转换，请检查后再试',file=sys.stderr)
        sys.exit(4)
