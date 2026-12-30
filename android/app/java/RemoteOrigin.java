package cn.personal.codexassistant;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** The manually entered origin is shown for confirmation. QR autofill is private HTTPS only. */
final class RemoteOrigin {
    private static final String LABEL="[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    private static final Pattern PRIVATE=Pattern.compile(LABEL+"\\."+LABEL+"\\.ts\\.net");
    private static final Pattern HOST=Pattern.compile(LABEL+"(?:\\."+LABEL+")*");
    private static final String USB="http://127.0.0.1:43127";
    static String normalize(String value,boolean scanned) {
        if(value==null||value.length()>320)throw new IllegalArgumentException();
        String raw=value.trim().toLowerCase(Locale.ROOT);
        if(raw.endsWith("/"))raw=raw.substring(0,raw.length()-1);
        if(!scanned&&USB.equals(raw))return USB;
        URI url=URI.create(raw);
        String host=url.getHost();
        int port=url.getPort();
        if(!"https".equals(url.getScheme()) || url.isOpaque() || url.getUserInfo()!=null ||
            host==null || host.length()>253 || !HOST.matcher(host).matches() ||
            !url.getRawPath().isEmpty() || url.getRawQuery()!=null || url.getRawFragment()!=null ||
            port==0 || port>65535 || !raw.equals("https://"+host+(port==-1?"":":"+port)))
            throw new IllegalArgumentException();
        if(scanned&&(!PRIVATE.matcher(host).matches()||!(port==-1||port==443||port==8443)))
            throw new IllegalArgumentException();
        return "https://"+host+(port==-1||port==443?"":":"+port);
    }
}
