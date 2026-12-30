package cn.personal.codexassistant;

import android.app.*;
import android.content.*;
import android.os.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;
import static cn.personal.codexassistant.BridgeClient.json;

/** Only monitor task IDs the user has opened/submitted. No commands or document content. */
public final class TaskWatch extends Service {
    static final String FLOW="sx.follow", RESULTS="sx.results", CHECK="sx.approvals";
    private static final int ONGOING=402, NOTICE=403;
    private static final long MAX_MS=60*60*1000L;
    private static final Set<String> ids=new LinkedHashSet<>();
    private static final Map<String,Long> waiting=new HashMap<>();
    private static volatile boolean running;
    private static long until;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private BridgeClient client;
    private int errors,still;
    private long signature;
    static volatile boolean visible;
    private long adaptive(){
        if("fast".equals(mode(this)))return 4000;
        int seconds=still<3?12:still<8?20:32;
        try{
            BatteryManager b=getSystemService(BatteryManager.class);
            int percent=b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            if(getSystemService(PowerManager.class).isPowerSaveMode()||(percent>0&&percent<20&&!b.isCharging()))seconds=Math.max(seconds,45);
            if(getSystemService(android.net.ConnectivityManager.class).isActiveNetworkMetered())seconds=Math.max(seconds,18);
        }catch(RuntimeException ignored){}
        if(visible)seconds=Math.max(seconds,24);
        if(!waiting.isEmpty())seconds=Math.min(seconds,18);
        return seconds*1000L;
    }
    private boolean disposed,fetching;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("follow",0);}
    static String mode(Context c){return prefs(c).getString("mode","smart");}
    private static NotificationManager manager(Context c){return c.getSystemService(NotificationManager.class);}
    private static boolean enabled(Context c){
        NotificationManager m=manager(c);
        if(!m.areNotificationsEnabled())return false;
        for(String id:new String[]{FLOW,RESULTS,CHECK}){
            NotificationChannel v=m.getNotificationChannel(id);
            if(v!=null&&v.getImportance()==NotificationManager.IMPORTANCE_NONE)return false;
        }
        return true;
    }
    static JSONObject status(Context c){
        return json("mode",mode(c),"allowed",enabled(c),"tracking",running,"count",ids.size());
    }
    static void set(Context c,String value){
        if(!value.matches("off|smart|fast"))throw new IllegalArgumentException();
        prefs(c).edit().putString("mode",value).apply();
        if(value.equals("off"))stop(c);
    }
    static void stop(Context c){
        ids.clear();waiting.clear();running=false;until=0;
        c.stopService(new Intent(c,TaskWatch.class));
        for(android.service.notification.StatusBarNotification n:manager(c).getActiveNotifications()){
            if(n.getId()==NOTICE&&n.getTag()!=null&&n.getTag().startsWith("task.")){
                manager(c).cancel(n.getTag(),NOTICE);
            }
        }
    }
    static void follow(Activity a,JSONArray rows,boolean visible) {
        if(!visible||"off".equals(mode(a))||!enabled(a))return;
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.optJSONObject(i);
            if(row==null)continue;
            String id=row.optString("id"),state=row.optString("state");
            if(!id.matches("[a-f0-9-]{36}")||!state.matches("queued|running|waiting|validating|stopping"))continue;
            if(ids.size()<16&&ids.add(id))until=SystemClock.elapsedRealtime()+MAX_MS;
        }
        if(ids.isEmpty()||running)return;
        running=true;
        try{a.startForegroundService(new Intent(a,TaskWatch.class));}
        catch(RuntimeException e){running=false;ids.clear();throw e;}
    }
    private PendingIntent open(String id){
        Intent i=new Intent(this,MainActivity.class).setAction(getPackageName()+"."+("".equals(id)?"tasks":"result."+id));
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this,42,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification.Builder notice(String channel,String title,String text,String id){
        return new Notification.Builder(this,channel).setSmallIcon(R.drawable.notification)
            .setContentTitle(title).setContentText(text).setContentIntent(open(id))
            .setVisibility(Notification.VISIBILITY_SECRET).setAutoCancel(true);
    }
    private void post(String id,String state){
        boolean ask="waiting".equals(state);
        String title=ask?"有任务等你确认":"completed".equals(state)?"电脑已完成任务":"任务状态有变化";
        String text=ask?"请及时打开随行助手核对，超时不会批准":"点按查看详情";
        // When the app is visible, a heads-up banner would cover the back and approval controls.
        String channel=visible?FLOW:(ask?CHECK:RESULTS);
        manager(this).notify("task."+id,NOTICE,notice(channel,title,text,id).build());
    }
    @Override public void onCreate(){
        super.onCreate();client=new BridgeClient(this,new Vault(this));
        NotificationManager m=manager(this);
        m.createNotificationChannel(new NotificationChannel(FLOW,"临时跟进",NotificationManager.IMPORTANCE_LOW));
        m.createNotificationChannel(new NotificationChannel(RESULTS,"任务结果",NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel(CHECK,"等待确认",NotificationManager.IMPORTANCE_HIGH));
    }
    @Override public int onStartCommand(Intent i,int flags,int start){
        if(i==null||"stop".equals(i.getAction())){finishWatch();return START_NOT_STICKY;}
        PendingIntent stop=PendingIntent.getService(this,50,new Intent(this,TaskWatch.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
        Notification n=notice(FLOW,"随行助手正在跟进任务","停止跟进不会中断电脑任务","")
            .setOngoing(true).setAutoCancel(false).addAction(new Notification.Action.Builder(
                android.graphics.drawable.Icon.createWithResource(this,R.drawable.notification),"停止跟进",stop).build()).build();
        try{startForeground(ONGOING,n);}
        catch(RuntimeException ex){finishWatch();return START_NOT_STICKY;}
        main.removeCallbacks(tick);main.postDelayed(tick,1700);
        return START_NOT_STICKY;
    }
    private final Runnable tick=this::read;
    private void read(){
        if(disposed||!running||ids.isEmpty()||SystemClock.elapsedRealtime()>=until||!enabled(this)){finishWatch();return;}
        if(fetching)return;
        fetching=true;
        worker.execute(()->{
            try {
                JSONArray tasks=client.request(json("path","/v1/watch")).getJSONArray("tasks");
                main.post(()->sync(tasks,0));
            }catch(Exception e){
                int status=e instanceof BridgeClient.Failure?((BridgeClient.Failure)e).status:0;
                main.post(()->sync(null,status));
            }
        });
    }
    private void sync(JSONArray rows,int error){
        fetching=false;
        if(disposed||!running)return;
        if(error==401||error==403)QuickWidget.snapshot(this,null,false);
        if(error==401||error==403||error==404||!enabled(this)){stop(this);return;}
        if(rows!=null){
            QuickWidget.snapshot(this,rows,true);
            errors=0;
            long stamp=1;
            for(int i=0;i<rows.length();i++){
                JSONObject t=rows.optJSONObject(i);
                if(t==null)continue;
                String id=t.optString("id"),state=t.optString("state");
                if(!ids.contains(id))continue;
                stamp=stamp*31+Objects.hash(id,state,t.optLong("lastSeq"));
                if("waiting".equals(state)){
                    long seq=t.optLong("lastSeq",-1);
                    if(!Objects.equals(waiting.put(id,seq),seq))post(id,state);
                }else{
                    if(waiting.remove(id)!=null)manager(this).cancel("task."+id,NOTICE);
                    if(state.matches("completed|failed|blocked|interrupted|needs_review")){
                        ids.remove(id);post(id,state);
                    }
                }
            }
            still=stamp==signature?Math.min(10,still+1):0;signature=stamp;
        }else errors=Math.min(5,errors+1);
        if(ids.isEmpty()){finishWatch();return;}
        long delay=errors==0?adaptive():Math.min(90000,8000L<<(errors-1));
        main.postDelayed(tick,delay);
    }
    private void finishWatch(){
        running=false;ids.clear();waiting.clear();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
    }
    @Override public void onTimeout(int startId,int fgsType){finishWatch();}
    @Override public void onDestroy(){
        disposed=true;running=false;ids.clear();waiting.clear();main.removeCallbacksAndMessages(null);
        client.close();worker.shutdownNow();super.onDestroy();
    }
    @Override public IBinder onBind(Intent i){return null;}
}
