import {join,resolve,relative,extname,basename,isAbsolute} from 'node:path'
import {readFileSync,lstatSync,realpathSync,mkdirSync,writeFileSync,readdirSync,openSync,readSync,fstatSync,closeSync,constants} from 'node:fs'
import {spawn,spawnSync} from 'node:child_process'
import {need,reject,uuid,hash,now,str,isId} from './store.mjs'
import {cleanEnv} from './codex.mjs'
import {previewEdit} from './change-preview.mjs'
import {extractBytes,renderVerified} from './office/index.mjs'
export const cap=8*1024*1024
export const uploadLimits=Object.freeze({maxCount:400,limit:256*1024*1024})
const ext=n=>extname(n).slice(1).toLowerCase()
const images=new Set(['png','jpeg','jpg'])
const docs=new Set(['md','txt','pdf','docx','xlsx','pptx','eml','csv','ics'])
const code=/\.(?:js|mjs|cjs|ts|py|kt|java|css|html|md|txt|json)$/i
const cleanName=n=>typeof n==='string'&&n.length<156&&!/[\\/:"*?<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(n)&&!n.startsWith('.')&&!/[. ]$/.test(n)&&!/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(n)
export function inside(root,file){
  const rel=relative(resolve(root),resolve(file))
  return !!rel&&!rel.startsWith('..')&&!isAbsolute(rel)
}
export function regular(root,path,limit=cap){
  try{
    const st=lstatSync(path)
    need(inside(root,path)&&!relative(realpathSync(path),resolve(path))&&!st.isSymbolicLink()&&st.isFile()&&st.nlink===1&&st.size>0&&st.size<=limit,'文件类型或路径不安全',403)
    return st
  }catch(e){if(e.status)throw e;reject(404,'文件已移除，请重新提供')}
}
export function dir(path){
  mkdirSync(path,{recursive:true})
  need(!relative(realpathSync(path),resolve(path)),'目录不允许使用链接',403)
  return path
}
export function upload(store,owner,b,projects){
  need(projects.some(p=>p.id===b.projectId),'项目未授权',403)
  const name=str(b.name,155),suffix=ext(name)
  need(cleanName(name)&&(docs.has(suffix)||images.has(suffix)),'不支持此文件名或类型')
  need(typeof b.base64==='string'&&b.base64.length<=Math.ceil(cap/3)*4&&/^[a-zA-Z0-9+/]+={0,2}$/.test(b.base64),'附件编码无效')
  const data=Buffer.from(b.base64,'base64'),size=data.length
  need(size>0&&size<=cap&&data.toString('base64')===b.base64,'附件为空、编码错误或超过 8 MiB',413)
  if(suffix==='png')need(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a','PNG 文件内容不匹配')
  if(['jpeg','jpg'].includes(suffix))need(data.subarray(0,3).toString('hex')==='ffd8ff','JPEG 文件内容不匹配')
  if(['docx','xlsx','pptx'].includes(suffix))need(data.subarray(0,4).toString('hex')==='504b0304','Office 文件签名不匹配')
  if(suffix==='pdf')need(data.subarray(0,5).toString()==='%PDF-','PDF 文件签名不匹配')
  const digest=hash(data)
  const rows=store.list('upload',owner,500)
  const prior=rows.find(x=>x.projectId===b.projectId&&x.name===name&&x.digest===digest)
  if(prior)return {id:prior.id,name,size}
  need(rows.length<uploadLimits.maxCount&&rows.reduce((v,x)=>v+x.size,0)+size<=uploadLimits.limit,'附件总量已达限制，请先在文件中心清理未使用的上传',413)
  const id=uuid(),path=join(dir(join(store.root,'uploads')),id+'.'+suffix)
  writeFileSync(path,data,{flag:'wx',mode:0o600})
  store.save('upload',{owner,id,projectId:b.projectId,name,path,size,digest,createdAt:now()})
  return {id,name,size}
}
export function matchesTemplate(t,name){
  return t.action==='document'&&['docx','pptx','xlsx'].includes(ext(name))&&ext(name)===(t.format||'docx')&&
    !/(?:不|无需|勿|避免).{0,5}(?:模板|模版|沿用|保持.*格式|保留.*格式)|(?:no|without) (?:a )?template/i.test(t.prompt)&&
    /模板|模版|沿用|保持.*格式|保留.*格式|template/i.test(t.prompt)
}
export async function inputs(store,t,cwd){
  const texts=[]
  let image,template,hasImage=false
  const localOnly=/(?:仅|只|仅限|只在|仅在)本地(?:识别|处理|提取|OCR)|不(?:得|要)?(?:提交|发给|发送到|调用)(?:模型|Codex)/i.test(t.prompt)
  const ocr=/识别|提取文字|OCR|转文字/i.test(t.prompt)
  for(const id of t.uploadIds){
    need(isId(id))
    const f=store.get('upload',id,t.owner)
    need(f.projectId===t.projectId,'附件不属于该项目',403)
    regular(store.root,f.path)
    const bytes=readFileSync(f.path)
    need(hash(bytes)===f.digest,'附件已经变化，请重新上传',409)
    if(!template&&matchesTemplate(t,f.name))template=bytes
    if(images.has(ext(f.name))){
      need(!hasImage,'每次只处理一张图片');hasImage=true
      if(ocr||localOnly){
        try{
          texts.push({name:f.name,text:await extractBytes(bytes,f.name)})
          if(t.format!=='pptx'||localOnly)continue
        }catch(e){
          if(localOnly)reject(422,'无法完成电脑本地识别。'+e.message.slice(0,110))
          texts.push({name:f.name,text:'电脑 OCR 未成功，请从原图提取文字并核对。'})
        }
      }
      image=join(cwd,'photo.'+ext(f.name))
      writeFileSync(image,bytes,{flag:'wx'})
    }else{
      let text
      try{text=await extractBytes(bytes,f.name)}catch(e){reject(422,'无法提取附件。'+e.message.slice(0,130))}
      texts.push({name:f.name,text})
    }
  }
  return {texts,image,localOnly,template}
}
export function artifact(root,path,name){
  const {size}=regular(root,path)
  return {id:uuid(),name,path,size,digest:hash(readFileSync(path))}
}
export function download(root,t,id){
  const f=t.files.find(x=>x.id===id)
  need(f&&t.state==='completed','成品不存在',404)
  regular(join(root,'jobs',t.id),f.path)
  const bytes=readFileSync(f.path)
  need(hash(bytes)===f.digest,'成品已变化，请重新生成',409)
  return {bytes,name:f.name}
}
export async function officeFile(t,answer,cwd,context={}){
  const fmt=t.action==='email'?'eml':t.action==='calendar'?'ics':t.format||'docx'
  const content=fmt==='ics'?answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''):answer
  const out=dir(join(cwd,'out'))
  let result
  const options={request:t.prompt,template:context.template,replyTo:context.replyTo}
  if(context.image&&fmt==='pptx'){
    regular(cwd,context.image)
    options.image=readFileSync(context.image)
  }
  try{result=await renderVerified(fmt,content,out,options)
  }catch(e){reject(422,'成品生成或回读失败。'+e.message.slice(0,130))}
  const {file,bytes}=result
  if(t.action==='document'&&Array.isArray(result.checks))context.checks=result.checks.filter(x=>typeof x==='string').slice(0,32)
  const {size}=regular(cwd,file)
  need(size===bytes.length,'成品已变化，请重新生成',409)
  const name=({eml:'回复草稿',ics:'日程',xlsx:'表格',pptx:'演示稿'}[fmt]||'文档')+'.'+fmt
  return {id:uuid(),name,path:file,size,digest:hash(bytes)}
}
const acceptable=part=>!!part&&cleanName(part)&&!/[<>|]/.test(part)&&
  !/secret|token|credential|password|keyfile|凭据|密钥|密码|隐私/i.test(part)&&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
const allowed=(part,isCode)=>acceptable(part)&&(isCode?code.test(part):docs.has(ext(part)))
function relativeParts(value){
  need(typeof value==='string'&&value.length<=600,'请选择授权目录内的项目')
  const parts=value?value.split('/'):[]
  need(parts.length<=16&&parts.every(acceptable),'仅允许授权目录中的普通相对路径',400)
  return parts
}
function checkedDirectory(root,parts){
  let path=root
  for(const part of ['',...parts]){
    if(part)path=join(path,part)
    try{
      const st=lstatSync(path)
      need(st.isDirectory()&&!st.isSymbolicLink()&&!relative(realpathSync(path),resolve(path)),'目录不允许使用链接',403)
    }catch(e){if(e.status)throw e;reject(404,'目录不可用，请在电脑重新选择')}
  }
  return path
}
export function browse(access,owner,{projectId,path='',query='',offset=0}){
  need(['folder','project'].includes(projectId),'请选择可用的电脑项目')
  access.check(owner,projectId)
  const root=access.getLocal(owner)[projectId],isCode=projectId==='project',parts=relativeParts(path)
  const folder=checkedDirectory(root,parts)
  need(typeof query==='string'&&query.length<=155&&Number.isSafeInteger(offset)&&offset>=0,'查询格式错误')
  const entries=readdirSync(folder,{withFileTypes:true}),matches=[]
  for(const entry of entries){
    const {name}=entry
    if(!acceptable(name)||!name.toLowerCase().includes(query.trim().toLowerCase())||entry.isSymbolicLink())continue
    const dir=entry.isDirectory()
    if(dir?parts.length>=15:!entry.isFile()||!allowed(name,isCode))continue
    const subpath=[...parts,name].join('/')
    if(subpath.length>600)continue
    try{
      const item=join(folder,name)
      const stat=dir?lstatSync(checkedDirectory(root,[...parts,name])):regular(root,item,isCode?120000:cap)
      matches.push({name,path:subpath,dir,size:dir?0:stat.size,modified:stat.mtime.toISOString()})
    }catch{/* Omit unreadable, unsafe or unsupported entries. */}
  }
  matches.sort((a,b)=>Number(b.dir)-Number(a.dir)||a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
  const total=matches.length
  return {path,items:matches.slice(offset,offset+40),nextOffset:offset+40<total?offset+40:null,total}
}
export function selectFiles(root,selected,isCode){
  need(Array.isArray(selected)&&selected.length>0&&selected.length<=12,'请从电脑选择 1 至 12 份文件')
  const names=new Set()
  return selected.map(relativeName=>{
    const parts=relativeParts(relativeName),name=parts.pop()
    need(allowed(name,isCode)&&!names.has(name.toLowerCase()),'请选择支持的文件，不同目录不能包含同名文件')
    names.add(name.toLowerCase())
    const source=join(checkedDirectory(root,parts),name)
    const stat=regular(root,source,isCode?120000:cap)
    return {name,relativeName,source,stat}
  })
}
// During approval, only inspect names and metadata. A declined request must never stage the files.
export function projectManifest(path,isCode,selected){
  if(!selected){
    checkedDirectory(path,[])
    selected=readdirSync(path,{withFileTypes:true}).filter(e=>e.isFile()&&allowed(e.name,isCode)).map(e=>e.name)
    need(selected.length>0&&selected.length<=12,'项目根目录需包含 1 至 12 份允许类型的普通文件，或手动选择',422)
  }
  return selectFiles(path,selected,isCode)
}
export function approvedBytes(root,file,isCode){
  const {source,stat:expected}=file
  const verify=actual=>need(actual.isFile()&&actual.nlink===1&&
    ['dev','ino','size','mtimeMs','ctimeMs','birthtimeMs'].every(k=>actual[k]===expected[k]),
    '选择后文件已变化，请核对后重新交办',409)
  const verifyPath=()=>verify(regular(root,source,isCode?120000:cap))
  verifyPath()
  const fd=openSync(source,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
  try{
    verify(fstatSync(fd))
    const bytes=Buffer.alloc(expected.size)
    let offset=0
    while(offset<bytes.length){
      const n=readSync(fd,bytes,offset,bytes.length-offset,offset)
      need(n>0,'读取文件不完整，请重新交办',409)
      offset+=n
    }
    verify(fstatSync(fd))
    verifyPath()
    return bytes
  }finally{closeSync(fd)}
}
export async function codeResult(t,answer,cwd,ask,context){
  let obj
  try{obj=JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{reject(422,'未取得合法的代码建议，请细化要求重试')}
  need(Array.isArray(obj.changes)&&obj.changes.length>0&&obj.changes.length<=6,'没有适合生成副本的变更',422)
  const originals=new Map(context.sources.map(s=>[s.name,s.text]))
  const used=new Set()
  for(const change of obj.changes){
    need(change&&cleanName(change.name)&&originals.has(change.name)&&!used.has(change.name.toLowerCase())&&typeof change.text==='string'&&change.text.length<=120000&&change.text.trim(),'只允许更新已有普通文件副本',422)
    used.add(change.name.toLowerCase())
  }
  const summary=String(obj.summary||'创建代码副本').slice(0,1200)
  const detail=obj.changes.map(c=>previewEdit(c.name,originals.get(c.name),c.text)).join('\n\n')
  const ok=await ask({title:'生成修改后的独立副本？',detail:'只创建副本，不改原件，不运行代码。以下是改动片段，省略处用 … 标记。\n\n'+detail+'\n\n模型说明\n'+summary})
  need(ok==='accept','用户拒绝生成副本',409)
  const out=dir(join(cwd,'out')),files=[],checks=[]
  for(const c of obj.changes){
    const file=join(out,c.name)
    writeFileSync(file,c.text,{flag:'wx'})
    if(/\.(mjs|cjs|js)$/i.test(c.name)){
      const r=spawnSync(process.execPath,['--check',file],{cwd:out,env:cleanEnv(),windowsHide:true,timeout:5000,stdio:'ignore'})
      need(r.status===0,'JavaScript 语法检查失败，未发布副本',422)
      checks.push(c.name+' 语法通过')
    }
    if(ext(c.name)==='json'){try{JSON.parse(c.text)}catch{reject(422,'JSON 解析失败，未发布副本')};checks.push(c.name+' 解析通过')}
    files.push(artifact(cwd,file,c.name+'.txt'))
  }
  return {answer:summary+'\n'+detail+'\n'+checks.join('\n')+'\n仅生成副本，未运行项目或提交。手机保存的文件带 .txt 后缀。',files}
}
export function preview(root,t,id){
  const {name}=download(root,t,id)
  const txt=join(dir(join(root,'jobs',t.id,'preview')),uuid()+'.txt')
  writeFileSync(txt,'\ufeff'+name+' · 内容预览\r\n\r\n'+t.answer,{flag:'wx'})
  return new Promise((ok,no)=>{
    const cp=spawn(join(process.env.SystemRoot,'System32','notepad.exe'),[txt],{stdio:'ignore',detached:true,shell:false})
    cp.once('error',()=>no(Error('无法启动预览')))
    cp.once('spawn',()=>{cp.unref();ok()})
  })
}
