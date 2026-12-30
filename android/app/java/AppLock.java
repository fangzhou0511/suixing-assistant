package cn.personal.codexassistant;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.function.Consumer;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.Failure;
import static cn.personal.codexassistant.BridgeClient.json;

/**
 * UI access gate, separate from the Keystore used for saved data.
 * Never handles biometric samples or the device credential directly.
 */
final class AppLock {
    private static final int CREDENTIAL=6173;
    private final Activity activity;
    private final SharedPreferences store;
    private final WebView web;
    private final Runnable onUnlock;
    private final LinearLayout cover;
    private final TextView caption;
    private final Button retry;
    private boolean enabled,blocked,foreground,finished,prompting,credential,manualRetry;
    private long verifiedAt;
    private CancellationSignal cancellation;
    private Boolean update;
    private Consumer<JSONObject> succeeded;
    private Consumer<Exception> failed;

    AppLock(Activity a,FrameLayout base,WebView web,Runnable onUnlock){
        this.activity=a;this.web=web;this.onUnlock=onUnlock;
        store=a.getSharedPreferences("display",Context.MODE_PRIVATE);
        enabled=store.getBoolean("appLocked",false);
        cover=new LinearLayout(a);
        cover.setGravity(Gravity.CENTER);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setBackgroundColor(Color.rgb(18,32,54));
        cover.setPadding(dp(22),dp(12),dp(22),dp(12));
        cover.setClickable(true);cover.setFocusableInTouchMode(true);
        TextView title=new TextView(a);title.setGravity(Gravity.CENTER);
        title.setText("随行助手已锁定");title.setTextColor(Color.WHITE);
        title.setTextSize(23);title.setTypeface(Typeface.DEFAULT_BOLD);
        cover.addView(title);
        caption=new TextView(a);caption.setTextColor(Color.rgb(196,214,238));
        caption.setTextSize(15);caption.setGravity(Gravity.CENTER);
        caption.setPadding(0,dp(12),0,dp(19));cover.addView(caption);
        retry=new Button(a);
        GradientDrawable shape=new GradientDrawable();
        shape.setColor(Color.rgb(0,107,225));shape.setCornerRadius(dp(26));
        retry.setBackground(shape);retry.setText("验证身份");retry.setTextColor(Color.WHITE);
        retry.setTextSize(16);retry.setFilterTouchesWhenObscured(true);
        retry.setOnClickListener(v->{if(foreground&&!prompting&&blocked)verify();});
        cover.addView(retry,new LinearLayout.LayoutParams(dp(196),dp(50)));
        cover.setVisibility(View.GONE);base.addView(cover,new FrameLayout.LayoutParams(-1,-1));
        if(enabled)hide();
    }
    private int dp(int value){return Math.round(value*activity.getResources().getDisplayMetrics().density);}
    boolean enabled(){return enabled;}
    boolean locked(){return blocked;}
    private boolean secure(){
        KeyguardManager k=activity.getSystemService(KeyguardManager.class);
        return k!=null&&k.isDeviceSecure();
    }
    JSONObject info(){
        return json("enabled",enabled,"available",secure(),"systemBiometric",Build.VERSION.SDK_INT>=29);
    }
    private void privacy(){
        boolean protect=enabled||store.getBoolean("privacy",false);
        if(protect)activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if(Build.VERSION.SDK_INT>=33)activity.setRecentsScreenshotEnabled(!protect);
    }
    private void hide(){
        if(finished)return;
        blocked=true;privacy();
        web.clearFocus();web.setEnabled(false);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setVisibility(View.INVISIBLE);
        cover.setVisibility(View.VISIBLE);cover.bringToFront();cover.requestFocus();
        caption.setText("用手机的系统验证方式查看内容");
        InputMethodManager input=activity.getSystemService(InputMethodManager.class);
        if(input!=null)input.hideSoftInputFromWindow(web.getWindowToken(),0);
    }
    private void show(){
        if(finished||!foreground)return;
        blocked=false;cover.setVisibility(View.GONE);web.setEnabled(true);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        web.setVisibility(View.VISIBLE);privacy();
        onUnlock.run();
    }
    void resume(){
        if(finished)return;
        foreground=true;
        if(verifiedAt!=0){
            boolean current=SystemClock.elapsedRealtime()-verifiedAt<=3000;
            verifiedAt=0;
            if(current)verified();
            else rejected("系统验证已超时，请重试");
            return;
        }
        if(!enabled&&!prompting){if(blocked)show();else onUnlock.run();return;}
        if(!blocked)hide();
        // The old credential activity delivers CANCELLED before onResume. Reopening
        // it here would trap the user in a loop with no chance to exit or retry.
        if(manualRetry){manualRetry=false;return;}
        if(!prompting)cover.post(()->{if(!finished&&foreground&&blocked&&!prompting)verify();});
    }
    void pause(){
        foreground=false;
        if(enabled||prompting)hide();
    }
    void destroy(){
        finished=true;
        if(cancellation!=null)cancellation.cancel();
        cancellation=null;succeeded=null;failed=null;
    }
    void configure(boolean value,Consumer<JSONObject> success,Consumer<Exception> failure)throws Failure{
        if(!foreground||finished||blocked||prompting||!web.hasWindowFocus())throw new Failure("请先回到随行助手完成验证");
        if(enabled==value){success.accept(info());return;}
        if(!secure())throw new Failure("请先在系统设置中启用手机锁屏密码");
        update=value;succeeded=success;failed=failure;
        verify();
    }
    private void verify(){
        if(prompting||finished||!foreground)return;
        if(!secure()){rejected("请先在手机系统中恢复安全锁屏，然后重试");return;}
        prompting=true;retry.setEnabled(false);caption.setText("正在等待系统验证");
        String text=update==null?"解锁随行助手":update?"开启随行助手应用锁":"关闭随行助手应用锁";
        try{
            if(Build.VERSION.SDK_INT>=29){
                // Keep framework biometric classes out of the API 26–28 fallback path.
                cancellation=new CancellationSignal();
                Biometrics.verify(activity,cancellation,text,this::approved,this::rejected);
            }else{
                Intent confirm=activity.getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent(text,"请验证手机锁屏凭据");
                if(confirm==null)throw new IllegalStateException();
                credential=true;activity.startActivityForResult(confirm,CREDENTIAL);
            }
        }catch(RuntimeException unavailable){rejected("系统认证不可用，请检查安全锁屏与生物识别设置");}
    }
    private static final class Biometrics {
        static void verify(Activity activity,CancellationSignal signal,String title,Runnable ok,Consumer<String> no){
            BiometricPrompt.Builder b=new BiometricPrompt.Builder(activity).setTitle(title)
                .setSubtitle("使用系统已登记的验证方式");
            if(Build.VERSION.SDK_INT>=30)b.setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG|BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            else b.setDeviceCredentialAllowed(true);
            b.build().authenticate(signal,activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){ok.run();}
                @Override public void onAuthenticationError(int id,CharSequence message){no.accept("身份验证未完成，请重试");}
            });
        }
    }
    boolean result(int request,int result){
        if(request!=CREDENTIAL)return false;
        if(credential&&prompting){
            credential=false;
            if(result==Activity.RESULT_OK)approved();else rejected("身份验证已取消");
        }
        return true;
    }
    private void approved(){
        if(finished||!prompting)return;
        // Credential activities usually finish immediately before this activity resumes.
        if(!foreground){verifiedAt=SystemClock.elapsedRealtime();return;}
        verified();
    }
    private void verified(){
        if(finished||!prompting||!foreground)return;
        if(!secure()){rejected("安全锁屏不可用");return;}
        boolean changed=update!=null;
        if(changed){
            boolean prior=enabled;
            if(!store.edit().putBoolean("appLocked",update).commit()){
                store.edit().putBoolean("appLocked",prior).apply();
                rejected("应用锁设置未保存");return;
            }
            enabled=update;
        }
        Consumer<JSONObject> notify=succeeded;
        reset();privacy();
        if(blocked)show();
        if(notify!=null)notify.accept(info());
    }
    private void rejected(String message){
        if(finished)return;
        manualRetry=enabled&&!foreground;
        Consumer<Exception> notify=failed;
        reset();caption.setText(message);
        if(notify!=null)notify.accept(new Failure(message));
        if(blocked&&!enabled){
            // Enabling was cancelled on a credential-only device. The prior state was unlocked.
            if(foreground)show();
        }
    }
    private void reset(){
        credential=false;prompting=false;verifiedAt=0;cancellation=null;update=null;succeeded=null;failed=null;
        retry.setEnabled(true);
    }
}
