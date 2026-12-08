<#
.SYNOPSIS
  Entfernt AutoTiming vollständig von diesem Rechner (Doppelklick: Deinstallieren.bat).
.DESCRIPTION
  Entfernt die geplanten Aufgaben (AutoTiming, AutoTiming-Aktualisierung, AutoTiming-Zukunft), die Desktopverknüpfung,
  den Installationsordner %LOCALAPPDATA%\AutoTiming (Einstellungen, Token, Log, Node.js, clasp)
  und auf Wunsch die clasp-Anmeldung %USERPROFILE%\.clasprc.json.
  Apps-Script-Projekt und Kalendertermine im Google-Konto bleiben unberührt; das Skript öffnet auf
  Wunsch die Seiten, auf denen sie entfernt werden.
.PARAMETER Ja
  Ohne Rückfragen deinstallieren (Skripting). Die clasp-Anmeldung wird dabei mit gelöscht.
.PARAMETER ClaspBehalten
  clasp-Anmeldung (.clasprc.json) nicht löschen, z. B. wenn clasp auch für andere Projekte dient.
#>
param(
    [switch]$Ja,
    [switch]$ClaspBehalten
)

$ErrorActionPreference = 'Stop'
$installDir = Join-Path $env:LOCALAPPDATA 'AutoTiming'
$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop) { $desktop = Join-Path $env:USERPROFILE 'Desktop' }
$lnkPath = Join-Path $desktop 'AutoTiming - Kalender aktualisieren.lnk'
$claspAuth = Join-Path $env:USERPROFILE '.clasprc.json'
$fehler = 0

function Read-AtJaNein([string]$frage, [string]$standard) {
    if ($Ja) { return $true }
    while ($true) {
        $v = (Read-Host "$frage (j/n) [$standard]").Trim()
        if ($v -eq '') { $v = $standard }
        if ($v -match '^[jJ]') { return $true }
        if ($v -match '^[nN]') { return $false }
    }
}

function Exit-At([int]$code) {
    if (-not $Ja) { Read-Host 'Enter zum Schließen' | Out-Null }
    exit $code
}

Write-Host ''
Write-Host 'AutoTiming deinstallieren' -ForegroundColor Cyan
Write-Host 'Entfernt werden die automatischen Aufgaben, die Desktopverknüpfung und der Ordner'
Write-Host "  $installDir"
Write-Host 'mit Einstellungen, Token und Log. Kalendertermine im Google Kalender bleiben erhalten.'
Write-Host ''
if (-not (Read-AtJaNein 'AutoTiming jetzt deinstallieren?' 'n')) {
    Write-Host 'Abgebrochen, nichts geändert.'
    Exit-At 0
}
$claspLoeschen = $false
if ((Test-Path $claspAuth) -and -not $ClaspBehalten) {
    $claspLoeschen = Read-AtJaNein 'Auch die Google-Anmeldung von clasp (.clasprc.json) löschen? Nur "n", wenn clasp für andere Projekte genutzt wird.' 'j'
}

# Script-ID merken, bevor der Ordner verschwindet (für den Link zum Apps-Script-Projekt)
$scriptId = $null
try {
    $claspJson = Join-Path $installDir 'gas\.clasp.json'
    if (Test-Path $claspJson) { $scriptId = (Get-Content $claspJson -Raw | ConvertFrom-Json).scriptId }
} catch { }

# ---------- 1) Geplante Aufgaben ----------
$aufgaben = @(Get-ScheduledTask -TaskPath '\' -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'AutoTiming*' })
if ($aufgaben.Count -eq 0) { Write-Host 'Keine geplanten Aufgaben vorhanden.' }
foreach ($t in $aufgaben) {
    try {
        Unregister-ScheduledTask -TaskName $t.TaskName -TaskPath '\' -Confirm:$false
        Write-Host "Aufgabe '$($t.TaskName)' entfernt." -ForegroundColor Green
    } catch { Write-Host "Aufgabe '$($t.TaskName)' nicht entfernt: $($_.Exception.Message)" -ForegroundColor Yellow; $fehler++ }
}

# ---------- 2) Desktopverknüpfung ----------
if (Test-Path $lnkPath) {
    try { Remove-Item $lnkPath -Force; Write-Host 'Desktopverknüpfung entfernt.' -ForegroundColor Green }
    catch { Write-Host "Desktopverknüpfung nicht entfernt: $($_.Exception.Message)" -ForegroundColor Yellow; $fehler++ }
}

# ---------- 3) clasp-Anmeldung ----------
if ($claspLoeschen) {
    try { Remove-Item $claspAuth -Force; Write-Host 'clasp-Anmeldung (.clasprc.json) gelöscht.' -ForegroundColor Green }
    catch { Write-Host ".clasprc.json nicht gelöscht: $($_.Exception.Message)" -ForegroundColor Yellow; $fehler++ }
}

# ---------- 4) Installationsordner ----------
# Deinstallieren.bat wechselt vorher nach %TEMP%, damit kein Fenster den Ordner festhält. Bleibt trotzdem
# etwas gesperrt (z. B. Start aus einer offenen Konsole im Ordner), löscht ein unsichtbarer Hilfsprozess
# den Rest, kurz nachdem dieses Fenster geschlossen ist.
$verzoegert = $false
if (Test-Path $installDir) {
    Set-Location $env:TEMP
    try { Remove-Item $installDir -Recurse -Force -ErrorAction Stop } catch { }
    if (-not (Test-Path $installDir)) { Write-Host "Ordner $installDir gelöscht." -ForegroundColor Green }
    else { $verzoegert = $true }
} else { Write-Host 'Kein Installationsordner vorhanden.' }

# ---------- 5) Google-Konto ----------
Write-Host ''
Write-Host 'Im Google-Konto bleibt noch (von Hand zu entfernen):' -ForegroundColor Cyan
$projektUrl = if ($scriptId) { "https://script.google.com/home/projects/$scriptId" } else { 'https://script.google.com/home' }
Write-Host "  - Apps-Script-Projekt AutoTimeLog: $projektUrl"
Write-Host '    Bereitstellen -> Bereitstellungen verwalten -> Web-App archivieren, danach Projekt in den Papierkorb.'
Write-Host '  - Kalenderzugriff widerrufen: https://myaccount.google.com/connections'
Write-Host '  - Tagestermine bleiben als Nachweis im Kalender; nicht mehr benötigte Serien dort löschen.'
if (-not $Ja -and (Read-AtJaNein 'Beide Seiten jetzt im Browser öffnen?' 'j')) {
    Start-Process $projektUrl
    Start-Process 'https://myaccount.google.com/connections'
}

Write-Host ''
if ($fehler) { Write-Host "Deinstallation mit $fehler Warnung(en) beendet, siehe oben." -ForegroundColor Yellow }
elseif ($verzoegert) { Write-Host "AutoTiming ist deinstalliert. Der Rest des Ordners $installDir wird nach dem Schließen dieses Fensters gelöscht." -ForegroundColor Green }
else { Write-Host 'AutoTiming ist deinstalliert.' -ForegroundColor Green }

if ($verzoegert) {
    if (-not $Ja) { Read-Host 'Enter zum Schließen' | Out-Null }
    # Hilfsprozess versucht es eine Minute lang alle 2 Sekunden, bis nichts mehr den Ordner festhält
    $pfad = $installDir.Replace("'", "''")
    $helfer = "for (`$i = 0; `$i -lt 30; `$i++) { Start-Sleep 2; Remove-Item -LiteralPath '$pfad' -Recurse -Force -ErrorAction SilentlyContinue; if (-not (Test-Path -LiteralPath '$pfad')) { break } }"
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($helfer))
    Start-Process powershell.exe -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', $enc -WindowStyle Hidden -WorkingDirectory $env:TEMP
    exit 0
}
Exit-At $(if ($fehler) { 1 } else { 0 })
