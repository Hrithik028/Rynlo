using System.Drawing.Drawing2D;
using System.Text.Json;

namespace RelayDesktop;

internal static class Palette {
    public static bool Dark { get; set; }
    static Color Pick(string light,string dark)=>ColorTranslator.FromHtml(Dark?dark:light);
    public static Color Canvas=>Pick("#F5F6FA","#10141D");
    public static Color Surface=>Pick("#FFFFFF","#191F2B");
    public static Color Soft=>Pick("#ECEEF5","#252D3C");
    public static Color Ink=>Pick("#242938","#F1F3FA");
    public static Color Muted=>Pick("#5E687B","#B3BED1");
    public static Color Border=>Pick("#BAC2D2","#57647C");
    public static Color Accent=>Pick("#6046C6","#B3A4FF");
    public static Color OnAccent=>Dark?ColorTranslator.FromHtml("#1D163A"):Color.White;
    public static Color Selected=>Pick("#EAE4FF","#373052");
    public static Color Success=>Pick("#216A51","#8ADAB9");
    public static Color Error=>Pick("#AC2F49","#FFB0C0");
}

internal sealed partial class RelayForm {
    readonly System.Windows.Forms.Timer appearanceTimer=new(){Interval=1200};
    bool readingAppearance, statusError, selectedPc;
    void StartAppearanceSync(){
        appearanceTimer.Tick+=async(_,_)=>{
            if(readingAppearance || !web.Visible || web.CoreWebView2==null || !Trusted(web.Source?.ToString()??""))return;
            readingAppearance=true;
            try{
                var result=await web.ExecuteScriptAsync("document.documentElement.dataset.theme || ''");
                var theme=JsonSerializer.Deserialize<string>(result);
                if((theme is "light" or "dark") && Palette.Dark!=(theme=="dark"))ApplyShellTheme(theme=="dark");
            }catch(Exception){}finally{readingAppearance=false;}
        };
        appearanceTimer.Start();
        FormClosed+=(_,_)=>appearanceTimer.Dispose();
    }
    void ApplyShellTheme(bool dark){
        Palette.Dark=dark;
        void Paint(Control c){
            if(c==web){web.DefaultBackgroundColor=Palette.Canvas;return;}
            // Layout containers must inherit their parent's surface. Painting them
            // independently leaves visible rectangles behind otherwise transparent text.
            c.BackColor=c==this || c==welcome || c is ConnectionDiagram?Palette.Canvas:
                c is Label || (c is FlowLayoutPanel && c!=settings) || c is TableLayoutPanel?Color.Transparent:Palette.Surface;
            if(c is TextBox t){t.BorderStyle=BorderStyle.FixedSingle;t.BackColor=t.ReadOnly?Palette.Soft:Palette.Surface;t.ForeColor=t.ReadOnly?Palette.Muted:Palette.Ink;}
            else if(c is Label l)l.ForeColor=Equals(l.Tag,"accent")?Palette.Accent:l.Font.Bold?Palette.Ink:Palette.Muted;
            else c.ForeColor=Palette.Ink;
            if(c is SoftButton b){b.Primary=b==start;b.Invalidate();}
            foreach(Control child in c.Controls)Paint(child);
            c.Invalidate();
        }
        Paint(this);SelectSection(selectedPc);UpdateStatusColours();
    }
    void UpdateStatusColours(){status.ForeColor=statusError?Palette.Error:Palette.Muted;badge.ForeColor=statusError?Palette.Error:connected?Palette.Success:Palette.Muted;}
}

internal sealed class AccessCheckBox:CheckBox {
    public AccessCheckBox(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
        int size=Math.Max(16,(int)(16*DeviceDpi/96f));var box=new Rectangle(1,(Height-size)/2,size,size);
        using var fill=new SolidBrush(Checked&&Enabled?Palette.Accent:Palette.Soft);g.FillRectangle(fill,box);
        using var border=new Pen(Palette.Border);g.DrawRectangle(border,box);
        if(Checked){using var check=new Pen(Enabled?Palette.OnAccent:Palette.Muted,2);g.DrawLines(check,new[]{new Point(box.Left+3,box.Top+size/2),new Point(box.Left+size/2-1,box.Bottom-4),new Point(box.Right-3,box.Top+4)});}
        TextRenderer.DrawText(g,Text,Font,new Rectangle(size+7,0,Math.Max(0,Width-size-7),Height),Enabled?Palette.Ink:Palette.Muted,TextFormatFlags.VerticalCenter|TextFormatFlags.Left|TextFormatFlags.NoPrefix);
        if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,ClientRectangle,Palette.Accent,BackColor);
    }
}
