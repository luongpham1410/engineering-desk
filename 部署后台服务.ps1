param([Parameter(Mandatory=$true)][string]$Python,[Parameter(Mandatory=$true)][string]$Database,[Parameter(Mandatory=$true)][string]$BackupDirectory,[int]$Port=8765)
$ErrorActionPreference='Stop'
$pythonPath=(Resolve-Path -LiteralPath $Python).Path
$databasePath=(Resolve-Path -LiteralPath $Database).Path
$backupPath=[IO.Path]::GetFullPath($BackupDirectory)
$server=Join-Path $PSScriptRoot 'server.py'
$ops=Join-Path $PSScriptRoot 'operations.py'
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$start=New-ScheduledTaskAction -Execute $pythonPath -Argument ('-B "{0}" --lan --db "{1}" --port {2}' -f $server,$databasePath,$Port) -WorkingDirectory $PSScriptRoot
$save=New-ScheduledTaskAction -Execute $pythonPath -Argument ('-B "{0}" backup "{1}" "{2}"' -f $ops,$databasePath,$backupPath) -WorkingDirectory $PSScriptRoot
$settings=New-ScheduledTaskSettingsSet -RestartCount 20 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew
$serviceName="EngineeringDesk-$Port"
Register-ScheduledTask -TaskName $serviceName -Action $start -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $principal.UserId) -Settings $settings -Principal $principal -ErrorAction Stop
Register-ScheduledTask -TaskName "$serviceName-Backup" -Action $save -Trigger (New-ScheduledTaskTrigger -Daily -At '02:00') -Settings $settings -Principal $principal -ErrorAction Stop
Start-ScheduledTask -TaskName $serviceName
