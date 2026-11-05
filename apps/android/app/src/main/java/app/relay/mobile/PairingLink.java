package app.relay.mobile;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Validates an incoming invitation; never accepts an owner token or arbitrary route. */
public final class PairingLink {
    public final String origin, route;
    private PairingLink(String origin,String route){this.origin=origin;this.route=route;}
    public static PairingLink parse(String value) throws Exception {
        URI uri=new URI(value);
        if(!"relay".equals(uri.getScheme()) || !"connect".equals(uri.getHost()) || uri.getRawUserInfo()!=null || uri.getPort()!=-1 || !(uri.getPath()==null || uri.getPath().isEmpty()) || uri.getRawFragment()!=null || uri.getRawQuery()==null) throw new Exception("Invalid Rynlo connection link.");
        Map<String,String> params=new HashMap<>();
        for(String part:uri.getRawQuery().split("&")){
            String[] kv=part.split("=",2);
            if(kv.length!=2 || params.put(kv[0],URLDecoder.decode(kv[1],StandardCharsets.UTF_8.name()))!=null) throw new Exception("Invalid Rynlo connection link.");
        }
        if(params.size()!=3 || !params.containsKey("hub") || !params.getOrDefault("id","").matches("[a-f0-9]{24}") || !params.getOrDefault("ticket","").matches("[A-Za-z0-9_-]{43}"))throw new Exception("Invalid Rynlo connection link.");
        String origin=HubAddress.normalize(params.get("hub"));
        return new PairingLink(origin,"/#connect="+params.get("id")+"."+params.get("ticket")+"&app=1");
    }
}
