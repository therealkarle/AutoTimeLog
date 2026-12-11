<#
.SYNOPSIS
  Einrichtungsassistent für AutoTiming.
  Fragt Web-App-Adresse, Token und das Arbeitszeitmodell ab, prüft alles gegen die Web-App,
  kopiert die Skripte nach %LOCALAPPDATA%\AutoTiming und legt die geplante Aufgabe an.
  Erneut ausführen, um Einstellungen zu ändern (bisherige Werte sind vorbelegt, Enter übernimmt sie).
  Muss nicht als Administrator laufen.
.PARAMETER Vorlage
  Organisationsvorlage mit Standardwerten. Standard: config.example.json neben diesem Skript.
.PARAMETER Unattended
  Keine Rückfragen, vorhandene config.json bzw. Vorlage wird unverändert übernommen.
.PARAMETER OhneAufgabe
  Nur Konfiguration prüfen und Dateien installieren, keine geplante Aufgabe anlegen.
.PARAMETER WebAppUrl
  Web-App-Adresse vorgeben (Setup-AutoTiming übergibt sie), die Abfrage entfällt.
.PARAMETER Token
  Token vorgeben (Setup-AutoTiming übergibt ihn), die Abfrage entfällt.
.PARAMETER KeinePause
  Am Ende nicht auf Enter warten (Aufruf aus Setup-AutoTiming oder Upgrade-AutoTiming).
.PARAMETER Uninstall
  Entfernt die geplante Aufgabe (Dateien und Log bleiben erhalten).
#>
param(
    [string]$Vorlage,
    [switch]$Unattended,
    [switch]$OhneAufgabe,
    [string]$WebAppUrl,
    [string]$Token,
    [switch]$KeinePause,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'AutoTiming.Common.ps1')
$taskName = 'AutoTiming'
$installDir = $AtDataDir
$days = 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    "Aufgabe '$taskName' entfernt. Dateien liegen weiter in $installDir."
    return
}

function Get-AtProp($obj, [string]$path, $default = $null) {
    foreach ($p in $path.Split('.')) {
        if ($null -eq $obj -or -not ($obj.PSObject.Properties.Name -contains $p)) { return $default }
        $obj = $obj.$p
    }
    if ($null -eq $obj -or "$obj" -eq '') { return $default }
    return $obj
}

function Read-AtValue([string]$prompt, $default, [string]$pattern = '', [string]$hint = '') {
    while ($true) {
        $shown = if ($null -ne $default -and "$default" -ne '') { " [$default]" } else { '' }
        $v = (Read-Host "$prompt$shown").Trim()
        if ($v -eq '') { $v = "$default" }
        if ($v -eq '' -and $pattern -and '' -notmatch $pattern) { Write-Host '  Bitte einen Wert eingeben.' -ForegroundColor Yellow; continue }
        if ($pattern -and $v -notmatch $pattern) { Write-Host "  Ungültig. $hint" -ForegroundColor Yellow; continue }
        return $v
    }
}

# ---------- Ausgangswerte: vorhandene Konfiguration > Vorlage ----------
$existing = Read-AtConfig $installDir
if (-not $existing) { $existing = Read-AtConfig $PSScriptRoot }   # Altinstallation im Skriptordner
if (-not $Vorlage) { $Vorlage = Join-Path $PSScriptRoot 'config.example.json' }
$template = if (Test-Path $Vorlage) { Get-Content $Vorlage -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }

function Get-AtDefault([string]$path, $fallback) {
    $v = Get-AtProp $existing $path
    if ($null -eq $v) { $v = Get-AtProp $template $path }
    if ($null -eq $v) { $v = $fallback }
    return $v
}

$url = Get-AtDefault 'WebAppUrl' ''
if ($url -match 'DEINE_DEPLOYMENT_ID') { $url = '' }
$token = Get-AtDefault 'Token' ''
if ($token -match 'TOKEN_AUS') { $token = '' }
$presetConnection = [bool]($WebAppUrl -and $Token)
if ($WebAppUrl) { $url = $WebAppUrl }
if ($Token) { $token = $Token }
$autoUpdate = [bool](Get-AtDefault 'AutoUpdate' $true)
# Ohne gespeicherte Wahl (Altinstallation) fragt erst der nächste interaktive Lauf; unbeaufsichtigt bleibt der Desktop unberührt.
$desktopLink = Get-AtProp $existing 'Desktopverknuepfung'
if ($null -ne $desktopLink) { $desktopLink = [bool]$desktopLink }

$s = [ordered]@{
    Name                = Get-AtDefault 'Einstellungen.Name' ''
    Arbeitstage         = [ordered]@{}
    Wochensoll          = Get-AtDefault 'Einstellungen.Wochensoll' ''
    Pause               = Get-AtDefault 'Einstellungen.Pause' 60
    PauseAbTagessoll    = Get-AtDefault 'Einstellungen.PauseAbTagessoll' '6:00'
    PauseUm             = [string](Get-AtDefault 'Einstellungen.PauseUm' '')
    MindestzeitNachPause = [int](Get-AtDefault 'Einstellungen.MindestzeitNachPause' 30)
    Mittagspausentermin = Get-AtDefault 'Einstellungen.Mittagspausentermin' 'Mittagspause'
    MittagspauseImTitel = Get-AtDefault 'Einstellungen.MittagspauseImTitel' 'irgendwo'
    Rundung             = Get-AtDefault 'Einstellungen.Rundung' '0,10,15,20,30,40,45,50'
    TermineAnlegen      = [bool](Get-AtDefault 'Einstellungen.TermineAnlegen' $true)
    EndeNachTerminen    = [bool](Get-AtDefault 'Einstellungen.EndeNachTerminen' $true)
    TermineBis          = [string](Get-AtDefault 'Einstellungen.TermineBis' '18:00')
    Urlaubskalender     = [string](Get-AtDefault 'Einstellungen.Urlaubskalender' '')
    UrlaubName          = [string](Get-AtDefault 'Einstellungen.UrlaubName' '')
}
$stdHours = @{ Mo = '8:00'; Di = '8:00'; Mi = '8:00'; Do = '8:00'; Fr = '8:00'; Sa = '0'; So = '0' }
foreach ($d in $days) { $s.Arbeitstage[$d] = [string](Get-AtDefault "Einstellungen.Arbeitstage.$d" $stdHours[$d]) }

# ---------- Abfrage ----------
if (-not $Unattended) {
    Write-Host ''
    Write-Host 'AutoTiming einrichten' -ForegroundColor Cyan
    Write-Host 'Hinweis: Der Wert in eckigen Klammern [ ] ist der Standardwert. Enter ohne Eingabe übernimmt ihn.' -ForegroundColor Yellow
    Write-Host ''
    Write-Host '1) Verbindung zur eigenen Web-App (aus dem Apps-Script-Projekt, siehe README)' -ForegroundColor Cyan
    if ($presetConnection) {
        Write-Host "Web-App-URL und Token vom Setup übernommen."
    }
    else {
        $url = Read-AtValue 'Web-App-URL' $url '^https://script\.google\.com/.+/exec$' 'Erwartet: https://script.google.com/macros/s/…/exec'
        $tokShown = if ($token) { $token.Substring(0, 4) + '… (Enter = behalten)' } else { '' }
        $t = (Read-Host "Token$(if ($tokShown) { " [$tokShown]" })").Trim()
        if ($t) { $token = $t }
        while (-not $token) { $token = (Read-Host 'Token (aus der Funktion einrichten)').Trim() }
    }

    Write-Host ''
    Write-Host '2) Arbeitszeitmodell' -ForegroundColor Cyan
    $s.Name = Read-AtValue 'Name im Termintitel (z. B. Vorname)' $s.Name '^[^\d:]+$' 'Ohne Ziffern und Doppelpunkt.'
    Write-Host 'Sollstunden je Wochentag: 8:00 = ganzer Tag, 4:00 = halber Tag, 0 = frei'
    $hourPattern = '^(0|\d{1,2}([:.,]\d{1,2})?)$'
    function ConvertTo-AtMinutes([string]$h) {
        $v = $h -replace ',', '.'
        if ($v -match '^(\d+):(\d+)$') { return [int]$Matches[1] * 60 + [int]$Matches[2] }
        return [int][math]::Round([double]$v * 60)
    }
    $wd = 'Mo', 'Di', 'Mi', 'Do', 'Fr'
    $wdMin = @($wd | ForEach-Object { ConvertTo-AtMinutes $s.Arbeitstage[$_] } | Select-Object -Unique)
    $simple = $wdMin.Count -eq 1 -and (ConvertTo-AtMinutes $s.Arbeitstage.Sa) -eq 0 -and (ConvertTo-AtMinutes $s.Arbeitstage.So) -eq 0
    $ja = Read-AtValue 'Mo–Fr gleiche Stunden, Sa und So frei? (j/n)' $(if ($simple) { 'j' } else { 'n' }) '^[jJnN]'
    if ($ja -match '^[jJ]') {
        $h = Read-AtValue '  Mo–Fr je' $s.Arbeitstage.Mo $hourPattern 'Beispiele: 8:00, 7,5, 4'
        foreach ($d in $wd) { $s.Arbeitstage[$d] = $h }
        $s.Arbeitstage.Sa = '0'; $s.Arbeitstage.So = '0'
    }
    else {
        foreach ($d in $days) {
            $s.Arbeitstage[$d] = Read-AtValue "  $d" $s.Arbeitstage[$d] $hourPattern 'Beispiele: 8:00, 7,5, 4, 0'
        }
    }
    $sum = 0
    foreach ($d in $days) { $sum += ConvertTo-AtMinutes $s.Arbeitstage[$d] }
    $sumText = '{0}:{1:00}' -f [math]::Floor($sum / 60), ($sum % 60)
    Write-Host "  Summe: $sumText h"
    $ws = Read-AtValue 'Wochensoll (Enter = Summe)' $(if ($s.Wochensoll) { $s.Wochensoll } else { $sumText }) '^\d{1,2}([:.,]\d{1,2})?$' 'Beispiel: 38,5 oder 38:30'
    $s.Wochensoll = if ((ConvertTo-AtMinutes $ws) -eq $sum) { '' } else { $ws }
    $s.Pause = [int](Read-AtValue 'Standardpause in Minuten (ohne Mittagspausentermin)' $s.Pause '^\d{1,3}$' 'Minuten als Zahl.')
    Write-Host 'Pause nach Uhrzeit: Wer vor der Mittagspause fertig ist, hat keine Pause.'
    Write-Host '  hh:mm = feste Uhrzeit, termin = Beginn des Mittagspausentermins, termin 12:00 = Termin, sonst 12:00, - = nach Tagessoll'
    $pu = Read-AtValue 'Mittagspause um' $(if ($s.PauseUm) { $s.PauseUm } else { '-' }) '^(-|\d{1,2}:\d{2}|termin([ ,]+\d{1,2}:\d{2})?)$' 'Beispiele: 12:00, termin, termin 12:00, -'
    $s.PauseUm = if ($pu -eq '-') { '' } else { $pu }
    if ($s.PauseUm) {
        $s.MindestzeitNachPause = [int](Read-AtValue 'Mindestarbeitszeit nach der Pause in Minuten (darunter keine Pause, 0 = aus)' $s.MindestzeitNachPause '^\d{1,3}$' 'Minuten als Zahl, z. B. 30.')
    }
    if (-not $s.PauseUm -or $s.PauseUm -match '^termin$') {
        $s.PauseAbTagessoll = Read-AtValue 'Pause erst ab Tagessoll von (Stunden)' $s.PauseAbTagessoll $hourPattern 'Beispiel: 6:00'
    }
    $s.Mittagspausentermin = Read-AtValue 'Titel des Mittagspausentermins im Kalender ("-" = nicht verwenden)' $s.Mittagspausentermin
    if ($s.Mittagspausentermin -eq '-') { $s.Mittagspausentermin = '' }
    else { $s.MittagspauseImTitel = Read-AtValue 'Mittagspausentermin erkennen: irgendwo im Titel oder nur am Titelanfang? (irgendwo/anfang)' $s.MittagspauseImTitel '^(irgendwo|anfang)$' 'irgendwo oder anfang' }
    Write-Host 'Startzeit runden: Der Arbeitsbeginn wird auf die nächstfrühere erlaubte Minute abgerundet.'
    Write-Host '  Liste = erlaubte Minuten je Stunde, z. B. 0,15,30,45: Start 8:07 wird 8:00, Start 8:22 wird 8:15'
    Write-Host '  eine Zahl = Abstand in Minuten, z. B. 15 (gleich wie 0,15,30,45), 1 = nicht runden'
    $s.Rundung = Read-AtValue 'Erlaubte Startminuten' $s.Rundung '^\d{1,2}([,; ]+\d{1,2})*$' 'Beispiele: 0,15,30,45 oder 15 oder 1'
    $ja = Read-AtValue 'Tagestermin an Arbeitstagen automatisch anlegen? (j/n)' $(if ($s.TermineAnlegen) { 'j' } else { 'n' }) '^[jJnN]'
    $s.TermineAnlegen = $ja -match '^[jJ]'
    $ja = Read-AtValue 'Ende nie vor dem Ende des letzten Kalendertermins des Tages? (j/n)' $(if ($s.EndeNachTerminen) { 'j' } else { 'n' }) '^[jJnN]'
    $s.EndeNachTerminen = $ja -match '^[jJ]'
    if ($s.EndeNachTerminen) {
        $s.TermineBis = Read-AtValue 'Dabei nur Termine zählen, die spätestens enden um (hh:mm, "-" = alle)' $s.TermineBis '^(-|\d{1,2}:\d{2})$' 'Beispiel: 18:00'
    }

    Write-Host ''
    Write-Host '3) Updates' -ForegroundColor Cyan
    $ja = Read-AtValue 'Neue Versionen automatisch installieren (einmal täglich beim ersten PC-Start)? (j/n)' $(if ($autoUpdate) { 'j' } else { 'n' }) '^[jJnN]'
    $autoUpdate = $ja -match '^[jJ]'

    Write-Host ''
    Write-Host '4) Desktopverknüpfung' -ForegroundColor Cyan
    $ja = Read-AtValue 'Verknüpfung "Kalender aktualisieren" auf dem Desktop anlegen (Woche per Doppelklick neu rechnen)? (j/n)' $(if ($desktopLink -ne $false) { 'j' } else { 'n' }) '^[jJnN]'
    $desktopLink = $ja -match '^[jJ]'
}
if (-not $s.Wochensoll) { $s.Remove('Wochensoll') }

# Übrige Schlüssel (AutoUpdate, UpdateRepo, GitHubToken, ScriptId, DeploymentId …) bleiben erhalten,
# neue Schlüssel aus der Vorlage kommen mit ihrem Standardwert dazu.
$c = [ordered]@{ WebAppUrl = $url; Token = $token; AutoUpdate = $autoUpdate }
if ($null -ne $desktopLink) { $c.Desktopverknuepfung = $desktopLink }
foreach ($src in $existing, $template) {
    if (-not $src) { continue }
    foreach ($p in $src.PSObject.Properties) {
        if ($p.Name -in 'WebAppUrl', 'Token', 'AutoUpdate', 'Desktopverknuepfung', 'Einstellungen' -or $c.Contains($p.Name)) { continue }
        $c[$p.Name] = $p.Value
    }
}
$c.Einstellungen = [pscustomobject]$s
$config = [pscustomobject]$c
if (-not $config.WebAppUrl -or -not $config.Token -or -not $s.Name) {
    throw 'Web-App-URL, Token und Name sind Pflicht. Assistent ohne -Unattended ausführen.'
}

# ---------- Prüfen gegen die Web-App ----------
Write-Host ''
Write-Host 'Prüfe Verbindung und Einstellungen …'
$res = Invoke-AtApi $config @{ action = 'settings' }
if (-not $res.ok) {
    Write-Host ('Abbruch: ' + (Format-AtError $res)) -ForegroundColor Red
    Write-Host 'Nichts wurde gespeichert. Assistent erneut starten.'
    exit 1
}
Write-Host "Verbunden mit $($res.account), Kalender '$($res.calendar)'." -ForegroundColor Green
$res.settings | Format-List | Out-String | Write-Host

# ---------- Dateien installieren ----------
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
if ((Resolve-Path $PSScriptRoot).Path -ne (Resolve-Path $installDir).Path) {
    Copy-AtFiles $PSScriptRoot $installDir
}
Save-AtConfig $config $installDir

# ---------- Desktopverknüpfung „Kalender aktualisieren“ ----------
$lnkPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AutoTiming - Kalender aktualisieren.lnk'
try {
    if ($null -eq $desktopLink) { }
    elseif ($desktopLink) {
        $wsh = New-Object -ComObject WScript.Shell
        $lnk = $wsh.CreateShortcut($lnkPath)
        $lnk.TargetPath = Join-Path $installDir 'Kalender-Aktualisieren.bat'
        $lnk.WorkingDirectory = $installDir
        $lnk.Description = 'AutoTiming: Kalender der laufenden Woche neu berechnen (Netto, Woche, Rest)'
        $lnk.Save()
        if (-not $Unattended) { Write-Host "Desktopverknüpfung angelegt: $lnkPath" -ForegroundColor Green }
    }
    elseif (Test-Path $lnkPath) {
        Remove-Item $lnkPath -Force
        Write-Host 'Desktopverknüpfung entfernt.'
    }
}
catch { Write-Host "Desktopverknüpfung nicht möglich: $($_.Exception.Message)" -ForegroundColor Yellow }
if ($OhneAufgabe) { "Installiert in $installDir (ohne geplante Aufgabe)."; return }

# ---------- Geplante Aufgabe ----------
$script = Join-Path $installDir 'Start-AutoTiming.ps1'
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"

# Task-XML direkt, weil Entsperr- und Ereignis-Trigger per Cmdlet nicht vollständig abbildbar sind.
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>AutoTiming: setzt die Startzeit im Google Kalender beim ersten PC-Start des Tages.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$user</UserId>
    </LogonTrigger>
    <SessionStateChangeTrigger>
      <Enabled>true</Enabled>
      <StateChange>SessionUnlock</StateChange>
      <UserId>$user</UserId>
    </SessionStateChangeTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
    </EventTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$user</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT15M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>$ps</Command>
      <Arguments>-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$script" -Trigger PC-Start</Arguments>
    </Exec>
  </Actions>
</Task>
"@

Register-ScheduledTask -TaskName $taskName -Xml $xml -Force | Out-Null
Write-Host "Aufgabe '$taskName' angelegt (Anmeldung, Entsperren, Aufwachen)." -ForegroundColor Green
Write-Host "Installiert in: $installDir"
Write-Host "Log:            $installDir\autotiming.log"
Write-Host "Woche neu rechnen: $installDir\Update-AutoTiming.ps1"
Write-Host 'Einstellungen ändern: Install-AutoTiming erneut ausführen.'
Write-Host ("Automatische Updates: {0} (Version {1})" -f $(if ($config.AutoUpdate) { 'an' } else { 'aus' }), (Get-AtVersion $installDir))
if (-not $Unattended -and -not $KeinePause -and $Host.Name -eq 'ConsoleHost') { Read-Host 'Enter zum Schließen' | Out-Null }
