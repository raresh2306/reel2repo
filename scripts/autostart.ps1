# Starts the bot when you sign in to Windows, without a window. Undo with: -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'reel2repo'

if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $name
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
}
# Stopping the task leaves the bot itself running, so end it together with its Funnel.
Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" |
  Where-Object { "$($_.CommandLine)".Contains('node --env-file=.env src/main.ts >> data\bot.log') } |
  ForEach-Object { taskkill.exe /PID $_.ProcessId /T /F | Out-Null }
if ($Remove) { "Removed. The bot no longer starts on its own."; return }

$root = Split-Path $PSScriptRoot
Get-Command node.exe | Out-Null
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
New-Item -ItemType Directory -Force (Join-Path $root 'data') | Out-Null

# conhost breaks nested quotes, so node comes from PATH.
$command = '--headless cmd.exe /d /c node --env-file=.env src/main.ts >> data\bot.log 2>&1'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument $command -WorkingDirectory $root
# The second trigger starts the bot again if it stopped. It does nothing while the bot runs.
$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User $user),
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 2))
)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal | Out-Null
Start-ScheduledTask -TaskName $name
"The bot is starting and will start at every sign-in. Log: $root\data\bot.log"
