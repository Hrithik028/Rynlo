param([string]$Hub = 'http://127.0.0.1:8787', [string]$AgentState = 'work\preview-agent.json',
      [string]$HubState = 'work\preview-state', [string]$Root = 'D:\Project', [switch]$AllowShell, [switch]$AllowCoding)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$desktopPython = Join-Path $PSScriptRoot '.venv-desktop\Scripts\python.exe'
$python = if (Test-Path -LiteralPath $desktopPython) { $desktopPython } else { (Get-Command python -ErrorAction Stop).Source }
if (-not (Test-Path -LiteralPath $desktopPython)) { Write-Host 'Screenshot mode available. Run Setup-RelayDesktop.ps1 to add live video.' }
$arguments = @('desktop_launcher.py','--hub',$Hub,'--agent-state',$AgentState,'--hub-state',$HubState,'--root',$Root)
if ($AllowCoding) { $arguments += '--allow-coding' }
if ($AllowShell) { $arguments += '--allow-shell' }
& $python @arguments
exit $LASTEXITCODE
