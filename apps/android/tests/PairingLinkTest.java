import app.relay.mobile.PairingLink;
public class PairingLinkTest {
    public static void main(String[] args) throws Exception {
        String valid="relay://connect?hub=https%3A%2F%2Frelay.example.com&id="+"ab".repeat(12)+"&ticket="+"x".repeat(43);
        PairingLink link=PairingLink.parse(valid);
        if(!link.origin.equals("https://relay.example.com") || !link.route.endsWith("&app=1"))throw new AssertionError("valid link");
        int rejected=0;
        for(String invalid:new String[]{valid+"&hub=https://evil.example",valid+"&ownerToken=secret",valid+"#secret",valid.replace("relay://connect","https://connect"),valid.replace("relay://connect","relay://user@connect"),valid.replace("relay://connect","relay://connect:443"),valid.replace("relay://connect?","relay://connect/other?"),valid.replace("https%3A","http%3A"),valid.replace("relay.example.com","localhost"),valid.replace("ticket=","ticket=short"),valid.replace("&id=","&other="),valid.replace("relay.example.com","relay.example.com%2Fpath")}){
            try{PairingLink.parse(invalid);throw new AssertionError("Accepted invalid link");}catch(AssertionError e){throw e;}catch(Exception expected){rejected++;}
        }
        System.out.println((rejected+1)+" Android pairing-link checks passed.");
    }
}
