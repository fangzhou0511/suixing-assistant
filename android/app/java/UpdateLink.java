package cn.personal.codexassistant;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import static cn.personal.codexassistant.BridgeClient.Failure;

/** The user opens the APK in their system browser. No token or arbitrary server URL is shared. */
final class UpdateLink {
    private UpdateLink(){}
    static void open(Activity a,String pairedUrl)throws Failure{
        if(!a.hasWindowFocus())throw new Failure("请先回到随行助手");
        String origin;
        try { origin=RemoteOrigin.normalize(pairedUrl,true); }
        catch(IllegalArgumentException e){throw new Failure("请从电脑控制台核对私网安装地址");}
        Intent open=new Intent(Intent.ACTION_VIEW,Uri.parse(origin+"/install")).addCategory(Intent.CATEGORY_BROWSABLE);
        try{a.startActivity(open);}
        catch(RuntimeException e){throw new Failure("请用手机浏览器扫描电脑控制台的安装码");}
    }
}
