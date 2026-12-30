package cn.personal.codexassistant;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.Failure;
import static cn.personal.codexassistant.BridgeClient.json;

/** Settings only. The passphrase stays in native controls; no password is sent to JS or the PC. */
final class Backup5 {
    private static final int OPEN=6411,SAVE=6412;
    private final Activity activity;
    private final Executor io;
    private final BooleanSupplier unlocked;
    private Consumer<JSONObject> success;
    private Consumer<Exception> failure;
    private JSONObject source;
    private byte[] cipher;
    private Uri selected;
    private AlertDialog prompt;
    private boolean exporting,working,closed;
    Backup5(Activity activity,Executor io,BooleanSupplier unlocked){
        this.activity=activity;this.io=io;this.unlocked=unlocked;
    }
    private static JSONObject fields(JSONObject raw,String... allowed)throws Exception{
        JSONObject pick=new JSONObject();
        for(String name:allowed){
            Object v=raw.get(name);
            if(!(v instanceof String||v instanceof Boolean))throw new Exception();
            pick.put(name,v);
        }
        return pick;
    }
    private static JSONArray pickStrings(JSONArray src,int max)throws Exception{
        if(src.length()>max)throw new Exception();
        JSONArray out=new JSONArray();
        for(int i=0;i<src.length();i++){
            Object v=src.get(i);
            if(!(v instanceof String)||((String)v).length()>64)throw new Exception();
            out.put(v);
        }
        return out;
    }
    private static JSONArray pickRows(JSONArray src,int max,String... keys)throws Exception{
        if(src.length()>max)throw new Exception();
        JSONArray out=new JSONArray();
        for(int i=0;i<src.length();i++)out.put(fields(src.getJSONObject(i),keys));
        return out;
    }
    private static JSONObject preferences(JSONObject x)throws Exception{
        if(x.getInt("version")!=1||!(x.get("personalPrefs") instanceof String))throw new Exception();
        JSONObject a=x.getJSONObject("appearance"),v=x.getJSONObject("voicePro"),d=x.getJSONObject("design5");
        return json("version",1,"personalPrefs",x.getString("personalPrefs"),
            "voicePrefs",fields(x.getJSONObject("voicePrefs"),"language","offline"),
            "appearance",fields(a,"mode").put("shown",pickStrings(a.getJSONArray("shown"),6)).put("order",pickStrings(a.getJSONArray("order"),6)),
            "design5",fields(d,"mode","size").put("order",pickStrings(d.getJSONArray("order"),3)).put("hidden",pickStrings(d.getJSONArray("hidden"),3)),
            "voicePro",json("terms",pickRows(v.getJSONArray("terms"),60,"from","to"),
                "commands",pickRows(v.getJSONArray("commands"),12,"phrase","body","format","action","projectId")));
    }
    void begin(boolean export,JSONObject p,Consumer<JSONObject> ok,Consumer<Exception> fail)throws Failure{
        if(closed||failure!=null||!unlocked.getAsBoolean()||!activity.hasWindowFocus())
            throw new Failure("请先回到随行助手完成上次操作");
        success=ok;failure=fail;exporting=export;
        try{
            if(export){source=preferences(p);requestPassword();}
            else openPicker();
        }catch(Exception e){reject("无法打开设置备份，请检查文件选择器");}
    }
    private void openPicker(){
        try{
            Intent intent=new Intent(exporting?Intent.ACTION_CREATE_DOCUMENT:Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE).setType(exporting?"application/octet-stream":"*/*");
            if(exporting)intent.putExtra(Intent.EXTRA_TITLE,"随行助手设置.sxp");
            activity.startActivityForResult(intent,exporting?SAVE:OPEN);
        }catch(Exception e){reject("无法打开系统文件选择器");}
    }
    boolean result(int code,int result,Intent data){
        if(code!=OPEN&&code!=SAVE)return false;
        if(closed||failure==null||working||exporting!=(code==SAVE))return true;
        if(result!=Activity.RESULT_OK||data==null){reject("已取消备份操作");return true;}
        selected=data.getData();
        if(selected==null||!"content".equals(selected.getScheme())){reject("请从系统文件选择器选择文件");return true;}
        resume();
        return true;
    }
    void resume(){
        if(closed||failure==null||working||selected==null||prompt!=null||!unlocked.getAsBoolean())return;
        if(exporting){
            final Uri dest=selected;final byte[] payload=cipher;
            working=true;
            io.execute(()->{
                try(OutputStream output=activity.getContentResolver().openOutputStream(dest,"wt")){
                    if(output==null)throw new Exception();
                    output.write(payload);
                }catch(Exception ex){problem("无法写入，请核对所选保存位置");return;}
                activity.runOnUiThread(()->finish(json("ok",true)));
            });
        }else requestPassword();
    }
    private EditText password(String hint){
        EditText field=new EditText(activity);
        field.setHint(hint);field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(128)});
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setSaveEnabled(false);
        return field;
    }
    private static char[] chars(EditText field){
        char[] a=new char[field.length()];
        field.getText().getChars(0,a.length,a,0);
        return a;
    }
    private void requestPassword(){
        final EditText one=password(exporting?"设置至少 10 位备份密码":"输入备份密码"),two=exporting?password("再次输入密码"):null;
        LinearLayout box=new LinearLayout(activity);box.setOrientation(LinearLayout.VERTICAL);
        int p=(int)(activity.getResources().getDisplayMetrics().density*20);
        box.setPadding(p,10,p,10);box.addView(one);
        if(two!=null)box.addView(two);
        AlertDialog a=prompt=new AlertDialog.Builder(activity)
            .setTitle(exporting?"加密导出设置":"解密设置备份")
            .setMessage(exporting?"请使用独立长密码，忘记后无法找回。密码只在本机使用。":"解密后先核对设置，再决定是否应用。")
            .setView(box).setPositiveButton(exporting?"选择保存位置":"查看设置",null)
            .setNegativeButton("取消",(d,i)->reject("已取消备份操作"))
            .setOnCancelListener(d->reject("已取消备份操作")).create();
        a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        a.setOnDismissListener(d->{one.setText("");if(two!=null)two.setText("");});
        a.show();
        a.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        a.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(prompt!=a||!unlocked.getAsBoolean())return;
            if(one.length()<10){one.setError("备份密码至少需要 10 位");return;}
            final char[] pw=chars(one);
            if(two!=null){
                char[] verify=chars(two);
                boolean same=Arrays.equals(pw,verify);Arrays.fill(verify,'\0');
                if(!same){Arrays.fill(pw,'\0');two.setError("两次输入的密码不一致");return;}
            }
            a.dismiss();prompt=null;working=true;
            final boolean save=exporting;final Uri src=selected;final JSONObject settings=source;
            io.execute(()->run(save,pw,src,settings));
        });
        one.requestFocus();
    }
    private byte[] read(Uri uri)throws Exception{
        try(InputStream in=activity.getContentResolver().openInputStream(uri)){
            if(in==null)throw new Exception();
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            byte[] buf=new byte[4096];int n;
            while((n=in.read(buf))>0){
                if(out.size()+n>BackupCipher5.LIMIT)throw new Exception();
                out.write(buf,0,n);
            }
            return out.toByteArray();
        }
    }
    private void run(boolean save,char[] pw,Uri src,JSONObject settings){
        byte[] plain=null;
        try{
            if(save){
                plain=settings.toString().getBytes(StandardCharsets.UTF_8);
                byte[] bytes=BackupCipher5.encrypt(plain,pw);
                activity.runOnUiThread(()->{
                    if(closed||failure==null)return;
                    if(!unlocked.getAsBoolean()){reject("界面已离开，请重新导出");return;}
                    working=false;source=null;cipher=bytes;openPicker();
                });
            }else{
                plain=BackupCipher5.decrypt(read(src),pw);
                JSONObject record=preferences(new JSONObject(new String(plain,StandardCharsets.UTF_8)));
                activity.runOnUiThread(()->{
                    if(!unlocked.getAsBoolean()){reject("界面已离开，请重新导入");return;}
                    finish(record);
                });
            }
        }catch(Exception ex){problem(save?"设置无法加密，请检查备份内容":"密码不正确或备份无效，没有更改设置");}
        finally{Arrays.fill(pw,'\0');if(plain!=null)Arrays.fill(plain,(byte)0);}
    }
    private void problem(String message){activity.runOnUiThread(()->reject(message));}
    private void finish(JSONObject data){
        Consumer<JSONObject> ok=success;reset();
        if(!closed&&ok!=null)ok.accept(data);
    }
    private void reject(String message){
        Consumer<Exception> fail=failure;reset();
        if(!closed&&fail!=null)fail.accept(new Failure(message));
    }
    private void reset(){
        if(prompt!=null)prompt.dismiss();
        prompt=null;source=null;selected=null;cipher=null;working=false;
        success=null;failure=null;
    }
    void pause(){if(prompt!=null)reject("已关闭备份密码窗口，请重试");}
    void close(){closed=true;reset();}
}
