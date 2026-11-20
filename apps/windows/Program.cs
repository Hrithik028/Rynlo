using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace RelayDesktop;
internal static class Program {
    [STAThread] static void Main() {
        Velopack.VelopackApp.Build().SetAutoApplyOnStartup(false).Run();
        ApplicationConfiguration.Initialize();
        // .NET 9's opt-in native theme keeps window chrome and scrollbars in
        // the Windows colour scheme; our content palette remains hub-controlled.
#pragma warning disable WFO5001
        Application.SetColorMode(SystemColorMode.System);
#pragma warning restore WFO5001
        Application.Run(new RelayForm());
    }
}
internal sealed record Settings(string Hub="",string Root="",bool Coding=false,bool Desktop=false,bool Shell=false,bool Local=false);
internal sealed partial class RelayForm : Form {
    readonly string data = Environment.GetEnvironmentVariable("RELAY_APP_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Relay");
    Process? runtime; bool closing, stopping, starting, connected, agentReady, webReady; string origin=""; bool isLocal;
    public RelayForm() {
        try{using var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");Palette.Dark=key?.GetValue("AppsUseLightTheme") is int light && light==0;}catch{}
        BuildShell();
        local.CheckedChanged+=(_,_)=>UpdateMode();
        start.Click+=async(_,_)=>await StartRelay(); stop.Click+=async(_,_)=>await StopRelay();
        FormClosing+=async(_,e)=>{if(closing)return;e.Cancel=true;closing=true;await StopRelay();web.Dispose();Close();};
        Directory.CreateDirectory(data);
        try {var s=JsonSerializer.Deserialize<Settings>(File.ReadAllText(Path.Combine(data,"settings.json")));if(s!=null){hub.Text=s.Hub;root.Text=s.Root;coding.Checked=s.Coding;desktop.Checked=s.Desktop;shell.Checked=s.Shell;local.Checked=s.Local;}}catch(Exception){}
        if(string.IsNullOrWhiteSpace(root.Text))root.Text=Directory.Exists(@"D:\Project")?@"D:\Project":Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        if(string.IsNullOrWhiteSpace(hub.Text))hub.Text=DefaultHub;
        UpdateMode();
        StartNativeUpdates();
    }
    static string Normalize(string value) {
        if(!Uri.TryCreate(value.Trim(),UriKind.Absolute,out var u)||u.Scheme!="https"||u.UserInfo!=""||u.AbsolutePath!="/"||u.Query!=""||u.Fragment!=""||u.Port<1)throw new Exception("Enter only an HTTPS hub address, such as https://relay.example.com");
        return u.GetLeftPart(UriPartial.Authority);
    }
    bool Trusted(string value) => Uri.TryCreate(value,UriKind.Absolute,out var u) && u.UserInfo=="" && u.GetLeftPart(UriPartial.Authority).Equals(origin,StringComparison.OrdinalIgnoreCase);
    void Ui(Action action) {if(!IsDisposed && IsHandleCreated)BeginInvoke(action);}
    async Task InitWeb(string selected) {
        if(web.CoreWebView2==null){
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"browser"));await web.EnsureCoreWebView2Async(env);
            var c=web.CoreWebView2!;c.Settings.AreDevToolsEnabled=false;c.Settings.IsStatusBarEnabled=false;c.Settings.AreDefaultContextMenusEnabled=false;c.Settings.IsWebMessageEnabled=false;c.Settings.AreHostObjectsAllowed=false;c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
            c.NavigationStarting+=(_,e)=>{if(!Trusted(e.Uri))e.Cancel=true;};
            c.NewWindowRequested+=(_,e)=>{e.Handled=true;if(Uri.TryCreate(e.Uri,UriKind.Absolute,out var u)&&u.Scheme=="https"&&MessageBox.Show(this,"Open this link in your browser?\n"+u,"External link",MessageBoxButtons.YesNo)==DialogResult.Yes)Process.Start(new ProcessStartInfo(u.ToString()){UseShellExecute=true});};
            c.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            c.DownloadStarting+=(_,e)=>e.Cancel=true;
            c.ServerCertificateErrorDetected+=(_,e)=>e.Action=CoreWebView2ServerCertificateErrorAction.Cancel;
            c.ProcessFailed+=(_,_)=>{webReady=false;connected=false;ShowWelcome();SetStatus("The app view stopped. Restart the connection to reopen it.",true);};
            c.NavigationCompleted+=(_,e)=>{webReady=e.IsSuccess;if(e.IsSuccess && runtime!=null){connectionToggle.Enabled=true;web.Visible=true;welcome.Visible=false;workspaces.Enabled=pcAccess.Enabled=true;UpdateConnectionStatus();}else if(!e.IsSuccess && runtime!=null){connected=false;ShowWelcome();SetStatus("The hub could not load. Check its address and restart the connection.",true);}};
            c.SourceChanged+=(_,_)=>SelectSection(web.Source?.Fragment=="#desktop");
        }
        if(origin!="" && origin!=selected)web.CoreWebView2!.CookieManager.DeleteAllCookies();
        origin=selected;
    }
    async Task StartRelay() {
        if(runtime!=null || starting)return;
        starting=true;agentReady=false;webReady=false;connected=false;SetRunning(true);stop.Enabled=false;
        start.Enabled=false;lastError="";SetStatus("Starting your connection…");
        try {
            isLocal=local.Checked;var chosen=isLocal?"http://127.0.0.1:8788":Normalize(hub.Text);
            if(!Directory.Exists(root.Text))throw new Exception("Choose an existing project folder.");
            var executable=Path.Combine(AppContext.BaseDirectory,"runtime","relay-runtime.exe");if(!File.Exists(executable))throw new Exception("The connection runtime is missing. Reinstall Rynlo.");
            await InitWeb(chosen);
            if(closing)return;
            string pairingCode=pair.Text;
            if(!isLocal){
                connectionLogin=new CancellationTokenSource(TimeSpan.FromSeconds(310));
                pairingCode=await SignInAndPair(chosen,connectionLogin.Token);
                connectionLogin.Token.ThrowIfCancellationRequested();
            }
            if(closing)return;
            File.WriteAllText(Path.Combine(data,"settings.json"),JsonSerializer.Serialize(new Settings(hub.Text,root.Text,coding.Checked,desktop.Checked,shell.Checked,isLocal)));
            var p=new Process{StartInfo=new(executable){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,WorkingDirectory=AppContext.BaseDirectory},EnableRaisingEvents=true};
            // Discover the user's installed Codex desktop CLI without bundling their account or settings.
            var codex=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","OpenAI","Codex","bin");if(Directory.Exists(codex))p.StartInfo.Environment["PATH"]=codex+Path.PathSeparator+Environment.GetEnvironmentVariable("PATH");
            runtime=p;
            p.OutputDataReceived+=(_,e)=>{if(e.Data is not string line)return;if(line.StartsWith("RELAY_READY ")){var ready=JsonDocument.Parse(line[12..]);var cookie=ready.RootElement.GetProperty("cookie").GetString()??"";Ui(()=>{if(runtime!=p || stopping)return;agentReady=true;if(cookie.StartsWith("relay_session=")){var c=web.CoreWebView2.CookieManager.CreateCookie("relay_session",cookie[14..],"127.0.0.1","/");c.IsHttpOnly=true;c.SameSite=CoreWebView2CookieSameSiteKind.Strict;web.CoreWebView2.CookieManager.AddOrUpdateCookie(c);}web.CoreWebView2.Navigate(origin+"/#ai");SetStatus("Opening your workspace…");});}else if(line.StartsWith("RELAY_CONNECTION ")){var update=JsonDocument.Parse(line[17..]);var online=update.RootElement.GetProperty("connected").GetBoolean();var message=update.RootElement.GetProperty("message").GetString()??"";Ui(()=>{if(runtime!=p||stopping)return;agentReady=online;UpdateConnectionStatus(message);});}else if(line.StartsWith("RELAY_ERROR "))Ui(()=>{lastError=line[12..];SetStatus(lastError,true);});};
            p.ErrorDataReceived+=(_,e)=>{}; // Runtime errors are returned as bounded, non-secret messages on stdout.
            p.Exited+=(_,_)=>Ui(()=>{if(runtime==p && !stopping){runtime=null;agentReady=false;webReady=false;connected=false;ShowWelcome();SetStatus(string.IsNullOrEmpty(lastError)?"Connection ended. Check your hub and reconnect.":lastError,true);SetRunning(false);p.Dispose();}});
            if(!p.Start())throw new Exception("Could not start the PC runtime.");
            p.BeginOutputReadLine();p.BeginErrorReadLine();
            await p.StandardInput.WriteLineAsync(JsonSerializer.Serialize(new {state=data,origin=chosen,local=isLocal,root=root.Text,coding=coding.Checked,desktop=desktop.Checked,shell=shell.Checked,pair=pairingCode}));await p.StandardInput.FlushAsync();pair.Clear();SetRunning(true);SetStatus("Connecting to your hub…");
        } catch(WebView2RuntimeNotFoundException){await StopRelay();SetStatus("Install Microsoft Edge WebView2 Runtime, then reopen Rynlo. See the app guide.",true);}
        catch(OperationCanceledException){if(!closing){await StopRelay();SetStatus("Connection cancelled or expired. Click Connect to try again.");}}
        catch(Exception ex){var error=ex.Message;await StopRelay();SetStatus(error,true);}
        finally{connectionLogin?.Dispose();connectionLogin=null;starting=false;if(runtime==null&&!closing)SetRunning(false);}
    }
    void UpdateConnectionStatus(string message="") {
        connected=agentReady&&webReady;
        if(connected){if(connectionSidebar!=null)connectionSidebar.Visible=false;SetStatus("PC connected to "+(isLocal?"your local hub":new Uri(origin).Host));}
        else SetStatus(message.Length>0?message:agentReady?"PC connected. Loading your workspace...":"Waiting for the PC to reach the hub...",message.Length>0);
    }
    void SetRunning(bool running){start.Enabled=!running;start.Text=running?"Connecting / connected":"Connect";stop.Enabled=running;local.Enabled=!running;hub.ReadOnly=running||local.Checked;root.ReadOnly=running;browse.Enabled=!running;coding.Enabled=!running;desktop.Enabled=!running;shell.Enabled=!running;pair.ReadOnly=running||local.Checked;copyToken.Enabled=running&&isLocal;if(!running)workspaces.Enabled=pcAccess.Enabled=false;ApplyShellTheme(Palette.Dark);}
    async Task StopRelay(){
        connectionLogin?.Cancel();stopping=true;agentReady=false;webReady=false;connected=false;var p=runtime;
        if(web.CoreWebView2!=null && Trusted(web.Source?.ToString()??"")){try{await web.ExecuteScriptAsync("if(typeof remoteStop==='function')remoteStop('PC connection stopped.');");}catch(Exception){}}
        if(p!=null){try{if(!p.HasExited){await p.StandardInput.WriteLineAsync("stop");p.StandardInput.Close();using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(8));try{await p.WaitForExitAsync(timeout.Token);}catch(OperationCanceledException){p.Kill(true);await p.WaitForExitAsync();}}}catch(Exception){}finally{runtime=null;p.Dispose();}}
        SetRunning(false);stopping=false;ShowWelcome();SetStatus("Disconnected. Your PC is no longer accessible through this app.");
    }
}
