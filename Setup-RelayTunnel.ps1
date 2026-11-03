param([string]$Destination=(Join-Path $PSScriptRoot 'tools\cloudflared'))
$ErrorActionPreference='Stop'
# Pinned official Windows x64 release, verified against Cloudflare release metadata.
$version='2026.10.7'
$expected='2493dbc168923bb3e59e5e7716f71deced92992eea9acd6e9d74f84ac7751343'
$url="https://github.com/cloudflare/cloudflared/releases/download/$version/cloudflared-windows-amd64.exe"
New-Item -ItemType Directory -Path $Destination -Force | Out-Null
$binary=Join-Path $Destination 'cloudflared.exe'
$temporary=Join-Path $Destination ('download-'+[guid]::NewGuid().ToString('N')+'.tmp')
try{
    Invoke-WebRequest -Uri $url -OutFile $temporary
    if((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected){throw 'Official download checksum did not match. Nothing installed.'}
    Move-Item -LiteralPath $temporary -Destination $binary -Force
    @{version=$version;url=$url;sha256=$expected} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Destination 'verified-release.json') -Encoding utf8
    & $binary --version
    if($LASTEXITCODE -ne 0){throw 'cloudflared verification command failed.'}
}finally{
    if(Test-Path -LiteralPath $temporary){Remove-Item -LiteralPath $temporary}
}
