<#
.SYNOPSIS
  Richtet die künftigen Tagestermine ein, wie bei einem von Hand angelegten Serientermin:
  Fehlen sie, wird ab morgen eine ganztägige Serie für alle künftigen Arbeitstage angelegt
  ("Name 08:00 - auto"; der PC-Start ersetzt den geplanten Beginn durch den echten).
  Anschließend werden die nächsten Wochen durchgerechnet (Ende, Netto, Pause).
  Zeigt zuerst eine Vorschau, geschrieben wird erst nach Bestätigung.
.PARAMETER Wochen
  Wie viele Wochen ab der laufenden Woche durchgerechnet werden (1–26). Ohne Angabe wird gefragt (Standard 8).
.PARAMETER Beginn
  Üblicher Arbeitsbeginn für die Planung neuer Termine (hh:mm). Ohne Angabe wird gefragt.
.PARAMETER OhneSerie
  Keine Serie anlegen, nur vorhandene künftige Tagestermine anpassen.
.PARAMETER Ja
  Ohne Rückfrage übernehmen (Vorschau wird trotzdem angezeigt).
.PARAMETER KeinePause
  Am Ende nicht auf Enter warten (Aufruf aus Setup-AutoTiming).
.EXAMPLE
  .\Termine-Planen.ps1
  .\Termine-Planen.ps1 -Wochen 12 -Beginn 07:30 -Ja
#>
param(
    [ValidateRange(1, 26)]
    [int]$Wochen,
    [string]$Beginn,
    [switch]$OhneSerie,
    [switch]$Ja,
    [switch]$KeinePause
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')

$configDir = $PSScriptRoot
$config = Read-AtConfig
if (-not $config) { $config = Read-AtConfig $AtDataDir; $configDir = $AtDataDir }
function Close-AtWindow { if ($Host.Name -eq 'ConsoleHost' -and -not $Ja -and -not $KeinePause) { Read-Host 'Enter zum Schließen' | Out-Null } }
if (-not $config) { Write-Host "config.json fehlt. Zuerst Setup-AutoTiming ausführen." -ForegroundColor Red; Close-AtWindow; exit 1 }

Write-Host ''
Write-Host 'Künftige Tagestermine einrichten' -ForegroundColor Cyan

$defBeginn = if ($config.PlanStart) { $config.PlanStart } else { '08:00' }
# Arbeitsbeginn braucht nur eine neue Serie; mit -OhneSerie oder -Ja gilt der gespeicherte Wert ohne Rückfrage
if (-not $Beginn -and ($OhneSerie -or $Ja)) { $Beginn = $defBeginn }
if (-not $Beginn) {
    do { $Beginn = (Read-Host "Üblicher Arbeitsbeginn für die Planung (hh:mm) [$defBeginn]").Trim(); if ($Beginn -eq '') { $Beginn = $defBeginn } }
    until ($Beginn -match '^([01]?\d|2[0-3]):[0-5]\d$')
}
if (-not $Wochen) {
    do { $w = (Read-Host 'Wie viele Wochen ab dieser Woche durchrechnen? [8]').Trim(); if ($w -eq '') { $w = '8' } }
    until ($w -match '^\d{1,2}$' -and [int]$w -ge 1 -and [int]$w -le 26)
    $Wochen = [int]$w
}
$payload = @{ action = 'plan'; weeks = $Wochen; planStart = $Beginn; series = -not $OhneSerie }

Write-Host ''
Write-Host 'Vorschau …'
$res = Invoke-AtApi $config ($payload + @{ dryRun = $true }) -TimeoutSec 300
if (-not $res.ok) { Write-Host ('Fehler: ' + (Format-AtError $res)) -ForegroundColor Red; Close-AtWindow; exit 1 }

if ($res.series) {
    Write-Host ("Neue Serie: '{0}' an {1}, ab {2}, ohne Enddatum." -f $res.series.title, $res.series.weekdays, $res.series.start) -ForegroundColor Yellow
    if ($res.series.excluded) { Write-Host "  $($res.series.excluded) Tag(e) mit vorhandenem Tagestermin bleiben ausgenommen." }
}
elseif ($res.existingSeries) { Write-Host 'Serie für die Tagestermine ist bereits vorhanden, es werden nur Termine angepasst.' }

$days = @($res.days)
$days | Select-Object @{ n = 'Datum'; e = { $_.date } }, @{ n = 'Titel'; e = { $_.title } },
    @{ n = 'Netto'; e = { $_.netto } },
    @{ n = 'Pause'; e = { if ($null -ne $_.pause) { "$($_.pause) min" } else { '' } } },
    @{ n = 'Aktion'; e = { if ($_.created) { 'neu (Serie)' } elseif ($_.changed) { 'wird angepasst' } else { '' } } } |
    Format-Table -AutoSize | Out-String | Write-Host

$todo = @($days | Where-Object { $_.created -or $_.changed -or $null -ne $_.lunch })
if (-not $res.series -and -not $todo.Count) { Write-Host 'Alles ist bereits eingerichtet, nichts zu ändern.' -ForegroundColor Green; Close-AtWindow; exit 0 }

if (-not $Ja) {
    $frage = if ($res.series) { 'Serie anlegen und Termine anpassen? (j/n) [n]' } else { "$($todo.Count) Termin(e) anpassen? (j/n) [n]" }
    if ((Read-Host $frage).Trim() -notmatch '^[jJ]') { Write-Host 'Abgebrochen, nichts geändert.'; Close-AtWindow; exit 0 }
}

$res = Invoke-AtApi $config ($payload + @{ dryRun = $false }) -TimeoutSec 300
if (-not $res.ok) { Write-Host ('Fehler: ' + (Format-AtError $res)) -ForegroundColor Red; Close-AtWindow; exit 1 }
$done = @($res.days | Where-Object { $_.changed -or $null -ne $_.lunch })
if ($res.series) { Write-Host "Serie ab $($res.series.start) angelegt." -ForegroundColor Green }
Write-Host "$($done.Count) Termin(e) angepasst." -ForegroundColor Green

# Arbeitsbeginn für spätere Läufe merken (wird nicht an die Web-App geschickt)
if ($config.PlanStart -ne $Beginn) {
    if ($config.PSObject.Properties.Name -contains 'PlanStart') { $config.PlanStart = $Beginn }
    else { $config | Add-Member -NotePropertyName PlanStart -NotePropertyValue $Beginn }
    Save-AtConfig $config $configDir
}
Close-AtWindow
