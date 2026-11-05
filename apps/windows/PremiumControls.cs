using System.Drawing.Drawing2D;
namespace RelayDesktop;
internal sealed partial class RelayForm {
    void ApplyPremiumLook(Control side,Control actions,Control header){
        var graphite=Color.FromArgb(32,35,48);var soft=Color.FromArgb(177,182,201);
        void Tint(Control c){c.BackColor=graphite;if(c is TextBox t){t.BackColor=Color.FromArgb(44,48,64);t.ForeColor=Color.FromArgb(241,242,248);t.BorderStyle=BorderStyle.FixedSingle;return;}if(c is Button b){b.BackColor=b==start?Accent:Color.FromArgb(44,48,64);b.ForeColor=Color.FromArgb(242,243,250);b.FlatAppearance.BorderColor=Color.FromArgb(63,68,86);return;}if(c is Label l)l.ForeColor=l.Font.Bold?Color.FromArgb(239,240,247):soft;if(c is CheckBox)c.ForeColor=Color.FromArgb(239,240,247);foreach(Control child in c.Controls)Tint(child);}
        Tint(side);Tint(actions);modeHint.ForeColor=soft;
        foreach(Control c in header.Controls)if(c is Label l){if(l.Text=="Rynlo")l.Left=66;if(l.Text=="Your workspace. Anywhere.")l.Left=68;}
        header.Controls.Add(new RelayMark{Location=new(25,21),Size=new(29,29)});
    }
}
internal sealed class SoftButton:Button {
    protected override void OnResize(EventArgs e){base.OnResize(e);if(Width<24 || Height<24)return;using var p=new GraphicsPath();int d=18;p.AddArc(0,0,d,d,180,90);p.AddArc(Width-d,0,d,d,270,90);p.AddArc(Width-d,Height-d,d,d,0,90);p.AddArc(0,Height-d,d,d,90,90);p.CloseFigure();var old=Region;Region=new Region(p);old?.Dispose();}
}
internal sealed class RelayMark:Control {
    readonly Image logo;
    public RelayMark(){DoubleBuffered=true;BackColor=Color.White;using var source=typeof(RelayMark).Assembly.GetManifestResourceStream("Rynlo.Mark.png")!;using var image=Image.FromStream(source);logo=new Bitmap(image);}
    protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);e.Graphics.InterpolationMode=InterpolationMode.HighQualityBicubic;e.Graphics.DrawImage(logo,ClientRectangle);}
    protected override void Dispose(bool disposing){if(disposing)logo.Dispose();base.Dispose(disposing);}
}
internal sealed class ConnectionDiagram:Control {
    public ConnectionDiagram(){DoubleBuffered=true;Height=106;BackColor=Color.FromArgb(248,247,244);AccessibleName="Your PC, your hub, your phone. A conceptual connection diagram.";}
    protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;int y=30;int[] xs={Width/6,Width/2,Width*5/6};using var line=new Pen(Color.FromArgb(207,203,226),1.5f){DashStyle=DashStyle.Dot};g.DrawLine(line,xs[0]+30,y,xs[2]-30,y);using var pen=new Pen(Color.FromArgb(113,100,232),1.8f);using var fill=new SolidBrush(Color.White);using var border=new Pen(Color.FromArgb(229,225,236));using var ink=new SolidBrush(Color.FromArgb(81,79,96));using var font=new Font("Segoe UI",9,FontStyle.Regular);var format=new StringFormat{Alignment=StringAlignment.Center};
        foreach(int x in xs){g.FillEllipse(fill,x-27,y-27,54,54);g.DrawEllipse(border,x-27,y-27,54,54);}
        g.DrawRectangle(pen,xs[0]-13,y-10,26,17);g.DrawLine(pen,xs[0],y+7,xs[0],y+14);g.DrawLine(pen,xs[0]-8,y+14,xs[0]+8,y+14);
        g.DrawPolygon(pen,new[]{new Point(xs[1],y-13),new Point(xs[1]+12,y-6),new Point(xs[1]+12,y+7),new Point(xs[1],y+14),new Point(xs[1]-12,y+7),new Point(xs[1]-12,y-6)});
        g.DrawRectangle(pen,xs[2]-8,y-14,16,28);g.DrawLine(pen,xs[2]-3,y+10,xs[2]+3,y+10);
        string[] labels={"Your PC","Your hub","Your phone"};for(int i=0;i<3;i++)g.DrawString(labels[i],font,ink,xs[i],y+36,format);
    }
}
