<#
.SYNOPSIS
  Gleicht die Pause künftiger Tage zwischen Tagestermin ("Pause:") und Mittagspausentermin ab.
  Fragt die Quelle der Wahrheit und den Zeitraum ab, zeigt eine Vorschau und schreibt erst nach Bestätigung.
.PARAMETER Quelle
  Mittagspause = Mittagspausentermin überschreibt "Pause:" im Tagestermin
  Tagestermin  = "Pause:" im Tagestermin passt die Dauer des Mittagspausentermins an
  Neuere       = die zuletzt geänderte Seite gilt
  Ohne Angabe wird im Terminal gefragt.
.PARAMETER Wochen
  Anzahl Wochen ab der laufenden Woche (1–26). Ohne Angabe wird gefragt (Standard 4).
.PARAMETER Ja
  Ohne Rückfrage übernehmen (Vorschau wird trotzdem angezeigt).
.EXAMPLE
  .\Abgleich-Mittagspause.ps1
  .\Abgleich-Mittagspause.ps1 -Quelle Mittagspause -Wochen 8 -Ja
#>
param(
    [ValidateSet('Mittagspause', 'Tagestermin', 'Neuere')]
    [string]$Quelle,
    [ValidateRange(1, 26)]
    [int]$Wochen,
    [switch]$Ja
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')

$config = Read-AtConfig
if (-not $config) { $config = Read-AtConfig $AtDataDir }
if (-not $config) { Write-Error "config.json fehlt in $PSScriptRoot und $AtDataDir. Install-AutoTiming ausführen."; exit 1 }

function Close-AtWindow { if ($Host.Name -eq 'ConsoleHost' -and -not $Ja) { Read-Host 'Enter zum Schließen' | Out-Null } }

Write-Host ''
Write-Host 'Mittagspause für künftige Tage abgleichen' -ForegroundColor Cyan

if (-not $Quelle) {
    Write-Host ''
    Write-Host 'Welche Angabe ist die Quelle der Wahrheit?'
    Write-Host '  1 = Mittagspausentermin  (überschreibt "Pause:" im Tagestermin)'
    Write-Host '  2 = Tagestermin          (passt die Dauer des Mittagspausentermins an)'
    Write-Host '  3 = Neuere Änderung      (die zuletzt geänderte Seite gilt)'
    do { $a = (Read-Host 'Auswahl [1]').Trim(); if ($a -eq '') { $a = '1' } } until ($a -match '^[123]$')
    $Quelle = @{ '1' = 'Mittagspause'; '2' = 'Tagestermin'; '3' = 'Neuere' }[$a]
}
if (-not $Wochen) {
    do { $w = (Read-Host 'Wie viele Wochen ab dieser Woche? [4]').Trim(); if ($w -eq '') { $w = '4' } }
    until ($w -match '^\d{1,2}$' -and [int]$w -ge 1 -and [int]$w -le 26)
    $Wochen = [int]$w
}
$source = @{ Mittagspause = 'lunch'; Tagestermin = 'day'; Neuere = 'newest' }[$Quelle]

function Show-AtDays($days) {
    $days | Select-Object @{ n = 'Datum'; e = { $_.date } },
        @{ n = 'Pause'; e = { if ($null -ne $_.pause) { "$($_.pause) min" } else { '' } } },
        @{ n = 'Mittagspausentermin'; e = {
            if ($null -eq $_.lunchBefore) { '-' }
            elseif ($null -ne $_.lunch) { "$($_.lunchBefore) -> $($_.lunch) min" }
            else { "$($_.lunchBefore) min" } } },
        @{ n = 'Tagestermin'; e = { if ($_.changed) { 'wird geändert' } else { '' } } } |
        Format-Table -AutoSize | Out-String | Write-Host
}

Write-Host ''
Write-Host "Vorschau ($Quelle, $Wochen Wochen) …"
$res = Invoke-AtApi $config @{ action = 'future'; source = $source; weeks = $Wochen; dryRun = $true } -TimeoutSec 300
if (-not $res.ok) { Write-Host ('Fehler: ' + (Format-AtError $res)) -ForegroundColor Red; Close-AtWindow; exit 1 }

$days = @($res.days)
if (-not $days.Count) { Write-Host 'Keine künftigen Tagestermine im Zeitraum gefunden.'; Close-AtWindow; exit 0 }
Show-AtDays $days
$todo = @($days | Where-Object { $_.changed -or $null -ne $_.lunch })
if (-not $todo.Count) { Write-Host 'Alles stimmt bereits überein, nichts zu ändern.' -ForegroundColor Green; Close-AtWindow; exit 0 }

if (-not $Ja) {
    $ok = (Read-Host "$($todo.Count) Tag(e) ändern? (j/n) [n]").Trim()
    if ($ok -notmatch '^[jJ]') { Write-Host 'Abgebrochen, nichts geändert.'; Close-AtWindow; exit 0 }
}

$res = Invoke-AtApi $config @{ action = 'future'; source = $source; weeks = $Wochen; dryRun = $false } -TimeoutSec 300
if (-not $res.ok) { Write-Host ('Fehler: ' + (Format-AtError $res)) -ForegroundColor Red; Close-AtWindow; exit 1 }
$done = @($res.days | Where-Object { $_.changed -or $null -ne $_.lunch })
Write-Host "$($done.Count) Tag(e) geändert." -ForegroundColor Green
Close-AtWindow
