package cn.personal.codexassistant;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

/** A narrowly-scoped, authenticated client. The UI never receives the long-lived credential. */
final class BridgeClient {
    static final int MAX_FILE = 8 * 1024 * 1024;
    static final class Failure extends Exception {
        final int status; final JSONObject body;
        Failure(String text) { this(text,0,null); }
        Failure(String text,int status,JSONObject body) { super(text); this.status=status; this.body=body; }
    }
    static JSONObject json(Object... values) {
        JSONObject obj=new JSONObject();
        try { for(int i=0;i<values.length;i+=2)obj.put((String)values[i],values[i+1]); }
        catch(Exception ex){throw new IllegalArgumentException("无效的数据类型");}
        return obj;
    }
    static String root(String raw) throws Failure {
        try{return RemoteOrigin.normalize(raw,false);}
        catch(IllegalArgumentException ex){throw new Failure("请填写电脑的完整 HTTPS 私网地址，包括端口号");}
    }
    private final Vault vault;
    private final ContentResolver content;
    private final Set<HttpURLConnection> calls=Collections.newSetFromMap(new ConcurrentHashMap<>());
    private volatile JSONObject account;
    private volatile boolean closed;

    private final Viewer viewer;
    BridgeClient(Context c,Vault vault){viewer=new Viewer(c);this.vault=vault;content=c.getApplicationContext().getContentResolver();}
    synchronized JSONObject saved() throws Exception {
        if(account==null) {
            String data=vault.get("device");
            account=data.isEmpty()?new JSONObject():new JSONObject(data);
        }
        return account;
    }
    synchronized JSONObject info() throws Exception {
        JSONObject s=saved();
        return json("paired",s.has("token"),"url",s.optString("url"),"name",s.optString("name"));
    }
    void pair(JSONObject p) throws Exception {
        String url=root(p.getString("url")), code=p.getString("code").trim(), name=p.optString("name","安卓手机").trim();
        if(!code.matches("[0-9]{8}"))throw new Failure("请输入电脑显示的 8 位配对码");
        if(name.isEmpty())name="安卓手机";
        if(name.length()>48)name=name.substring(0,48);
        final JSONObject prior=saved();
        if(prior.has("token"))throw new Failure("请先解除已绑定的电脑");
        JSONObject reply=exchange(null,url,"/v1/pair/claim","POST",json("code",code,"deviceName",name),null);
        String token=reply.optString("token");
        if(!token.matches("[a-zA-Z0-9_-]{43}"))throw new Failure("电脑未返回有效的设备凭据");
        synchronized(this) {
            if(closed || account!=prior)throw new Failure("本次配对已取消");
            JSONObject next=json("url",url,"token",token,"name",name);
            vault.put("device",next.toString());
            account=next;
        }
    }
    synchronized void forget() throws Exception {
        viewer.clear();
        account=new JSONObject();
        for(HttpURLConnection http:calls)http.disconnect();
        vault.clear();
    }
    JSONObject previewPage(JSONObject p)throws Exception{return viewer.page(p);}
    void closePreview(){viewer.clear();}
    void close() {
        viewer.clear();
        closed=true;
        for(HttpURLConnection http:calls)http.disconnect();
    }
    JSONObject request(JSONObject p) throws Exception {
        String path=p.getString("path"), method=p.optString("method","GET").toUpperCase(Locale.ROOT);
        if(!"GET".equals(method) && !"POST".equals(method))throw new Failure("请求方式不支持");
        boolean delta="GET".equals(method) && (path.equals("/v1/watch") || path.equals("/v1/tasks?summary=1") ||
            path.matches("/v1/tasks/[A-Za-z0-9_-]{8,80}\\?after=[0-9]{1,12}"));
        if(!delta && !LibraryRoutes.allowed(path,method) && !path.matches("/v1/(status|unpair|projects|office/(google|microsoft)/(mail|calendar)|reminders(/[A-Za-z0-9_-]+/done)?|tasks(/[A-Za-z0-9_-]+(/(events(\\?after=[0-9]+)?|messages|cancel|move|(decisions|answers)/[A-Za-z0-9_-]+|files/[A-Za-z0-9_-]+/preview))?)?)"))
            throw new Failure("不支持的任务请求");
        return call(path,method,"POST".equals(method)?p.optJSONObject("body"):null,null);
    }
    JSONObject upload(Attachment item,String project,java.util.function.Consumer<JSONObject> progress) throws Exception {
        if(item==null) throw new Failure("附件已失效，请重新选择");
        final JSONObject session=saved();
        if(!session.has("token"))throw new Failure("手机尚未配对",401,null);
        final String origin=root(session.getString("url"));
        byte[] bytes;
        try(InputStream in=content.openInputStream(item.uri)){bytes=read(in,MAX_FILE);}
        return ChunkUploader.send(item,project,bytes,body->exchange(session,origin,"/v1/chunks","POST",body,null),progress);
    }
    JSONObject download(String path,Uri target) throws Exception {
        if(!LibraryRoutes.binary(path)||!"content".equals(target.getScheme()))
            throw new Failure("下载位置无效");
        return call(path,"GET",null,target);
    }
    private JSONObject call(String path,String method,JSONObject body,Uri target) throws Exception {
        JSONObject session=saved();
        if(!session.has("token"))throw new Failure("手机尚未配对",401,null);
        return exchange(session,root(session.getString("url")),path,method,body,target);
    }
    private JSONObject exchange(JSONObject session,String origin,String path,String method,JSONObject body,Uri target) throws Exception {
        HttpURLConnection h=(HttpURLConnection)new URL(origin+path).openConnection();
        calls.add(h);
        try {
            if(closed || (session!=null && session!=account)) throw new Failure("连接已失效");
            h.setInstanceFollowRedirects(false);
            h.setUseCaches(false);
            h.setConnectTimeout(9500);
            h.setReadTimeout(path.equals("/v1/recognize")||target!=null || path.equals("/v1/uploads") ? 60000 : 25000);
            h.setRequestMethod(method);
            h.setRequestProperty("Accept",target!=null?"*/*":"application/json");
            if(session!=null)h.setRequestProperty("Authorization","Bearer "+session.getString("token"));
            if("POST".equals(method)){
                byte[] bytes=(body==null?"{}":body.toString()).getBytes(StandardCharsets.UTF_8);
                h.setDoOutput(true);
                h.setFixedLengthStreamingMode(bytes.length);
                h.setRequestProperty("Content-Type","application/json; charset=utf-8");
                try(OutputStream out=h.getOutputStream()){out.write(bytes);}
            }
            int status=h.getResponseCode();
            if(status<200 || status>=300){
                JSONObject data=new JSONObject();
                if(status/100==3)throw new Failure("电脑地址发生重定向，已停止请求",status,null);
                try(InputStream in=h.getErrorStream()){
                    if(in!=null)data=new JSONObject(new String(read(in,65536),StandardCharsets.UTF_8));
                }catch(Exception ignored){}
                String message=data.optString("error","电脑返回错误 "+status);
                // Do not relay untrusted account fields, even in error responses.
                throw new Failure(message.substring(0,Math.min(message.length(),480)),status,json("code",data.optString("code"),"error",message));
            }
            if(status==204)return json("ok",true);
            if(closed || (session!=null && session!=account))throw new Failure("连接已解除");
            try(InputStream input=h.getInputStream()){
                if(target==null && LibraryRoutes.binary(path))return viewer.open(input,h.getContentLengthLong(),path);
                if(target!=null){
                    int max=48*1024*1024;
                    long length=h.getContentLengthLong();
                    if(length>max)throw new Failure("成品超过手机下载限制 48 MiB");
                    try(OutputStream out=content.openOutputStream(target,"wt")){
                        if(out==null)throw new Failure("无法写入这个位置");
                        int count=copy(input,out,max);
                        if(count==0 || (length>=0 && count!=length))throw new Failure("下载不完整，请重新保存");
                        return json("ok",true,"size",count);
                    }
                }
                return new JSONObject(new String(read(input,6*1024*1024),StandardCharsets.UTF_8));
            }
        }finally{calls.remove(h);h.disconnect();}
    }
    private static byte[] read(InputStream input,int max)throws Exception{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        copy(input,buf,max);
        return buf.toByteArray();
    }
    private static int copy(InputStream input,OutputStream out,int max)throws Exception{
        if(input==null)throw new Failure("无法读取文件");
        byte[] bytes=new byte[32768];
        int total=0,n;
        while((n=input.read(bytes))!=-1){
            total+=n;
            if(total>max)throw new Failure(max==MAX_FILE?"每个附件最大 8 MiB":"内容超出大小限制");
            out.write(bytes,0,n);
        }
        return total;
    }
}
