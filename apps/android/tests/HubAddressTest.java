import app.relay.mobile.HubAddress;
public class HubAddressTest {
    public static void main(String[] args) throws Exception {
        int checked=0;
        for(String bad:new String[]{"http://relay.example.com","javascript:alert(1)","https://user:pass@relay.example.com","https://relay.example.com/path","https://relay.example.com?token=a","https://relay.example.com#ai","https://localhost","https://127.0.0.1","https://[::1]","https://relay.example.com:0","https://relay.example.com:65536"}) {try{HubAddress.normalize(bad);throw new AssertionError(bad);}catch(AssertionError e){throw e;}catch(Exception expected){checked++;}}
        String hub=HubAddress.normalize("HTTPS://Relay.Example.com:443/");if(!hub.equals("https://relay.example.com"))throw new AssertionError(hub);
        if(!HubAddress.trusted(hub,"https://relay.example.com/#desktop"))throw new AssertionError("same origin");
        if(HubAddress.trusted(hub,"https://relay.example.com.evil.invalid/"))throw new AssertionError("suffix");
        if(HubAddress.trusted(hub,"https://relay.example.com:444/"))throw new AssertionError("port");
        if(HubAddress.trusted(hub,"http://relay.example.com/"))throw new AssertionError("scheme");
        System.out.println((checked+5)+" Android hub-boundary checks passed.");
    }
}
