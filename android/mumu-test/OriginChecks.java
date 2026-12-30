package cn.personal.codexassistant;

/** Pure Java test inputs, no sockets or private configuration. */
public final class OriginChecks {
    private static int checked;
    private static void expect(boolean qr,String input,String output){
        String actual;
        try{actual=RemoteOrigin.normalize(input,qr);}
        catch(IllegalArgumentException e){actual=null;}
        if(!java.util.Objects.equals(output,actual))throw new AssertionError("Unexpected result on case "+checked);
        checked++;
    }
    public static void main(String[] args){
        String base="https://suixing-home.demo.ts.net";
        for(boolean qr:new boolean[]{false,true}){
            expect(qr,base,base);
            expect(qr,base.toUpperCase(java.util.Locale.ROOT)+":443/",base);
            expect(qr,base+":8443",base+":8443");
            for(String invalid:new String[]{null,"","https://host.","https://not a host","http://example.com",
                base+":65536",base+":0",base+"#",base+"?",base+"/status",base+"/install",base+"//",
                "https://user@suixing-home.demo.ts.net","https://suixing-home..ts.net",
                "https://suixing home.demo.ts.net","https://suixing-home.demo.ts.net:","https://suixing_home.demo.ts.net"})
                expect(qr,invalid,null);
        }
        for(String manual:new String[]{"http://127.0.0.1:43127","https://user.example.org",
            "https://pc.ts.net","https://test.dev.demo.ts.net",base+":444",base+".example.org"}){
            expect(true,manual,null);
            expect(false,manual,manual);
        }
        System.out.println(checked+" endpoint checks passed");
    }
}
