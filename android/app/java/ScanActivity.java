package cn.personal.codexassistant;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.FrameLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** Decodes only QR codes. Preview frames never leave the app and never touch disk. */
@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements SurfaceHolder.Callback {
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy=new AtomicBoolean();
    private long last;
    private SurfaceView surface;
    private TextView hint;
    private Button torch;
    private Camera camera;
    private boolean visible,light;
    private int dp(float value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private final class Aim extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        Aim(){super(ScanActivity.this);setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);}
        @Override protected void onDraw(Canvas c){
            int width=getWidth(),height=getHeight();
            float edge=Math.min(width*.73f,Math.min(height*.49f,dp(324)));
            float x=(width-edge)/2,y=(height-edge)/2;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(0x99000000);
            c.drawRect(0,0,width,y,paint);
            c.drawRect(0,y,x,y+edge,paint);
            c.drawRect(x+edge,y,width,y+edge,paint);
            c.drawRect(0,y+edge,width,height,paint);
            paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(dp(3.5f));
            paint.setColor(0xffffffff);paint.setStrokeCap(Paint.Cap.ROUND);
            c.save();c.translate(width/2f,height/2f);
            for(int i=0;i<4;i++){
                float a=-edge/2,b=a+edge*.12f;
                c.drawLine(a,b,a,a,paint);c.drawLine(a,a,b,a,paint);c.rotate(90);
            }
            c.restore();
        }
    }
    private Button control(String label){
        Button btn=new Button(this);
        GradientDrawable bg=new GradientDrawable();
        bg.setColor(0xf2ffffff);bg.setCornerRadius(dp(26));
        btn.setBackground(bg);btn.setTextColor(0xff1c1c1e);btn.setTextSize(15);
        btn.setMinHeight(dp(50));btn.setPadding(dp(18),0,dp(18),0);btn.setText(label);
        return btn;
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        surface=new SurfaceView(this); root.addView(surface);
        root.addView(new Aim());
        hint=new TextView(this); hint.setText("对准电脑端的随行助手配对码\n识别后请核对电脑地址");
        hint.setTextColor(Color.WHITE);hint.setTextSize(16);hint.setGravity(Gravity.CENTER);
        hint.setLineSpacing(dp(5),1);hint.setPadding(dp(16),dp(58),dp(16),dp(8));
        root.addView(hint,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        LinearLayout row=new LinearLayout(this);
        torch=control("补光");torch.setOnClickListener(v->toggleLight());torch.setVisibility(View.GONE);row.addView(torch);
        Button back=control("手动输入");back.setOnClickListener(v->finish());
        LinearLayout.LayoutParams backSize=new LinearLayout.LayoutParams(-2,-2);backSize.setMarginStart(dp(10));
        row.addView(back,backSize);
        FrameLayout.LayoutParams params=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        params.bottomMargin=dp(60);root.addView(row,params);
        surface.getHolder().addCallback(this);
        setContentView(root);
    }
    @Override protected void onResume(){super.onResume();visible=true;start();}
    @Override protected void onPause(){visible=false;stop();super.onPause();}
    @Override protected void onDestroy(){decoder.shutdownNow();super.onDestroy();}
    public void surfaceCreated(SurfaceHolder holder){start();}
    public void surfaceChanged(SurfaceHolder holder,int format,int w,int h){}
    public void surfaceDestroyed(SurfaceHolder holder){stop();}
    private void toggleLight(){
        if(camera==null)return;
        try{
            Camera.Parameters p=camera.getParameters();
            p.setFlashMode(light?Camera.Parameters.FLASH_MODE_OFF:Camera.Parameters.FLASH_MODE_TORCH);
            camera.setParameters(p);light=!light;torch.setText(light?"关闭补光":"补光");
        }catch(RuntimeException e){torch.setVisibility(View.GONE);}
    }
    private void start(){
        if(!visible||camera!=null||!surface.getHolder().getSurface().isValid())return;
        try {
            camera=Camera.open();
            Camera.Parameters p=camera.getParameters();
            Camera.Size best=p.getPreviewSize();
            for(Camera.Size s:p.getSupportedPreviewSizes())
                if(Math.abs(s.width-1280)<Math.abs(best.width-1280))best=s;
            p.setPreviewSize(best.width,best.height);
            p.setPreviewFormat(android.graphics.ImageFormat.NV21);
            List<String> modes=p.getSupportedFocusModes();
            if(modes!=null&&modes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            List<String> flash=p.getSupportedFlashModes();
            light=false;torch.setText("补光");torch.setVisibility(flash!=null&&flash.contains(Camera.Parameters.FLASH_MODE_TORCH)?View.VISIBLE:View.GONE);
            camera.setParameters(p);camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(surface.getHolder());
            int width=best.width,height=best.height;
            camera.setPreviewCallback((data,owner)->{
                if(owner!=camera || !visible || data==null || SystemClock.uptimeMillis()-last<280 || !busy.compareAndSet(false,true))return;
                last=SystemClock.uptimeMillis();
                decoder.execute(()->decode(data,width,height,owner));
            });
            camera.startPreview();
        } catch(Exception ex){stop();hint.setText("相机暂时不可用，请返回手动配对");}
    }
    private void decode(byte[] data,int w,int h,Camera owner){
        try{
            PlanarYUVLuminanceSource src=new PlanarYUVLuminanceSource(data,w,h,0,0,w,h,false);
            String text=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src))).getText();
            try {
                if(text.length()>512)throw new IllegalArgumentException();
                JSONObject qr=new JSONObject(text);
                if(qr.length()!=2||!(qr.get("url") instanceof String)||!(qr.get("code") instanceof String))
                    throw new IllegalArgumentException();
                String url=RemoteOrigin.normalize(qr.getString("url"),true),code=qr.getString("code");
                if(!code.matches("[0-9]{8}"))throw new IllegalArgumentException();
                runOnUiThread(()->{
                    if(visible&&camera==owner&&!isFinishing()){
                        surface.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                        setResult(RESULT_OK,new Intent().putExtra("url",url).putExtra("code",code));finish();
                    }
                });
            }catch(Exception invalid){runOnUiThread(()->{
                if(visible&&camera==owner)hint.setText("请扫描随行助手私网配对码\n下载码和普通网址不能用于配对");
            });}
        }catch(Exception ignored){}finally{busy.set(false);}
    }
    private void stop(){
        Camera current=camera;camera=null;
        if(current!=null)try{current.setPreviewCallback(null);current.stopPreview();}finally{current.release();}
    }
}
