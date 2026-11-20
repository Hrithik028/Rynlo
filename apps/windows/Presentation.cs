using System.Drawing.Drawing2D;
using Microsoft.Web.WebView2.WinForms;

namespace RelayDesktop;
internal sealed partial class RelayForm {
    static Color Ink=>Palette.Ink; static Color Muted=>Palette.Muted; static Color Accent=>Palette.Accent; static Color Canvas=>Palette.Canvas; static Color Line=>Palette.Border;
    readonly WebView2 web=new(){Dock=DockStyle.Fill,Visible=false};
    readonly AccessCheckBox local=new(){Text="Local preview (advanced)",Checked=false,AutoSize=true};
    readonly TextBox hub=new(){PlaceholderText="https://relay.example.com",Width=278};
    readonly TextBox root=new(){Width=278};
    readonly TextBox pair=new(){PlaceholderText="One-time pairing code",Width=278,UseSystemPasswordChar=true};
    readonly AccessCheckBox coding=new(){Text="Codex & Claude",AutoSize=true};
    readonly AccessCheckBox desktop=new(){Text="PC screen & input",AutoSize=true};
    readonly AccessCheckBox shell=new(){Text="Shell tasks",AutoSize=true};
    readonly SoftButton start=new(){Text="Connect",Width=278,Height=44};
    readonly SoftButton stop=new(){Text="Disconnect",Width=132,Height=36,Enabled=false};
    readonly SoftButton copyToken=new(){Text="Copy owner token",Width=140,Height=36,Enabled=false};
    readonly SoftButton browse=new(){Text="Browse folders",Width=278,Height=34};
    readonly SoftButton workspaces=new(){Text="Workspaces",Width=126,Height=38,Enabled=false};
    readonly SoftButton pcAccess=new(){Text="PC access",Width=114,Height=38,Enabled=false};
    readonly Label status=new(){Text="Ready when you are. Choose your connection settings to begin.",AutoEllipsis=true,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft};
    readonly Label badge=new(){Text="●  NOT CONNECTED",AutoSize=true,ForeColor=Muted,Font=new("Segoe UI",9,FontStyle.Bold)};
    readonly Label modeHint=new(){AutoSize=true,MaximumSize=new(278,0),ForeColor=Muted};
    readonly FlowLayoutPanel remoteFields=new(){FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoSize=true,Width=278,Margin=new(0)};
    readonly BufferedFlowPanel welcome=new(){Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new(36),BackColor=Canvas};
    readonly BufferedFlowPanel settings=new(){Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new(20,8,20,12),BackColor=Color.White};
    Panel? connectionSidebar;
    readonly SoftButton connectionToggle=new(){Text="Connection",Width=120,Height=38,Enabled=false};
    string lastError="";
    void BuildShell(){
        AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);Font=new("Segoe UI",10);ForeColor=Ink;BackColor=Canvas;Text="Rynlo — Your workspace. Anywhere.";Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!);Size=new(1380,940);MinimumSize=new(1080,720);StartPosition=FormStartPosition.CenterScreen;
        var stage=new Panel{Dock=DockStyle.Fill,Padding=new(1,0,0,0),BackColor=Line};stage.Controls.Add(web);stage.Controls.Add(welcome);
        var side=new Panel{Dock=DockStyle.Left,Width=360,BackColor=Color.White};side.Controls.Add(settings);connectionSidebar=side;
        var actions=new BufferedFlowPanel{Dock=DockStyle.Bottom,Height=108,FlowDirection=FlowDirection.TopDown,WrapContents=false,Padding=new(20,8,20,12)};StyleButton(start,true);StyleButton(stop);StyleButton(copyToken);actions.Controls.Add(start);actions.Controls.Add(stop);actions.Controls.Add(copyToken);side.Controls.Add(actions);
        void LayoutSidebar(){
            int width=Math.Max(220,settings.ClientSize.Width-settings.Padding.Horizontal-SystemInformation.VerticalScrollBarWidth-2);
            foreach(Control c in settings.Controls){if(c is TextBox || c==browse || c==remoteFields)c.Width=width;if(c is Label l)l.MaximumSize=new(width-l.Margin.Left,0);}
            foreach(Control c in remoteFields.Controls){if(c is TextBox)c.Width=width;if(c is Label l)l.MaximumSize=new(width,0);}
            modeHint.MaximumSize=new(width,0);
            foreach(Control c in actions.Controls)c.Width=actions.ClientSize.Width-actions.Padding.Horizontal;
            copyToken.Visible=local.Checked;
            actions.Height=actions.Padding.Vertical+start.Height+start.Margin.Vertical+stop.Height+stop.Margin.Vertical+(copyToken.Visible?copyToken.Height+copyToken.Margin.Vertical:0);
        }
        settings.SizeChanged+=(_,_)=>LayoutSidebar();actions.SizeChanged+=(_,_)=>LayoutSidebar();local.CheckedChanged+=(_,_)=>LayoutSidebar();
        var header=new Panel{Dock=DockStyle.Top,Height=88,BackColor=Color.White,Padding=new(24,12,24,12)};
        var brand=Label("Rynlo",27,true);brand.Location=new(24,8);header.Controls.Add(brand);var tagline=Label("Your workspace. Anywhere.",7);tagline.ForeColor=Muted;tagline.Location=new(26,65);header.Controls.Add(tagline);
        var navigation=new FlowLayoutPanel{Location=new(374,24),AutoSize=true,WrapContents=false};StyleButton(workspaces);StyleButton(pcAccess);navigation.Controls.Add(workspaces);navigation.Controls.Add(pcAccess);StyleButton(connectionToggle);navigation.Controls.Add(connectionToggle);connectionToggle.Click+=(_,_)=>{if(connectionSidebar!=null)connectionSidebar.Visible=!connectionSidebar.Visible;};header.Controls.Add(navigation);
        header.Controls.Add(badge);header.Resize+=(_,_)=>badge.Location=new(Math.Max(640,header.ClientSize.Width-badge.PreferredWidth-26),35);
        var footer=new Panel{Dock=DockStyle.Bottom,Height=52,Padding=new(24,0,24,0),BackColor=Color.White};footer.Controls.Add(status);nativeUpdateButton.Dock=DockStyle.Right;nativeUpdateButton.Width=215;StyleButton(nativeUpdateButton);footer.Controls.Add(nativeUpdateButton);
        Controls.Add(stage);Controls.Add(side);Controls.Add(footer);Controls.Add(header);
        AddSection("01", "Connection");Add(local);Add(modeHint);
        AddTo(remoteFields,Label("Hub address",9,true));AddTo(remoteFields,hub);AddTo(remoteFields,Hint("Click Connect, then approve the matching number in your signed-in hub. No pairing code to copy."));Add(remoteFields);
        AddSection("02", "Project folder");Add(Hint("Only projects inside this folder are discovered."));Add(root);StyleButton(browse);Add(browse);
        browse.Click+=(_,_)=>{using var picker=new FolderBrowserDialog{Description="Choose the projects Rynlo can access",UseDescriptionForTitle=true,InitialDirectory=root.Text};if(picker.ShowDialog(this)==DialogResult.OK)root.Text=picker.SelectedPath;};
        AddSection("03", "Access on this PC");AddPermission(coding,"Read sessions and review coding requests.");AddPermission(desktop,"View and control the unlocked desktop.");AddPermission(shell,"Run commands after your approval.");
        Add(Hint("You choose what is enabled. Close Rynlo or disconnect to stop access."));
        copyToken.Click+=(_,_)=>{var p=Path.Combine(data,"hub","owner-token");if(runtime is {HasExited:false} && isLocal && File.Exists(p)){Clipboard.SetText(File.ReadAllText(p).Trim());SetStatus("Owner token copied. Keep it private.");}};
        workspaces.Click+=(_,_)=>NavigateSection(false);pcAccess.Click+=(_,_)=>NavigateSection(true);
        foreach(var check in new[]{local,coding,desktop,shell})check.UseMnemonic=false;
        BuildWelcome();ApplyPremiumLook(side,actions,header);LayoutSidebar();
    }
    static Label Label(string text,int size=10,bool bold=false)=>new(){Text=text,UseMnemonic=false,AutoSize=true,Font=new("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular),ForeColor=Ink,BackColor=Color.Transparent};
    static Label Hint(string text)=>new(){Text=text,AutoSize=true,MaximumSize=new(278,0),ForeColor=Muted,Font=new("Segoe UI",9),Margin=new(0,0,0,10)};
    void Add(Control c){c.Margin=new(0,4,0,8);settings.Controls.Add(c);}
    static void AddTo(FlowLayoutPanel panel,Control c){c.Margin=new(0,4,0,8);panel.Controls.Add(c);}
    void AddSection(string n,string title){var l=Label(n+"   "+title,11,true);l.Margin=new(0,18,0,10);settings.Controls.Add(l);}
    void AddPermission(CheckBox box,string detail){box.Font=new("Segoe UI",10,FontStyle.Bold);Add(box);var hint=Hint(detail);hint.Margin=new(23,0,0,10);hint.MaximumSize=new(255,0);settings.Controls.Add(hint);}
    static void StyleButton(Button b,bool primary=false){b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=primary?0:1;b.FlatAppearance.BorderColor=Line;b.BackColor=primary?Accent:Color.White;b.ForeColor=primary?Color.White:Ink;b.Font=new("Segoe UI",10,primary?FontStyle.Bold:FontStyle.Regular);b.Cursor=Cursors.Hand;b.Margin=new(0,4,6,4);b.UseVisualStyleBackColor=false;}
    void UpdateMode(){remoteFields.Visible=!local.Checked;hub.ReadOnly=pair.ReadOnly=runtime!=null||local.Checked;modeHint.Text=local.Checked?"Preview on this PC. A hosted hub connects your phone across networks.":"Your hub is saved. Connect and approve once to start.";}
    void SetStatus(string message,bool error=false){statusError=error;status.Text=message;status.ForeColor=error?Color.FromArgb(160,57,67):Muted;badge.Text=error?"●  NEEDS ATTENTION":connected?"●  CONNECTED":runtime!=null||starting?"●  CONNECTING":"●  NOT CONNECTED";badge.ForeColor=error?Color.FromArgb(160,57,67):connected?Color.FromArgb(29,119,94):Muted;if(badge.Parent!=null)badge.Location=new(Math.Max(640,badge.Parent.ClientSize.Width-badge.PreferredWidth-26),35);UpdateStatusColours();}
    void NavigateSection(bool pc){if(runtime!=null && web.CoreWebView2!=null){web.CoreWebView2.Navigate(origin+(pc?"/#desktop":"/#ai"));SelectSection(pc);}}
    void SelectSection(bool pc){selectedPc=pc;workspaces.Selected=!pc;pcAccess.Selected=pc;workspaces.Invalidate();pcAccess.Invalidate();}
    void ShowWelcome(){connected=false;connectionToggle.Enabled=false;if(connectionSidebar!=null)connectionSidebar.Visible=true;web.Visible=false;welcome.Visible=true;workspaces.Enabled=pcAccess.Enabled=false;}
    void BuildWelcome(){
        var eyebrow=Label("ONE CONNECTION. TWO WAYS TO WORK.",9,true);eyebrow.ForeColor=Accent;eyebrow.Tag="accent";eyebrow.Margin=new(0,18,0,18);welcome.Controls.Add(eyebrow);
        var title=Label("Your workspace.\nWithout the distance.",30,true);title.Margin=new(0,0,0,16);welcome.Controls.Add(title);
        var intro=Label("Keep building from wherever you are. Connect this PC to Rynlo, then pick up your work from your phone.",12);intro.ForeColor=Muted;intro.MaximumSize=new(620,0);intro.Margin=new(0,0,0,28);welcome.Controls.Add(intro);
        var diagram=new ConnectionDiagram{Margin=new(0,0,0,18)};welcome.Controls.Add(diagram);
        var cards=new TableLayoutPanel{Height=174,ColumnCount=2,RowCount=1,Margin=new(0,0,0,24)};cards.ColumnStyles.Add(new(SizeType.Percent,50));cards.ColumnStyles.Add(new(SizeType.Percent,50));
        cards.Controls.Add(Feature("01 / WORKSPACES","Codex & Claude","Read your sessions, send instructions, and review requests before they run."),0,0);cards.Controls.Add(Feature("02 / PC ACCESS","Your desktop, anywhere","See your screen and use touch controls when PC access is enabled."),1,0);welcome.Controls.Add(cards);
        var steps=new BufferedFlowPanel{FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoSize=true,Margin=new(0,0,0,18),Padding=new(0,8,0,8)};
        var heading=Label("Make it yours in three steps",12,true);heading.Margin=new(0,0,0,10);steps.Controls.Add(heading);
        foreach(var text in new[]{"1  Choose a local or hosted hub","2  Select your project folder and access","3  Start the connection"}){var line=Label(text,10);line.Margin=new(0,0,0,6);steps.Controls.Add(line);}welcome.Controls.Add(steps);
        var note=Label("Keep this PC awake to use its workspaces and desktop from your phone.",9);note.ForeColor=Muted;note.Margin=new(0,0,0,20);welcome.Controls.Add(note);
        bool layingOut=false;
        void LayoutContent(){
            if(layingOut)return;layingOut=true;
            try{
                int width=Math.Max(240,Math.Min((int)(1060*DeviceDpi/96f),welcome.ClientSize.Width-welcome.Padding.Horizontal-SystemInformation.VerticalScrollBarWidth-4));
                title.MaximumSize=new(width,0);cards.Width=diagram.Width=steps.Width=width;intro.MaximumSize=new(Math.Min(width,(int)(660*DeviceDpi/96f)),0);note.MaximumSize=new(width,0);
                bool stacked=width<680*DeviceDpi/96f;
                cards.SuspendLayout();cards.ColumnCount=stacked?1:2;cards.RowCount=stacked?2:1;cards.ColumnStyles.Clear();cards.RowStyles.Clear();
                cards.ColumnStyles.Add(new(SizeType.Percent,stacked?100:50));if(!stacked)cards.ColumnStyles.Add(new(SizeType.Percent,50));
                int maxHeight=0,totalHeight=0;
                for(int i=0;i<cards.Controls.Count;i++){
                    var card=(RoundedCard)cards.Controls[i];cards.SetCellPosition(card,new TableLayoutPanelCellPosition(stacked?0:i,stacked?i:0));
                    card.Margin=new(0,0,!stacked&&i==0?12:0,stacked?12:0);
                    int cardWidth=(stacked?width:width/2)-card.Margin.Horizontal;
                    var flow=(FlowLayoutPanel)card.Controls[0];int available=Math.Max(100,cardWidth-card.Padding.Horizontal-4);int height=card.Padding.Vertical;
                    foreach(Control c in flow.Controls){c.MaximumSize=new(available,0);height+=c.GetPreferredSize(new Size(available,0)).Height+c.Margin.Vertical;}
                    height+=8;maxHeight=Math.Max(maxHeight,height);totalHeight+=height+card.Margin.Vertical;
                    if(stacked)cards.RowStyles.Add(new(SizeType.Absolute,height+card.Margin.Vertical));
                }
                cards.Height=stacked?totalHeight:maxHeight;cards.ResumeLayout(true);
                foreach(Control c in steps.Controls)c.MaximumSize=new(width,0);
                welcome.Invalidate(true);
            }finally{layingOut=false;}
        }
        welcome.SizeChanged+=(_,_)=>LayoutContent();Shown+=(_,_)=>LayoutContent();LayoutContent();
    }
    static RoundedCard Feature(string category,string title,string description){var card=new RoundedCard{Dock=DockStyle.Fill,Padding=new(20),Margin=new(0,0,12,0)};var flow=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,BackColor=Color.Transparent};var tag=Label(category,8,true);tag.ForeColor=Accent;tag.Tag="accent";tag.Margin=new(0,0,0,14);var name=Label(title,15,true);name.Margin=new(0,0,0,10);var detail=Label(description,10);detail.ForeColor=Muted;flow.Controls.Add(tag);flow.Controls.Add(name);flow.Controls.Add(detail);flow.Resize+=(_,_)=>{name.MaximumSize=detail.MaximumSize=new(Math.Max(100,flow.ClientSize.Width-4),0);};card.Controls.Add(flow);return card;}
}
internal sealed class RoundedCard:Panel {
    public RoundedCard(){DoubleBuffered=true;SetStyle(ControlStyles.ResizeRedraw,true);BackColor=Color.White;}
    protected override void OnPaint(PaintEventArgs e){e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;var r=new Rectangle(0,0,Width-1,Height-1);using var p=new GraphicsPath();int d=24;p.AddArc(r.Left,r.Top,d,d,180,90);p.AddArc(r.Right-d,r.Top,d,d,270,90);p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);p.AddArc(r.Left,r.Bottom-d,d,d,90,90);p.CloseFigure();using var pen=new Pen(Palette.Border);e.Graphics.DrawPath(pen,p);base.OnPaint(e);}
}
