package app.relay.mobile;
import android.app.*;
import android.os.*;
import android.content.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.net.http.SslError;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.net.URI;

public final class MainActivity extends Activity {
    private static final String DEFAULT_HUB="https://relay-personal-hub.hrithik-jadhav.workers.dev";
    private NativeUpdater nativeUpdater;
    private WebView web; private FrameLayout frame; private LinearLayout chrome; private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback; private String origin=""; private String nextRoute="/#overview";
    private int purple=Color.rgb(113,100,232), ink=Color.rgb(26,26,24), muted=Color.rgb(112,111,122), canvas=Color.rgb(248,247,244);
    private int surfaceColor=Color.WHITE,borderColor=Color.rgb(234,231,228),inputColor=Color.rgb(248,246,243),iconColor=Color.rgb(241,238,252);
    private ProgressBar loading; private TextView connectionStatus;
    private int dp(int n){return (int)(getResources().getDisplayMetrics().density*n);}
    static String normalize(String raw) throws Exception {return HubAddress.normalize(raw);}
    private boolean trusted(String value){return HubAddress.trusted(origin,value);}
    private boolean darkTheme;
    private final Handler appearanceHandler=new Handler(Looper.getMainLooper());
    private LinearLayout connectionBar; private TextView connectionBrand;
    private Button reloadButton,hubSettingsButton;
    private final Runnable appearancePoll=new Runnable(){public void run(){
        final WebView current=web;
        if(current!=null && trusted(current.getUrl()==null?"":current.getUrl())){
            current.evaluateJavascript("document.documentElement.dataset.theme || ''",value->{
                if(web!=current)return;
                if("\"dark\"".equals(value)||"\"light\"".equals(value)){
                    boolean dark="\"dark\"".equals(value);
                    if(dark!=darkTheme){selectPalette(dark);refreshChrome();}
                }
            });
        }
        appearanceHandler.postDelayed(this,1200);
    }};
    private void selectPalette(boolean dark){
        darkTheme=dark;
        purple=Color.parseColor(dark?"#B3A4FF":"#6046C6");ink=Color.parseColor(dark?"#F1F3FA":"#242938");
        muted=Color.parseColor(dark?"#B3BED1":"#5E687B");canvas=Color.parseColor(dark?"#10141D":"#F5F6FA");
        surfaceColor=Color.parseColor(dark?"#191F2B":"#FFFFFF");borderColor=Color.parseColor(dark?"#77859E":"#7E8AA0");
        inputColor=Color.parseColor(dark?"#252D3C":"#ECEEF5");iconColor=Color.parseColor(dark?"#373052":"#EAE4FF");
        getWindow().setStatusBarColor(canvas);getWindow().setNavigationBarColor(canvas);
        int flags=getWindow().getDecorView().getSystemUiVisibility();
        int mask=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(dark?flags&~mask:flags|mask);
    }
    private void refreshChrome(){
        if(chrome==null || web==null)return;
        chrome.setBackgroundColor(canvas);connectionBar.setBackgroundColor(surfaceColor);
        connectionBrand.setTextColor(ink);connectionStatus.setTextColor(muted);web.setBackgroundColor(canvas);
        loading.setProgressTintList(ColorStateList.valueOf(purple));nativeUpdater.paint(ink,muted);
        for(Button button:new Button[]{reloadButton,hubSettingsButton}){
            button.setTextColor(ink);button.setBackground(new RippleDrawable(ColorStateList.valueOf(darkTheme?0x30FFFFFF:0x18000000),surface(surfaceColor,12,true),null));
        }
    }
    @Override public void onCreate(Bundle state){super.onCreate(state);nativeUpdater=new NativeUpdater(this);selectPalette((getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES);origin=getPreferences(MODE_PRIVATE).getString("hub","");if(!receivePairing(getIntent())){if(origin.isEmpty())setup("");else connect(origin);}}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);receivePairing(intent);}
    private boolean receivePairing(Intent intent){
        if(intent==null || intent.getData()==null)return false;
        try{
            PairingLink link=PairingLink.parse(intent.getData().toString());
            Runnable open=()->{origin=link.origin;nextRoute=link.route;getPreferences(MODE_PRIVATE).edit().putString("hub",origin).apply();connect(origin);};
            new AlertDialog.Builder(this).setTitle("Connect to Rynlo?").setMessage("Hub: "+link.origin+"\nApprove the matching code on your computer after requesting access.").setPositiveButton("Connect",(d,w)->{if(!link.origin.equals(origin))clearSession(open);else open.run();}).setNegativeButton("Cancel",(d,w)->setup("")).show();
        }catch(Exception e){setup("This connection link is invalid. Scan a new code from your Rynlo hub.");}
        return true;
    }
    private void brandLogo(TextView label){android.graphics.drawable.Drawable logo=getDrawable(app.relay.mobile.R.drawable.ic_relay);if(logo!=null){logo.setBounds(0,0,dp(34),dp(34));label.setCompoundDrawables(logo,null,null,null);label.setCompoundDrawablePadding(dp(10));}}
    private TextView text(String value,int size){TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(ink);t.setLineSpacing(dp(4),1);return t;}
    private GradientDrawable surface(int color,int radius,boolean border){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));if(border)d.setStroke(dp(1),borderColor);return d;}
    private LinearLayout stack(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);return v;}
    private void space(LinearLayout box,int size){View v=new View(this);box.addView(v,new LinearLayout.LayoutParams(1,dp(size)));}
    private void bold(TextView t){t.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));}
    private Button button(String title,Runnable run){Button b=new Button(this);b.setText(title);b.setTextSize(14);b.setAllCaps(false);b.setMinHeight(dp(48));b.setPadding(dp(14),0,dp(14),0);b.setTextColor(ink);b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x18000000),surface(surfaceColor,12,true),null));b.setOnClickListener(v->run.run());return b;}
    private LinearLayout feature(String symbol,String title,String subtitle){LinearLayout card=stack();card.setPadding(dp(16),dp(18),dp(16),dp(18));card.setBackground(surface(surfaceColor,18,true));RelayIcon icon=new RelayIcon(this,symbol.equals("< >"));icon.setBackground(surface(iconColor,10,false));card.addView(icon,new LinearLayout.LayoutParams(dp(38),dp(38)));space(card,14);TextView h=text(title,16);bold(h);card.addView(h);space(card,5);TextView desc=text(subtitle,12);desc.setTextColor(muted);card.addView(desc);return card;}
    private void setup(String error){
        stopDesktop();leaveFullscreen();if(web!=null){web.stopLoading();web.destroy();web=null;}
        LinearLayout box=stack();box.setPadding(dp(20),dp(20),dp(20),dp(28));box.setBackgroundColor(canvas);
        LinearLayout hero=stack();hero.setPadding(dp(20),dp(22),dp(20),dp(18));hero.setBackground(surface(Color.rgb(32,35,48),24,false));
        TextView brand=text("Rynlo",27);bold(brand);brand.setTextColor(Color.WHITE);brandLogo(brand);hero.addView(brand);space(hero,20);
        TextView heading=text("Your workspace.\nAnywhere.",32);bold(heading);heading.setTextColor(Color.WHITE);heading.setLetterSpacing(-0.035f);hero.addView(heading);space(hero,14);
        TextView subtitle=text("Tap Connect, then approve the matching number on a signed-in device. You can also scan a connection QR with your phone camera.",14);subtitle.setTextColor(Color.rgb(190,194,209));hero.addView(subtitle);space(hero,16);
        hero.addView(new ConnectionMotif(this),new LinearLayout.LayoutParams(-1,dp(56)));box.addView(hero,new LinearLayout.LayoutParams(-1,-2));space(box,24);
        LinearLayout form=stack();form.setPadding(dp(20),dp(22),dp(20),dp(22));form.setBackground(surface(surfaceColor,20,true));form.setElevation(dp(2));
        LinearLayout row=new LinearLayout(this);TextView label=text("Hub address",13);bold(label);row.addView(label,new LinearLayout.LayoutParams(0,-2,1));TextView secure=text("HTTPS",10);secure.setTextColor(muted);secure.setLetterSpacing(.08f);row.addView(secure);form.addView(row);space(form,12);
        EditText url=new EditText(this);url.setSingleLine(true);url.setTextSize(14);url.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);url.setHint("https://relay.example.com");url.setText(origin.isEmpty()?DEFAULT_HUB:origin);url.setTextColor(ink);url.setHintTextColor(muted);url.setPadding(dp(14),0,dp(14),0);url.setBackground(surface(inputColor,12,true));url.setContentDescription("HTTPS hub address");form.addView(url,new LinearLayout.LayoutParams(-1,dp(56)));
        row.setVisibility(View.GONE);url.setVisibility(View.GONE);
        TextView workspace=text("Your Rynlo workspace",18);bold(workspace);form.addView(workspace);space(form,8);
        TextView workspaceAddress=text(origin.isEmpty()?DEFAULT_HUB:origin,12);workspaceAddress.setTextColor(muted);form.addView(workspaceAddress);space(form,10);
        form.addView(button("Change workspace address",()->{row.setVisibility(View.VISIBLE);url.setVisibility(View.VISIBLE);url.requestFocus();}),new LinearLayout.LayoutParams(-1,dp(48)));
        TextView message=text(error,13);message.setTextColor(Color.parseColor(darkTheme?"#FFB0C0":"#AC2F49"));message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);message.setVisibility(error.isEmpty()?View.GONE:View.VISIBLE);LinearLayout.LayoutParams errorLayout=new LinearLayout.LayoutParams(-1,-2);errorLayout.topMargin=dp(12);form.addView(message,errorLayout);space(form,14);
        Button connectButton=button("Connect  →",()->{});connectButton.setTextColor(darkTheme?Color.rgb(29,22,58):Color.WHITE);connectButton.setTextSize(16);bold(connectButton);connectButton.setBackground(new RippleDrawable(ColorStateList.valueOf(0x30FFFFFF),surface(purple,12,false),null));
        connectButton.setOnClickListener(v->{try{String chosen=normalize(url.getText().toString());connectButton.setEnabled(false);Runnable open=()->{origin=chosen;nextRoute="/#signin=phone";getPreferences(MODE_PRIVATE).edit().putString("hub",origin).apply();connect(origin);};if(!chosen.equals(origin))clearSession(open);else open.run();}catch(Exception e){message.setVisibility(View.VISIBLE);message.setText(e.getMessage());url.setError("Enter your HTTPS hub address");url.requestFocus();}});form.addView(connectButton,new LinearLayout.LayoutParams(-1,dp(56)));space(form,18);
        TextView note=text("No owner token or PC pairing code to copy. Keep a signed-in Rynlo window open on your laptop to approve this phone.",12);note.setTextColor(muted);form.addView(note);box.addView(form,new LinearLayout.LayoutParams(-1,-2));space(box,24);
        TextView privacy=text("Private by design",12);bold(privacy);privacy.setGravity(Gravity.CENTER);box.addView(privacy);space(box,4);TextView detail=text("HTTPS connection to your own hub",11);detail.setGravity(Gravity.CENTER);detail.setTextColor(muted);box.addView(detail);
        if(!origin.isEmpty()){space(box,20);box.addView(button("Forget hub and sign out",()->clearSession(()->{origin="";getPreferences(MODE_PRIVATE).edit().clear().apply();setup("");})),new LinearLayout.LayoutParams(-1,dp(48)));}
        nativeUpdater.attach(box,ink,muted);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(canvas);scroll.addView(box);setContentView(scroll);applyInsets(scroll);
    }
    private void applyInsets(View view){view.setOnApplyWindowInsetsListener((v,insets)->{v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;});}
    private void clearSession(Runnable done){CookieManager.getInstance().removeAllCookies(removed->{CookieManager.getInstance().flush();WebStorage.getInstance().deleteAllData();done.run();});}
    private void connect(String hub){
        try{origin=normalize(hub);}catch(Exception e){setup(e.getMessage());return;}
        chrome=stack();chrome.setBackgroundColor(canvas);
        LinearLayout bar=new LinearLayout(this);connectionBar=bar;bar.setBackgroundColor(surfaceColor);bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(16),dp(8),dp(12),dp(8));
        LinearLayout identity=stack();TextView brand=text("Rynlo",22);connectionBrand=brand;bold(brand);brandLogo(brand);identity.addView(brand);connectionStatus=text("Connecting to your hub…",11);connectionStatus.setTextColor(muted);connectionStatus.setSingleLine(true);connectionStatus.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);identity.addView(connectionStatus);bar.addView(identity,new LinearLayout.LayoutParams(0,dp(52),1));
        Button reload=button("Reload",()->{if(web!=null)web.reload();});Button hubButton=button("Hub",()->setup(""));reloadButton=reload;hubSettingsButton=hubButton;LinearLayout.LayoutParams action=new LinearLayout.LayoutParams(-2,dp(48));action.setMargins(dp(6),0,0,0);bar.addView(reload,action);bar.addView(hubButton,action);chrome.addView(bar);nativeUpdater.attach(chrome,ink,muted);
        loading=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);loading.setProgressTintList(ColorStateList.valueOf(purple));chrome.addView(loading,new LinearLayout.LayoutParams(-1,dp(3)));
        frame=new FrameLayout(this);web=new WebView(this);web.setBackgroundColor(canvas);frame.addView(web);chrome.addView(frame,new LinearLayout.LayoutParams(-1,0,1));setContentView(chrome);applyInsets(chrome);
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSafeBrowsingEnabled(true);s.setCacheMode(WebSettings.LOAD_NO_CACHE);s.setMediaPlaybackRequiresUserGesture(false);s.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){if(web==v){loading.setVisibility(View.VISIBLE);connectionStatus.setText("Connecting to your hub…");}}
            @Override public void onPageFinished(WebView v,String url){if(web==v && trusted(url)){loading.setVisibility(View.GONE);try{connectionStatus.setText(new URI(origin).getHost());}catch(Exception ignored){}}}
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse response){if(web==v && r.isForMainFrame())setup("The hub returned an error ("+response.getStatusCode()+"). Check its address and try again.");}
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){String u=request.getUrl().toString();if(trusted(u))return false;if(request.isForMainFrame() && request.hasGesture() && "https".equals(request.getUrl().getScheme()))new AlertDialog.Builder(MainActivity.this).setTitle("Open external link?").setMessage(u).setPositiveButton("Open browser",(d,w)->{try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(u)));}catch(Exception ignored){}}).setNegativeButton("Cancel",null).show();return true;}
            @Override public void onReceivedSslError(WebView v,SslErrorHandler h,SslError e){h.cancel();if(web==v)setup("The hub certificate could not be verified. Check its HTTPS setup.");}
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(web==v && r.isForMainFrame())setup("Hub unreachable. Check your internet connection and make sure the hub is running.");}
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){if(web==v)setup("The app view closed. Connect again to reopen your workspace.");return true;}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onProgressChanged(WebView v,int progress){if(web==v){loading.setProgress(progress);loading.setVisibility(progress==100?View.GONE:View.VISIBLE);}}
            @Override public void onPermissionRequest(PermissionRequest request){request.deny();}
            @Override public void onShowCustomView(View view,CustomViewCallback cb){if(fullscreen!=null){cb.onCustomViewHidden();return;}fullscreen=view;fullscreenCallback=cb;web.setVisibility(View.GONE);frame.addView(view,new FrameLayout.LayoutParams(-1,-1));}
            @Override public void onHideCustomView(){leaveFullscreen();}
        });
        web.setDownloadListener((u,ua,disposition,type,length)->new AlertDialog.Builder(this).setMessage("Downloads are not enabled inside Rynlo. Use your trusted browser for downloads.").setPositiveButton("OK",null).show());
        web.loadUrl(origin+nextRoute);nextRoute="/#overview";
    }

    void requestNativeInstall(Runnable ready){
        if(web==null){ready.run();return;}
        if(!trusted(web.getUrl()==null?"":web.getUrl()))return;
        web.evaluateJavascript("(()=>{if(typeof window.rynloNativeUpdateBlocker==='function')return window.rynloNativeUpdateBlocker();return [...document.querySelectorAll('textarea')].some(e=>e.getClientRects().length&&e.value.trim())?'Save or clear your draft before installing.':''})()",value->{
            try{Object result=new org.json.JSONTokener(value).nextValue();if(result instanceof String && ((String)result).isEmpty()){stopDesktop();ready.run();}else new AlertDialog.Builder(this).setTitle("Finish your work first").setMessage(result instanceof String?(String)result:"Save your work and close the workspace before installing.").setPositiveButton("OK",null).show();}
            catch(Exception e){new AlertDialog.Builder(this).setMessage("Save your work and open Hub settings before installing.").setPositiveButton("OK",null).show();}
        });
    }
    private void leaveFullscreen(){if(fullscreen!=null){frame.removeView(fullscreen);fullscreen=null;if(web!=null)web.setVisibility(View.VISIBLE);if(fullscreenCallback!=null)fullscreenCallback.onCustomViewHidden();fullscreenCallback=null;}}
    private void stopDesktop(){if(web!=null && trusted(web.getUrl()==null?"":web.getUrl()))web.evaluateJavascript("if(typeof remoteStop==='function')remoteStop('App moved to background.');",null);}
    @Override protected void onPause(){stopDesktop();if(web!=null)web.onPause();CookieManager.getInstance().flush();appearanceHandler.removeCallbacks(appearancePoll);super.onPause();}
    @Override protected void onResume(){super.onResume();nativeUpdater.resume();if(web!=null)web.onResume();appearanceHandler.removeCallbacks(appearancePoll);appearanceHandler.post(appearancePoll);}
    @Override public void onBackPressed(){if(fullscreen!=null)leaveFullscreen();else if(web!=null && web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){nativeUpdater.close();stopDesktop();appearanceHandler.removeCallbacks(appearancePoll);if(web!=null)web.destroy();super.onDestroy();}
    private final class RelayIcon extends View {
        private final boolean code;private final android.graphics.Paint pen=new android.graphics.Paint(3);
        RelayIcon(Context c,boolean code){super(c);this.code=code;}
        @Override protected void onDraw(android.graphics.Canvas c){super.onDraw(c);c.save();c.scale(getWidth()/38f,getHeight()/38f);pen.setColor(purple);pen.setStyle(android.graphics.Paint.Style.STROKE);pen.setStrokeWidth(1.8f);pen.setStrokeCap(android.graphics.Paint.Cap.ROUND);if(code){c.drawLine(14,14,9,19,pen);c.drawLine(9,19,14,24,pen);c.drawLine(24,14,29,19,pen);c.drawLine(29,19,24,24,pen);}else{c.drawRoundRect(9,10,29,24,2,2,pen);c.drawLine(19,24,19,29,pen);c.drawLine(14,29,24,29,pen);}c.restore();}
    }
    private final class ConnectionMotif extends View {
        private final android.graphics.Paint pen=new android.graphics.Paint(3);
        ConnectionMotif(Context c){super(c);setContentDescription("Your PC, your hub, your phone");}
        @Override protected void onDraw(android.graphics.Canvas c){super.onDraw(c);float y=dp(16);float[] x={getWidth()*.16f,getWidth()*.5f,getWidth()*.84f};pen.setColor(Color.rgb(88,91,115));pen.setStrokeWidth(dp(1));c.drawLine(x[0],y,x[2],y,pen);for(float n:x){pen.setColor(Color.rgb(48,52,72));pen.setStyle(android.graphics.Paint.Style.FILL);c.drawCircle(n,y,dp(14),pen);pen.setColor(Color.rgb(163,153,255));pen.setStyle(android.graphics.Paint.Style.STROKE);c.drawCircle(n,y,dp(5),pen);}pen.setStyle(android.graphics.Paint.Style.FILL);pen.setTextSize(dp(10));pen.setTextAlign(android.graphics.Paint.Align.CENTER);pen.setColor(Color.rgb(190,194,209));String[] names={"Your PC","Your hub","Your phone"};for(int i=0;i<3;i++)c.drawText(names[i],x[i],dp(52),pen);}
    }

}
