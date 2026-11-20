package app.relay.mobile;
import java.net.URI;
public final class UpdatePolicy {
 public static final String REPOSITORY="https://github.com/Hrithik028/rynlo-updates";
 public static final String MANIFEST=REPOSITORY+"/releases/latest/download/android-update.json";
 public static final long MAX_APK_BYTES=100L*1024*1024;
 private UpdatePolicy(){}
 public static boolean valid(String version,long code,long bytes,String sha,String url){
  if(version==null||!version.matches("\\d+\\.\\d+\\.\\d+")||code<=0||code>Integer.MAX_VALUE||bytes<=0||bytes>MAX_APK_BYTES||sha==null||!sha.matches("[a-f0-9]{64}"))return false;
  return url!=null&&url.equals(REPOSITORY+"/releases/download/native-"+version+"/rynlo-android-"+version+".apk");
 }
 public static boolean allowedDownload(URI url){
  if(!"https".equals(url.getScheme())||url.getRawUserInfo()!=null||(url.getPort()!=-1&&url.getPort()!=443)||url.getRawFragment()!=null)return false;
  String host=url.getHost(),path=url.getPath();
  return ("github.com".equals(host)&&path!=null&&path.startsWith("/Hrithik028/rynlo-updates/releases/")&&url.equals(url.normalize())&&path.equals(url.getRawPath()))||
   "release-assets.githubusercontent.com".equals(host)||"objects.githubusercontent.com".equals(host);
 }
}
