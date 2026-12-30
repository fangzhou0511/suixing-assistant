// Offline local Android build. No user's existing keystore or SDK work directory is touched.
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname,relative} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const here=(...p)=>join(root,...p);
const sdk=process.env.ANDROID_SDK || join(homedir(),'android-sdk');
const tools=process.env.ANDROID_BT || join(sdk,'bt','android-16');
const androidJar=process.env.ANDROID_JAR || join(sdk,'pf','android-36','android.jar');
const jdk=process.env.JAVA_HOME || 'C:/Program Files/Java/jdk-21.0.10';
const java=x=>join(jdk,'bin',x+'.exe');
const qa=process.argv.includes('--mumu-probe');
const target=qa?here('.local','mumu-test.apk'):process.argv.includes('--stage')?here('.local','rehearsal.apk'):here('dist','随行助手.apk'), version=process.env.APP_VERSION || '0.5.1', code=process.env.APP_CODE || '22';
const stage=Number(code),include=p=>{
  const n=p.replaceAll('\\','/').split('/').at(-1);
  return !((stage<15&&/^chat5\./.test(n))||(stage<16&&/^(ChunkUploader\.java|files5\.)/.test(n))||(stage<10&&/^(Dictation\.java|voice-pro\.)/.test(n))||(stage<10&&/^(Appearance\.java|style-pro\.)/.test(n))||
    (stage<12&&/^(PdfPreviewService\.java|Viewer\.java|LibraryRoutes\.java|library\.)/.test(n))||(stage<13&&/^(AppLock\.java|UpdateLink\.java|safety\.)/.test(n)));
};
const lib=here('android','lib','core-3.5.4.jar');
const signing=here('.local','android-signing');
const key=join(signing,'assistant.p12'), pass=join(signing,'signing.secret');
const files=(dir,ext)=>readdirSync(dir,{withFileTypes:true}).flatMap(f=>f.isDirectory()?files(join(dir,f.name),ext):
    f.name.endsWith(ext)?[join(dir,f.name)]:[]);
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
if(sha(lib)!=='71de5d89341b5fcf5dd89da7f44e84d825d0e084cdf3ec77c9abe26b0f0ceb13')throw Error('ZXing 依赖校验失败');
if(!/^[1-9]\d{0,8}$/.test(code)|| !/^\d+\.\d+\.\d+$/.test(version))throw Error('版本号格式不正确');
if(!existsSync(here('android','ui','index.html')))throw Error('缺少手机界面资源');
const work=mkdtempSync(join(tmpdir(),'personal-android-'));
const run=(exe,args)=>execFileSync(exe,args,{cwd:work,stdio:['ignore','pipe','inherit'],windowsHide:true,encoding:'utf8'});
try{
  for(const name of ['classes','dex','gen','assets'])mkdirSync(join(work,name));
  cpSync(here('android',qa?'mumu-test':'app'),join(work,'app'),{recursive:true,filter:include});
  if(qa)cpSync(here('android','mumu-test','probe.js'),join(work,'assets','probe.js'));
  else{
    cpSync(here('android','ui'),join(work,'assets','ui'),{recursive:true,filter:include});
    cpSync(here('android','lib','LICENSE-ZXing.txt'),join(work,'assets','LICENSE-ZXing.txt'));
    cpSync(lib,join(work,'zxing.jar'));
    run(join(tools,'aapt2.exe'),['compile','--dir','app/res','-o','res.zip']);
  }
  run(join(tools,'aapt2.exe'),['link','-o','base.apk','-I',androidJar,'--manifest','app/AndroidManifest.xml',
      '--min-sdk-version','26','--target-sdk-version','35','--version-code',code,'--version-name',version,'--java','gen',...qa?[]:['res.zip']]);
  run(java('javac'),['-encoding','UTF-8','--release','11','-Xlint:-options','-cp',androidJar+';zxing.jar','-d','classes',
    ...['app/java','gen'].flatMap(d=>files(join(work,d),'.java').map(f=>relative(work,f)))]);
  run(java('jar'),['-cf','base.jar','-C','classes','.']);
  run(java('java'),['-cp',join(tools,'lib','d8.jar'),'com.android.tools.r8.D8','--release','--min-api','26','--lib',androidJar,'--output','dex','base.jar',...qa?[]:['zxing.jar']]);
  run(java('jar'),['-u','-M','-f','base.apk','-C','dex','classes.dex','assets']);
  run(join(tools,'zipalign.exe'),['-f','4','base.apk','aligned.apk']);
  mkdirSync(signing,{recursive:true});
  if(existsSync(pass)!==existsSync(key)) throw Error('签名文件不完整，请恢复本项目的签名备份');
  if(!existsSync(key)){
    writeFileSync(pass,randomBytes(24).toString('base64url'),{flag:'wx',mode:0o600});
    run(java('keytool'),['-genkeypair','-alias','suixing','-keyalg','RSA','-keysize','3072','-validity','10950',
      '-dname','CN=Suixing Assistant','-storetype','PKCS12','-keystore',key,'-storepass:file',pass]);
  }
  const signer=['-jar',join(tools,'lib','apksigner.jar')];
  run(java('java'),[...signer,'sign','--ks',key,'--ks-key-alias','suixing','--ks-pass','file:'+pass,'--out','signed.apk','aligned.apk']);
  const verify=run(java('java'),[...signer,'verify','--verbose','signed.apk']);
  if(!verify.includes('Verified using v2 scheme (APK Signature Scheme v2): true')) throw Error('签名校验缺少 v2');
  mkdirSync(dirname(target),{recursive:true});
  cpSync(join(work,'signed.apk'),target);
  console.log(verify.trim(), '\n', target, version, 'code', code, 'SHA256',sha(target));
} finally {
  if(dirname(resolve(work))===resolve(tmpdir())&&relative(tmpdir(),work).startsWith('personal-android-'))rmSync(work,{recursive:true,force:true});
}
