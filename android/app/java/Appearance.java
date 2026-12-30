package cn.personal.codexassistant;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.WebView;

/** Match Android edge-to-edge insets and status icons to the WebView palette. */
final class Appearance {
    private Appearance(){}
    static boolean dark(Context context){
        return (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
    }
    @SuppressWarnings("deprecation")
    static void apply(Activity activity,WebView web,boolean dark){
        Window window=activity.getWindow();
        int top=dark?0xff111723:0xffedf4ff,bottom=dark?0xff0e1016:0xfff4f6fa;
        web.setBackgroundColor(top);
        if(web.getParent() instanceof View){
            android.graphics.drawable.GradientDrawable tint=new android.graphics.drawable.GradientDrawable(
                    android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{top,bottom});
            ((View)web.getParent()).setBackground(tint);
        }
        if(Build.VERSION.SDK_INT<35){window.setStatusBarColor(top);window.setNavigationBarColor(bottom);}
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controller=window.getInsetsController();
            int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(controller!=null)controller.setSystemBarsAppearance(dark?0:mask,mask);
        } else {
            int icons=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor=window.getDecorView();
            decor.setSystemUiVisibility(dark?decor.getSystemUiVisibility()&~icons:decor.getSystemUiVisibility()|icons);
        }
    }
}
