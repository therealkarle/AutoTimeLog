<#
.SYNOPSIS
  Installiert die neueste AutoTiming-Version aus den GitHub-Releases.
  Behält alles vom Nutzer: config.json (Einstellungen, Token), Log, Status, geplante Aufgaben, gas\.
  Ablauf: Release prüfen → Paket laden → Apps-Script-Code hochladen und Bereitstellung aktualisieren
  (nur wenn er sich geändert hat und das Projekt verknüpft ist) → Install-AutoTiming -Unattended aus
  dem neuen Paket (kopiert die Skripte, ergänzt neue Einstellungen mit Standardwerten, prüft gegen die Web-App).
  Die vorherige Version liegt danach in %LOCALAPPDATA%\AutoTiming\backup\<Version>.
.PARAMETER Geplant
  Aufruf durch Start-AutoTiming (einmal täglich): nur wenn "AutoUpdate" in der config.json nicht false ist,
  höchstens einmal je 20 Stunden, ohne Ausgabe, alles ins Log mit [Update].
.PARAMETER Force
  Auch installieren, wenn die Version nicht neuer ist (Reparatur).
.EXAMPLE
  .\Upgrade-AutoTiming.ps1
  .\Upgrade-AutoTiming.ps1 -Force
#>
param(
    [switch]$Geplant,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')
. (Join-Path $PSScriptRoot 'AutoTiming.Clasp.ps1')

$checkFile = Join-Path $AtDataDir 'update-check.txt'

function Write-AtUpd([string]$msg, [string]$color = 'Gray') {
    New-Item -ItemType Directory -Force -Path $AtDataDir | Out-Null
    Add-Content -Path (Join-Path $AtDataDir 'autotiming.log') -Value ('{0:yyyy-MM-dd HH:mm:ss} [Update] {1}' -f (Get-Date), $msg) -Encoding UTF8
    if (-not $Geplant) { Write-Host $msg -ForegroundColor $color }
}
function Close-AtUpd([int]$code) {
    if (-not $Geplant -and $Host.Name -eq 'ConsoleHost') { Read-Host 'Enter zum Schließen' | Out-Null }
    exit $code
}

$config = Read-AtConfig $AtDataDir
if (-not $config) { Write-AtUpd "Keine config.json in $AtDataDir. Zuerst Setup-AutoTiming ausführen." 'Red'; Close-AtUpd 1 }

if ($Geplant) {
    if ($config.AutoUpdate -eq $false) { exit 0 }
    if ((Test-Path $checkFile) -and ((Get-Date) - (Get-Item $checkFile).LastWriteTime).TotalHours -lt 20) { exit 0 }
}
Set-Content -Path $checkFile -Value (Get-Date -Format s) -Encoding UTF8

# ---------- Neueste Version abfragen ----------
$repo = if ($config.UpdateRepo) { $config.UpdateRepo } else { $AtDefaultRepo }
$headers = @{ 'User-Agent' = 'AutoTiming-Updater'; Accept = 'application/vnd.github+json' }
if ($config.GitHubToken) { $headers.Authorization = "Bearer $($config.GitHubToken)" }
try { $rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers $headers -TimeoutSec 30 }
catch {
    $hint = if ("$_" -match '404') { ' (Repo privat? Dann "GitHubToken" mit Leserecht in die config.json eintragen.)' } else { '' }
    Write-AtUpd "Release-Abfrage fehlgeschlagen: $($_.Exception.Message)$hint" 'Red'; Close-AtUpd 1
}

$current = Get-AtVersion $AtDataDir
try { $latest = [version]($rel.tag_name.TrimStart('v')) } catch { Write-AtUpd "Unbekanntes Versionsformat: $($rel.tag_name)" 'Red'; Close-AtUpd 1 }
if ($latest -le $current -and -not $Force) {
    Write-AtUpd "Aktuell (installiert $current, neueste $latest)." 'Green'
    Close-AtUpd 0
}
Write-AtUpd "Update $current → $latest wird installiert …" 'Cyan'

# ---------- Paket laden und entpacken ----------
$work = Join-Path $env:TEMP "AutoTiming-update-$latest"
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $work | Out-Null
$zip = Join-Path $work 'paket.zip'
try {
    $asset = @($rel.assets) | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
    if ($asset) {
        $h = $headers.Clone(); $h.Accept = 'application/octet-stream'
        Invoke-WebRequest $asset.url -Headers $h -OutFile $zip -UseBasicParsing
    }
    else { Invoke-WebRequest $rel.zipball_url -Headers $headers -OutFile $zip -UseBasicParsing }
    Unblock-File $zip
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, (Join-Path $work 'x'))
}
catch { Write-AtUpd "Download fehlgeschlagen: $($_.Exception.Message)" 'Red'; Close-AtUpd 1 }

$pkg = Get-ChildItem (Join-Path $work 'x') -Recurse -Filter 'Install-AutoTiming.ps1' | Select-Object -First 1
if (-not $pkg -or -not (Test-Path (Join-Path $pkg.DirectoryName 'apps-script\Code.gs'))) {
    Write-AtUpd 'Paket unvollständig (Install-AutoTiming.ps1 oder apps-script\Code.gs fehlt).' 'Red'; Close-AtUpd 1
}
$pkgDir = $pkg.DirectoryName

# ---------- Apps-Script-Code ----------
$newHash = Get-AtGasHash $pkgDir
$gasChanged = $newHash -ne (Get-AtDeployedGasHash)
if ($gasChanged) {
    $linked = $config.ScriptId -and $config.DeploymentId -and (Test-Path (Join-Path $AtGasDir '.clasp.json'))
    if (-not $linked) {
        $msg = 'Apps-Script-Code hat sich geändert, das Projekt ist aber nicht verknüpft. Setup-AutoTiming -Verknuepfen ausführen oder Code.gs von Hand übernehmen.'
        if ($Geplant) { Write-AtUpd "$msg Update ausgesetzt." ; exit 1 }
        Write-AtUpd $msg 'Yellow'
        if ((Read-Host 'Trotzdem nur den PC-Teil aktualisieren? (j/n) [n]') -notmatch '^[jJ]') { Close-AtUpd 1 }
    }
    else {
        if (-not (Test-AtClaspReady)) {
            try { Install-AtTools } catch { Write-AtUpd "clasp nicht verfügbar: $($_.Exception.Message)" 'Red'; Close-AtUpd 1 }
        }
        $p = Publish-AtGas $pkgDir $config.DeploymentId "AutoTiming $latest"
        if (-not $p.Ok) {
            $hint = if ($p.Text -match 'invalid_grant|login|credentials') { ' Google-Anmeldung abgelaufen: Setup-AutoTiming -Verknuepfen ausführen.' } else { '' }
            Write-AtUpd "Apps-Script-Update fehlgeschlagen, PC-Teil bleibt auf $current.$hint $($p.Text)" 'Red'
            Close-AtUpd 1
        }
        Write-AtUpd "Apps-Script-Code aktualisiert, Bereitstellung $($config.DeploymentId) zeigt auf die neue Version." 'Green'
    }
}

# ---------- PC-Teil ----------
$backup = Join-Path $AtDataDir "backup\$current"
New-Item -ItemType Directory -Force -Path $backup | Out-Null
Get-ChildItem $AtDataDir -File | Where-Object { $_.Extension -in '.ps1', '.bat', '.cmd' -or $_.Name -eq 'VERSION' } |
    Copy-Item -Destination $backup -Force

$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$ErrorActionPreference = 'Continue'   # stderr des Kindprozesses nicht als Abbruch werten
$out =& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $pkgDir 'Install-AutoTiming.ps1') -Unattended -KeinePause 2>&1 | ForEach-Object { "$_" }
if ($LASTEXITCODE -ne 0) {
    Write-AtUpd ("Installation fehlgeschlagen, alte Skripte bleiben aktiv: " + (($out | Select-Object -Last 5) -join ' | ')) 'Red'
    Close-AtUpd 1
}
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
Write-AtUpd "AutoTiming $latest installiert. Einstellungen und Aufgaben unverändert übernommen. Sicherung: $backup" 'Green'
Close-AtUpd 0
