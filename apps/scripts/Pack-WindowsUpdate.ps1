param(
  [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')][string]$Version = '0.8.0',
  [Parameter(Mandatory)][string]$Python
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
Push-Location $repo
try {
  # A fresh staging folder prevents files from previous builds entering a release.
  $staging = Join-Path $repo ("work/native-build/" + [guid]::NewGuid())
  $publish = Join-Path $staging 'publish'
  $release = Join-Path $repo "work/native-release/windows-$Version"
  & "$PSScriptRoot\Build-Windows.ps1" -Version $Version -Python $Python -PublishDirectory $publish -RuntimeDirectory (Join-Path $staging 'runtime')
  & tools/vpk/vpk.exe pack --packId Rynlo --packVersion $Version --packDir $publish --mainExe Rynlo.exe --icon apps/windows/Rynlo.ico --runtime win-x64 --delta None --outputDir $release
  if ($LASTEXITCODE) { throw 'Windows update packaging failed.' }
  foreach ($asset in @('Rynlo-win-Setup.exe', "Rynlo-$Version-full.nupkg", 'releases.win.json')) {
    if (!(Test-Path -LiteralPath (Join-Path $release $asset) -PathType Leaf)) { throw "Missing Windows release file: $asset" }
  }
} finally { Pop-Location }
