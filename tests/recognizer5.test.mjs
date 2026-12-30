import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {recognizerInfo,recognize} from '../bridge/recognizer.mjs';

function wave(audio) {
  const h=Buffer.alloc(44);
  h.write('RIFF');h.write('WAVEfmt ',8);h.write('data',36);
  for(const [a,b] of [[4,audio.length+36],[16,16],[24,16000],[28,32000],[40,audio.length]])h.writeUInt32LE(b,a);
  for(const [a,b] of [[20,1],[22,1],[32,2],[34,16]])h.writeUInt16LE(b,a);
  return Buffer.concat([h,audio]);
}
test('电脑听写拒绝伪 WAV、头部不一致、非 16k 和超过 30 秒的音频，无模型调用',async()=>{
  await assert.rejects(recognize({language:'de-DE'}),{status:400});
  await assert.rejects(recognize({base64:'AA=='}),{status:422});
  for(const b of [4,8,16,20,22,24,28,32,34,36,40]){
    const wav=wave(Buffer.alloc(8192)); wav[b]^=255;
    await assert.rejects(recognize({base64:wav.toString('base64')}),{status:422});
  }
  await assert.rejects(recognize({base64:wave(Buffer.alloc(960012)).toString('base64')}),{status:413});
});
test('Windows 内存合成普通话、英语，逐种由本机语言包听写',{skip:process.env.SX_SPEECH_TEST!=='1'},async()=>{
  const info=await recognizerInfo();
  assert.ok(info.available);
  for(const language of info.languages.filter(x=>x.startsWith('en')||x==='zh-CN')){
    const body=String.raw`
      $ErrorActionPreference='Stop'
      Add-Type -AssemblyName System.Speech
      $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
      $m=[IO.MemoryStream]::new()
      $s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
      $locale=[Console]::In.ReadLine()
      $selected=$s.GetInstalledVoices() | Where-Object {$_.VoiceInfo.Culture.Name -eq $locale} | Select-Object -First 1
      if (!$selected){exit}
      $s.SelectVoice($selected.VoiceInfo.Name)
      $s.SetOutputToAudioStream($m,$format)
      $s.Speak($(if($locale -eq 'zh-CN'){'明天上午十点开会，请帮我写一封邮件。'}else{'Please write a short message.'}))
      $s.SetOutputToNull()
      $s.Dispose()
      [Console]::Write([Convert]::ToBase64String($m.ToArray()))
      $m.Dispose()`;
    const sample=execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',body],{input:language+'\n',windowsHide:true,timeout:20000,encoding:'ascii'});
    if(!sample)continue;
    const pcm=Buffer.from(sample,'base64');
    const result=await recognize({language:language.startsWith('en')?'en-US':language,base64:wave(pcm).toString('base64')});
    console.log(result.language,result.text);
    assert.match(result.text,language==='zh-CN'?/开会|邮件/:/write|short|message/i);
  }
});

