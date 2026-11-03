param(
  [string]$Hub='https://relay-personal-hub.hrithik-jadhav.workers.dev',
  [string]$Root='D:\Project',
  [string]$PythonPath=(Join-Path $PSScriptRoot '.venv-desktop\Scripts\python.exe'),
  [string]$StateDirectory='D:\Project\Relay\.state\cloudflare-tools',
  [switch]$MonitorOnly,
  [switch]$NoShell
)
$ErrorActionPreference='Stop'
if(!(Test-Path -LiteralPath $PythonPath -PathType Leaf)){throw 'Set -PythonPath to the prepared Relay Python executable.'}
$arguments=@((Join-Path $PSScriptRoot 'cloudflare_client.py'),'--hub',$Hub,'--state-directory',$StateDirectory,'--root',$Root)
if(!$MonitorOnly){
  $arguments+=@('--allow-coding','--allow-desktop')
  if(!$NoShell){$arguments+='--allow-shell'}
}
& $PythonPath @arguments
exit $LASTEXITCODE
