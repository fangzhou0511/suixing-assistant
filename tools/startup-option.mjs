import {join} from 'node:path'
import {existsSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const signature='@rem SuiXingAssistant startup v1'
const launch=fileURLToPath(new URL('./open-console.mjs',import.meta.url))
function destination(){
  if(process.platform!=='win32'||!process.env.APPDATA)throw Error('请在 Windows 控制台配置')
  return join(process.env.APPDATA,'Microsoft','Windows','Start Menu','Programs','Startup','SuixingAssistant.cmd')
}
export function startup(target=destination()){
  if(!existsSync(target))return false
  if(!readFileSync(target,'utf8').startsWith(signature+'\r\n'))throw Error('启动项名称已占用')
  return true
}
export function setStartup(enable,target=destination()){
  if(startup(target)===enable)return
  if(!enable){unlinkSync(target);return}
  if(/[%!\r\n"]/.test(launch+process.execPath))throw Error('请换用标准路径')
  writeFileSync(target,signature+'\r\n@echo off\r\nchcp 65001 >nul\r\n"'+process.execPath+'" "'+launch+'" --no-open\r\n',{flag:'wx'})
}
