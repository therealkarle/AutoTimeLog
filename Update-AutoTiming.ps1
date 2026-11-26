<#
.SYNOPSIS
  Berechnet Netto, Woche und Rest einer Woche im Kalender neu (Startzeit bleibt unverändert).
.PARAMETER Week
  Ein beliebiges Datum der gewünschten Woche (yyyy-MM-dd). Standard: aktuelle Woche.
.EXAMPLE
  .\Update-AutoTiming.ps1
  .\Update-AutoTiming.ps1 -Week 2026-11-23
#>
param([string]$Week)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')

$config = Read-AtConfig
if (-not $config) { Write-Error "config.json fehlt in $PSScriptRoot. Install-AutoTiming ausführen."; exit 1 }

$payload = @{ action = 'recalc' }
if ($Week) { $payload.week = $Week }

$res = Invoke-AtApi $config $payload -TimeoutSec 120
if (-not $res.ok) { Write-Error ("Fehler: " + (Format-AtError $res)); exit 1 }

"Woche ab $($res.monday)"
$res.week | Select-Object date, title, netto, woche, soll, rest,
    @{ n = 'geändert'; e = { if ($_.changed) { 'ja' } else { '' } } } | Format-Table -AutoSize

if (-not $PSBoundParameters.ContainsKey('Week') -and $Host.Name -eq 'ConsoleHost') {
    Read-Host 'Enter zum Schließen' | Out-Null
}
