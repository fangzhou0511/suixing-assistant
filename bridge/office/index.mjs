// The caller maps an approved project/upload id to the local path. No OS path is accepted from the phone.
import { open, lstat, realpath, mkdir, writeFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join, resolve, extname, isAbsolute, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { smallFile, checkSmall, readCalendar } from './small.mjs';
import { deliveryChecks } from './report.mjs';
import { messageContext } from './message.mjs';

export { listMail, listCalendar, officeStatus, readSource } from './oauth.mjs';

const helper = fileURLToPath(new URL('./convert.py', import.meta.url));
const inputExtensions = new Set(['txt','md','csv','docx','xlsx','pptx','eml','pdf','ics','jpg','jpeg','png']);
const outputExtensions = new Set(['txt','md','csv','docx','xlsx','pptx','eml','ics']);
const limit = 8 * 1024 * 1024;

export async function pythonPath() {
  const runtime = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python');
  const exe = process.env.ASSISTANT_PYTHON || join(runtime, process.platform === 'win32' ? 'python.exe' : 'bin/python3');
  if (!isAbsolute(exe)) throw new Error('ASSISTANT_PYTHON 需要指向 Python 的绝对路径');
  try { await access(exe); } catch { throw new Error('未找到本机文档转换工具，请按办公模块手册配置 ASSISTANT_PYTHON'); }
  return exe;
}

async function convert(action, format, body) {
  const python = await pythonPath();
  // Sensitive text, file bytes and names stay out of command lines. The helper never receives a user path.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|windir|TEMP|TMP|SystemDrive|LANG)$/i.test(k)));
  env.OPENBLAS_NUM_THREADS = '1';
  env.OMP_NUM_THREADS = '1';
  return new Promise((ok,fail) => {
    const child = execFile(python, ['-I','-B','-X','utf8',helper,action,format], {
      encoding:'buffer', maxBuffer:action==='enhanced'?limit+24000:limit, timeout:['pdf','png','jpg','jpeg'].includes(format)?47_000:25_000, windowsHide:true, shell:false, env
    }, (e,stdout,stderr) => {
      if (e) {
        const msg = String(stderr).match(/^OFFICE:([^\r\n]{1,120})$/m)?.[1];
        return fail(new Error(msg || (e.killed ? '文档转换超时，建议分拆后重试' : '文档转换失败，请检查格式和本机依赖')));
      }
      if (!stdout.length) return fail(new Error('未找到可用内容，请检查附件或改用文本'));
      ok(stdout);
    });
    child.stdin.on('error',()=>{}); // handled by the exit callback if the helper terminates early
    child.stdin.end(body);
  });
}

const plain = new Set(['txt','md','csv']);
// Four bytes per character covers UTF-8, UTF-16 and GB18030, including a BOM and end lookahead.
const prefixSize = 4 * (120_000 + 4);

function inputType(originalName) {
  const label = String(originalName).toLowerCase();
  const format = (extname(label) || label).replace(/^\./, '');
  if (!inputExtensions.has(format)) throw new Error('不支持这个附件格式');
  return format;
}

async function readRestricted(filePath, byteCap=limit) {
  const st = await lstat(filePath);
  if (!st.isFile() || st.isSymbolicLink() || st.size > limit || st.nlink !== 1) throw new Error('仅可读取不超过 8 MiB 的普通附件');
  const handle = await open(filePath, 'r');
  let data;
  try {
    const check = await handle.stat();
    if (check.ino !== st.ino || check.dev !== st.dev || check.size !== st.size || check.nlink!==1 || !check.isFile()) throw new Error('附件已变化，请重新上传');
    data = Buffer.alloc(Math.min(check.size,byteCap));
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data,offset,data.length - offset,offset);
      if (!bytesRead) throw new Error('附件不完整，请重新上传');
      offset += bytesRead;
    }
  } finally { await handle.close(); }
  return {data, clipped:data.length<st.size};
}

export async function extract(filePath, originalName = filePath) {
  const format=inputType(originalName);
  const {data,clipped}=await readRestricted(filePath,plain.has(format)?prefixSize:limit);
  return parse(data,format,clipped);
}

// Call only on the same buffer whose full checksum the upload handler validated.
export async function extractBytes(bytes,originalName) {
  if(!Buffer.isBuffer(bytes)||bytes.length>limit)throw new Error('附件需为不超过 8 MiB 的文件内容');
  const format=inputType(originalName);
  const clipped=plain.has(format) && bytes.length>prefixSize;
  return parse(clipped?bytes.subarray(0,prefixSize):bytes,format,clipped);
}

async function parse(data,format,clipped) {
  if (plain.has(format)||format==='ics') {
    let str;
    const bom = data.length>=2 ? data.readUInt16BE(0) : 0;
    const encoding = bom===0xfffe ? 'utf-16le' : bom===0xfeff ? 'utf-16be' : 'utf-8';
    const decode=enc=>new TextDecoder(enc,{fatal:true}).decode(data,{stream:clipped});
    try { str = decode(encoding); }
    catch { try { str = decode('gb18030'); } catch { throw new Error('无法识别编码，请转成 UTF-8 文本'); } }
    if (str.includes('\0')) throw new Error('疑似二进制文件，请改用文本');
    if (format==='ics')return readCalendar(str);
    if (!str.trim()) throw new Error('附件没有可用文字');
    if (str.length<=120_000)return str;
    return str.slice(0,120_000).replace(/[\ud800-\udbff]$/,'')+'\n[后续内容过长，已截断]';
  }
  const extracted=(await convert('extract',format,data)).toString('utf8');
  return format==='eml'?messageContext(JSON.parse(extracted)):extracted;
}

export async function render(format,text,outDir) {
  return (await renderVerified(format,text,outDir)).file;
}

export async function renderVerified(format,text,outDir,options={}) {
  format = String(format).toLowerCase().replace(/^\./,'');
  if (!outputExtensions.has(format)) throw new Error('不支持此输出格式');
  if (typeof text !== 'string' || !text.trim() || text.length > 200_000) throw new Error('没有可生成的内容或输出过长');
  let bytes,checks=[],stats={};
  if(['docx','xlsx','pptx'].includes(format)&&options&&(options.request||options.template||options.image)){
    const template=options.template||Buffer.alloc(0);
    const image=format==='pptx'&&options.image||Buffer.alloc(0);
    if(!Buffer.isBuffer(template)||!Buffer.isBuffer(image)||template.length>limit||image.length>limit)throw new Error('模板和配图各自不得超过 8 MiB');
    const meta=JSON.stringify({template:template.length,image:image.length,request:String(options.request||'').slice(0,12000)});
    const result=await convert('enhanced',format,Buffer.concat([Buffer.from(meta+'\n'),template,image,Buffer.from(text,'utf8')]));
    const pos=result.indexOf(10);
    if(pos<0||pos>24000||result.length-pos-1>limit)throw new Error('生成文档过大，请减少配图或内容');
    ({checks,stats}=JSON.parse(result.subarray(0,pos).toString('utf8')));
    bytes=result.subarray(pos+1);
  }else bytes = ['txt','md'].includes(format) ? Buffer.from(text,'utf8')
    : ['eml','ics'].includes(format) ? smallFile(format,text,options.replyTo) : await convert('render',format,Buffer.from(text,'utf8'));
  await mkdir(outDir,{recursive:true});
  const dir = resolve(outDir);
  if ((await lstat(dir)).isSymbolicLink() || relative(dir,await realpath(dir))) throw new Error('输出目录包含链接，请选择普通文件夹');
  const file = join(dir, 'assistant-' + randomUUID() + '.' + format);
  await writeFile(file,bytes,{flag:'wx',mode:0o600});
  const verified=await verifyOutput(file,bytes,format,options);
  if(options.request&&!['eml','ics'].includes(format)){
    checks=deliveryChecks(format,options.request,text,stats,checks);
  }
  return {file,bytes:verified,checks};
}

// The Python writer already unzips and parses generated Office XML before returning the bytes.
// Compare every saved byte with this validated copy. Keep no cache beyond registration.
export async function verifyOutput(file,expected,format,options={}) {
  const {data}=await readRestricted(file);
  if(!data.equals(expected))throw new Error('成品已变化，请重新生成');
  if(!['docx','pptx','xlsx'].includes(format))checkSmall(format,data,options.replyTo);
  return data;
}
