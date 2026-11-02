package app.relay.mobile;
import java.net.URI;
import java.util.Locale;
/** The only origins allowed inside the app's WebView. */
public final class HubAddress {
    public static String normalize(String raw) throws Exception {
        URI u=new URI(raw.trim());
        if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getRawUserInfo()!=null || u.getRawQuery()!=null || u.getRawFragment()!=null || !(u.getPath().isEmpty() || u.getPath().equals("/")) || u.getPort()==0 || u.getPort()>65535 || u.getPort()<-1) throw new Exception("Use only your HTTPS hub address, such as https://relay.example.com");
        if (u.getHost().equalsIgnoreCase("localhost") || u.getHost().equals("127.0.0.1") || u.getHost().equals("[::1]")) throw new Exception("Localhost on this phone cannot reach your PC. Enter your hosted HTTPS hub.");
        return new URI("https",null,u.getHost().toLowerCase(Locale.ROOT),u.getPort()==443?-1:u.getPort(),null,null,null).toString();
    }
    public static boolean trusted(String origin,String value){try{return origin.equals(normalize(new URI(value).resolve("/").toString()));}catch(Exception e){return false;}}
}
