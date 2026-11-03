param([string]$StateDirectory=(Join-Path $PSScriptRoot '.state\anywhere'))
$ErrorActionPreference='Stop'
$statusPath=Join-Path $StateDirectory 'status.json'
if(!(Test-Path -LiteralPath $statusPath)){Write-Host 'Relay Anywhere has not been started.';return}
$status=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
if($status.status -ne 'running' -and $status.status -ne 'starting'){Write-Host 'Relay Anywhere is already stopped.';return}
Set-Content -LiteralPath (Join-Path $StateDirectory 'stop.request') -Value 'stop' -Encoding ascii
for($i=0;$i -lt 40;$i++){
    Start-Sleep -Milliseconds 500
    $status=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
    if($status.status -eq 'stopped'){Write-Host 'Relay Anywhere stopped. The phone URL is no longer available.';return}
    if($status.status -eq 'failed'){Write-Host 'Launcher exited with an error. Check status.json and the launcher output.';return}
}
Write-Host 'Stop requested. Check the launcher if it has not exited yet.'
