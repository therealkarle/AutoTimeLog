<#
.SYNOPSIS
  Berechnet alle Tagestermine bis zu einem Jahr im Voraus neu (Ende, Netto, Woche, Rest, Pause),
  Woche für Woche ab der laufenden Woche. Legt keine Termine an, passt nur vorhandene an.
  Mit -Einrichten wird die geplante Aufgabe "AutoTiming-Zukunft" angelegt, die das einmal pro Woche tut.
.PARAMETER Wochen
  Wie viele Wochen ab der laufenden Woche (1–53). Standard 52 (ein Jahr).
.PARAMETER Geplant
  Aufruf durch die geplante Aufgabe: keine Ausgabe, keine Rückfrage, Ergebnis und Fehler ins Log
  (%LOCALAPPDATA%\AutoTiming\autotiming.log, Einträge mit [Zukunft]).
.PARAMETER Einrichten
  Geplante Aufgabe "AutoTiming-Zukunft" anlegen oder ändern (wöchentlich, Tag und Uhrzeit siehe -Tag, -Uhrzeit).
.PARAMETER Tag
  Wochentag der Aufgabe (Mo, Di, Mi, Do, Fr, Sa, So). Standard Mo.
.PARAMETER Uhrzeit
  Uhrzeit der Aufgabe (hh:mm). Standard 11:00. Verpasste Läufe (PC aus) werden nachgeholt.
.PARAMETER Entfernen
  Geplante Aufgabe "AutoTiming-Zukunft" entfernen.
.EXAMPLE
  .\Future-Aktualisieren.ps1
  .\Future-Aktualisieren.ps1 -Wochen 26
  .\Future-Aktualisieren.ps1 -Einrichten -Tag Mo -Uhrzeit 11:00
  .\Future-Aktualisieren.ps1 -Entfernen
#>
param(
    [ValidateRange(1, 53)]
    [int]$Wochen = 52,
    [switch]$Geplant,
    [switch]$Einrichten,
    [ValidateSet('Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So')]
    [string]$Tag = 'Mo',
    [string]$Uhrzeit = '11:00',
    [switch]$Entfernen
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')
$taskName = 'AutoTiming-Zukunft'

function Write-AtLog([string]$msg) {
    New-Item -ItemType Directory -Force -Path $AtDataDir | Out-Null
    $line = '{0:yyyy-MM-dd HH:mm:ss} [Zukunft] {1}' -f (Get-Date), $msg
    Add-Content -Path (Join-Path $AtDataDir 'autotiming.log') -Value $line -Encoding UTF8
}
$interactive = -not $Geplant -and -not $PSBoundParameters.ContainsKey('Wochen') -and -not $Einrichten -and -not $Entfernen
function Close-AtWindow { if ($interactive -and $Host.Name -eq 'ConsoleHost') { Read-Host 'Enter zum Schließen' | Out-Null } }

# ---------- Geplante Aufgabe entfernen / einrichten ----------
if ($Entfernen) {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; "Aufgabe '$taskName' entfernt."
    }
    else { "Aufgabe '$taskName' ist nicht vorhanden." }
    return
}

if ($Einrichten) {
    # Installationsordner = Ordner mit config.json: Skriptordner, Ordner der Aufgabe "AutoTiming", %LOCALAPPDATA%\AutoTiming
    $candidates = @($PSScriptRoot)
    $main = Get-ScheduledTask -TaskName 'AutoTiming' -ErrorAction SilentlyContinue
    if ($main -and $main.Actions[0].Arguments -match '-File\s+"([^"]+)"') { $candidates += Split-Path $Matches[1] }
    $candidates += $AtDataDir
    $installDir = $candidates | Where-Object { $_ -and (Test-Path (Join-Path $_ 'config.json')) } | Select-Object -First 1
    if (-not $installDir) { Write-Error "Keine config.json gefunden. Zuerst Install-AutoTiming ausführen."; exit 1 }
    if ($Uhrzeit -notmatch '^([01]?\d|2[0-3]):[0-5]\d$') { Write-Error "Ungültige Uhrzeit '$Uhrzeit'. Format: hh:mm"; exit 1 }

    if ((Resolve-Path $PSScriptRoot).Path -ne (Resolve-Path $installDir).Path) {
        foreach ($f in 'AutoTiming.Common.ps1', 'Future-Aktualisieren.ps1', 'Future-Aktualisieren.bat') {
            $src = Join-Path $PSScriptRoot $f
            if (Test-Path $src) { Copy-Item $src $installDir -Force }
        }
        Get-ChildItem $installDir -Filter *.ps1 | Unblock-File
    }

    $dow = @{ Mo = 'Monday'; Di = 'Tuesday'; Mi = 'Wednesday'; Do = 'Thursday'; Fr = 'Friday'; Sa = 'Saturday'; So = 'Sunday' }[$Tag]
    $script = Join-Path $installDir 'Future-Aktualisieren.ps1'
    $ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
    $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $dow -At ([datetime]::ParseExact($Uhrzeit.PadLeft(5, '0'), 'HH:mm', $null))
    $action = New-ScheduledTaskAction -Execute $ps `
        -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Geplant" `
        -WorkingDirectory $installDir
    # StartWhenAvailable: verpasster Lauf (PC aus) wird beim nächsten Einschalten nachgeholt
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Trigger $trigger -Action $action -Settings $settings -Principal $principal `
        -Description 'AutoTiming: berechnet einmal pro Woche alle Tagestermine der nächsten 52 Wochen neu.' -Force | Out-Null
    Write-Host "Aufgabe '$taskName' eingerichtet: jeden $Tag um $Uhrzeit Uhr, 52 Wochen im Voraus." -ForegroundColor Green
    Write-Host "Skript: $script"
    Write-Host "Log:    $AtDataDir\autotiming.log (Einträge mit [Zukunft])"
    return
}

# ---------- Neuberechnung ----------
$config = Read-AtConfig
if (-not $config) { $config = Read-AtConfig $AtDataDir }
if (-not $config) {
    $msg = "config.json fehlt in $PSScriptRoot. Install-AutoTiming ausführen."
    if ($Geplant) { Write-AtLog $msg } else { Write-Host $msg -ForegroundColor Red; Close-AtWindow }
    exit 1
}

$monday = (Get-Date).Date.AddDays(-(([int](Get-Date).DayOfWeek + 6) % 7))
if (-not $Geplant) {
    Write-Host ''
    Write-Host "Tagestermine der nächsten $Wochen Wochen neu berechnen (ab $($monday.ToString('dd.MM.yyyy')))" -ForegroundColor Cyan
}

$changedTotal = 0; $weeksOk = 0; $errors = @(); $failStreak = 0; $changedDays = @()
for ($w = 0; $w -lt $Wochen; $w++) {
    $weekDate = $monday.AddDays(7 * $w).ToString('yyyy-MM-dd')
    if (-not $Geplant) { Write-Progress -Activity 'Kalender durchrechnen' -Status "Woche ab $weekDate" -PercentComplete ([int](100 * $w / $Wochen)) }
    $res = $null
    # Bis zu 3 Versuche je Woche (Netz nach dem Aufwachen, kurzzeitige Fehler der Web-App)
    for ($i = 1; $i -le 3; $i++) {
        try { $res = Invoke-AtApi $config @{ action = 'recalc'; week = $weekDate } -TimeoutSec 120; break }
        catch { $res = $_.Exception.Message; if ($i -lt 3) { Start-Sleep -Seconds (20 * $i) } }
    }
    if ($res -and $res -isnot [string] -and $res.ok) {
        $weeksOk++; $failStreak = 0
        $ch = @($res.week | Where-Object { $_.changed })
        $changedTotal += $ch.Count
        $changedDays += $ch
    }
    else {
        $err = if ($res -is [string] -and $res -notmatch '^\s*<') { $res } else { Format-AtError $res }
        $errors += "${weekDate}: $err"; $failStreak++
        # Token oder Einstellungen falsch: weitere Wochen scheitern genauso
        if ($res -and $res -isnot [string] -and $res.error -in 'unauthorized', 'settings') { break }
        if ($failStreak -ge 3) { $errors += 'Abbruch nach 3 fehlgeschlagenen Wochen in Folge.'; break }
    }
}
if (-not $Geplant) { Write-Progress -Activity 'Kalender durchrechnen' -Completed }

$summary = "{0}/{1} Wochen ab {2} neu berechnet, {3} Termin(e) geändert." -f $weeksOk, $Wochen, $monday.ToString('yyyy-MM-dd'), $changedTotal
if ($Geplant) {
    Write-AtLog $summary
    foreach ($e in $errors) { Write-AtLog "Fehler: $e" }
    exit ([int]($errors.Count -gt 0))
}

if ($changedDays.Count) {
    $changedDays | Select-Object @{ n = 'Datum'; e = { $_.date } }, @{ n = 'Titel'; e = { $_.title } },
        @{ n = 'Netto'; e = { $_.netto } }, @{ n = 'Woche'; e = { $_.woche } }, @{ n = 'Rest'; e = { $_.rest } } |
        Format-Table -AutoSize | Out-String | Write-Host
}
Write-Host $summary -ForegroundColor $(if ($errors.Count) { 'Yellow' } else { 'Green' })
foreach ($e in $errors) { Write-Host "  Fehler: $e" -ForegroundColor Red }
if (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) {
    Write-Host "Wöchentlich automatisch: Future-Aktualisieren.ps1 -Einrichten" -ForegroundColor DarkGray
}
Close-AtWindow
exit ([int]($errors.Count -gt 0))
