// Only canonical, bounded mono PCM is accepted. There is never a microphone or file path here.
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {need,reject} from './store.mjs';
import {cleanEnv} from './codex.mjs';

const engine='Windows 离线语音';
const header=44, max=960000;
const script=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$models=@([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -match '^(zh-CN|en-(US|GB|AU|CA))$' })
$lang=[Console]::In.ReadLine()
if ($lang -eq 'info') {
 [Console]::WriteLine((@{languages=@($models | ForEach-Object {$_.Culture.Name})} | ConvertTo-Json -Compress))
 exit
}
$voice=$models | Where-Object { $_.Culture.Name -eq $lang } | Select-Object -First 1
if (!$voice -and $lang.StartsWith('en-')) { $voice=$models | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1 }
if (!$voice) { [Console]::WriteLine('{"missing":true}'); exit }
$memory=[IO.MemoryStream]::new([Convert]::FromBase64String([Console]::In.ReadLine()))
$rec=[System.Speech.Recognition.SpeechRecognitionEngine]::new($voice)
try {
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $rec.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
 $rec.SetInputToAudioStream($memory,$format)
 $parts=@()
 for ($i=0;$i -lt 48;$i++) {
   try { $part=$rec.Recognize([TimeSpan]::FromSeconds(31)) }
   catch [System.InvalidOperationException] { if ($parts.Count -gt 0 -and $memory.Position -ge $memory.Length){break}; throw }
   if ($null -eq $part){break}
   if ($part.Text) { $parts+=$part.Text }
   if ($rec.AudioState -eq 'Stopped' -and $memory.Position -ge $memory.Length) { break }
 }
 $sep=if ($lang -eq 'zh-CN') { '，' } else { ' ' }
 [Console]::WriteLine((@{text=($parts -join $sep);language=$voice.Culture.Name} | ConvertTo-Json -Compress))
} finally { $rec.Dispose(); $memory.Dispose() }
`;
async function run(lang,pcm) {
  if (process.platform!=='win32') throw Error('Windows required');
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const proc=execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {env:cleanEnv(),windowsHide:true,timeout:pcm?38000:7000,maxBuffer:64*1024,encoding:'utf8'},
      (err,result)=>{
        if(err)return reject(Error('Speech unavailable'));
        try{resolve(JSON.parse(result.replace(/^\ufeff/,'')))}catch{reject(Error('Unexpected speech response'))}
      });
    proc.stdin.on('error',()=>{});
    proc.stdin.end(lang+'\n'+(pcm?pcm.toString('base64')+'\n':''));
  });
}

let cache,expires=0,working=false;
export async function recognizerInfo(){
  if(!cache||Date.now()>expires){
    expires=Date.now()+60000;
    cache=run('info').then(({languages})=>({available:languages.length>0,engine,languages})).catch(()=>({available:false,engine,languages:[]}));
  }
  return cache;
}
function pcmBytes(input){
  need(typeof input==='string' && input.length<=4*Math.ceil((header+max)/3),'语音限 30 秒',413);
  const data=Buffer.from(input,'base64'),len=data.length-header;
  const is=(offset,str)=>data.toString('latin1',offset,offset+str.length)===str;
  need(data.toString('base64')===input&&len>=3200&&len<=max&&len%2===0&&is(0,'RIFF')&&is(8,'WAVEfmt ')&&is(36,'data')
    &&data.readUInt32LE(4)===data.length-8&&data.readUInt32LE(16)===16&&data.readUInt16LE(20)===1
    &&data.readUInt16LE(22)===1&&data.readUInt32LE(24)===16000&&data.readUInt32LE(28)===32000
    &&data.readUInt16LE(32)===2&&data.readUInt16LE(34)===16&&data.readUInt32LE(40)===len,'请选择 16 kHz 单声道 16 位 PCM WAV 语音',422);
  return data.subarray(header);
}
export async function recognize(b){
  const lang=b?.language??'zh-CN';
  need(/^(zh-CN|en-(US|GB|AU|CA))$/.test(lang)&&typeof lang==='string','请选择普通话或英语');
  const pcm=pcmBytes(b?.base64);
  need(!working,'电脑正在识别另一段语音，请稍后再试',429);
  working=true;
  try{
    const result=await run(lang,pcm).catch(()=>reject(503,'电脑离线听写暂不可用，请检查 Windows 语音组件或改用手机听写'));
    need(!result.missing,'电脑未安装对应的 Windows 桌面语音语言包，请切换语言或改用手机听写',422);
    need(typeof result.text==='string'&&result.text.trim(),'没有听清，请靠近麦克风重新说',422);
    return {engine,language:result.language,text:result.text.trim().slice(0,4000)};
  }finally{working=false;pcm.fill(0)}
}

