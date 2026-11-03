param(
    [string]$Root='D:\Project',
    [string]$PythonPath=(Join-Path $PSScriptRoot '.venv-desktop\Scripts\python.exe'),
    [string]$CloudflaredPath=(Join-Path $PSScriptRoot 'tools\cloudflared\cloudflared.exe'),
    [string]$StateDirectory=(Join-Path $PSScriptRoot '.state\anywhere'),
    [int]$Port=8790,
    [switch]$MonitorOnly,
    [switch]$NoShell,
    [switch]$Check
)
$ErrorActionPreference='Stop'
if(!(Test-Path -LiteralPath $PythonPath -PathType Leaf)){throw 'Python runtime missing. Run Setup-RelayDesktop.ps1 or supply -PythonPath.'}
if(!(Test-Path -LiteralPath $CloudflaredPath -PathType Leaf)){throw 'Verified cloudflared is missing. Run Setup-RelayTunnel.ps1 or supply -CloudflaredPath.'}
$arguments=@((Join-Path $PSScriptRoot 'relay_anywhere.py'),'--root',$Root,'--state',$StateDirectory,'--cloudflared',$CloudflaredPath,'--port',"$Port")
if(!$MonitorOnly){$arguments+=@('--allow-desktop','--allow-coding');if(!$NoShell){$arguments+='--allow-shell'}}
if($Check){$arguments+='--check'}
& $PythonPath @arguments
exit $LASTEXITCODE
