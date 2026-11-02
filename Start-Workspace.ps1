param([string]$State = "work\preview-state", [string]$AgentState = "work\preview-agent.json",
      [string]$Root = "D:\Project", [int]$Port = 8787, [switch]$NoShell, [switch]$WithRustDesk)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = (Get-Command python -ErrorAction Stop).Source
$existing = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $existing) {
    Start-Process -FilePath $python -ArgumentList @('hub.py','--state',$State,'--port',$Port) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
    $ready = $false
    for ($try = 0; $try -lt 30; $try++) {
        try { $ready = (Invoke-RestMethod -Uri ("http://127.0.0.1:" + $Port + "/health") -TimeoutSec 1).ok } catch {}
        if ($ready) { break }
        Start-Sleep -Milliseconds 300
    }
    if (-not $ready) { throw 'The hub did not start. Run hub.py in a terminal to see diagnostics.' }
}
if (-not (Test-Path -LiteralPath $AgentState)) {
    Write-Host 'Pair this computer through Relay first; no agent credentials were found.'
} else {
    $arguments = @('agent.py','--hub',("http://127.0.0.1:" + $Port),'--state',$AgentState,'--root',$Root)
    if (-not $NoShell) { $arguments += '--allow-shell' }
    Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
}
if ($WithRustDesk) {
$installed = Join-Path $PSScriptRoot 'tools\rustdesk\rustdesk.exe'
$client = if (Test-Path -LiteralPath $installed) { Get-Item -LiteralPath $installed } else {
    Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'tools\rustdesk') -Filter 'rustdesk-*-x86_64.exe' -ErrorAction SilentlyContinue |
    Sort-Object Name | Select-Object -Last 1
}
if ($client) { Start-Process -FilePath $client.FullName -ArgumentList '--noinstall' -WindowStyle Hidden }
}
Write-Host ("Relay is running at http://127.0.0.1:" + $Port + "/#desktop")
Write-Host ("To get your owner token: python hub.py --state " + $State + " --show-token")
