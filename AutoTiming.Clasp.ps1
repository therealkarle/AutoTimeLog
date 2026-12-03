<#
.SYNOPSIS
  Funktionen für das eigene Apps-Script-Projekt per clasp (von Setup- und Upgrade-AutoTiming.ps1
  per Dot-Sourcing geladen). Voraussetzung: AutoTiming.Common.ps1 ist geladen.

  Node.js und clasp landen in %LOCALAPPDATA%\AutoTiming\tools (keine Administratorrechte nötig).
  Ein vorhandenes Node.js ab Version 20 wird mitbenutzt. Das clasp-Projekt liegt in
  %LOCALAPPDATA%\AutoTiming\gas (.clasp.json mit der Script-ID, Quellcode in gas\src).
  Die Google-Anmeldung von clasp liegt in %USERPROFILE%\.clasprc.json.
#>

$AtToolsDir = Join-Path $AtDataDir 'tools'
$AtGasDir = Join-Path $AtDataDir 'gas'
$AtClaspVersion = '3.4.1'
$AtClaspJs = Join-Path $AtToolsDir 'clasp\node_modules\@google\clasp\build\src\index.js'
$AtClaspAuth = Join-Path $env:USERPROFILE '.clasprc.json'
$AtApiSettingsUrl = 'https://script.google.com/home/usersettings'

function Get-AtNode {
    $portable = Join-Path $AtToolsDir 'node\node.exe'
    if (Test-Path $portable) { return $portable }
    $sys = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($sys) {
        $v = (& $sys.Source --version) -replace '^v', ''
        try { if (([version]$v).Major -ge 20) { return $sys.Source } } catch { }
    }
    return $null
}

<# Lädt Node.js LTS (portabel, Prüfsumme von nodejs.org) und clasp in den tools-Ordner. #>
function Install-AtTools {
    New-Item -ItemType Directory -Force -Path $AtToolsDir | Out-Null
    $node = Get-AtNode
    if (-not $node) {
        Write-Host 'Lade Node.js (portabel, ca. 30 MB) …'
        $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
        $base = 'https://nodejs.org/dist/latest-v22.x'
        $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
        $line = ($sums -split "`n") | Where-Object { $_ -match "^([0-9a-f]{64})\s+(node-v[\d.]+-$arch\.zip)\s*$" } | Select-Object -First 1
        if (-not $line) { throw "Node.js-Paket für $arch nicht gefunden." }
        $null = $line -match "^([0-9a-f]{64})\s+(\S+)"
        $hash, $file = $Matches[1], $Matches[2]
        $zip = Join-Path $env:TEMP $file
        Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
        if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash.ToUpper()) { Remove-Item $zip; throw 'Prüfsumme von Node.js stimmt nicht.' }
        $tmp = Join-Path $AtToolsDir 'node-tmp'
        Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
        Remove-Item (Join-Path $AtToolsDir 'node') -Recurse -Force -ErrorAction SilentlyContinue
        Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName (Join-Path $AtToolsDir 'node')
        Remove-Item $tmp, $zip -Recurse -Force
        $node = Get-AtNode
    }
    $pkg = Join-Path $AtToolsDir 'clasp\node_modules\@google\clasp\package.json'
    $have = if (Test-Path $pkg) { (Get-Content $pkg -Raw | ConvertFrom-Json).version } else { '' }
    if ($have -ne $AtClaspVersion) {
        Write-Host "Installiere clasp $AtClaspVersion …"
        $npmCli = Join-Path (Split-Path $node) 'node_modules\npm\bin\npm-cli.js'
        $ErrorActionPreference = 'Continue'
        & $node $npmCli install --prefix (Join-Path $AtToolsDir 'clasp') --no-audit --no-fund --loglevel=error "@google/clasp@$AtClaspVersion" | Out-Host
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $AtClaspJs)) { throw 'clasp konnte nicht installiert werden.' }
    }
}

function Test-AtClaspReady { return [bool]((Get-AtNode) -and (Test-Path $AtClaspJs)) }

<#
  Führt clasp im gas-Ordner aus. -Interaktiv: Ausgabe direkt ins Fenster (z. B. login).
  Sonst: liefert @{ Code; Text } mit der gesamten Ausgabe.
#>
function Invoke-AtClasp([string[]]$Arguments, [switch]$Interaktiv) {
    $ErrorActionPreference = 'Continue'   # stderr von node darf nicht als Abbruch gelten
    New-Item -ItemType Directory -Force -Path $AtGasDir | Out-Null
    Push-Location $AtGasDir
    try {
        $node = Get-AtNode
        if ($Interaktiv) { & $node $AtClaspJs @Arguments | Out-Host; return @{ Code = $LASTEXITCODE; Text = '' } }
        $text = (& $node $AtClaspJs @Arguments 2>&1 | ForEach-Object { "$_" }) -join "`n"
        return @{ Code = $LASTEXITCODE; Text = $text }
    }
    finally { Pop-Location }
}

function Test-AtApiDisabled([string]$text) { return $text -match 'Apps Script API|usersettings' }

<# Erstes JSON-Objekt aus einer clasp-Ausgabe (Spinner-Text davor wird übersprungen). #>
function ConvertFrom-AtClaspJson([string]$text) {
    $i = $text.IndexOf('{')
    if ($i -lt 0) { return $null }
    try { return $text.Substring($i) | ConvertFrom-Json } catch { return $null }
}

<# Quellcode (Code.gs, appsscript.json) aus einem Paketordner nach gas\src übernehmen. #>
function Sync-AtGasSource([string]$packageDir) {
    $src = Join-Path $AtGasDir 'src'
    Remove-Item $src -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $src | Out-Null
    foreach ($f in 'Code.gs', 'appsscript.json') { Copy-Item (Join-Path $packageDir "apps-script\$f") $src -Force }
}

<# Prüfsumme über den Apps-Script-Code eines Paketordners (erkennt, ob ein Push nötig ist). #>
function Get-AtGasHash([string]$packageDir) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $all = foreach ($f in 'Code.gs', 'appsscript.json') {
        [System.IO.File]::ReadAllText((Join-Path $packageDir "apps-script\$f")).Replace("`r`n", "`n")
    }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($all -join "`n--`n"))
    return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '')
}

function Write-AtClaspProject([string]$scriptId) {
    New-Item -ItemType Directory -Force -Path $AtGasDir | Out-Null
    $json = [ordered]@{ scriptId = $scriptId; rootDir = 'src' } | ConvertTo-Json
    [System.IO.File]::WriteAllText((Join-Path $AtGasDir '.clasp.json'), $json, (New-Object System.Text.UTF8Encoding $false))
}

<# Legt ein neues Apps-Script-Projekt an und liefert die Script-ID. #>
function New-AtGasProject([string]$title = 'AutoTimeLog') {
    $tmp = Join-Path $AtDataDir 'gas-create'
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    $ErrorActionPreference = 'Continue'
    Push-Location $tmp
    try {
        $text = (& (Get-AtNode) $AtClaspJs --json create-script --type standalone --title $title 2>&1 | ForEach-Object { "$_" }) -join "`n"
        $code = $LASTEXITCODE
    }
    finally { Pop-Location; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    $res = ConvertFrom-AtClaspJson $text
    if ($code -ne 0 -or -not $res.scriptId) { return @{ ScriptId = $null; Text = $text } }
    Write-AtClaspProject $res.scriptId
    return @{ ScriptId = $res.scriptId; Text = $text }
}

<#
  Lädt den Code aus $packageDir hoch und veröffentlicht ihn. Mit $deploymentId wird die bestehende
  Bereitstellung aktualisiert (Web-App-URL bleibt gleich), sonst eine neue angelegt.
  Liefert @{ Ok; DeploymentId; Text }.
#>
function Publish-AtGas([string]$packageDir, [string]$deploymentId, [string]$description) {
    Sync-AtGasSource $packageDir
    $r = Invoke-AtClasp @('push', '-f')
    if ($r.Code -ne 0) { return @{ Ok = $false; Text = "push: $($r.Text)" } }
    $args2 = @('--json', 'create-deployment', '-d', $description)
    if ($deploymentId) { $args2 += @('-i', $deploymentId) }
    $r = Invoke-AtClasp $args2
    $res = ConvertFrom-AtClaspJson $r.Text
    if ($r.Code -ne 0 -or -not $res.deploymentId) { return @{ Ok = $false; Text = "deploy: $($r.Text)" } }
    [System.IO.File]::WriteAllText((Join-Path $AtGasDir 'deployed.sha256'), (Get-AtGasHash $packageDir))
    return @{ Ok = $true; DeploymentId = $res.deploymentId; Text = $r.Text }
}

function Get-AtDeployedGasHash {
    $f = Join-Path $AtGasDir 'deployed.sha256'
    if (Test-Path $f) { return (Get-Content $f -Raw).Trim() }
    return ''
}
