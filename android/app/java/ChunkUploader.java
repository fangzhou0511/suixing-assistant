package cn.personal.codexassistant;

import android.os.SystemClock;
import android.util.Base64;
import java.security.MessageDigest;
import java.util.function.Consumer;
import org.json.JSONObject;
import static cn.personal.codexassistant.BridgeClient.Failure;
import static cn.personal.codexassistant.BridgeClient.json;

/** Send a bounded user-selected file. The peer chooses the resume offset after checking
 * its own stored copy. Neither the phone URI nor the raw bytes cross the WebView bridge. */
final class ChunkUploader {
    private static final int BLOCK=512*1024;
    interface Send { JSONObject request(JSONObject body) throws Exception; }
    private static String signature(byte[] data)throws Exception{
        StringBuilder out=new StringBuilder();
        for(byte b:MessageDigest.getInstance("SHA-256").digest(data))
            out.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
        return out.toString();
    }
    static JSONObject send(Attachment file,String project,byte[] bytes,Send post,Consumer<JSONObject> progress) throws Exception {
        int size=bytes.length;
        if(size==0||size>BridgeClient.MAX_FILE)throw new Failure("附件不能为空且单份最多 8 MiB",400,null);
        final long start=SystemClock.elapsedRealtime();
        JSONObject meta=json("projectId",project,"name",file.name,"size",size,"sha256",signature(bytes),"offset",0);
        JSONObject response=post.request(meta);
        int offset=response.getInt("offset"),startAt=offset;
        int retries=0;
        while(true){
            if(offset<0||offset>size)throw new Failure("断点位置无效，请重新选择文件",409,null);
            long elapsed=Math.max(1,SystemClock.elapsedRealtime()-start);
            progress.accept(json("id",file.id,"sent",offset,"size",size,"resumed",startAt>0,
                "bps",1000L*Math.max(0,offset-startAt)/elapsed));
            if(response.optBoolean("done",false)){
                if(offset!=size||!response.optString("id").matches("[a-zA-Z0-9_-]{8,80}"))
                    throw new Failure("附件回执无效，请核对文件中心",409,null);
                return response;
            }
            if(offset==size||elapsed>230000||Thread.currentThread().isInterrupted())throw new Failure("分段传输已暂停，请重新提交以继续");
            int count=Math.min(BLOCK,size-offset);
            meta.put("offset",offset).put("base64",Base64.encodeToString(bytes,offset,count,Base64.NO_WRAP));
            response=post.request(meta);
            int next=response.getInt("offset");
            if(next!=offset+count&&++retries>2)throw new Failure("断点已改变，请重新提交以继续");
            offset=next;
        }
    }
    private ChunkUploader(){}
}
