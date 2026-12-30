package cn.personal.codexassistant;

/** Keep data browsing separate from file writes. Never accept a path supplied by a document. */
final class LibraryRoutes {
    private static final String ID="[a-zA-Z0-9_-]{8,80}";
    private LibraryRoutes(){}
    static boolean binary(String path) {
        return path.matches("/v1/(?:uploads/"+ID+"|tasks/"+ID+"/files/"+ID+")");
    }
    static boolean allowed(String path,String method) {
        if ("GET".equals(method)) return binary(path) || path.matches("/v1/(?:permissions|audit|health|usage|automations|recognize)");
        return "POST".equals(method)&&path.matches("/v1/(?:library(?:/remove|/preview|/release)?|browse|versions(?:/restore)?|tasks/"+ID+"/resume|history|automations|recognize|permissions)");
    }
}
