<#
.SYNOPSIS
  Gemeinsame Funktionen aller AutoTiming-Skripte (per Dot-Sourcing geladen).
#>

$AtDataDir = Join-Path $env:LOCALAPPDATA 'AutoTiming'
$AtDefaultRepo = 'therealkarle/AutoTimeLog'
# Windows PowerShell 5.1 spricht ohne diese Zeile kein TLS 1.2 (GitHub, nodejs.org)
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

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
    if ($res -is [string]) {
        return 'Web-App antwortet nicht mit JSON. Meist fehlt die Google-Berechtigung: im Apps-Script-Editor die Funktion "einrichten" ausführen und Zugriff erlauben.'
    }
    if ($res.error -eq 'settings') { return 'Einstellungen ungültig: ' + ($res.details -join '; ') }
    if ($res.error -eq 'unauthorized') { return 'Token passt nicht zur Web-App (config.json prüfen).' }
    return [string]$res.error
}

<#
  Aufgabenaktion für geplante Läufe ohne sichtbares Fenster. powershell.exe ist eine Konsolenanwendung:
  Selbst mit -WindowStyle Hidden blendet die Aufgabenplanung das Fenster kurz ein (unter Windows 11
  mit Windows Terminal als Standard auch dauerhaft). conhost.exe --headless startet die Konsole ohne Fenster.
  Ohne conhost.exe (sehr altes Windows 10) bleibt es beim bisherigen Aufruf.
#>
function New-AtTaskAction([string]$ScriptPath, [string]$ScriptArguments, [string]$WorkingDirectory) {
    $ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
    $conhost = "$env:WINDIR\System32\conhost.exe"
    $psArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ScriptPath`" $ScriptArguments"
    if (Test-Path $conhost) {
        return New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$ps`" $psArgs" -WorkingDirectory $WorkingDirectory
    }
    New-ScheduledTaskAction -Execute $ps -Argument $psArgs -WorkingDirectory $WorkingDirectory
}

<# Installierte Version (Datei VERSION), 0.0.0 wenn unbekannt. #>
function Get-AtVersion([string]$dir = $PSScriptRoot) {
    $f = Join-Path $dir 'VERSION'
    if (Test-Path $f) {
        $v = (Get-Content $f -Raw).Trim().TrimStart('v')
        try { return [version]$v } catch { }
    }
    return [version]'0.0.0'
}

<#
  Kopiert alle Programmdateien eines Pakets (Repo-Stand oder entpacktes Release) in den
  Installationsordner. Nutzerdaten (config.json, Log, Status, gas\) werden nie angefasst.
#>
function Copy-AtFiles([string]$source, [string]$target) {
    New-Item -ItemType Directory -Force -Path $target, (Join-Path $target 'apps-script') | Out-Null
    Get-ChildItem $source -File | Where-Object {
        $_.Extension -in '.ps1', '.bat', '.cmd', '.md' -or $_.Name -in 'VERSION', 'LICENSE', 'config.example.json'
    } | Copy-Item -Destination $target -Force
    foreach ($f in 'Code.gs', 'appsscript.json') {
        $src = Join-Path $source "apps-script\$f"
        if (Test-Path $src) { Copy-Item $src (Join-Path $target 'apps-script') -Force }
    }
    Get-ChildItem $target -Filter *.ps1 | Unblock-File
}
