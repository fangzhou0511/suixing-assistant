import {uuid,isId,need,str,terminal} from './store.mjs'

function following(time,base){
  if(time==='now')return new Date(base).toISOString()
  const [hour,minute]=time.split(':').map(Number),d=new Date(base)
  d.setHours(hour,minute,0,0)
  if(+d<=base)d.setDate(d.getDate()+1)
  return d.toISOString()
}
function definition(b){
  const {time,steps,limit,enabled}=b,name=str(b.name,80)
  need(enabled===true,'请确认使用电脑现有订阅，并核对最多执行次数')
  need(typeof time==='string'&&(time==='now'||/^([01]\d|2[0-3]):[0-5]\d$/.test(time)),'请选择电脑时间')
  need(Number.isInteger(limit)&&limit>=1&&limit<=(time==='now'?1:30),'请设置 1 至 30 次，立即执行仅限一次')
  need(Array.isArray(steps)&&steps.length>=1&&steps.length<=5,'每个流程支持 1 至 5 步')
  const format=b.format||''
  need(['','docx','txt','md'].includes(format),'末步可输出文字、Word、纯文本或 Markdown')
  return {name,time,steps:steps.map(v=>str(v,3000)),limit,format,preferences:b.preferences?str(b.preferences,1000):''}
}
const visible=({owner,...rest})=>rest
// Durable explicit opt-in. Record the current run before submitting any task.
// An interrupted or uncertain submission is never replayed on restart.
export class Routines {
  constructor(store,jobs){
    this.store=store
    this.jobs=jobs
    this.db=store.db
    this.db.exec('CREATE TABLE IF NOT EXISTS routines(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,data TEXT NOT NULL)')
  }
  start(){
    for(const item of this.all()){
      if(!item.enabled)continue
      if(item.active||item.time==='now'||Date.parse(item.nextAt)<=Date.now())this.hold(item,'中转曾离线，请核对任务后重新启用')
    }
    this.open=true
    this.wake()
  }
  stop(){this.open=false;clearTimeout(this.timer)}
  all(owner){
    const rows=owner?this.db.prepare('SELECT data FROM routines WHERE owner=? ORDER BY rowid DESC').all(owner):
      this.db.prepare('SELECT data FROM routines').all()
    return rows.map(r=>JSON.parse(r.data))
  }
  list(owner){return {items:this.all(owner).map(visible)}}
  write(item){
    this.db.prepare('UPDATE routines SET data=? WHERE owner=? AND id=?').run(JSON.stringify(item),item.owner,item.id)
  }
  get(owner,id){
    need(isId(id),'流程编号无效')
    const row=this.db.prepare('SELECT data FROM routines WHERE id=? AND owner=?').get(id,owner)
    need(row,'未找到本机流程',404)
    return JSON.parse(row.data)
  }
  hold(item,error){
    item.enabled=item.active=false
    item.nextAt=null
    item.error=error
    this.write(item)
    this.store.audit(item.owner,error?'流程暂停，请核对':'本人暂停流程',item.lastTaskId)
  }
  edit(owner,b){
    const {op}=b
    let createdId
    if(op==='add'){
      const plan=definition(b)
      const created=this.store.once(owner,b.requestId,{op:'automation',plan},()=>{
        const id=uuid(),item={...plan,id,owner,enabled:true,active:false,runs:0,step:0,lastAt:null,lastTaskId:null,nextAt:following(plan.time,Date.now()),error:''}
        need(!this.jobs.paused&&!this.jobs.closing,'电脑已暂停，未创建流程',409)
        need(this.all(owner).length<20,'最多保存 20 个流程，请移除已完成的流程',429)
        this.db.prepare('INSERT INTO routines VALUES (?,?,?)').run(id,owner,JSON.stringify(item))
        this.store.audit(owner,'本人确认创建流程')
        return id
      })
      createdId=created.id
    }else{
      const item=this.get(owner,b.id)
      if(op==='pause'){
        const active=item.active
        this.hold(item,'')
        if(active&&item.lastTaskId)this.jobs.cancel(owner,item.lastTaskId)
      }else if(op==='enable'){
        need(!item.enabled&&!item.active&&item.runs<item.limit&&item.time!=='now','该流程已启用或次数已用完',409)
        need(!this.jobs.paused&&!this.jobs.closing,'请先恢复电脑接单',409)
        item.enabled=true;item.error='';item.nextAt=following(item.time,Date.now())
        this.write(item)
        this.store.audit(owner,'本人重新启用流程')
      }else if(op==='remove'){
        need(!item.active,'请先暂停执行中的流程',409)
        this.db.prepare('DELETE FROM routines WHERE id=? AND owner=?').run(item.id,owner)
        this.store.audit(owner,'本人移除流程')
      }else need(false,'未知流程操作')
    }
    this.tick()
    return {...this.list(owner),createdId}
  }
  wake(){
    clearTimeout(this.timer)
    if(!this.open)return
    const rows=this.all().filter(item=>item.enabled)
    if(!rows.length)return
    const next=Math.min(...rows.map(item=>item.active?800:Math.max(250,Date.parse(item.nextAt)-Date.now())))
    this.timer=setTimeout(()=>this.tick(),Math.min(60000,next))
    this.timer.unref()
  }
  // This method never awaits a model and never sleeps. Each step uses the same
  // permission, approval, cancellation, quota and idempotency checks as a user task.
  tick(at=Date.now()){
    if(!this.open||this.jobs.closing)return
    for(const item of this.all()){
      if(!item.enabled)continue
      try{
        if(item.active)this.progress(item)
        else if(Date.parse(item.nextAt)<=at){
          if(this.jobs.paused||at-Date.parse(item.nextAt)>90000){
            this.hold(item,'错过执行时间或电脑已暂停，未补发');continue
          }
          need(item.runs<item.limit,'已达执行上限')
          item.runs++
          item.active=true
          item.step=0
          item.lastAt=new Date(at).toISOString()
          item.lastTaskId=null
          item.nextAt=item.runs<item.limit?following(item.time,at):null
          this.submit(item)
        }
      }catch(e){
        this.hold(item,e.status===429?'电脑队列已满，未重试':'流程未能继续，请核对任务')
      }
    }
    this.wake()
  }
  submit(item,parent){
    const index=item.step++,last=item.step===item.steps.length
    const fmt=last?item.format:''
    this.write(item)
    const task=this.jobs.create(item.owner,{projectId:'personal',action:fmt?'document':'inspect',prompt:item.steps[index],
      format:fmt,preferences:item.preferences,requestId:uuid()},parent)
    item.lastTaskId=task.id
    this.write(item)
    this.store.audit(item.owner,'流程 · 第 '+item.step+' 步 / '+item.steps.length,task.id)
  }
  progress(item){
    const task=this.jobs.load(item.owner,item.lastTaskId)
    if(!terminal.has(task.state))return
    if(task.state!=='completed')return this.hold(item,'上一步未完成，已停止，未自动重试')
    if(item.step<item.steps.length){
      if(this.jobs.paused)return this.hold(item,'电脑暂停，未继续下一步')
      this.submit(item,task)
    }else{
      item.active=false
      if(item.runs>=item.limit)item.enabled=false
      this.write(item)
      this.store.audit(item.owner,'流程已完成',task.id)
    }
  }
}
