param([string]$StateDirectory='D:\Project\Relay\.state\cloudflare-tools')
$ErrorActionPreference='Stop'
$statusPath=Join-Path $StateDirectory 'client-status.json'
if(!(Test-Path -LiteralPath $statusPath -PathType Leaf)){Write-Host 'Relay Cloudflare client has not been started in this state directory.';return}
$status=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
if($status.status -eq 'stopped'){Write-Host 'Relay Cloudflare client is already stopped.';return}
Set-Content -LiteralPath (Join-Path $StateDirectory 'client-stop.request') -Value 'stop' -Encoding ascii
for($i=0;$i -lt 90;$i++){
  Start-Sleep -Milliseconds 500
  $status=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
  if($status.status -eq 'stopped'){
    Write-Host 'Laptop agent stopped. The Cloudflare hub remains deployed.'
    if($status.cleanup_errors.Count){Write-Warning 'Check the launcher for a cleanup warning.'}
    return
  }
}
Write-Host 'Stop requested. The launcher may still be cancelling an active task; check its terminal before restarting.'
