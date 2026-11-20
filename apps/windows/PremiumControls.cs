using System.Drawing.Drawing2D;
namespace RelayDesktop;
internal sealed partial class RelayForm {
    void ApplyPremiumLook(Control side,Control actions,Control header){
        foreach(Control c in header.Controls)if(c is Label l){if(l.Text=="Rynlo")l.Left=66;if(l.Text=="Your workspace. Anywhere.")l.Left=68;}
        header.Controls.Add(new RelayMark{Location=new(25,21),Size=new(29,29)});
        ApplyShellTheme(Palette.Dark);StartAppearanceSync();
    }
}
internal sealed class SoftButton:Button {
    public bool Primary;
    public bool Selected;
    bool hover,pressed;
    public SoftButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);}
    protected override void OnMouseEnter(EventArgs e){hover=true;Invalidate();base.OnMouseEnter(e);}
    protected override void OnMouseLeave(EventArgs e){hover=pressed=false;Invalidate();base.OnMouseLeave(e);}
    protected override void OnMouseDown(MouseEventArgs e){pressed=true;Invalidate();base.OnMouseDown(e);}
    protected override void OnMouseUp(MouseEventArgs e){pressed=false;Invalidate();base.OnMouseUp(e);}
    protected override void OnPaint(PaintEventArgs e){
        var fill=!Enabled?Palette.Soft:Primary?Palette.Accent:Selected?Palette.Selected:hover||pressed?Palette.Soft:Palette.Surface;
        var ink=!Enabled?Palette.Muted:Primary?Palette.OnAccent:Selected?Palette.Accent:Palette.Ink;
        e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;e.Graphics.Clear(Parent?.BackColor??Palette.Surface);
        using var shape=new GraphicsPath();int d=16;shape.AddArc(1,1,d,d,180,90);shape.AddArc(Width-d-2,1,d,d,270,90);shape.AddArc(Width-d-2,Height-d-2,d,d,0,90);shape.AddArc(1,Height-d-2,d,d,90,90);shape.CloseFigure();
        using var brush=new SolidBrush(fill);e.Graphics.FillPath(brush,shape);
        using var pen=new Pen(Palette.Border);if(!Primary||!Enabled)e.Graphics.DrawPath(pen,shape);
        TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,ink,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
        if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(e.Graphics,new Rectangle(5,5,Width-10,Height-10),ink,fill);
    }
    protected override void OnResize(EventArgs e){base.OnResize(e);if(Width<24 || Height<24)return;using var p=new GraphicsPath();int d=18;p.AddArc(0,0,d,d,180,90);p.AddArc(Width-d,0,d,d,270,90);p.AddArc(Width-d,Height-d,d,d,0,90);p.AddArc(0,Height-d,d,d,90,90);p.CloseFigure();var old=Region;Region=new Region(p);old?.Dispose();}
}
internal sealed class RelayMark:Control {
    readonly Image logo;
    public RelayMark(){DoubleBuffered=true;BackColor=Palette.Surface;using var source=typeof(RelayMark).Assembly.GetManifestResourceStream("Rynlo.Mark.png")!;using var image=Image.FromStream(source);logo=new Bitmap(image);}
    protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);e.Graphics.InterpolationMode=InterpolationMode.HighQualityBicubic;e.Graphics.DrawImage(logo,ClientRectangle);}
    protected override void Dispose(bool disposing){if(disposing)logo.Dispose();base.Dispose(disposing);}
}
internal sealed class ConnectionDiagram:Control {
    public ConnectionDiagram(){DoubleBuffered=true;SetStyle(ControlStyles.ResizeRedraw,true);Height=106;BackColor=Palette.Canvas;AccessibleName="Your PC, your hub, your phone. A conceptual connection diagram.";}
    protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;int y=30;int[] xs={Width/6,Width/2,Width*5/6};using var line=new Pen(Palette.Border,1.5f){DashStyle=DashStyle.Dot};g.DrawLine(line,xs[0]+30,y,xs[2]-30,y);using var pen=new Pen(Palette.Accent,1.8f);using var fill=new SolidBrush(Palette.Surface);using var border=new Pen(Palette.Border);using var ink=new SolidBrush(Palette.Muted);using var font=new Font("Segoe UI",9,FontStyle.Regular);var format=new StringFormat{Alignment=StringAlignment.Center};
        foreach(int x in xs){g.FillEllipse(fill,x-27,y-27,54,54);g.DrawEllipse(border,x-27,y-27,54,54);}
        g.DrawRectangle(pen,xs[0]-13,y-10,26,17);g.DrawLine(pen,xs[0],y+7,xs[0],y+14);g.DrawLine(pen,xs[0]-8,y+14,xs[0]+8,y+14);
        g.DrawPolygon(pen,new[]{new Point(xs[1],y-13),new Point(xs[1]+12,y-6),new Point(xs[1]+12,y+7),new Point(xs[1],y+14),new Point(xs[1]-12,y+7),new Point(xs[1]-12,y-6)});
        g.DrawRectangle(pen,xs[2]-8,y-14,16,28);g.DrawLine(pen,xs[2]-3,y+10,xs[2]+3,y+10);
        string[] labels={"Your PC","Your hub","Your phone"};for(int i=0;i<3;i++)g.DrawString(labels[i],font,ink,xs[i],y+36,format);
    }
}
internal sealed class BufferedFlowPanel:FlowLayoutPanel {
    public BufferedFlowPanel(){DoubleBuffered=true;SetStyle(ControlStyles.ResizeRedraw,true);}
#pragma warning disable WFO5001 // Native scrollbar theming, opted in with SetColorMode at startup.
    protected override CreateParams CreateParams {get{SetStyle(ControlStyles.ApplyThemingImplicitly,true);return base.CreateParams;}}
#pragma warning restore WFO5001
}
