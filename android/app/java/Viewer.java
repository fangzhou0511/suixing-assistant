package cn.personal.codexassistant;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.IBinder;
import android.os.Bundle;
import android.os.Message;
import android.os.Messenger;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.Failure;
import static cn.personal.codexassistant.BridgeClient.json;

/** Only Android-decoded, bounded bitmap frames cross the WebView boundary. */
final class Viewer {
    private static final int EDGE=1800, IMAGE_MAX=8*1024*1024, PDF_MAX=48*1024*1024;
    private final File cache;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable timeout=this::clear;
    private final Context app;
    private ParcelFileDescriptor pdf;
    private String ticket;
    private volatile int generation;
    Viewer(Context c){app=c.getApplicationContext();cache=app.getCacheDir();}

    void clear(){
        generation++;
        synchronized(this){release();}
    }
    private void release(){
        main.removeCallbacks(timeout);
        if(pdf!=null){try{pdf.close();}catch(Exception ignored){}}
        pdf=null;ticket=null;
    }
    private static int write(InputStream input,OutputStream output,long expected,int max)throws Exception{
        byte[] block=new byte[32768];
        int count=0,n;
        while((n=input.read(block))!=-1){
            count+=n;
            if(count>max)throw new Failure("文件过大，请保存后查看");
            output.write(block,0,n);
        }
        if(count==0||expected>=0&&count!=expected)throw new Failure("内容不完整，请重试");
        return count;
    }
    private ParcelFileDescriptor spool(InputStream input,long length)throws Exception{
        // Unlink before writing. An Android process kill leaves no document on disk.
        File temp=File.createTempFile("sx-preview-", ".tmp",cache);
        ParcelFileDescriptor opened=ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_WRITE_ONLY);
        try(OutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(opened);
            ParcelFileDescriptor source=ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY)){
            if(!temp.delete())throw new Failure("本机暂时不能安全预览");
            write(input,out,length,PDF_MAX);
            out.flush();
            return ParcelFileDescriptor.dup(source.getFileDescriptor());
        }
    }
    JSONObject open(InputStream input,long length,String path)throws Exception {
        if(!LibraryRoutes.binary(path))throw new Failure("预览地址无效");
        if(length>PDF_MAX)throw new Failure("文件超过预览限制");
        final int gen=generation;
        BufferedInputStream source=new BufferedInputStream(input);
        source.mark(8);
        int a=source.read(),b=source.read(),c=source.read(),d=source.read(),e=source.read();
        source.reset();
        if(a=='%'&&b=='P'&&c=='D'&&d=='F'&&e=='-'){
            ParcelFileDescriptor descriptor=spool(source,length);
            String key=UUID.randomUUID().toString();
            synchronized(this){
                if(gen!=generation){descriptor.close();throw new Failure("预览已关闭");}
                release();
                pdf=descriptor;ticket=key;
            }
            try{return render(0,key);}
            catch(Exception err){
                synchronized(this){if(key.equals(ticket))release();}
                throw new Failure("无法预览此 PDF，请检查密码保护或文件格式");
            }
        }
        if(!(a==137&&b=='P'&&c=='N'&&d=='G'||a==255&&b==216&&c==255))
            throw new Failure("仅支持 PDF、JPG 和 PNG 的图像预览");
        if(length>IMAGE_MAX)throw new Failure("图片较大，请保存后查看");
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        int count=write(source,buf,length,IMAGE_MAX);
        byte[] data=buf.toByteArray();
        BitmapFactory.Options opt=new BitmapFactory.Options();
        opt.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(data,0,count,opt);
        if(opt.outWidth<1||opt.outHeight<1||Math.max(opt.outWidth,opt.outHeight)>32000
            ||((long)opt.outWidth)*opt.outHeight>100000000L)throw new Failure("图片尺寸超出限制");
        opt.inSampleSize=1;
        while(Math.max(opt.outWidth,opt.outHeight)>EDGE*opt.inSampleSize)opt.inSampleSize*=2;
        opt.inJustDecodeBounds=false;
        Bitmap frame=BitmapFactory.decodeByteArray(data,0,count,opt);
        if(frame==null)throw new Failure("图片预览失败，请核对文件");
        try{
            if(gen!=generation)throw new Failure("预览已关闭");
            return encode(frame,"image",0,1,"");
        }finally{frame.recycle();}
    }

    JSONObject page(JSONObject req)throws Exception{
        int n=req.getInt("index");
        if(n<0)throw new Failure("页码无效");
        try{return render(n,req.optString("ticket"));}
        catch(Failure e){throw e;}
        catch(Exception err){throw new Failure("无法显示此页，请保存后查看");}
    }
    private JSONObject render(int index,String key)throws Exception{
        final ParcelFileDescriptor input;
        synchronized(this){
            if(pdf==null||!key.equals(ticket))throw new Failure("预览已过期，请重新打开文件");
            main.removeCallbacks(timeout);main.postDelayed(timeout,180000);
            input=ParcelFileDescriptor.dup(pdf.getFileDescriptor());
        }
        CompletableFuture<Bundle> answer=new CompletableFuture<>();
        ServiceConnection connection=new ServiceConnection(){
            @Override public void onServiceConnected(ComponentName name,IBinder binder){
                if(answer.isDone())return;
                try{
                    Message request=Message.obtain(null,1,index,0);
                    Bundle files=new Bundle();files.putParcelable("pdf",input);request.setData(files);
                    request.replyTo=new Messenger(new Handler(Looper.getMainLooper(),reply->{
                        if(reply.what!=1||reply.arg1<=index){answer.complete(null);return true;}
                        Bundle data=reply.getData();data.putInt("count",reply.arg1);
                        answer.complete(data);return true;
                    }));
                    new Messenger(binder).send(request);
                }catch(Exception e){answer.completeExceptionally(e);}
            }
            @Override public void onServiceDisconnected(ComponentName n){answer.complete(null);}
            @Override public void onBindingDied(ComponentName n){answer.complete(null);}
            @Override public void onNullBinding(ComponentName n){answer.complete(null);}
        };
        try(ParcelFileDescriptor ignored=input){
            boolean bound=app.bindService(new Intent(app,PdfPreviewService.class),connection,Context.BIND_AUTO_CREATE);
            if(!bound)throw new Failure("无法启动预览服务");
            try{
                Bundle result=answer.get(15,TimeUnit.SECONDS);
                synchronized(this){if(!key.equals(ticket))throw new Failure("预览已关闭");}
                byte[] jpg=result==null?null:result.getByteArray("jpg");
                if(jpg==null||jpg.length>PdfPreviewService.BOUND)throw new Failure("无法显示此页");
                return json("kind","pdf","index",index,"count",result.getInt("count"),"ticket",key,
                    "jpeg",Base64.encodeToString(jpg,Base64.NO_WRAP));
            }finally{answer.cancel(false);app.unbindService(connection);}
        }
    }
    private static JSONObject encode(Bitmap bitmap,String kind,int index,int count,String key)throws Exception{
        ByteArrayOutputStream jpeg=new ByteArrayOutputStream();
        if(!bitmap.compress(Bitmap.CompressFormat.JPEG,87,jpeg)||jpeg.size()>4*1024*1024)
            throw new Failure("画面过于复杂，请保存后查看");
        return json("kind",kind,"jpeg",Base64.encodeToString(jpeg.toByteArray(),Base64.NO_WRAP),
            "index",index,"count",count,"ticket",key);
    }
}
