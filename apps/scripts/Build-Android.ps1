param([string]$Version="0.8.0",[int]$VersionCode=8000,[Parameter(Mandatory)][string]$JdkHome,[Parameter(Mandatory)][string]$SdkHome,[Parameter(Mandatory)][string]$GradleHome)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$env:JAVA_HOME = $JdkHome; $env:ANDROID_HOME = $SdkHome; $env:ANDROID_SDK_ROOT = $SdkHome
$env:ANDROID_USER_HOME = "$repo\tools\mobile-build\android-user"
$env:GRADLE_USER_HOME = "$repo\tools\mobile-build\gradle-cache"
$env:TEMP = "$repo\tools\build-temp"; $env:TMP = $env:TEMP
New-Item -ItemType Directory -Force $env:TEMP,$env:ANDROID_USER_HOME | Out-Null
$env:PATH = "$JdkHome\bin;" + $env:PATH
Set-Content -LiteralPath "$repo\apps\android\local.properties" -Value ('sdk.dir=' + $SdkHome.Replace('\','/'))
Push-Location "$repo\apps\android"
try {
  & "$GradleHome\bin\gradle.bat" --no-daemon "-PrynloVersion=$Version" "-PrynloVersionCode=$VersionCode" :app:assembleDebug :app:lintDebug
  if ($LASTEXITCODE) { throw 'Android build failed.' }
  Write-Output "APK: $repo\apps\android\app\build\outputs\apk\debug\app-debug.apk"
} finally { Pop-Location }
