package cn.personal.codexassistant;

import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import java.io.ByteArrayOutputStream;

/** Non-exported isolated renderer. No URLs, credentials, app files or document names. */
public final class PdfPreviewService extends Service {
    static final int BOUND=380*1024;
    private final HandlerThread worker=new HandlerThread("DocumentFrame");
    private Messenger endpoint;
    @Override public void onCreate(){
        super.onCreate();
        worker.start();
        endpoint=new Messenger(new Handler(worker.getLooper(),this::dispatch));
    }
    @Override public IBinder onBind(Intent intent){return endpoint.getBinder();}
    @Override public void onDestroy(){worker.quitSafely();super.onDestroy();}
    private boolean dispatch(Message request){
        if(request.what!=1||request.replyTo==null)return true;
        Message reply=Message.obtain();
        try(ParcelFileDescriptor fd=request.getData().getParcelable("pdf")){
            if(fd==null||fd.getStatSize()<1||fd.getStatSize()>48*1024*1024)throw new IllegalArgumentException();
            try(PdfRenderer doc=new PdfRenderer(fd)){
                int page=request.arg1,total=doc.getPageCount();
                if(page<0||page>=total)throw new IllegalArgumentException();
                Bundle content=new Bundle();
                try(PdfRenderer.Page p=doc.openPage(page)){content.putByteArray("jpg",frame(p));}
                reply.setData(content);reply.arg1=total;reply.what=1;
            }
        }catch(Exception|OutOfMemoryError ex){reply.what=0;}
        try{request.replyTo.send(reply);}catch(RemoteException ignored){}
        return true;
    }
    private byte[] frame(PdfRenderer.Page p){
        int w=p.getWidth(),h=p.getHeight();
        if(Math.min(w,h)<=0||Math.max(w,h)>100000)throw new IllegalArgumentException();
        // Keep the transaction below the Android Binder limit, including for photographic pages.
        for(int edge:new int[]{1800,1200,820}){
            float scale=Math.min((float)edge/Math.max(w,h),3f);
            Bitmap bitmap=Bitmap.createBitmap(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)),Bitmap.Config.ARGB_8888);
            try{
                bitmap.eraseColor(Color.WHITE);
                Matrix matrix=new Matrix();matrix.setScale(scale,scale);
                p.render(bitmap,null,matrix,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                ByteArrayOutputStream jpeg=new ByteArrayOutputStream();
                if(bitmap.compress(Bitmap.CompressFormat.JPEG,edge==1800?87:72,jpeg)&&jpeg.size()<=BOUND)
                    return jpeg.toByteArray();
            }finally{bitmap.recycle();}
        }
        throw new IllegalArgumentException();
    }
}
