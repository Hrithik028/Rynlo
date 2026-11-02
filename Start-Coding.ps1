param([string]$Hub='http://127.0.0.1:8787',[string]$AgentState='work\preview-agent.json',
      [string]$HubState='work\preview-state',[string]$Root='D:\Project',[string]$Pair='')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$python=Join-Path $PSScriptRoot '.venv-desktop\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Run .\Setup-Coding.ps1 first.' }
$arguments=@('desktop_launcher.py','--coding-only','--allow-coding','--hub',$Hub,'--agent-state',$AgentState,'--hub-state',$HubState,'--root',$Root)
if ($Pair) { $arguments+=@('--pair',$Pair) }
& $python @arguments
exit $LASTEXITCODE
