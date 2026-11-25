<#
.SYNOPSIS
  Legt die Aufgabe "AutoTiming" in der Windows-Aufgabenplanung an.
  Trigger: Anmeldung, Entsperren, Aufwachen aus Standby (Power-Troubleshooter, Ereignis 1).
  Muss nicht als Administrator laufen; die Aufgabe läuft unter dem aktuellen Benutzer.
.PARAMETER Uninstall
  Entfernt die Aufgabe wieder.
#>
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$taskName = 'AutoTiming'

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    "Aufgabe '$taskName' entfernt."
    return
}

$script = Join-Path $PSScriptRoot 'Start-AutoTiming.ps1'
if (-not (Test-Path (Join-Path $PSScriptRoot 'config.json'))) {
    Write-Warning 'config.json fehlt noch. Vorlage config.example.json kopieren und ausfüllen.'
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"

function New-AtAction([string]$trigger) {
    "<Exec><Command>$ps</Command><Arguments>-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Trigger $trigger</Arguments></Exec>"
}

# Task-XML direkt, weil Entsperr- und Ereignis-Trigger per Cmdlet nicht vollständig abbildbar sind.
# Drei Aktionen sind nicht trigger-spezifisch möglich, daher eine Aktion mit generischem Auslöser.
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>AutoTiming: setzt die Startzeit im Google Kalender beim ersten PC-Start des Tages.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$user</UserId>
    </LogonTrigger>
    <SessionStateChangeTrigger>
      <Enabled>true</Enabled>
      <StateChange>SessionUnlock</StateChange>
      <UserId>$user</UserId>
    </SessionStateChangeTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
    </EventTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$user</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT15M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    $(New-AtAction 'PC-Start')
  </Actions>
</Task>
"@

Register-ScheduledTask -TaskName $taskName -Xml $xml -Force | Out-Null
"Aufgabe '$taskName' angelegt für $user (Anmeldung, Entsperren, Aufwachen)."
"Test: .\Start-AutoTiming.ps1 -Trigger Test -Force   |   Log: $env:LOCALAPPDATA\AutoTiming\autotiming.log"
