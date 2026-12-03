<#
.SYNOPSIS
  Meldet den ersten PC-Start des Tages an die AutoTiming-Web-App (Apps Script).
  Wird von der Aufgabenplanung bei Anmeldung, Entsperren und Aufwachen gestartet.
  Ob der Tag ein Arbeitstag ist, entscheidet der Server anhand der Einstellungen.
.PARAMETER Trigger
  Bezeichnung des Auslösers (PC-Start, Test, Manuell).
.PARAMETER Force
  Ignoriert die lokale Tagessperre (zum Testen).
#>
param(
    [string]$Trigger = 'Manuell',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')

$stateFile = Join-Path $AtDataDir 'last.txt'
$logFile = Join-Path $AtDataDir 'autotiming.log'
New-Item -ItemType Directory -Force -Path $AtDataDir | Out-Null

function Write-AtLog([string]$msg) {
    $line = '{0:yyyy-MM-dd HH:mm:ss} [{1}] {2}' -f (Get-Date), $Trigger, $msg
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

# Auslösezeit sofort festhalten (nicht erst nach Netzwerk-Wartezeit)
$now = Get-Date
$today = $now.ToString('yyyy-MM-dd')

if (-not $Force -and (Test-Path $stateFile)) {
    if ((Get-Content $stateFile -Raw).Trim() -eq $today) { exit 0 }
}

$config = Read-AtConfig
if (-not $config) { Write-AtLog "config.json fehlt in $PSScriptRoot. Install-AutoTiming ausführen."; exit 1 }

# Update-Prüfung als eigener, unsichtbarer Prozess (blockiert den Start nicht und darf diese Skripte ersetzen).
# Upgrade-AutoTiming prüft selbst AutoUpdate und die 20-Stunden-Sperre.
function Start-AtUpgradeCheck {
    if ($config.AutoUpdate -eq $false -or $Trigger -eq 'Test') { return }
    $upg = Join-Path $PSScriptRoot 'Upgrade-AutoTiming.ps1'
    if (-not (Test-Path $upg)) { return }
    try {
        Start-Process "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden `
            -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$upg`" -Geplant"
    }
    catch { Write-AtLog "Update-Prüfung nicht gestartet: $($_.Exception.Message)" }
}

$payload = @{ action = 'start'; ts = $now.ToString('yyyy-MM-ddTHH:mm:sszzz'); trigger = $Trigger }

$maxTries = 5
for ($i = 1; $i -le $maxTries; $i++) {
    try {
        $res = Invoke-AtApi $config $payload
        if ($res.ok) {
            Set-Content -Path $stateFile -Value $today -Encoding UTF8
            switch ($res.status) {
                'started' {
                    $neu = if ($res.created) { ' (Tagestermin neu angelegt)' } else { '' }
                    Write-AtLog ("Start gesetzt: roh {0} -> {1}{2}" -f $res.raw, $res.start, $neu)
                }
                'already_set' { Write-AtLog 'Heute bereits gesetzt (Server).' }
                'no_event'    { Write-AtLog 'Kein Arbeitstag laut Einstellungen und kein Tagestermin vorhanden.' }
                default       { Write-AtLog ("Status: {0}" -f $res.status) }
            }
            Start-AtUpgradeCheck
            exit 0
        }
        Write-AtLog ("Fehler vom Server: {0}" -f (Format-AtError $res))
        if ($res.error -in 'unauthorized', 'settings') { exit 1 }
    }
    catch {
        Write-AtLog ("Versuch {0}/{1} fehlgeschlagen: {2}" -f $i, $maxTries, $_.Exception.Message)
    }
    if ($i -lt $maxTries) { Start-Sleep -Seconds 60 }
}
exit 1
