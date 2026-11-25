<#
.SYNOPSIS
  Meldet den ersten PC-Start des Tages an die AutoTiming-Web-App (Apps Script).
  Wird von der Aufgabenplanung bei Anmeldung, Entsperren und Aufwachen gestartet.
.PARAMETER Trigger
  Bezeichnung des Auslösers (Anmeldung, Entsperren, Aufwachen, Manuell).
.PARAMETER Force
  Ignoriert die lokale Tagessperre (zum Testen).
#>
param(
    [string]$Trigger = 'Manuell',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$dataDir = Join-Path $env:LOCALAPPDATA 'AutoTiming'
$stateFile = Join-Path $dataDir 'last.txt'
$logFile = Join-Path $dataDir 'autotiming.log'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

function Write-AtLog([string]$msg) {
    $line = '{0:yyyy-MM-dd HH:mm:ss} [{1}] {2}' -f (Get-Date), $Trigger, $msg
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

# Auslösezeit sofort festhalten (nicht erst nach Netzwerk-Wartezeit)
$now = Get-Date
$today = $now.ToString('yyyy-MM-dd')

if ($now.DayOfWeek -in 'Saturday', 'Sunday') { exit 0 }

if (-not $Force -and (Test-Path $stateFile)) {
    if ((Get-Content $stateFile -Raw).Trim() -eq $today) { exit 0 }
}

$configPath = Join-Path $PSScriptRoot 'config.json'
if (-not (Test-Path $configPath)) { Write-AtLog "config.json fehlt in $PSScriptRoot"; exit 1 }
$config = Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json

$body = @{
    token   = $config.Token
    action  = 'start'
    ts      = $now.ToString('yyyy-MM-ddTHH:mm:sszzz')
    trigger = $Trigger
} | ConvertTo-Json -Compress

$maxTries = 5
for ($i = 1; $i -le $maxTries; $i++) {
    try {
        $res = Invoke-RestMethod -Uri $config.WebAppUrl -Method Post -Body $body `
            -ContentType 'application/json; charset=utf-8' -TimeoutSec 60
        if ($res.ok) {
            Set-Content -Path $stateFile -Value $today -Encoding UTF8
            switch ($res.status) {
                'started'     { Write-AtLog ("Start gesetzt: roh {0} -> {1}" -f $res.raw, $res.start) }
                'already_set' { Write-AtLog 'Heute bereits gesetzt (Server).' }
                'no_event'    { Write-AtLog 'Kein Zeiterfassungstermin für heute gefunden.' }
                default       { Write-AtLog ("Status: {0}" -f $res.status) }
            }
            exit 0
        }
        Write-AtLog ("Fehler vom Server: {0}" -f $res.error)
        if ($res.error -eq 'unauthorized') { exit 1 }
    }
    catch {
        Write-AtLog ("Versuch {0}/{1} fehlgeschlagen: {2}" -f $i, $maxTries, $_.Exception.Message)
    }
    if ($i -lt $maxTries) { Start-Sleep -Seconds 60 }
}
exit 1
