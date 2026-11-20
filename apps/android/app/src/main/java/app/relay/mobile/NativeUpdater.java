package app.relay.mobile;
import android.app.AlertDialog;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

final class NativeUpdater {
 private final MainActivity owner;
 private final ExecutorService worker=Executors.newSingleThreadExecutor();
 private final Handler ui=new Handler(Looper.getMainLooper());
 private boolean busy,awaitingPermission;
 private volatile boolean closed;
 private long lastCheck;
 private volatile JSONObject pending;
 private Button button;
 private TextView note;
 private String label="Check app updates",message="Checks automatically when you open the app. Downloads on unmetered connections.";
 NativeUpdater(MainActivity owner){this.owner=owner;}
 void attach(LinearLayout parent,int ink,int muted){
  LinearLayout panel=new LinearLayout(owner);panel.setOrientation(LinearLayout.VERTICAL);
  int pad=(int)(12*owner.getResources().getDisplayMetrics().density);panel.setPadding(pad,pad/2,pad,pad/2);
  note=new TextView(owner);note.setTextSize(12);note.setTextColor(muted);panel.addView(note);
  button=new Button(owner);button.setAllCaps(false);button.setTextColor(ink);
  button.setOnClickListener(v->{if(pending!=null&&cached().exists())install();else check(true);});
  panel.addView(button,new LinearLayout.LayoutParams(-1,-2));parent.addView(panel,new LinearLayout.LayoutParams(-1,-2));render();
 }
 void paint(int ink,int muted){if(button!=null)button.setTextColor(ink);if(note!=null)note.setTextColor(muted);}
 private void render(){if(button!=null){button.setText(label);button.setEnabled(!busy);}if(note!=null)note.setText(message);}
 private void status(String title,String text){ui.post(()->{if(!closed){label=title;message=text;render();}});}
 void resume(){
  if(awaitingPermission){awaitingPermission=false;if(owner.getPackageManager().canRequestPackageInstalls()){install();return;}}
  if(System.currentTimeMillis()-lastCheck>6*60*60*1000L)check(false);
 }
 void close(){closed=true;worker.shutdownNow();ui.removeCallbacksAndMessages(null);}
 private File cached(){return new File(owner.getCacheDir(),"native-update.apk");}
 @SuppressWarnings("deprecation") private long code(PackageInfo p){return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
 @SuppressWarnings("deprecation") private PackageInfo installed()throws Exception{return owner.getPackageManager().getPackageInfo(owner.getPackageName(),Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES);}
 private void check(boolean manual){
  if(busy||closed)return;busy=true;lastCheck=System.currentTimeMillis();label="Checking app updates…";render();
  worker.execute(()->{
   try{
    ByteArrayOutputStream manifest=new ByteArrayOutputStream();download(UpdatePolicy.MANIFEST,manifest,65536);
    JSONObject next=new JSONObject(manifest.toString("UTF-8"));
    if(!UpdatePolicy.valid(next.getString("version"),next.getLong("versionCode"),next.getLong("bytes"),next.getString("sha256"),next.getString("url")))throw new IOException("Invalid release");
    if(next.getLong("versionCode")<=code(installed())){pending=null;status("Check app updates","Your installed app is up to date.");return;}
    pending=next;
    if(cached().exists()){try{verify(cached(),next);status("Install update","Rynlo "+next.getString("version")+" is downloaded. Save your work before installing.");return;}catch(Exception ignored){if(!cached().delete())throw new IOException("Cannot clear old download");}}
    ConnectivityManager network=(ConnectivityManager)owner.getSystemService(Context.CONNECTIVITY_SERVICE);
    if(!manual&&(network==null||network.isActiveNetworkMetered())){status("Download app update","A new app version is available. Tap to download on this connection, or use Wi-Fi.");return;}
    status("Downloading app update…","Your current app remains available. Installation waits for your approval.");
    File partial=new File(owner.getCacheDir(),"native-update.partial.apk");
    try{
     try(FileOutputStream output=new FileOutputStream(partial)){download(next.getString("url"),output,next.getLong("bytes"));}
     verify(partial,next);
     if(!partial.renameTo(cached()))throw new IOException("Cannot prepare update");
     status("Install update","Rynlo "+next.getString("version")+" is ready. Android will ask you to approve installation.");
    }finally{if(partial.exists())partial.delete();}
   }catch(Exception e){pending=null;status("Retry app update check","The update could not be downloaded or verified. Your current app is unchanged.");}
   finally{ui.post(()->{busy=false;if(!closed)render();});}
  });
 }
 private static String hex(byte[] bytes){StringBuilder b=new StringBuilder();for(byte v:bytes)b.append(String.format(Locale.ROOT,"%02x",v&255));return b.toString();}
 @SuppressWarnings("deprecation") private static Set<String> certificates(PackageInfo p)throws Exception{
  android.content.pm.Signature[] signatures=Build.VERSION.SDK_INT>=28&&p.signingInfo!=null?p.signingInfo.getApkContentsSigners():p.signatures;
  Set<String> result=new HashSet<>();if(signatures!=null)for(android.content.pm.Signature s:signatures)result.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));return result;
 }
 private void verify(File file,JSONObject release)throws Exception{
  if(file.length()!=release.getLong("bytes"))throw new IOException("Wrong size");
  MessageDigest digest=MessageDigest.getInstance("SHA-256");
  try(InputStream input=new FileInputStream(file)){byte[] b=new byte[65536];for(int n;(n=input.read(b))!=-1;)digest.update(b,0,n);}
  if(!hex(digest.digest()).equals(release.getString("sha256")))throw new IOException("Checksum mismatch");
  @SuppressWarnings("deprecation") int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
  PackageInfo apk=owner.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),flags),current=installed();
  if(apk==null||!owner.getPackageName().equals(apk.packageName)||code(apk)!=release.getLong("versionCode")||code(apk)<=code(current)||!release.getString("version").equals(apk.versionName))throw new IOException("Wrong app or version");
  Set<String> expected=certificates(current);if(expected.isEmpty()||!expected.equals(certificates(apk)))throw new IOException("Signing certificate mismatch");
 }
 private void install(){
  if(busy||pending==null||closed)return;
  owner.requestNativeInstall(()->{
   if(closed||busy||pending==null)return;
   if(!owner.getPackageManager().canRequestPackageInstalls()){
    new AlertDialog.Builder(owner).setTitle("Allow Rynlo app updates")
     .setMessage("Android requires permission for Rynlo to open its downloaded update. Enable Allow from this source on the next screen. You will still approve each installation.")
     .setPositiveButton("Open Android settings",(d,w)->{awaitingPermission=true;try{owner.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+owner.getPackageName())));}catch(Exception e){awaitingPermission=false;status("Install update","Open Android settings to allow updates from Rynlo.");}})
     .setNegativeButton("Later",null).show();return;
   }
   busy=true;render();JSONObject release=pending;
   worker.execute(()->{
    try{
     verify(cached(),release);
     ui.post(()->{if(closed)return;busy=false;render();
      try{Intent intent=new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse("content://app.relay.mobile.updates/update.apk"),"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);owner.startActivity(intent);}
      catch(Exception e){status("Install update","Android could not open the installer. Try again.");}
     });
    }catch(Exception e){ui.post(()->{busy=false;pending=null;status("Retry app update check","The saved update failed verification. Download it again.");});}
   });
  });
 }
 static void download(String address,OutputStream output,long limit)throws Exception{
  URI uri=new URI(address);
  for(int redirects=0;redirects<6;redirects++){
   if(!UpdatePolicy.allowedDownload(uri))throw new IOException("Untrusted download location");
   HttpURLConnection c=(HttpURLConnection)uri.toURL().openConnection();
   c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(30000);c.setRequestProperty("User-Agent","Rynlo-Native-Updater");
   try{
    int status=c.getResponseCode();
    if(status>=300&&status<400){String next=c.getHeaderField("Location");if(next==null)throw new IOException("Missing redirect");uri=uri.resolve(next);continue;}
    if(status!=200||c.getContentLengthLong()>limit)throw new IOException("Download unavailable");
    long total=0;try(InputStream input=c.getInputStream()){byte[] b=new byte[65536];for(int n;(n=input.read(b))!=-1;){if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();total+=n;if(total>limit)throw new IOException("Download too large");output.write(b,0,n);}}
    return;
   }finally{c.disconnect();}
  }
  throw new IOException("Too many redirects");
 }
}
