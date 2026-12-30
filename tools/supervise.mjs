// A user-initiated launch may recover up to three consecutive abnormal exits.
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
const controller=fileURLToPath(new URL('../bridge/controller.mjs',import.meta.url))
function run(){
  return new Promise(resolve=>{
    const worker=spawn(process.execPath,[controller],{windowsHide:true,stdio:'ignore'})
    worker.once('exit',code=>resolve(code))
    worker.once('error',()=>resolve(1))
  })
}
export async function supervise(start=run,pause=sleep){
  for(let n=0;n<=3;n++){
    const code=await start()
    if(code===0||code===2||n===3)return code
    await pause([4000,15000,45000][n])
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.exitCode=await supervise()??1
