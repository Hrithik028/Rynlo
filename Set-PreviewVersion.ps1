param(
    [Parameter(Mandatory=$true)]
    [ValidatePattern('^[A-Za-z0-9._-]{1,80}$')]
    [string]$Version
)
$ErrorActionPreference='Stop'
$nodeCommand=Get-Command node -ErrorAction SilentlyContinue
$nodePath=if($nodeCommand){$nodeCommand.Source}else{Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'}
if(-not(Test-Path -LiteralPath $nodePath)){throw 'Node.js is required to stamp a local preview version.'}
& $nodePath (Join-Path $PSScriptRoot 'cloudflare\scripts\stamp-release.mjs') --id $Version
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
Write-Host 'Local files only. No Git push, cloud deployment or app installation was performed.'
Write-Host 'Keep an already-open preview tab open. Click Check for updates, or wait up to one minute.'
