param([Parameter(Mandatory=$true)][string]$ApkPath)
$ErrorActionPreference='Stop'
$release=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'web\downloads\android-release.json') -Raw | ConvertFrom-Json
if((Get-FileHash -LiteralPath $ApkPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $release.sha256){throw 'APK checksum does not match the published release metadata.'}
Copy-Item -LiteralPath $ApkPath -Destination (Join-Path $PSScriptRoot ('web\downloads\'+$release.file)) -Force
Write-Host 'Verified Android installer prepared for hub deployment.'
