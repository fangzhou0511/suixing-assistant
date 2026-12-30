package cn.personal.codexassistant;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.function.Consumer;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.Failure;
import static cn.personal.codexassistant.BridgeClient.json;

/** One user-initiated foreground session of short utterances. Never stores audio. */
final class Dictation {
    private static final int AUDIO=4819;
    private final Activity app;
    private final Consumer<JSONObject> emit;
    private final Handler main=new Handler(Looper.getMainLooper());
    private SpeechRecognizer mic;
    private Intent options;
    private String id="",after="",partial="";
    private boolean asking,listening;
    private long start,levelAt;
    private int count,consecutiveSilence;

    Dictation(Activity app, Consumer<JSONObject> sink){this.app=app;this.emit=sink;}
    private void send(String state,String text){
        emit.accept(json("token",id,"state",state,"text",text));
    }
    private void resetMic(){
        SpeechRecognizer prev=mic;mic=null;
        main.removeCallbacksAndMessages(null);
        if(prev!=null){
            try{prev.cancel();}catch(RuntimeException ignored){}
            try{prev.destroy();}catch(RuntimeException ignored){}
        }
    }
    void close(){listening=false;resetMic();id="";after="";partial="";options=null;}
    void pause(){
        if(!listening)return;
        // Lifecycle interruptions must not leave a remote recognizer recording.
        if(!partial.isEmpty())send("partialEnd",partial);
        stop("paused","离开应用，已停止收音。请核对最后一句。");
    }
    private void stop(String state,String message){
        resetMic();listening=false;partial="";after="";
        send(state,message);
    }
    boolean permission(int request,int[] grants){
        if(request!=AUDIO)return false;
        if(!asking)return true;
        asking=false;
        if(id.isEmpty())return true;
        if(grants.length==0 || grants[0]!=PackageManager.PERMISSION_GRANTED)
            send("unavailable","未授予麦克风权限，可改用单句或键盘输入。");
        else {
            // The permission sheet may still own focus. Recheck before opening the mic.
            main.postDelayed(()->{
                if(!id.isEmpty() && !listening){
                    if(focused())begin();
                    else send("paused","麦克风已授权，点继续开始听写。");
                }
            },350);
        }
        return true;
    }
    private boolean focused(){return !app.isFinishing() && !app.isDestroyed() && app.hasWindowFocus();}
    JSONObject command(JSONObject data,boolean active) throws Failure {
        String token=data.optString("token"),op=data.optString("op");
        if(!token.matches("[a-z0-9-]{8,64}"))throw new Failure("听写已结束");
        if("start".equals(op)){
            if(!active||!focused())throw new Failure("请回到随行助手后再开始听写");
            if(asking||listening)throw new Failure("请先结束上一段听写");
            close();id=token;
            if(!SpeechRecognizer.isRecognitionAvailable(app)){
                send("unavailable","这台设备缺少分段识别服务，可改用单句或键盘输入。");
                return json("ok",true);
            }
            String language=data.optString("language");
            options=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,data.optBoolean("offline"));
            if("zh-CN".equals(language)||"en-US".equals(language))
                options.putExtra(RecognizerIntent.EXTRA_LANGUAGE,language);
            if(app.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                asking=true;
                try {app.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},AUDIO);}
                catch(RuntimeException e){asking=false;stop("unavailable","无法请求麦克风权限，请检查系统权限。");}
            } else begin();
        }else if(token.equals(id)){
            if("cancel".equals(op))close();
            else if("pause".equals(op)||"finish".equals(op))finish("pause".equals(op)?"paused":"finished");
            else throw new Failure("无效听写操作");
        }
        return json("ok",true);
    }
    private void begin(){
        listening=true;start=SystemClock.elapsedRealtime();count=consecutiveSilence=0;
        main.postDelayed(()->finish("paused"),180000);
        segment();
    }
    private void finish(String state){
        if(!listening||mic==null){stop(state,"");return;}
        if(!after.isEmpty())return;
        after=state;
        send("finalizing","");
        // A service may never return results after a network failure.
        main.postDelayed(()->{
            if(!partial.isEmpty())send("partialEnd",partial);
            stop(state,"未收到最终听写，请核对最后一句。");
        },4000);
        try {mic.stopListening();}catch(RuntimeException e){stop(state,"请核对最后一句。");}
    }
    private String first(Bundle results){
        if(results==null)return "";
        ArrayList<String> words=results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if(words==null || words.isEmpty()||words.get(0)==null)return "";
        String value=words.get(0).trim();
        return value.length()>12000?value.substring(0,12000):value;
    }
    private void segment(){
        if(!listening||!after.isEmpty())return;
        if(!focused()){pause();return;}
        if(count>=32||SystemClock.elapsedRealtime()-start>=180000){
            stop("paused","已到本次分段上限。核对文字后可以继续。");return;
        }
        partial="";count++;
        try{
            if(mic==null)mic=SpeechRecognizer.createSpeechRecognizer(app);
            final SpeechRecognizer current=mic;
            final int round=count;
            mic.setRecognitionListener(new RecognitionListener(){
                private boolean done;
                private boolean valid(){return !done && current==mic && round==count && listening;}
                @Override public void onReadyForSpeech(Bundle p){if(valid()&&after.isEmpty())send("listening","");}
                @Override public void onBeginningOfSpeech(){}
                @Override public void onBufferReceived(byte[] b){}
                @Override public void onEndOfSpeech(){}
                @Override public void onEvent(int n,Bundle data){}
                @Override public void onRmsChanged(float level){
                    long now=SystemClock.elapsedRealtime();
                    if(valid() && now-levelAt>=130 && after.isEmpty()){
                        levelAt=now;
                        emit.accept(json("token",id,"state","volume","level",Math.max(0,Math.min(5,Math.round(level/2)))));
                    }
                }
                @Override public void onPartialResults(Bundle results){
                    if(!valid())return;
                    String value=first(results);
                    if(!value.isEmpty()&&!value.equals(partial)){partial=value;send("partial",partial);}
                }
                @Override public void onResults(Bundle results){
                    if(!valid())return;
                    String value=first(results);
                    if(value.isEmpty()){onError(SpeechRecognizer.ERROR_NO_MATCH);return;}
                    done=true;consecutiveSilence=0;partial="";
                    send("segment",value);next();
                }
                @Override public void onError(int error){
                    if(!valid())return;
                    done=true;
                    boolean silence=error==SpeechRecognizer.ERROR_SPEECH_TIMEOUT || error==SpeechRecognizer.ERROR_NO_MATCH;
                    if(!partial.isEmpty()){
                        send("partialEnd",partial);
                        stop(after.isEmpty()?"paused":after,"未收到最终听写，请核对最后一句。");return;
                    }
                    if(silence && ++consecutiveSilence<=1){next();return;}
                    String reason=silence?"暂时没有听清，已自动暂停。":
                        error==SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS?"请检查麦克风权限。":
                        error==SpeechRecognizer.ERROR_RECOGNIZER_BUSY?"识别服务忙，请稍后继续。":
                        error==SpeechRecognizer.ERROR_NETWORK || error==SpeechRecognizer.ERROR_NETWORK_TIMEOUT?
                            "听写服务网络不通，可稍后再试。":"系统语音服务暂不可用。";
                    stop(after.isEmpty()?"paused":after,reason);
                }
                private void next(){
                    if(!after.isEmpty()){stop(after,"");return;}
                    // Start only after the previous listener delivered its terminal callback.
                    main.postDelayed(Dictation.this::segment,350);
                }
            });
            mic.startListening(options);
        }catch(RuntimeException e){stop("unavailable","分段听写不可用，请改用单句或键盘输入。");}
    }
}
