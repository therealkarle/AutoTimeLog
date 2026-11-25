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
$config = Get-Content (Join-Path $PSScriptRoot 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json

$payload = @{ token = $config.Token; action = 'recalc' }
if ($Week) { $payload.week = $Week }

$res = Invoke-RestMethod -Uri $config.WebAppUrl -Method Post -Body ($payload | ConvertTo-Json -Compress) `
    -ContentType 'application/json; charset=utf-8' -TimeoutSec 120

if (-not $res.ok) { Write-Error "Fehler: $($res.error)"; exit 1 }

"Woche ab $($res.monday)"
$res.week | Select-Object date, title, netto, woche, soll, rest,
    @{ n = 'geändert'; e = { if ($_.changed) { 'ja' } else { '' } } } | Format-Table -AutoSize

if (-not $PSBoundParameters.ContainsKey('Week') -and $Host.Name -eq 'ConsoleHost') {
    Read-Host 'Enter zum Schließen' | Out-Null
}
