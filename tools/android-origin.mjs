import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
const javaHome=process.env.JAVA_HOME || 'C:/Program Files/Java/jdk-21.0.10'
const dir=mkdtempSync(join(tmpdir(),'suixing-origin-'))
function run(name,args){
  return execFileSync(join(javaHome,'bin',name+'.exe'),args,{stdio:['ignore','inherit','inherit'],windowsHide:true})
}
run('javac',['-encoding','UTF-8','--release','11','-d',dir,'android/app/java/RemoteOrigin.java','android/mumu-test/OriginChecks.java'])
run('java',['-cp',dir,'cn.personal.codexassistant.OriginChecks'])
