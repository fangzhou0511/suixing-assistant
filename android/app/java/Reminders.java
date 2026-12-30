package cn.personal.codexassistant;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import java.time.OffsetDateTime;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONObject;

/** Only the next inexact local alarm is scheduled. No titles, credentials or content are persisted. */
public final class Reminders extends BroadcastReceiver {
    private static final String CHANNEL="due", TICK="cn.personal.codexassistant.ALARM";
    private static final int NOTIFICATION_ID=217;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("reminderTimes",Context.MODE_PRIVATE);}
    private static PendingIntent tick(Context c){
        return PendingIntent.getBroadcast(c,1,new Intent(c,Reminders.class).setAction(TICK),PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean enabled(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        NotificationChannel channel=nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled() && (channel==null || channel.getImportance()!=NotificationManager.IMPORTANCE_NONE);
    }
    static void clear(Context c){
        c.getSystemService(AlarmManager.class).cancel(tick(c));
        c.getSystemService(NotificationManager.class).cancel(NOTIFICATION_ID);
        prefs(c).edit().clear().apply();
    }
    static void sync(Activity a,JSONArray data,boolean allowPrompt){
        if(allowPrompt && Build.VERSION.SDK_INT>=33 &&
             a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
            a.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},39);
        long now=System.currentTimeMillis();
        TreeSet<Long> times=new TreeSet<>();
        for(int i=0;i<data.length();i++)try{
            JSONObject item=data.getJSONObject(i);
            long ms=OffsetDateTime.parse(item.getString("at")).toInstant().toEpochMilli();
            if(ms>now && !item.optBoolean("done"))times.add(ms);
        }catch(Exception ignored){}
        String encoded=new JSONArray(times).toString();
        if(!encoded.equals(prefs(a).getString("times","[]")))schedule(a,times,false);
    }
    private static void schedule(Context c,TreeSet<Long> times,boolean force){
        SharedPreferences store=prefs(c);
        long before=store.getLong("next",0);
        long next=times.isEmpty()||!enabled(c)?0:times.first();
        store.edit().putString("times",new JSONArray(times).toString()).putLong("next",next).apply();
        if(!force&&next==before)return;
        AlarmManager alarm=c.getSystemService(AlarmManager.class);
        if(next==0)alarm.cancel(tick(c));
        else alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,tick(c));
    }
    static void onPermissionChange(Context c,boolean allowed){
        SharedPreferences store=prefs(c);
        if(store.getString("times","[]").equals("[]") || (store.getLong("next",0)>0)==allowed)return;
        restore(c,false);
    }
    @Override public void onReceive(Context c,Intent intent){restore(c,true);}
    private static void restore(Context c,boolean force){
        long now=System.currentTimeMillis();
        boolean due=false;
        TreeSet<Long> times=new TreeSet<>();
        try{
            JSONArray saved=new JSONArray(prefs(c).getString("times","[]"));
            for(int i=0;i<saved.length();i++){
                long ms=saved.getLong(i);
                if(ms<=now)due=true;
                else times.add(ms);
            }
        }catch(Exception ignored){}
        schedule(c,times,force);
        if(!due || !enabled(c))return;
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"个人提醒",NotificationManager.IMPORTANCE_DEFAULT));
        Notification notice=new Notification.Builder(c,CHANNEL).setSmallIcon(R.drawable.notification)
            .setContentTitle("随行助手").setContentText("有提醒已到时间，点此查看")
            .setAutoCancel(true).setContentIntent(QuickWidget.open(c,"reminders"))
            .setVisibility(Notification.VISIBILITY_PRIVATE).build();
        nm.notify(NOTIFICATION_ID,notice);
    }
}
