package cn.personal.codexassistant;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONObject;

/** Only user-selected provider URIs are retained, scoped to the current process. */
final class Attachment {
    final String id=UUID.randomUUID().toString(),name,mime;
    final long size;
    final Uri uri;
    Attachment(ContentResolver content,Uri source)throws Exception{
        if(source==null || !"content".equals(source.getScheme()) || source.getAuthority()==null)
            throw new BridgeClient.Failure("请从文件管理器选择附件");
        uri=source;
        String display=""; long length=-1;
        try(Cursor cursor=content.query(source,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(cursor!=null && cursor.moveToFirst()){
                int i=cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME),j=cursor.getColumnIndex(OpenableColumns.SIZE);
                if(i>=0&&!cursor.isNull(i))display=cursor.getString(i);
                if(j>=0&&!cursor.isNull(j))length=cursor.getLong(j);
            }
        }
        String type=content.getType(source);
        mime=(type==null || type.length()>120)?"application/octet-stream":type;
        if(display.isEmpty() && "image/jpeg".equals(mime))display="照片.jpg";
        if(display.isEmpty() && "image/png".equals(mime))display="图片.png";
        display=clean(display);
        if(!display.toLowerCase(Locale.ROOT).matches(".+\\.(txt|md|csv|pdf|docx|pptx|xlsx|eml|ics|png|jpg|jpeg)"))
            throw new BridgeClient.Failure("支持文本、PDF、Office、邮件、日历、PNG 和 JPG 文件");
        if(length>BridgeClient.MAX_FILE)throw new BridgeClient.Failure("每个附件最大 8 MiB");
        if(length==0)throw new BridgeClient.Failure("文件为空");
        name=display;size=length;
    }
    static String clean(String label){
        String val=label.replaceAll("[/\\\\:*?\"<>|\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069]","_").trim();
        return val.length()>144?val.substring(val.length()-144):val;
    }
    JSONObject toJson(){return BridgeClient.json("id",id,"name",name,"size",size,"type",mime);}
}
