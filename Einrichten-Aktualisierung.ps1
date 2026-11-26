<#
.SYNOPSIS
  Richtet die geplante Aufgabe "AutoTiming-Aktualisierung" ein: Sie berechnet die laufende Woche
  (Netto, Woche, Rest) täglich zu frei wählbaren Uhrzeiten neu (Update-AutoTiming.ps1 -Geplant).
  Erneut ausführen, um die Uhrzeiten zu ändern; die bisherigen sind vorbelegt.
  Muss nicht als Administrator laufen. Voraussetzung: Install-AutoTiming wurde ausgeführt.
  Die config.json wird im Skriptordner, im Ordner der Aufgabe "AutoTiming" oder in
  %LOCALAPPDATA%\AutoTiming gesucht; die Aktualisierung läuft aus diesem Ordner.
.PARAMETER Zeiten
  Uhrzeiten im Format hh:mm,hh:mm (z. B. "09:00,12:30,17:15"). Ohne Angabe wird gefragt.
.PARAMETER Entfernen
  Entfernt die Aufgabe (Dateien und Log bleiben erhalten).
.EXAMPLE
  .\Einrichten-Aktualisierung.ps1
  .\Einrichten-Aktualisierung.ps1 -Zeiten "09:00,13:00,17:00"
  .\Einrichten-Aktualisierung.ps1 -Entfernen
#>
param(
    [string]$Zeiten,
    [switch]$Entfernen
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')
$taskName = 'AutoTiming-Aktualisierung'

# Installationsordner = Ordner mit config.json, in dieser Reihenfolge:
# Skriptordner, Ordner der vorhandenen Aufgabe "AutoTiming", %LOCALAPPDATA%\AutoTiming
function Find-AtInstallDir {
    $candidates = @($PSScriptRoot)
    $main = Get-ScheduledTask -TaskName 'AutoTiming' -ErrorAction SilentlyContinue
    if ($main -and $main.Actions[0].Arguments -match '-File\s+"([^"]+)"') { $candidates += Split-Path $Matches[1] }
    $candidates += $AtDataDir
    foreach ($d in $candidates) { if ($d -and (Test-Path (Join-Path $d 'config.json'))) { return $d } }
    return $null
}
$installDir = Find-AtInstallDir
$interactive = -not $PSBoundParameters.ContainsKey('Zeiten') -and -not $Entfernen

function Close-AtWindow { if ($interactive -and $Host.Name -eq 'ConsoleHost') { Read-Host 'Enter zum Schließen' | Out-Null } }

$existingTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue

if ($Entfernen) {
    if ($existingTask) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; "Aufgabe '$taskName' entfernt." }
    else { "Aufgabe '$taskName' ist nicht vorhanden." }
    return
}

# Liefert sortierte, eindeutige Uhrzeiten "HH:mm" oder $null bei ungültiger Eingabe
function ConvertTo-AtTimes([string]$text) {
    $list = @()
    foreach ($part in ($text -split '[,; ]+' | Where-Object { $_ })) {
        if ($part -notmatch '^([01]?\d|2[0-3]):([0-5]\d)$') { return $null }
        $list += '{0:00}:{1}' -f [int]$Matches[1], $Matches[2]
    }
    if (-not $list.Count) { return $null }
    return @($list | Sort-Object -Unique)
}

# ---------- Voraussetzungen ----------
if (-not $installDir) {
    Write-Host "Keine config.json gefunden (geprüft: $PSScriptRoot, Ordner der Aufgabe 'AutoTiming', $AtDataDir). Zuerst Install-AutoTiming ausführen." -ForegroundColor Red
    Close-AtWindow; exit 1
}
# Aktuelle Skriptstände aus dem Verteilordner übernehmen (Update-AutoTiming braucht den Schalter -Geplant)
if ((Resolve-Path $PSScriptRoot).Path -ne (Resolve-Path $installDir).Path) {
    foreach ($f in 'AutoTiming.Common.ps1', 'Update-AutoTiming.ps1', 'Einrichten-Aktualisierung.ps1', 'Einrichten-Aktualisierung.bat') {
        $src = Join-Path $PSScriptRoot $f
        if (Test-Path $src) { Copy-Item $src $installDir -Force }
    }
    Get-ChildItem $installDir -Filter *.ps1 | Unblock-File
}

# ---------- Uhrzeiten ----------
$current = @()
if ($existingTask) {
    $current = @($existingTask.Triggers | Where-Object { $_.StartBoundary } |
        ForEach-Object { ([datetime]$_.StartBoundary).ToString('HH:mm') } | Sort-Object -Unique)
}
$default = if ($current.Count) { $current -join ',' } else { '09:00,13:00,17:00' }

if ($interactive) {
    Write-Host ''
    Write-Host 'Automatische Kalender-Aktualisierung einrichten' -ForegroundColor Cyan
    Write-Host 'Zu diesen Uhrzeiten wird die laufende Woche täglich neu berechnet (Netto, Woche, Rest).'
    if ($current.Count) { Write-Host "Bisher eingerichtet: $($current -join ', ')" }
    Write-Host 'Enter übernimmt den Wert in eckigen Klammern, "-" entfernt die Aufgabe.'
    while ($true) {
        $in = (Read-Host "Uhrzeiten (hh:mm,hh:mm) [$default]").Trim()
        if ($in -eq '') { $in = $default }
        if ($in -eq '-') {
            if ($existingTask) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; Write-Host "Aufgabe '$taskName' entfernt." -ForegroundColor Green }
            else { Write-Host 'Keine Aufgabe vorhanden, nichts geändert.' }
            Close-AtWindow; return
        }
        $times = ConvertTo-AtTimes $in
        if ($times) { break }
        Write-Host '  Ungültig. Beispiel: 09:00,12:30,17:15' -ForegroundColor Yellow
    }
}
else {
    $times = ConvertTo-AtTimes $Zeiten
    if (-not $times) { Write-Error "Ungültige Uhrzeiten '$Zeiten'. Format: hh:mm,hh:mm"; exit 1 }
}

# ---------- Geplante Aufgabe ----------
$script = Join-Path $installDir 'Update-AutoTiming.ps1'
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

$triggers = foreach ($t in $times) { New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($t, 'HH:mm', $null)) }
$action = New-ScheduledTaskAction -Execute $ps `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Geplant" `
    -WorkingDirectory $installDir
# StartWhenAvailable: verpasste Zeitpunkte (PC aus, Standby) werden nachgeholt
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Trigger $triggers -Action $action -Settings $settings -Principal $principal `
    -Description 'AutoTiming: berechnet die laufende Woche im Google Kalender zu festen Uhrzeiten neu.' -Force | Out-Null

Write-Host "Aufgabe '$taskName' eingerichtet: täglich um $($times -join ', ') Uhr." -ForegroundColor Green
Write-Host "Skript: $script"
Write-Host "Log:    $AtDataDir\autotiming.log (Einträge mit [Aktualisierung])"
Write-Host 'Uhrzeiten ändern: Einrichten-Aktualisierung erneut ausführen.'
Close-AtWindow
