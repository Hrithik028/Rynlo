using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace RelayDesktop;
internal sealed partial class RelayForm {
    const string DefaultHub="https://relay-personal-hub.hrithik-jadhav.workers.dev";
    CancellationTokenSource? connectionLogin;

    async Task<string> SignInAndPair(string chosen,CancellationToken cancellation){
        var uri=new Uri(chosen);var cookies=new CookieContainer();
        using var handler=new HttpClientHandler{CookieContainer=cookies,AllowAutoRedirect=false};
        using var client=new HttpClient(handler){BaseAddress=uri,Timeout=TimeSpan.FromSeconds(20)};
        client.DefaultRequestHeaders.Add("X-Relay-Request","1");
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Rynlo-Windows/0.7.3");
        foreach(var saved in await web.CoreWebView2.CookieManager.GetCookiesAsync(chosen)){
            if(saved.Name=="relay_session"){
                var stored=new Cookie("relay_session",saved.Value,"/",uri.Host){Secure=true,HttpOnly=true};
                if(saved.Expires>DateTime.UtcNow)stored.Expires=saved.Expires;
                cookies.Add(uri,stored);
            }
        }
        using var current=await client.GetAsync("/api/state",cancellation);
        if(current.StatusCode==HttpStatusCode.Unauthorized){
            string secret=Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
            using var request=await PostConnection(client,"/api/connect/start",new{client=secret,kind="windows"},cancellation);
            string id=request.RootElement.GetProperty("id").GetString()!,code=request.RootElement.GetProperty("code").GetString()!;
            if(!System.Text.RegularExpressions.Regex.IsMatch(id,"^[a-f0-9]{24}$")||!System.Text.RegularExpressions.Regex.IsMatch(code,"^[0-9]{6}$"))throw new Exception("The hub returned an invalid connection request.");
            using var prompt=new Form{Text="Connect Rynlo",Size=new(490,390),MinimumSize=new(490,390),StartPosition=FormStartPosition.CenterParent,BackColor=Palette.Surface,ForeColor=Palette.Ink,Font=new("Segoe UI",10),MaximizeBox=false,MinimizeBox=false};
            var content=new BufferedFlowPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,Padding=new(24),AutoScroll=true};
            content.Controls.Add(Label("Approve this Windows app",18,true));
            var host=Label(uri.Host,10);host.MaximumSize=new(400,0);content.Controls.Add(host);
            var number=Label(code,34,true);number.ForeColor=Palette.Accent;number.Margin=new(0,16,0,12);content.Controls.Add(number);
            var instruction=Label("Open your hub in a signed-in browser. Match this number and choose Approve device. This connects your workspace and pairs this PC.",10);instruction.MaximumSize=new(400,0);content.Controls.Add(instruction);
            var open=new SoftButton{Text="Open browser to approve",Width=400,Height=44,Primary=true,Margin=new(0,18,0,8)};
            open.Click+=(_,_)=>System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(chosen+"/#approve="+id){UseShellExecute=true});content.Controls.Add(open);
            var cancel=new SoftButton{Text="Cancel",Width=400,Height=38};cancel.Click+=(_,_)=>connectionLogin?.Cancel();content.Controls.Add(cancel);prompt.Controls.Add(content);
            bool finished=false;prompt.FormClosing+=(_,_)=>{if(!finished)connectionLogin?.Cancel();};prompt.Show(this);stop.Enabled=true;SetStatus("Approve "+code+" in your signed-in hub. No pairing code to copy.");
            try{
                while(true){
                    await Task.Delay(2500,cancellation);
                    using var result=await PostConnection(client,"/api/connect/poll",new{id,client=secret},cancellation);
                    if(result.RootElement.GetProperty("status").GetString()=="connected")break;
                }
            }finally{
                finished=true;prompt.Close();
                // Cancel is authenticated by the random requester secret. On success
                // the request has already been consumed, so this is a harmless 401.
                try{using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(3));using var cancelled=await client.PostAsJsonAsync("/api/connect/cancel",new{id,client=secret},timeout.Token);}catch{}
            }
        }else if(!current.IsSuccessStatusCode)throw new Exception("The hub could not verify your sign-in. Check its address and try again.");
        cancellation.ThrowIfCancellationRequested();
        var session=cookies.GetCookies(uri)["relay_session"]??throw new Exception("The hub did not return a sign-in session. Please connect again.");
        var cookie=web.CoreWebView2.CookieManager.CreateCookie("relay_session",session.Value,uri.Host,"/");cookie.IsHttpOnly=true;cookie.IsSecure=true;cookie.SameSite=CoreWebView2CookieSameSiteKind.Strict;
        if(session.Expires!=DateTime.MinValue)cookie.Expires=session.Expires.ToUniversalTime();
        web.CoreWebView2.CookieManager.AddOrUpdateCookie(cookie);
        using var pairing=await PostConnection(client,"/api/pair-code",new{},cancellation);
        return pairing.RootElement.GetProperty("code").GetString()??throw new Exception("The hub could not pair this PC.");
    }
    static async Task<JsonDocument> PostConnection(HttpClient client,string path,object body,CancellationToken cancellation){
        using var response=await client.PostAsJsonAsync(path,body,cancellation);
        var data=JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellation));
        if(!response.IsSuccessStatusCode){var message=data.RootElement.TryGetProperty("error",out var error)?error.GetString():"Could not connect to the hub.";data.Dispose();throw new Exception(message);}
        return data;
    }
}
