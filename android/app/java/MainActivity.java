package cn.personal.codexassistant;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ClipDescription;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.HapticFeedbackConstants;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.json;
import static cn.personal.codexassistant.BridgeClient.Failure;

public final class MainActivity extends Activity {
    private static final String ORIGIN="https://assistant.invalid/";
    private static final int VOICE=11,PICK=12,SAVE=13,SCAN=14;
    private final ExecutorService io=Executors.newFixedThreadPool(3);
    private final ExecutorService prefs=Executors.newSingleThreadExecutor();
    private final Map<String,Attachment> pending=new ConcurrentHashMap<>();
    private final ArrayDeque<JSONObject> queued=new ArrayDeque<>();
    private WebView web;
    private AppLock appLock;
    private Backup5 backup;
    private boolean loaded;
    private Intent deferredIntent;
    private SpeechDesk speechDesk;
    private Dictation dictation;
    private Vault vault;
    private BridgeClient client;
    private NetworkMonitor network;
    private boolean ready,active;
    private volatile boolean privacy;
    private Boolean notifications;
    private volatile boolean destroyed;
    private String actionId;
    private JSONObject options;
    private String version;

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        applyPrivacy(getSharedPreferences("display",MODE_PRIVATE).getBoolean("privacy",false));
        vault=new Vault(this);client=new BridgeClient(this,vault);
        network=new NetworkMonitor(this,n->{if(active&&ready&&!destroyed)event("networkChanged",n);});
        try {version=getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(Exception ignore){version="";}
        FrameLayout base=new FrameLayout(this);
        android.graphics.drawable.GradientDrawable tint=new android.graphics.drawable.GradientDrawable(
            android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{getColor(R.color.sky),getColor(R.color.ice)});
        base.setBackground(tint);
        web=new WebView(this);
        base.addView(web,new FrameLayout.LayoutParams(-1,-1));
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            base.setOnApplyWindowInsetsListener((v,ins)->{
                android.graphics.Insets edges=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(edges.left,edges.top,edges.right,edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(base);
        if(Build.VERSION.SDK_INT>=29)getWindow().setNavigationBarContrastEnforced(false);
        if(Build.VERSION.SDK_INT>=30){
            android.view.WindowInsetsController bars=getWindow().getInsetsController();
            int light=android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(bars!=null)bars.setSystemBarsAppearance(light,light);
        }else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        setupWeb();
        speechDesk=new SpeechDesk(this,value->event("speechStatus",value));
        dictation=new Dictation(this,value->event("dictation",value));
        deferredIntent=state==null?getIntent():null;
        appLock=new AppLock(this,base,web,this::resumeUnlocked);
        backup=new Backup5(this,io,()->active&&!destroyed&&!appLock.locked());
    }
    private void setupWeb(){
        web.setBackgroundColor(getColor(R.color.sky));
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setDomStorageEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                String uri=req.getUrl().toString();
                // Preview bitmaps are JPEG bytes generated by Viewer, never navigable documents.
                if(!req.isForMainFrame()&&"GET".equals(req.getMethod())&&uri.length()<6000000&&
                        uri.startsWith("data:image/jpeg;base64,"))return null;
                if(uri.startsWith(ORIGIN) && "GET".equals(req.getMethod())){
                    String file=uri.substring(ORIGIN.length());
                    if(file.matches("[a-zA-Z0-9_-]+\\.(js|css|svg|png|woff2)") || "index.html".equals(file)){
                        String type=file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":
                            file.endsWith(".svg")?"image/svg+xml":file.endsWith(".png")?"image/png":
                            file.endsWith(".woff2")?"font/woff2":"text/html";
                        try {
                            InputStream in=getAssets().open("ui/"+file);
                            Map<String,String> headers=new HashMap<>();
                            headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");
                            headers.put("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'none'");
                            return new WebResourceResponse(type,"UTF-8",200,"OK",headers,in);
                        }catch(IOException ignored){}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Object(){
            @JavascriptInterface public void postMessage(String message){
                if(destroyed || message==null || message.length()>1700000)return;
                try{
                    JSONObject req=new JSONObject(message);
                    String id=req.getString("id"),method=req.getString("method");
                    if(!id.matches("[0-9]{1,16}"))return;
                    JSONObject p=req.optJSONObject("params");
                    runOnUiThread(()->dispatch(id,method,p==null?new JSONObject():p));
                }catch(Exception ignored){}
            }
        },"Native");
    }
    private void emit(JSONObject msg){
        if(destroyed)return;
        String param=JSONObject.quote(msg.toString()).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        runOnUiThread(()->{if(!destroyed)web.evaluateJavascript("window.onNativeMessage && window.onNativeMessage("+param+")",null);});
    }
    private void success(String id,JSONObject result){emit(json("id",id,"result",result));}
    private void error(String id,Exception e){
        String label="操作未完成，请重试";
        int status=0;
        JSONObject body=null;
        if(e instanceof Failure){Failure known=(Failure)e;label=known.getMessage();status=known.status;body=known.body;}
        else if(e instanceof javax.net.ssl.SSLException)label="电脑证书验证失败，请检查手机时间和电脑 HTTPS 地址";
        else if(e instanceof java.net.SocketTimeoutException)label="请求超时，请检查任务列表再重试";
        else if(e instanceof java.net.UnknownHostException)label="电脑域名无法解析，请核对 Tailscale 私网连接和电脑地址";
        else if(e instanceof java.net.ConnectException || e instanceof java.net.NoRouteToHostException)label="电脑未响应，请检查电脑是否唤醒、私网是否连接，以及中转是否已启动";
        else if(e instanceof java.security.GeneralSecurityException)label="设备密钥不可用，请检查锁屏设置后重新配对";
        else if(e instanceof SecurityException || e instanceof java.io.FileNotFoundException)label="无法访问该文件，请重新选择";
        else if(e instanceof IOException)label="传输中断，请确认电脑在线";
        else if(e instanceof org.json.JSONException)label="收到的内容不符合助手协议，请核对地址和版本";
        emit(json("id",id,"error",label,"status",status,"data",body));
    }
    private void event(String key,JSONObject value){
        JSONObject msg=json("event",key,"data",value);
        if(ready)emit(msg);
        else if(queued.size()<10)queued.add(msg);
    }
    private interface Action {JSONObject run()throws Exception;}
    private void async(String id,ExecutorService pool,Action task){
        if(!destroyed)pool.execute(()->{try{success(id,task.run());}catch(Exception e){error(id,e);}});
    }
    private Intent recognition(JSONObject prefs){
        String language=prefs.optString("language","zh-CN");
        Intent rec=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,5)
            .putExtra(RecognizerIntent.EXTRA_PROMPT,"说完先核对，确认后再发送");
        if(!"system".equals(language))
            rec.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"en-US".equals(language)?"en-US":"zh-CN");
        if(prefs.optBoolean("offline",false))rec.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);
        return rec;
    }
    private JSONObject info() throws Exception {
        JSONObject result=client.info();
        if(result.optString("name").isEmpty())result.put("name","安卓手机");
        return result.put("voice",recognition(new JSONObject()).resolveActivity(getPackageManager())!=null)
            .put("scan",getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA))
            .put("notifications",Reminders.enabled(this)).put("version",version).put("haptic",true)
            .put("widget5",true).put("darkSystem",Appearance.dark(this)).put("privacy",privacy).put("appLocked",getSharedPreferences("display",MODE_PRIVATE).getBoolean("appLocked",false)).put("watch",TaskWatch.status(this));
    }
    private void applyPrivacy(boolean enabled){
        privacy=enabled;
        boolean secure=enabled||(appLock!=null&&appLock.enabled());
        if(secure)getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if(Build.VERSION.SDK_INT>=33)setRecentsScreenshotEnabled(!secure);
    }
    private void copyText(String text)throws Failure{
        if(!active||!web.hasWindowFocus())throw new Failure("请回到随行助手后再复制内容");
        if(text.length()>300000)throw new Failure("正文过长，请下载成品文件");
        ClipData clip=ClipData.newPlainText("助手内容",text);
        PersistableBundle attributes=new PersistableBundle();
        attributes.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE,true);
        clip.getDescription().setExtras(attributes);
        getSystemService(ClipboardManager.class).setPrimaryClip(clip);
    }
    private long lastHaptic;
    private void feedback(String type){
        long now=android.os.SystemClock.uptimeMillis();
        if(!active||!web.hasWindowFocus()||now-lastHaptic<120)return;
        int action=HapticFeedbackConstants.CLOCK_TICK;
        if(Build.VERSION.SDK_INT>=30){
            if("confirm".equals(type))action=HapticFeedbackConstants.CONFIRM;
            else if("reject".equals(type))action=HapticFeedbackConstants.REJECT;
        }
        lastHaptic=now;
        web.performHapticFeedback(action);
    }
    private void dispatch(String id,String method,JSONObject p){
        if(destroyed)return;
        try{
            if(appLock!=null&&appLock.locked()&&!method.equals("saveDraft")&&!method.equals("closePreview")&&!method.equals("ready"))
                throw new Failure("请先解锁随行助手");
            switch(method) {
                case "openUpdate":UpdateLink.open(this,client.info().optString("url"));break;
                case "exportPrefs":case "importPrefs":
                    if(actionId!=null)throw new Failure("请先完成上一个操作");
                    backup.begin("exportPrefs".equals(method),p,v->success(id,v),ex->error(id,ex));return;
                case "lockInfo":success(id,appLock.info());return;
                case "lockSet":appLock.configure(p.getBoolean("enabled"),v->success(id,v),ex->error(id,ex));return;
                case "ready":
                    ready=true;success(id,json("ok",true));
                    while(!queued.isEmpty())emit(queued.removeFirst());
                    if(!active)event("pause",new JSONObject());
                    return;
                case "info":async(id,prefs,this::info);return;
                case "privacy":
                    if(appLock.enabled())throw new Failure("应用锁已强制开启屏幕保护");
                    if(!active||!web.hasWindowFocus()||!(p.opt("enabled") instanceof Boolean))
                        throw new Failure("请回到随行助手后再设置屏幕保护");
                    applyPrivacy(p.getBoolean("enabled"));
                    getSharedPreferences("display",MODE_PRIVATE).edit().putBoolean("privacy",privacy).apply();
                    success(id,json("enabled",privacy));return;
                case "network":success(id,network.snapshot());return;
                case "openTailscale":
                    if(!active)throw new Failure("返回随行助手后再打开 Tailscale");
                    try{startActivity(network.tailscale());}
                    catch(android.content.ActivityNotFoundException | SecurityException ex){throw new Failure("请从手机桌面手动打开 Tailscale");}
                    break;
                case "haptic":feedback(p.optString("kind"));break;
                case "pair":async(id,prefs,()->{client.pair(p);return info();});return;
                case "previewPage":async(id,io,()->client.previewPage(p));return;
                case "closePreview":client.closePreview();break;
                case "request":async(id,io,()->client.request(p));return;
                case "appearance":Appearance.apply(this,web,p.optBoolean("dark"));break;
                case "watch":
                    if(p.has("mode")&&active){
                        TaskWatch.set(this,p.getString("mode"));
                        if(!p.getString("mode").equals("off")&&Build.VERSION.SDK_INT>=33&&
                           checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},32);
                    }
                    if(p.has("tasks"))TaskWatch.follow(this,p.getJSONArray("tasks"),active);
                    success(id,TaskWatch.status(this));return;
                case "widget":QuickWidget.snapshot(this,p.optJSONArray("states"),p.optBoolean("online"));break;
                case "haltWatch":QuickWidget.snapshot(this,null,false);TaskWatch.stop(this);break;
                case "speechDesk":
                    if(!active&&!"cancel".equals(p.optString("op")))throw new Failure("请回到应用");
                    speechDesk.cmd(p);break;
                case "recognize":{
                    if(!active)throw new Failure("请在前台确认发送");
                    JSONObject request=speechDesk.take(p.optString("language"));
                    async(id,io,()->client.request(request));return;
                }
                case "dictation":success(id,dictation.command(p,active));return;
                case "unpair":
                    speechDesk.cancel();dictation.close();
                    TaskWatch.stop(this);
                    QuickWidget.snapshot(this,null,false);pending.clear();Reminders.clear(this);
                    async(id,prefs,()->{client.forget();return json("ok",true);});return;
                case "readDraft":async(id,prefs,()->json("value",vault.get("draft")));return;
                case "saveDraft":async(id,prefs,()->{
                    String value=p.getString("value");
                    if(value.getBytes(StandardCharsets.UTF_8).length>1048576)throw new Failure("草稿过长");
                    vault.put("draft",value);return json("ok",true);
                });return;
                case "upload":async(id,io,()->client.upload(pending.get(p.getString("id")),p.getString("projectId"),evt->runOnUiThread(()->event("fileProgress",evt))));return;
                case "release":pending.remove(p.getString("id"));break;
                case "voice":case "pick":case "scan":case "download":
                    if(actionId!=null)throw new Failure("请先完成上一个操作");
                    actionId=id; options=p;
                    try {startChoice(method,p);}catch(Exception e){actionId=null;options=null;throw e;}
                    return;
                case "syncReminders":
                    Reminders.sync(this,p.getJSONArray("reminders"),active&&p.optBoolean("requestPermission"));
                    success(id,json("enabled",Reminders.enabled(this)));return;
                case "copy":copyText(p.getString("text"));break;
                case "exit":moveTaskToBack(true);break;
                default:throw new Failure("客户端版本不支持此功能");
            }
            success(id,json("ok",true));
        }catch(Exception ex){error(id,ex);}
    }
    private void startChoice(String method,JSONObject p)throws Exception{
        try{
            switch(method){
                case "voice":startActivityForResult(recognition(p),VOICE);return;
                case "pick":
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),PICK);return;
                case "scan":
                    if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startActivityForResult(new Intent(this,ScanActivity.class),SCAN);
                    else requestPermissions(new String[]{Manifest.permission.CAMERA},SCAN);
                    return;
                case "download":
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,Attachment.clean(p.optString("name","助手文件"))),SAVE);
                    return;
            }
        }catch(android.content.ActivityNotFoundException e){
            throw new Failure("voice".equals(method)?"系统缺少语音服务，请使用输入法听写":"系统缺少可用的文件选择器");
        }
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(request,permissions,grants);
        if(dictation!=null&&dictation.permission(request,grants))return;
        if(request==32){event("watchUpdate",TaskWatch.status(this));return;}
        if(request==SCAN && actionId!=null){
            if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED)startActivityForResult(new Intent(this,ScanActivity.class),SCAN);
            else {error(actionId,new Failure("相机未授权，可改用手动配对"));actionId=null;options=null;}
        }
    }
    @Override protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(appLock.result(req,result))return;
        if(backup.result(req,result,data))return;
        if(actionId==null)return;
        final String id=actionId; final JSONObject p=options;
        actionId=null;options=null;
        if(result!=RESULT_OK || data==null){error(id,new Failure("已取消"));return;}
        try{
            switch(req){
                case VOICE:
                    ArrayList<String> words=data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                    LinkedHashSet<String> options=new LinkedHashSet<>();
                    if(words!=null)for(String word:words){
                        if(word!=null&&word.length()<=12000&&!word.trim().isEmpty())options.add(word.trim());
                        if(options.size()>=5)break;
                    }
                    if(options.isEmpty())throw new Failure("没有听清，请重试");
                    success(id,json("text",options.iterator().next(),"candidates",new JSONArray(options)));break;
                case SCAN:success(id,json("url",data.getStringExtra("url"),"code",data.getStringExtra("code")));break;
                case PICK:async(id,io,()->remember(data.getData()).toJson());break;
                case SAVE:async(id,io,()->client.download(p.getString("path"),data.getData()));break;
            }
        }catch(Exception ex){error(id,ex);}
    }
    private Attachment remember(Uri uri)throws Exception{
        if(pending.size()>=48)throw new Failure("待选文件过多，请先移除不用的附件");
        Attachment attachment=new Attachment(getContentResolver(),uri);
        pending.put(attachment.id,attachment);
        return attachment;
    }
    private void handle(Intent i){
        if(i==null||i.getAction()==null)return;
        String action=i.getAction();
        if(action.startsWith(getPackageName()+".")){
            String shortcut=action.substring(getPackageName().length()+1);
            if(shortcut.matches("result\\.[0-9a-f-]{36}"))event("taskNotice",json("id",shortcut.substring(7)));
            if(shortcut.matches("doc|mail|voice|tasks|reminders"))event("shortcut",json("action",shortcut));
            return;
        }
        if(!Intent.ACTION_SEND.equals(action)&&!Intent.ACTION_SEND_MULTIPLE.equals(action))return;
        try{
            CharSequence raw=i.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String text=raw==null?"":raw.toString();
            LinkedHashSet<Uri> uris=new LinkedHashSet<>();
            if(Intent.ACTION_SEND.equals(action)){
                Uri single=i.getParcelableExtra(Intent.EXTRA_STREAM);if(single!=null)uris.add(single);
            }else{
                ArrayList<Uri> items=i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if(items!=null)uris.addAll(items);
            }
            ClipData clip=i.getClipData();
            StringBuilder extraText=new StringBuilder();
            if(clip!=null)for(int n=0;n<clip.getItemCount();n++){
                ClipData.Item item=clip.getItemAt(n);
                Uri u=item.getUri();
                if(u!=null)uris.add(u);
                else if(text.isEmpty() && item.getText()!=null){
                    if(extraText.length()>0)extraText.append('\n');
                    extraText.append(item.getText());
                }
            }
            String shared=text.isEmpty()?extraText.toString():text;
            if(uris.size()>4 || shared.length()>12000){toast("每次分享最多 4 个文件或 12000 字");return;}
            if(uris.isEmpty()&&shared.trim().isEmpty()){toast("未收到文字或文件，请重新分享");return;}
            io.execute(()->{
                JSONArray result=new JSONArray(),rejected=new JSONArray();
                for(Uri uri:uris)try{result.put(remember(uri).toJson());}catch(Exception ex){rejected.put(ex instanceof Failure?ex.getMessage():"附件无法读取，请重新选择");}
                runOnUiThread(()->event("share",json("files",result,"text",shared,"rejected",rejected)));
            });
        }catch(Exception invalid){toast("分享内容无效，请从文件选择器添加");}
    }
    private void toast(String text){runOnUiThread(()->{if(!destroyed)Toast.makeText(this,text,Toast.LENGTH_LONG).show();});}
    @Override public void onConfigurationChanged(android.content.res.Configuration config){
        super.onConfigurationChanged(config);
        if(ready)event("systemTheme",json("dark",Appearance.dark(this)));
    }
    @Override protected void onNewIntent(Intent next){super.onNewIntent(next);setIntent(next);if(appLock.locked()||!active)deferredIntent=next;else handle(next);}
    @Override protected void onResume(){
        super.onResume();active=true;TaskWatch.visible=true;appLock.resume();
    }
    private void resumeUnlocked(){
        if(!active||destroyed||appLock.locked())return;
        if(!loaded){loaded=true;web.loadUrl(ORIGIN+"index.html");}
        if(deferredIntent!=null){Intent i=deferredIntent;deferredIntent=null;handle(i);}
        web.onResume();network.start();backup.resume();
        boolean allowed=Reminders.enabled(this);
        if(notifications==null || notifications!=allowed)Reminders.onPermissionChange(this,allowed);
        notifications=allowed;
        if(ready){event("resume",new JSONObject());event("watchUpdate",TaskWatch.status(this));}
    }
    @Override protected void onPause(){TaskWatch.visible=false;speechDesk.cancel();if(backup!=null)backup.pause();appLock.pause();if(dictation!=null)dictation.pause();active=false;network.stop();if(ready)event("pause",new JSONObject());web.onPause();super.onPause();}
    @Override public void onBackPressed(){if(appLock.locked()){moveTaskToBack(true);return;}if(ready)event("back",new JSONObject());else super.onBackPressed();}
    @Override protected void onDestroy(){
        if(backup!=null)backup.close();
        if(appLock!=null)appLock.destroy();
        if(speechDesk!=null)speechDesk.close();
        if(dictation!=null)dictation.close();
        destroyed=true;network.stop();pending.clear();io.shutdownNow();prefs.shutdown();
        client.close();
        web.removeJavascriptInterface("Native");web.stopLoading();web.destroy();
        super.onDestroy();
    }
}
