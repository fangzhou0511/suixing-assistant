package cn.personal.codexassistant.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** Separate, test-only instrumentation. Observes public control bounds; actions still use ADB events. */
public final class Probe extends Instrumentation {
    private String last="",marker="";
    @Override public void onCreate(Bundle args){
        super.onCreate(args);
        String sample=args.getString("sample","");
        if(sample.matches("[a-f0-9]{10}"))marker=sample;
        start();
    }
    private WebView web(View root){
        if(root instanceof WebView)return (WebView)root;
        if(root instanceof ViewGroup) {
            ViewGroup group=(ViewGroup)root;
            for(int n=0;n<group.getChildCount();n++){
                WebView found=web(group.getChildAt(n));
                if(found!=null)return found;
            }
        }
        return null;
    }
    @Override public void onStart(){
        try {
            String js;
            try(InputStream in=getContext().getAssets().open("probe.js")){
                ByteArrayOutputStream buf=new ByteArrayOutputStream();
                byte[] block=new byte[4096]; int read;
                while((read=in.read(block))!=-1)buf.write(block,0,read);
                js=new String(buf.toByteArray(),StandardCharsets.UTF_8).replace("__SYNTHETIC_MARKER__",marker);
            }
            Intent open=getTargetContext().getPackageManager().getLaunchIntentForPackage("cn.personal.codexassistant");
            Activity main=startActivitySync(open);
            for(int i=0;i<1400&&!main.isDestroyed();i++){
                runOnMainSync(()->{
                    WebView v=web(main.getWindow().getDecorView());
                    if(v==null||!v.isShown()||!main.hasWindowFocus())return;
                    int[] pos=new int[2];v.getLocationOnScreen(pos);
                    v.evaluateJavascript(js,value->{
                        boolean protectedView=(main.getWindow().getAttributes().flags&WindowManager.LayoutParams.FLAG_SECURE)!=0;
                        String result="["+pos[0]+","+pos[1]+","+v.getWidth()+","+value+","+protectedView+"]";
                        if(!result.equals(last)){
                            last=result;
                            Bundle b=new Bundle();b.putString("probe",result);sendStatus(1,b);
                        }
                    });
                });
                SystemClock.sleep(200);
            }
        }catch(Exception ignored){}
        finish(Activity.RESULT_OK,new Bundle());
    }
}
