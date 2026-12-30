import {join} from 'node:path'
import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {X509Certificate,createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {matrix} from '../bridge/dashboard.mjs'

const origin='http://127.0.0.1:43128'
const html=await (await fetch(origin)).text()
const token=html.match(/name="console" content="([^"]+)"/)?.[1]
assert.ok(token)
const query=async action=>{
 const res=await fetch(origin+'/control',{method:'POST',headers:{origin,'x-local-ui':token,'content-type':'application/json'},body:JSON.stringify({action})})
 assert.equal(res.status,200);return res.json()
}
const data=await query('state')
console.log({phase:data.phase,codex:data.version,pairedCount:data.devices.length})
if(data.phase!=='ready')process.exit(2)
const apk=await query('apk')
const host=new URL(data.address).hostname
assert.ok(host.endsWith('.ts.net')&&apk.address===data.address+'/install')
const path=join(process.env.LOCALAPPDATA,'SuiXingAssistant','tailnet')
const certFiles=readdirSync(path,{recursive:true}).filter(n=>n.endsWith('.crt'))
const matched=certFiles.some(f=>{
 const crt=new X509Certificate(readFileSync(join(path,f)))
 return !!crt.checkHost(host)&&Date.parse(crt.validFrom)<Date.now()&&Date.parse(crt.validTo)>Date.now()
})
assert.ok(matched)
const java=join(process.env.JAVA_HOME||'C:/Program Files/Java/jdk-21.0.10','bin/java.exe')
function verifyQR(value,m){
 const result=execFileSync(java,['-cp','android/lib/core-3.5.4.jar','android/mumu-test/ReadMatrix.java'],{input:value+'\n'+m.join(',')+'\n',encoding:'utf8',windowsHide:true,timeout:20000})
 return result.trim()==='match'
}
const fake=JSON.stringify({url:data.address,code:'00000000'})
const report={checked:new Date().toISOString(),phase:data.phase,loginVersion:data.version,validCertificateForOwnName:matched,downloadQRMatches:verifyQR(apk.address,apk.qr),syntheticPairQRMatches:verifyQR(fake,matrix(fake)),apkSha256:createHash('sha256').update(readFileSync('dist/随行助手.apk')).digest('hex')}
assert.ok(report.downloadQRMatches&&report.syntheticPairQRMatches)
console.log(report)
if(process.argv.includes('--record'))writeFileSync('evidence/host.json',JSON.stringify(report,null,2)+'\n')
