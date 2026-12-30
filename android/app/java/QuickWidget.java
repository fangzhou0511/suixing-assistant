package cn.personal.codexassistant;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public final class QuickWidget extends AppWidgetProvider {
    static PendingIntent open(Context c, String screen) {
        Intent i = new Intent(c, MainActivity.class).setAction(c.getPackageName() + "." + screen);
        return PendingIntent.getActivity(c, 10, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    static void snapshot(Context c, org.json.JSONArray states, boolean online){
        int active=0,waiting=0,done=0;
        for(int i=0;states!=null&&i<states.length();i++){
            org.json.JSONObject o=states.optJSONObject(i);
            String state=o==null?states.optString(i):o.optString("state");
            if(state.equals("waiting"))waiting++;
            else if(state.matches("queued|running|validating|stopping"))active++;
            else if(state.equals("completed"))done++;
        }
        int total=states==null?0:states.length();
        String stamp=new java.text.SimpleDateFormat("HH:mm",java.util.Locale.ROOT).format(new java.util.Date());
        String label=states==null?"随行助手 · 点按查看":!online?"暂未连接 · 点按检查":
            "进行中 "+active+"   待确认 "+waiting+"   已完成 "+done+"    · "+stamp;
        android.content.SharedPreferences cache=c.getSharedPreferences("widget",Context.MODE_PRIVATE);
        int progress=online&&total>0?done*100/total:0;
        if(label.equals(cache.getString("label",""))&&cache.getInt("progress",0)==progress)return;
        cache.edit().putString("label",label).putInt("progress",progress).apply();
        AppWidgetManager manager=AppWidgetManager.getInstance(c);
        int[] ids=manager.getAppWidgetIds(new android.content.ComponentName(c,QuickWidget.class));
        if(ids.length>0)new QuickWidget().onUpdate(c,manager,ids);
    }
    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.quick_widget);
        v.setOnClickPendingIntent(R.id.voice, open(c, "voice"));
        v.setOnClickPendingIntent(R.id.doc, open(c, "doc"));
        v.setOnClickPendingIntent(R.id.mail, open(c, "mail"));
        v.setOnClickPendingIntent(R.id.tasks, open(c, "tasks"));
        android.content.SharedPreferences cache=c.getSharedPreferences("widget",Context.MODE_PRIVATE);
        v.setTextViewText(R.id.widgetState,cache.getString("label","随行助手 · 点按查看"));
        v.setOnClickPendingIntent(R.id.widgetState,open(c,"tasks"));
        v.setProgressBar(R.id.widgetBar,100,cache.getInt("progress",0),false);
        manager.updateAppWidget(ids, v);
    }
}
