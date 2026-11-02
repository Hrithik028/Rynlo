param([switch]$ShowToken, [int]$Port = 8787, [string]$State = ".state")
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw "Install Python 3.11 or newer, then run this script again." }
if ($ShowToken) { & python hub.py --state $State --show-token }
else { & python hub.py --port $Port --state $State }
