$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = (Get-Command python -ErrorAction Stop).Source
$desktopPython = Join-Path $PSScriptRoot '.venv-desktop\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $desktopPython)) {
    & $python -m venv (Join-Path $PSScriptRoot '.venv-desktop')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the desktop environment.' }
}
& $desktopPython -m pip install --requirement (Join-Path $PSScriptRoot 'requirements-desktop.txt')
if ($LASTEXITCODE -ne 0) { throw 'Desktop dependencies could not be installed.' }
Write-Host 'Relay live video installed locally. Run .\Start-Desktop.ps1 to open the hub and enable your PC agent.'
