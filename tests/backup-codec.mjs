// Functional test of the portable settings codec. No Android key material or live profiles.
import {execFileSync} from 'node:child_process'
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {resolve,join,dirname,basename} from 'node:path'
const temp=resolve(tmpdir()),dir=mkdtempSync(join(temp,'suixing-setting-check-'))
const java=tool=>join(process.env.JAVA_HOME||'C:/Program Files/Java/jdk-21.0.10','bin',tool+'.exe')
const run=(tool,args)=>execFileSync(java(tool),args,{encoding:'utf8',windowsHide:true,timeout:35000})
const sdk=process.env.ANDROID_SDK||join(homedir(),'android-sdk')
const src=resolve('android/app/java')
try {
 const check=join(dir,'Check.java')
 writeFileSync(check,`package cn.personal.codexassistant;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.security.GeneralSecurityException;
class Check {
 public static void main(String[] args)throws Exception{
  byte[] sample="样例 · 首页与语音".getBytes(StandardCharsets.UTF_8);
  char[] secret="自用测试 Sample! 924".toCharArray();
  byte[] a=BackupCipher5.encrypt(sample,secret),b=BackupCipher5.encrypt(sample,secret);
  if(Arrays.equals(a,b)||!Arrays.equals(BackupCipher5.decrypt(a,secret),sample))throw new AssertionError();
  try{BackupCipher5.decrypt(a,"incorrectpassword".toCharArray());throw new AssertionError();}catch(GeneralSecurityException expected){}
  b[b.length-1]^=1;
  try{BackupCipher5.decrypt(b,secret);throw new AssertionError();}catch(GeneralSecurityException expected){}
  try{BackupCipher5.decrypt(new byte[BackupCipher5.LIMIT+1],secret);throw new AssertionError();}catch(GeneralSecurityException expected){}
  System.out.println("Unicode roundtrip, fresh envelopes, wrong password, damaged file and size guard passed");
 }
}`)
 run('javac',['-encoding','UTF-8','--release','11','-cp',process.env.ANDROID_JAR||join(sdk,'pf','android-36','android.jar'),'-d',dir,...['BackupCipher5','Backup5','BridgeClient','Vault','Viewer','PdfPreviewService','RemoteOrigin','LibraryRoutes','ChunkUploader','Attachment'].map(n=>join(src,n+'.java')),check])
 console.log(run('java',['-cp',dir,'cn.personal.codexassistant.Check']).trim())
}finally{
 if(dirname(resolve(dir))===temp&&/^suixing-setting-check-[A-Za-z0-9]{6}$/.test(basename(dir)))rmSync(dir,{recursive:true,force:true})
}
