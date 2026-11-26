<#
.SYNOPSIS
  Gemeinsame Funktionen für Start-, Update- und Install-AutoTiming.ps1 (per Dot-Sourcing geladen).
#>

$AtDataDir = Join-Path $env:LOCALAPPDATA 'AutoTiming'

function Read-AtConfig([string]$dir = $PSScriptRoot) {
    $path = Join-Path $dir 'config.json'
    if (-not (Test-Path $path)) { return $null }
    Get-Content $path -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Save-AtConfig($config, [string]$dir) {
    $json = $config | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText((Join-Path $dir 'config.json'), $json, (New-Object System.Text.UTF8Encoding $false))
}

<#
  Ruft die Web-App auf. Token und Einstellungen aus der config.json werden immer mitgeschickt,
  damit der Server stets mit dem Stand des PCs rechnet.
#>
function Invoke-AtApi($config, [hashtable]$payload, [int]$TimeoutSec = 60) {
    $body = @{ token = $config.Token }
    if ($config.Einstellungen) { $body.settings = $config.Einstellungen }
    foreach ($k in $payload.Keys) { $body[$k] = $payload[$k] }
    $json = $body | ConvertTo-Json -Depth 6 -Compress
    # UTF-8-Bytes senden, sonst gehen Umlaute (Name, Termintitel) in Windows PowerShell 5.1 verloren
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    Invoke-RestMethod -Uri $config.WebAppUrl -Method Post -Body $bytes `
        -ContentType 'application/json; charset=utf-8' -TimeoutSec $TimeoutSec
}

function Format-AtError($res) {
    if ($res.error -eq 'settings') { return 'Einstellungen ungültig: ' + ($res.details -join '; ') }
    if ($res.error -eq 'unauthorized') { return 'Token passt nicht zur Web-App (config.json prüfen).' }
    return [string]$res.error
}
