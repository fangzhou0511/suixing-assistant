package cn.personal.codexassistant;

import android.app.Activity;
import android.media.*;
import android.os.*;
import android.speech.tts.*;
import android.util.Base64;
import android.Manifest;
import android.content.pm.PackageManager;
import java.util.*;
import java.util.function.Consumer;
import java.nio.*;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.*;

final class SpeechDesk {
    private final Activity host;
    private final Consumer<JSONObject> event;
    private final Handler main=new Handler(Looper.getMainLooper());
    private static final int RATE=16000, MAX=RATE*2*30;
    private volatile int generation;
    private volatile boolean capture,recording;
    private byte[] audio;
    private TextToSpeech player;
    private boolean initialized,paused;
    private int sequence,index;
    private final List<String> sentences=new ArrayList<>();
    private String session="";
    SpeechDesk(Activity a,Consumer<JSONObject> sink){host=a;event=sink;}
    private void send(String state,String message){
        event.accept(json("state",state,"message",message,"session",session,"part",index+1,"parts",sentences.size()));
    }
    private void record()throws Exception{
        if(host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},89);
            throw new Failure("请允许麦克风权限后再次点开始");
        }
        if(capture)throw new Failure("请等待上一段录音结束");
        int id=++generation;
        audio=null;capture=true;recording=true;
        new Thread(()->{
            AudioRecord mic=null;
            byte[] wave=new byte[MAX+44];int n=0;
            try {
                int min=AudioRecord.getMinBufferSize(RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
                if(min<0)throw new IllegalStateException();
                mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,Math.max(min,8192));
                if(id!=generation||!recording)return;
                mic.startRecording();
                while(n<MAX&&recording&&generation==id){
                    int k=mic.read(wave,n+44,Math.min(3200,MAX-n));
                    if(k<=0)break;
                    n+=k;
                }
                if(n<8000)throw new IllegalStateException();
                ByteBuffer.wrap(wave).order(ByteOrder.LITTLE_ENDIAN).putInt(0x46464952).putInt(36+n).putInt(0x45564157)
                    .putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)1).putInt(RATE).putInt(RATE*2)
                    .putShort((short)2).putShort((short)16).putInt(0x61746164).putInt(n);
                final int len=n;
                main.post(()->{if(id==generation){recording=false;audio=Arrays.copyOf(wave,len+44);send("recorded","已录 "+Math.max(1,len/32000)+" 秒，点识别后才传给电脑");}});
            }catch(Exception ex){main.post(()->{if(id==generation){recording=false;send("error","未收到声音，请检查麦克风和权限后重试");}});}
            finally{if(mic!=null)mic.release();capture=false;}
        },"suixing-voice").start();
    }
    JSONObject take(String language)throws Failure{
        if(audio==null||recording)throw new Failure("请先录好一段话");
        String text=Base64.encodeToString(audio,Base64.NO_WRAP);
        Arrays.fill(audio,(byte)0);audio=null;
        return json("path","/v1/recognize","method","POST","body",json("base64",text,"language","en-US".equals(language)?"en-US":"zh-CN"));
    }
    private void speak() {
        if(paused||sentences.isEmpty())return;
        if(index>=sentences.size()){sentences.clear();index=0;send("done","已朗读完毕");return;}
        if(!initialized||player==null)return;
        String line=sentences.get(index);
        try{
            String target=line.matches("(?s).*\\p{IsHan}.*")?"zh":"en";
            Voice chosen=null;
            for(Voice v:player.getVoices()){
                if(!v.isNetworkConnectionRequired()&&v.getLocale().getLanguage().equals(target)&&
                  !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)){chosen=v;break;}
            }
            if(chosen==null||player.setVoice(chosen)!=TextToSpeech.SUCCESS||
                player.speak(line,TextToSpeech.QUEUE_FLUSH,null,String.valueOf(++sequence))!=TextToSpeech.SUCCESS)throw new IllegalStateException();
            send("speaking","正在朗读");
        }catch(Exception e){send("error","请在系统语音设置中安装对应语言的离线朗读声音");}
    }
    private void initPlayer(){
        if(player!=null){speak();return;}
        player=new TextToSpeech(host,status->main.post(()->{
            if(player==null)return;
            initialized=status==TextToSpeech.SUCCESS;
            if(!initialized){player.shutdown();player=null;send("error","系统未提供离线朗读，请在系统设置检查语音引擎");return;}
            player.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                public void onStart(String s){}
                public void onDone(String s){main.post(()->{if(s.equals(String.valueOf(sequence))&&!paused){index++;speak();}});}
                public void onError(String s){main.post(()->{if(s.equals(String.valueOf(sequence)))send("error","此语音包无法朗读");});}
            });speak();
        }));
    }
    void cmd(JSONObject p)throws Exception{
        String op=p.getString("op");
        if(op.equals("cancel")){cancel();return;}
        if(!host.hasWindowFocus())throw new Failure("请先返回随行助手");
        switch(op){
            case "record": cancel();session=p.optString("session");record();return;
            case "finish":recording=false;return;
            case "read":
                cancel();session=p.optString("session");index=0;paused=false;
                String text=p.getString("text");
                if(text.length()>300000||text.trim().isEmpty())throw new Failure("朗读内容为空或过长");
                for(String line:text.split("(?<=[。！？!?\\n])")){
                    if(line.trim().isEmpty())continue;
                    for(int i=0;i<line.length();i+=200)sentences.add(line.substring(i,Math.min(i+200,line.length())));
                }
                if(sentences.isEmpty())throw new Failure("无可朗读的正文");
                initPlayer();return;
            case "pause":paused=true;sequence++;if(player!=null)player.stop();send("paused","已暂停，继续时从本句开始");return;
            case "resume":paused=false;speak();return;
            case "next":sequence++;index++;paused=false;speak();return;
            default:throw new Failure("语音选项无效");
        }
    }
    void cancel(){
        generation++;recording=false;if(audio!=null)Arrays.fill(audio,(byte)0);audio=null;
        paused=true;sequence++;index=0;sentences.clear();if(player!=null)player.stop();
    }
    void close(){cancel();if(player!=null)player.shutdown();player=null;}
}
