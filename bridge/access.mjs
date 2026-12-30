import {lstatSync,realpathSync} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute,parse,resolve,relative,sep} from 'node:path'
import {need,uuid} from './store.mjs'

const scopes=['folder','project','mail','calendar','desktop']
const map=fn=>Object.fromEntries(scopes.map(k=>[k,fn(k)]))
const validObject=o=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>scopes.includes(k))
export function localFolder(value){
  if(!value)return ''
  need(typeof value==='string'&&value.length<=500,'请选择普通的本地子目录')
  const input=value.trim().replace(/^"([^"]+)"$/,'$1')
  need(isAbsolute(input)&&!/^[/\\]{2}/.test(input)&&!/[\0-\x1f]/.test(input)&&
    (process.platform!=='win32'||/^[A-Za-z]:[\\/][^:]*$/.test(input)),'请选择本机专用子目录')
  const p=resolve(input)
  need(p!==parse(p).root&&relative(homedir(),p)!==''&&
    !p.split(sep).some(part=>/^\.(codex|aws|ssh|gnupg|git)$/i.test(part)),'请选择本机专用子目录')
  try{const st=lstatSync(p);need(st.isDirectory()&&!st.isSymbolicLink()&&!relative(realpathSync(p),p),'请选择无链接的专用子目录')}
  catch{need(false,'请核对本机目录是否存在并且不含链接')}
  return p
}

export const scopeOf=t=>['folder','project'].includes(t.projectId)?t.projectId:t.source?.kind

export class Access {
  local=new Map()
  epochs=new Map()
  defaultEpoch=uuid()
  constructor(store,options){
    this.store=store
    this.db=store.db
    this.db.exec('CREATE TABLE IF NOT EXISTS restrictions(owner TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,disabled TEXT NOT NULL)')
    // The private dashboard starts with no desktop permissions. Explicit local CLI options
    // are still available. No path from a mobile request is accepted.
    this.defaults={folder:options.folder||'',project:options.project||'',desktop:!!options.desktop,
      mail:!!options.office&&options.mode!=='demo',calendar:!!options.office&&options.mode!=='demo'}
  }
  assertPaired(owner){
    need(this.db.prepare('SELECT 1 FROM devices WHERE id=?').get(owner),'手机授权已失效',401)
  }
  getLocal(owner){return this.local.get(owner)||this.defaults}
  disabled(owner){
    const data=this.db.prepare('SELECT disabled FROM restrictions WHERE owner=?').get(owner)
    return new Set(data?JSON.parse(data.disabled):[])
  }
  view(owner){
    const local=this.getLocal(owner),disabled=this.disabled(owner)
    const available=map(k=>!!local[k]),enabled=map(k=>available[k]&&!disabled.has(k))
    return {available,enabled}
  }
  // Only called from the loopback dashboard. All five fields are required.
  configure(owner,p){
    this.assertPaired(owner)
    need(validObject(p)&&['mail','calendar','desktop'].every(k=>typeof p[k]==='boolean')&&
      ['folder','project'].every(k=>typeof p[k]==='string'),'电脑配置不完整')
    const next={...p,folder:localFolder(p.folder),project:localFolder(p.project)}
    const current=this.getLocal(owner)
    this.local.set(owner,next)
    this.changed(owner,scopes.filter(k=>next[k]!==current[k]),'电脑')
    return this.view(owner)
  }
  restrict(owner,p){
    this.assertPaired(owner)
    const available=this.view(owner).available
    need(validObject(p)&&Object.keys(p).length&&Object.values(p).every(x=>typeof x==='boolean'),'请用开关调整权限')
    const blocked=this.disabled(owner),changed=[]
    for(const [scope,enabled] of Object.entries(p)){
      need(!enabled||available[scope],'请先在电脑控制台为这台手机开放该权限',403)
      const wasEnabled=!blocked.has(scope)
      if(!available[scope]||enabled===wasEnabled)continue
      if(enabled)blocked.delete(scope)
      else blocked.add(scope)
      changed.push(scope)
    }
    if(changed.length){
      this.db.prepare('INSERT INTO restrictions VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET disabled=excluded.disabled')
        .run(owner,JSON.stringify([...blocked]))
      this.changed(owner,changed,'手机')
    }
    return this.view(owner)
  }
  changed(owner,keys,source){
    if(!keys.length)return
    const epochs=this.epochs.get(owner)||{}
    for(const key of keys)epochs[key]=uuid()
    this.epochs.set(owner,epochs)
    const names={mail:'邮箱',calendar:'日历',project:'代码副本',folder:'资料目录',desktop:'电脑预览'}
    const enabled=this.view(owner).enabled
    this.store.audit(owner,source+'调整权限 · '+keys.map(key=>names[key]+(enabled[key]?'开启':'关闭')).join('、'))
    this.onChange?.(owner,keys)
  }
  check(owner,scope,expected){
    this.assertPaired(owner)
    need(scopes.includes(scope)&&this.view(owner).enabled[scope],'这台手机未获此项权限，请在电脑和手机核对',403)
    const current=this.epochs.get(owner)?.[scope]||this.defaultEpoch
    need(!expected||expected===current,'授权来源已变化，请重新选择资料并新建任务',409)
    return current
  }
  forget(owner){this.local.delete(owner);this.epochs.delete(owner)}
}
