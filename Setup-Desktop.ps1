[CmdletBinding()]
param([switch]$DownloadOnly)
$ErrorActionPreference = 'Stop'
$tools = Join-Path $PSScriptRoot 'tools\rustdesk'
New-Item -ItemType Directory -Path $tools -Force | Out-Null
$release = Invoke-RestMethod -Uri 'https://api.github.com/repos/rustdesk/rustdesk/releases/latest' -Headers @{'User-Agent'='Relay-Desktop-Setup'}
$asset = $release.assets | Where-Object { $_.name -match '^rustdesk-[0-9.]+-x86_64\.exe$' } | Select-Object -First 1
if (-not $asset -or $asset.digest -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Official release is missing a verifiable Windows asset.' }
$destination = Join-Path $tools $asset.name
if (-not (Test-Path -LiteralPath $destination)) { Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $destination }
$actual = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $asset.digest.Substring(7)) { throw 'Official checksum mismatch. No software was launched.' }
$signature = Get-AuthenticodeSignature -LiteralPath $destination
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'PURSLANE') { throw 'Expected publisher signature not verified. No software was launched.' }
[pscustomobject]@{version=$release.tag_name;file=$asset.name;source=$asset.browser_download_url;sha256=$actual;signatureStatus=$signature.Status.ToString();signer=$signature.SignerCertificate.Subject;verifiedAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $tools 'release.json') -Encoding utf8
if (-not $DownloadOnly) {
    Start-Process -FilePath $destination -ArgumentList '--noinstall' -WindowStyle Hidden
    Write-Host 'RustDesk launch requested. Set your unattended password directly in RustDesk Settings > Security.'
    Write-Host 'For access after logout/reboot, install RustDesk as a service using the official MSI.'
    Write-Host 'Phone setup and service installation: REMOTE-DESKTOP.md'
} else { Write-Host 'Official client download, checksum, and signature verified.' }
