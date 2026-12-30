import {createInterface} from 'node:readline/promises'
import {execFileSync} from 'node:child_process'
import {join,delimiter,isAbsolute,parse,resolve} from 'node:path'
import {homedir} from 'node:os'
import {existsSync,lstatSync} from 'node:fs'

const tcp='tcp:43127'
export const loopback='http://127.0.0.1:43127'
export function privateOrigin(text){
  const s=text.trim().replace(/\/$/,'')
  if(!/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/i.test(s)||s.endsWith(':0'))throw Error('请填私网 HTTPS 根地址，不能附带路径、参数或密码')
  try{return new URL(s).origin}catch{throw Error('无效的 HTTPS 地址')}
}
function findAdb(){
  const dirs=[process.env.ANDROID_SDK_ROOT,process.env.ANDROID_HOME,join(homedir(),'android-sdk'),join(homedir(),'AppData/Local/Android/Sdk')]
    .filter(Boolean).map(d=>join(d,'platform-tools'))
  dirs.push(...(process.env.PATH||'').split(delimiter),'C:/Program Files/YXArkNights-12.0/shell')
  const path=dirs.filter(isAbsolute).map(d=>join(d,'adb.exe')).find(p=>existsSync(p))
  if(!path)throw Error('找不到 adb.exe，请安装 Android SDK Platform-Tools，或使用私网 HTTPS')
  return args=>execFileSync(path,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:12000,windowsHide:true}).trim()
}
export function devices(s){
  return s.split(/\r?\n/).map(line=>line.match(/^([\w.:-]+)\s+device(?:\s|$)/)?.[1]).filter(Boolean)
}
export function connectUsb(run,serial){
  const cmd=(...args)=>run(['-s',serial,'reverse',...args])
  const current=()=>cmd('--list').split(/\r?\n/).map(x=>x.trim().split(/\s+/).slice(-2)).find(row=>row[0]===tcp)
  if(current())throw Error('手机的 43127 已有转发，未覆盖。已指向本电脑时，可选择第 3 种连接。')
  cmd('--no-rebind',tcp,tcp)
  let owned=true
  return ()=>{
    if(!owned)return
    owned=false
    try{if(current()?.[1]===tcp)cmd('--remove',tcp)}
    catch{console.log('手机已断开或转发清理未完成，请核对 adb reverse --list')}
  }
}
export function folderOption(key,raw){
  const name=raw.trim().replace(/^"([^"]+)"$/,'$1')
  if(!name)return []
  if(!['folder','project'].includes(key)||!isAbsolute(name)||/^[/\\]{2}/.test(name)||resolve(name)===parse(resolve(name)).root||
    resolve(name)===homedir()||!lstatSync(name,{throwIfNoEntry:false})?.isDirectory())throw Error('请提供现有的本机专用子目录，勿选择磁盘根目录、个人主目录、网络路径或快捷方式')
  return ['--'+key+'='+resolve(name)]
}
export async function guide(){
  const rl=createInterface({input:process.stdin,output:process.stdout})
  const ask=async text=>(await rl.question(text)).trim()
  console.log('\n随行助手   /   Windows 电脑端\n1  接数据线的安卓手机或本机模拟器\n2  已配置的私网 HTTPS，可在外出时使用\n3  已有 adb reverse 或本机测试\n')
  try{
    const route=await ask('选择连接 [1/2/3]，回车退出  ')
    if(!route)return
    let url=loopback,setup
    if(route==='1'){
      const run=findAdb(),items=devices(run(['devices']))
      if(!items.length)throw Error('未发现已授权设备。请用数据线连接手机，打开 USB 调试并在手机允许本电脑。')
      items.forEach((name,i)=>console.log(i+1,name))
      const choice=await ask('输入设备序号，仅给这台设备临时转发 43127  ')
      if(!/^[1-9]\d*$/.test(choice)||!items[Number(choice)-1])throw Error('未选中设备，已经退出')
      setup=()=>connectUsb(run,items[Number(choice)-1])
    }else if(route==='2'){
      console.log('两端登录同一受信私网。Tailscale 用户可在另一窗口执行 tailscale serve 43127，保持窗口开启。请勿使用 Funnel。')
      url=privateOrigin(await ask('复制本人电脑的私网 HTTPS 地址  '))
    }else if(route!=='3')throw Error('连接选项无效')
    console.log('1  真实 Codex，使用已有 ChatGPT 额度\n2  演示，默认不调用模型\n3  自选资料、只读邮箱或电脑预览，也使用已有额度')
    const mode=await ask('选择模式 [1/2/3]  ')
    if(mode&&!['1','2','3'].includes(mode))throw Error('模式选项无效')
    const args=['--url='+url]
    if(!mode||mode==='2')args.push('--demo')
    else if(mode==='1')args.push('--interactive')
    else{
      console.log('以下选项只在本次运行中生效。除双向会话外均默认关闭。敏感材料请单独存放。')
      args.push(...folderOption('folder',await ask('文档专用目录，可拖入文件夹，回车跳过  ')))
      args.push(...folderOption('project',await ask('代码专用目录，仅根目录少量源码，回车跳过  ')))
      if((await ask('允许全部已配对设备查看已授权的邮箱与日历列表？输入 y 开启  ')).toLowerCase()==='y')args.push('--office')
      if((await ask('允许已配对设备确认后打开记事本文本预览？输入 y 开启  ')).toLowerCase()==='y')args.push('--desktop')
      if((await ask('回车使用双向会话，若交互版本不兼容可输入 s 选单轮执行  ')).toLowerCase()!=='s')args.push('--interactive')
    }
    return {args,setup}
  }finally{rl.close()}
}
