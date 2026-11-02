$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$python=(Get-Command python -ErrorAction Stop).Source
$environment=Join-Path $PSScriptRoot '.venv-desktop'
$localPython=Join-Path $environment 'Scripts\python.exe'
if (-not (Test-Path -LiteralPath $localPython)) {
    & $python -m venv $environment
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the local environment.' }
}
& $localPython -m pip install --requirement (Join-Path $PSScriptRoot 'requirements-coding.txt')
if ($LASTEXITCODE -ne 0) { throw 'Coding dependencies could not be installed.' }
Write-Host 'Coding adapter installed. Install/sign in to Codex locally, and sign in to Claude Code with:'
Write-Host '.\.venv-desktop\Scripts\python.exe coding_claude.py --login'
Write-Host 'Then run .\Start-Coding.ps1. No public hosting or model request was started by this setup.'
