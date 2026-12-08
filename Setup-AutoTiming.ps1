<#
.SYNOPSIS
  Komplette Ersteinrichtung von AutoTiming für neue Kolleginnen und Kollegen:
  1. Node.js und clasp nach %LOCALAPPDATA%\AutoTiming\tools (ohne Administratorrechte)
  2. Google-Anmeldung, eigenes Apps-Script-Projekt "AutoTimeLog" anlegen, Code hochladen, Web-App bereitstellen
  3. Kalenderzugriff erlauben (einziger Klick im Apps-Script-Editor), Token automatisch abholen
  4. Einrichtungsassistent (Arbeitszeitmodell, geplante Aufgabe)
  5. Künftige Tagestermine als Serie anlegen und durchrechnen (Vorschau, dann Bestätigung), optional tägliche Aktualisierung
  Erneut ausführen ist gefahrlos: Vorhandenes wird erkannt und wiederverwendet.
.PARAMETER Verknuepfen
  Bestehendes, von Hand angelegtes Apps-Script-Projekt übernehmen (Script-ID wird abgefragt),
  damit künftige Updates auch den Apps-Script-Code automatisch aktualisieren.
#>
param([switch]$Verknuepfen)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')
. (Join-Path $PSScriptRoot 'AutoTiming.Clasp.ps1')

function Write-AtStep([string]$text) { Write-Host ''; Write-Host $text -ForegroundColor Cyan }
function Wait-AtEnter([string]$text) { Read-Host $text | Out-Null }
function Stop-AtSetup([string]$text) {
    Write-Host $text -ForegroundColor Red
    Wait-AtEnter 'Enter zum Schließen'
    exit 1
}
function Save-AtPartial($cfg) { New-Item -ItemType Directory -Force -Path $AtDataDir | Out-Null; Save-AtConfig $cfg $AtDataDir }

$version = Get-AtVersion $PSScriptRoot
Write-Host "AutoTiming Setup (Version $version)" -ForegroundColor Cyan
Write-Host 'Dauer ca. 5 Minuten. Es öffnen sich zwei Browserfenster (Google-Anmeldung und Apps-Script-Editor).'
Write-Host 'Hinweis: Bei allen Fragen ist der Wert in eckigen Klammern [ ] der Standardwert. Enter ohne Eingabe übernimmt ihn.' -ForegroundColor Yellow

$config = Read-AtConfig $AtDataDir
if (-not $config) { $config = [pscustomobject]@{} }
function Set-AtCfg([string]$name, $value) {
    if ($config.PSObject.Properties.Name -contains $name) { $config.$name = $value }
    else { $config | Add-Member -NotePropertyName $name -NotePropertyValue $value }
}
foreach ($k in 'AutoUpdate', 'UpdateRepo') {
    if (-not ($config.PSObject.Properties.Name -contains $k)) { Set-AtCfg $k $(if ($k -eq 'AutoUpdate') { $true } else { $AtDefaultRepo }) }
}

$hasConnection = $config.WebAppUrl -and $config.Token -and $config.WebAppUrl -notmatch 'DEINE_DEPLOYMENT_ID'
$hasScript = [bool]$config.ScriptId

# ---------- Bestehende Einrichtung ----------
if ($hasConnection -and $hasScript -and -not $Verknuepfen) {
    Write-Host ''
    Write-Host 'AutoTiming ist auf diesem PC bereits mit einem eigenen Apps-Script-Projekt eingerichtet.' -ForegroundColor Green
    Write-Host 'Es folgt nur noch der Einrichtungsassistent (Einstellungen ändern).'
}
elseif ($hasConnection -and -not $hasScript) {
    Write-Host ''
    Write-Host 'Vorhandene Einrichtung ohne Verknüpfung zum Apps-Script-Projekt gefunden.' -ForegroundColor Yellow
    Write-Host 'Mit Verknüpfung aktualisieren Updates auch den Apps-Script-Code automatisch.'
    $a = (Read-Host 'Jetzt verknüpfen? (j/n) [j]').Trim()
    $Verknuepfen = $a -eq '' -or $a -match '^[jJ]'
}

# ---------- Werkzeuge und Google-Anmeldung ----------
$needClasp = -not ($hasConnection -and $hasScript) -or $Verknuepfen
if ($needClasp) {
    Write-AtStep '1) Werkzeuge (Node.js, clasp)'
    try { Install-AtTools } catch { Stop-AtSetup "Werkzeuge konnten nicht installiert werden: $($_.Exception.Message)" }
    Write-Host 'Werkzeuge bereit.' -ForegroundColor Green

    Write-AtStep '2) Google-Anmeldung'
    Write-Host 'Einmalig nötig: Im Browser "Google Apps Script API" auf AN stellen.'
    Write-Host "Seite: $AtApiSettingsUrl"
    Start-Process $AtApiSettingsUrl
    Wait-AtEnter 'Schalter steht auf AN? Dann Enter'
    if (-not (Test-Path $AtClaspAuth)) {
        Write-Host 'Gleich öffnet sich die Google-Anmeldung. Mit dem Firmenkonto anmelden und alle Zugriffe erlauben.'
        $r = Invoke-AtClasp @('login') -Interaktiv
        if ($r.Code -ne 0 -or -not (Test-Path $AtClaspAuth)) { Stop-AtSetup 'Anmeldung nicht abgeschlossen. Setup erneut starten.' }
    }
    else { Write-Host 'Bereits bei Google angemeldet (clasp).' }
}

# ---------- Verknüpfen: bestehendes Projekt ----------
if ($Verknuepfen) {
    Write-AtStep '3) Bestehendes Apps-Script-Projekt verknüpfen'
    Write-Host 'Script-ID: im Apps-Script-Editor unter Projekteinstellungen (Zahnrad) → IDs → Script-ID.'
    $sid = ''
    while ($sid -notmatch '^[\w-]{20,}$') { $sid = (Read-Host 'Script-ID').Trim() }
    Write-AtClaspProject $sid
    if ($config.WebAppUrl -match '/macros/s/([\w-]+)/exec') { Set-AtCfg 'DeploymentId' $Matches[1] }
    else { Stop-AtSetup 'Die Web-App-URL in der config.json hat nicht das erwartete Format.' }
    Write-Host 'Lade aktuellen Code hoch und aktualisiere die bestehende Bereitstellung (URL bleibt gleich) …'
    $p = Publish-AtGas $PSScriptRoot $config.DeploymentId "AutoTiming $version"
    if (-not $p.Ok) {
        if (Test-AtApiDisabled $p.Text) { Stop-AtSetup "Apps Script API ist noch aus: $AtApiSettingsUrl" }
        Stop-AtSetup "Hochladen fehlgeschlagen: $($p.Text)"
    }
    Set-AtCfg 'ScriptId' $sid
    Save-AtPartial $config
    Write-Host 'Verknüpft. Künftige Updates aktualisieren auch den Apps-Script-Code.' -ForegroundColor Green
}

# ---------- Neues Projekt anlegen ----------
elseif (-not $hasConnection) {
    Write-AtStep '3) Eigenes Apps-Script-Projekt anlegen'
    $sid = $config.ScriptId
    if (-not $sid) {
        while ($true) {
            $n = New-AtGasProject 'AutoTimeLog'
            if ($n.ScriptId) { $sid = $n.ScriptId; break }
            if (Test-AtApiDisabled $n.Text) {
                Write-Host 'Die Google Apps Script API ist noch aus.' -ForegroundColor Yellow
                Start-Process $AtApiSettingsUrl
                Wait-AtEnter 'Schalter auf AN stellen, 1 Minute warten, dann Enter'
                continue
            }
            Stop-AtSetup "Projekt konnte nicht angelegt werden: $($n.Text)"
        }
        Set-AtCfg 'ScriptId' $sid
        Save-AtPartial $config
    }
    Write-Host "Projekt angelegt: https://script.google.com/d/$sid/edit" -ForegroundColor Green

    Write-Host 'Lade Code hoch und stelle die Web-App bereit …'
    $p = Publish-AtGas $PSScriptRoot $config.DeploymentId "AutoTiming $version"
    if (-not $p.Ok) { Stop-AtSetup "Bereitstellung fehlgeschlagen: $($p.Text)" }
    Set-AtCfg 'DeploymentId' $p.DeploymentId
    Set-AtCfg 'WebAppUrl' "https://script.google.com/macros/s/$($p.DeploymentId)/exec"
    Save-AtPartial $config
    Write-Host 'Web-App bereitgestellt.' -ForegroundColor Green

    Write-AtStep '4) Kalenderzugriff erlauben (einziger Schritt im Browser)'
    Write-Host 'Im Apps-Script-Editor, der sich gleich öffnet:'
    Write-Host '  1. Oben in der Funktionsauswahl (rechts neben "Debuggen") muss "einrichten" stehen.'
    Write-Host '     Ist sie vorausgewählt, nichts ändern. Steht dort etwas anderes, "einrichten" auswählen.'
    Write-Host '  2. "Ausführen" klicken → "Berechtigungen prüfen" → eigenes Konto wählen'
    Write-Host '  3. Bei "Google hat diese App nicht überprüft": "Erweitert" → "Zu AutoTimeLog wechseln" → "Zulassen"'
    Write-Host '     Achtung: "Zulassen" steht unten rechts und ist sehr klein, ggf. nach unten scrollen.' -ForegroundColor Yellow
    Write-Host '  4. Im Ausführungsprotokoll müssen Konto, Kalender und TOKEN stehen.'
    Write-Host '     Stehen dort nur "Ausführung begonnen/abgeschlossen", war nicht "einrichten" ausgewählt.'
    Write-Host '  (Das ist das eigene Skript im eigenen Konto, kein fremder Zugriff.)'
    Start-Process "https://script.google.com/d/$sid/edit"
    while ($true) {
        Wait-AtEnter 'Wenn das Ausführungsprotokoll "TOKEN" zeigt: Enter'
        try {
            $res = Invoke-RestMethod -Uri $config.WebAppUrl -Method Post -Body '{"action":"claim"}' -ContentType 'application/json' -TimeoutSec 60
        }
        catch { $res = $null; Write-Host "  Web-App nicht erreichbar: $($_.Exception.Message)" -ForegroundColor Yellow }
        if ($res -and $res.ok -and $res.token) {
            Set-AtCfg 'Token' $res.token
            Save-AtPartial $config
            Write-Host "Token übernommen, verbunden mit $($res.account)." -ForegroundColor Green
            break
        }
        if ($res -and $res.error -eq 'claim_closed') {
            Write-Host '  Token wurde bereits abgeholt oder ist älter als 60 Minuten.' -ForegroundColor Yellow
            $t = (Read-Host '  Token aus dem Ausführungsprotokoll hier einfügen').Trim()
            if ($t) { Set-AtCfg 'Token' $t; Save-AtPartial $config; break }
            continue
        }
        Write-Host '  Noch keine Berechtigung erkannt. In der Funktionsauswahl "einrichten" wählen, ausführen und Zugriff erlauben ("Zulassen" unten rechts), dann erneut Enter.' -ForegroundColor Yellow
    }
}

# ---------- Einrichtungsassistent ----------
Write-AtStep 'Arbeitszeitmodell und geplante Aufgabe'
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Install-AutoTiming.ps1') `
    -WebAppUrl $config.WebAppUrl -Token $config.Token -KeinePause
if ($LASTEXITCODE -ne 0) { Stop-AtSetup 'Einrichtungsassistent abgebrochen. Setup erneut starten, bisherige Schritte werden übersprungen.' }

$updDir = $AtDataDir
Write-AtStep 'Künftige Tagestermine'
Write-Host 'Legt (nach Vorschau und Bestätigung) eine Serie für alle künftigen Arbeitstage an und rechnet die nächsten Wochen durch.'
& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $updDir 'Termine-Planen.ps1') -KeinePause

if (-not (Get-ScheduledTask -TaskName 'AutoTiming-Aktualisierung' -ErrorAction SilentlyContinue)) {
    Write-Host ''
    $a = (Read-Host 'Kalender zusätzlich zu festen Uhrzeiten täglich neu berechnen (z. B. 09:00, 13:00, 17:00)? (j/n) [j]').Trim()
    if ($a -eq '' -or $a -match '^[jJ]') {
        & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $updDir 'Einrichten-Aktualisierung.ps1')
    }
}

if (-not (Get-ScheduledTask -TaskName 'AutoTiming-Zukunft' -ErrorAction SilentlyContinue)) {
    Write-Host ''
    $a = (Read-Host 'Einmal pro Woche alle Tagestermine der nächsten 52 Wochen neu berechnen (montags 11:00)? (j/n) [j]').Trim()
    if ($a -eq '' -or $a -match '^[jJ]') {
        & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $updDir 'Future-Aktualisieren.ps1') -Einrichten
    }
}

Write-Host ''
Write-Host 'Fertig. AutoTiming läuft ab dem nächsten Anmelden, Entsperren oder Aufwachen.' -ForegroundColor Green
Write-Host "Test sofort: $AtDataDir\Start-AutoTiming.ps1 -Trigger Test -Force"
Wait-AtEnter 'Enter zum Schließen'
