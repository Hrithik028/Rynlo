param(
  [string]$Python = "$PSScriptRoot\..\..\.venv-desktop\Scripts\python.exe"
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
Push-Location $repo
try {
  New-Item -ItemType Directory -Force tools/build-temp | Out-Null
  $env:TEMP = "$repo\tools\build-temp"; $env:TMP = $env:TEMP
  $env:DOTNET_CLI_HOME = "$repo\tools\dotnet-home"; $env:NUGET_PACKAGES = "$repo\tools\nuget"
  $env:NUGET_HTTP_CACHE_PATH = "$repo\tools\nuget-http"; $env:NUGET_PLUGINS_CACHE_PATH = "$repo\tools\nuget-plugins"
  $env:PYINSTALLER_CONFIG_DIR = "$repo\tools\pyinstaller"
  & $Python -m PyInstaller --noconfirm --onedir --name relay-runtime --paths $repo --add-data "$repo\web;web" --collect-all claude_agent_sdk --collect-all aiortc --collect-all av --hidden-import coding_claude --distpath apps/windows/runtime --workpath work/pyinstaller --specpath apps/runtime apps/runtime/relay_runtime.py
  if ($LASTEXITCODE) { throw 'Runtime build failed.' }
  & dotnet publish apps/windows/Relay.csproj -c Release -o apps/windows/publish --self-contained true -r win-x64 -p:RuntimeFrameworkVersion=9.0.22
  if ($LASTEXITCODE) { throw 'Windows build failed.' }
  New-Item -ItemType Directory -Force apps/windows/publish/runtime | Out-Null
  Copy-Item -Path apps/windows/runtime/relay-runtime/* -Destination apps/windows/publish/runtime -Recurse -Force
  & apps/windows/publish/runtime/relay-runtime.exe --self-test
  if ($LASTEXITCODE) { throw 'Packaged runtime check failed.' }
  Write-Output "Windows app: $repo\apps\windows\publish\Relay.exe"
} finally { Pop-Location }
