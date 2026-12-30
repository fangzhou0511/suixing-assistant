package cn.personal.codexassistant;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.Looper;
import java.util.function.Consumer;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.json;
import static cn.personal.codexassistant.BridgeClient.Failure;

/** Passive OS signals only. No pings, SSIDs, addresses, installed-app list, or background receivers. */
final class NetworkMonitor {
    private static final String TAILSCALE="com.tailscale.ipn";
    private final PackageManager packages;
    private final ConnectivityManager manager;
    private final Consumer<JSONObject> listener;
    private final Handler main=new Handler(Looper.getMainLooper());
    private ConnectivityManager.NetworkCallback observer;
    private String state="";

    NetworkMonitor(Context c,Consumer<JSONObject> changes){
        packages=c.getPackageManager();
        manager=c.getSystemService(ConnectivityManager.class);
        listener=changes;
    }

    Intent tailscale()throws Failure{
        Intent launch=packages.getLaunchIntentForPackage(TAILSCALE);
        if(launch==null||launch.getComponent()==null||!TAILSCALE.equals(launch.getComponent().getPackageName()))
            throw new Failure("请先在手机安装 Tailscale，然后手动打开并连接");
        return launch;
    }

    JSONObject snapshot(){
        NetworkCapabilities caps=null;
        boolean available=false,metered=false,installed=false,launchable=false;
        try{
            Network n=manager.getActiveNetwork();
            caps=n==null?null:manager.getNetworkCapabilities(n);
            available=true;
            metered=manager.isActiveNetworkMetered();
        }catch(RuntimeException ignored){}
        try{packages.getApplicationInfo(TAILSCALE,0);installed=true;}
        catch(PackageManager.NameNotFoundException | SecurityException ignored){}
        if(installed)try{launchable=tailscale()!=null;}catch(Failure | SecurityException ignored){}
        return json("available",available,"connected",caps!=null,
            "validated",caps!=null&&caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
            "wifi",caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI),
            "cellular",caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR),
            "vpn",caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN),
            "metered",metered,"tailscaleInstalled",installed,"tailscaleVisible",launchable);
    }

    private final Runnable changed=()->{
        if(observer==null)return;
        JSONObject current=snapshot();
        String next=current.toString();
        if(!state.equals(next)){
            state=next;
            emit(current);
        }
    };
    private void emit(JSONObject value){listener.accept(value);}
    void start(){
        if(manager==null||observer!=null)return;
        state=snapshot().toString();
        observer=new ConnectivityManager.NetworkCallback(){
            private void schedule(){
                if(observer!=this)return;
                main.removeCallbacks(changed);main.postDelayed(changed,800);
            }
            @Override public void onAvailable(Network n){schedule();}
            @Override public void onLost(Network n){schedule();}
            @Override public void onCapabilitiesChanged(Network n,NetworkCapabilities c){schedule();}
            @Override public void onLinkPropertiesChanged(Network n,LinkProperties props){schedule();}
        };
        try{manager.registerDefaultNetworkCallback(observer,main);}
        catch(RuntimeException ignored){observer=null;}
    }
    void stop(){
        if(observer==null)return;
        ConnectivityManager.NetworkCallback old=observer;
        observer=null;
        main.removeCallbacks(changed);
        try{manager.unregisterNetworkCallback(old);}catch(RuntimeException ignored){}
    }
}
