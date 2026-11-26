<#
.SYNOPSIS
  Berechnet Netto, Woche und Rest einer Woche im Kalender neu (Startzeit bleibt unverändert).
.PARAMETER Week
  Ein beliebiges Datum der gewünschten Woche (yyyy-MM-dd). Standard: aktuelle Woche.
.PARAMETER Geplant
  Aufruf durch die geplante Aufgabe "AutoTiming-Aktualisierung": keine Ausgabe, keine Rückfrage,
  Ergebnis und Fehler gehen ins Log (%LOCALAPPDATA%\AutoTiming\autotiming.log).
.EXAMPLE
  .\Update-AutoTiming.ps1
  .\Update-AutoTiming.ps1 -Week 2026-11-23
  .\Update-AutoTiming.ps1 -Geplant
#>
param(
    [string]$Week,
    [switch]$Geplant
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')

function Write-AtLog([string]$msg) {
    New-Item -ItemType Directory -Force -Path $AtDataDir | Out-Null
    $line = '{0:yyyy-MM-dd HH:mm:ss} [Aktualisierung] {1}' -f (Get-Date), $msg
    Add-Content -Path (Join-Path $AtDataDir 'autotiming.log') -Value $line -Encoding UTF8
}

$config = Read-AtConfig
if (-not $config) {
    $msg = "config.json fehlt in $PSScriptRoot. Install-AutoTiming ausführen."
    if ($Geplant) { Write-AtLog $msg; exit 1 }
    Write-Error $msg; exit 1
}

$payload = @{ action = 'recalc' }
if ($Week) { $payload.week = $Week }

if ($Geplant) {
    # Bis zu 3 Versuche, falls das Netz nach dem Aufwachen noch nicht steht
    for ($i = 1; $i -le 3; $i++) {
        try {
            $res = Invoke-AtApi $config $payload -TimeoutSec 120
            if ($res.ok) {
                $n = @($res.week | Where-Object { $_.changed }).Count
                Write-AtLog ("Woche ab {0} neu berechnet, {1} Termin(e) geändert." -f $res.monday, $n)
                exit 0
            }
            Write-AtLog ("Fehler vom Server: {0}" -f (Format-AtError $res))
            exit 1
        }
        catch {
            Write-AtLog ("Versuch {0}/3 fehlgeschlagen: {1}" -f $i, $_.Exception.Message)
            if ($i -lt 3) { Start-Sleep -Seconds 60 }
        }
    }
    exit 1
}

$res = Invoke-AtApi $config $payload -TimeoutSec 120
if (-not $res.ok) { Write-Error ("Fehler: " + (Format-AtError $res)); exit 1 }

"Woche ab $($res.monday)"
$res.week | Select-Object date, title, netto, woche, soll, rest,
    @{ n = 'geändert'; e = { if ($_.changed) { 'ja' } else { '' } } } | Format-Table -AutoSize

if (-not $PSBoundParameters.ContainsKey('Week') -and $Host.Name -eq 'ConsoleHost') {
    Read-Host 'Enter zum Schließen' | Out-Null
}
