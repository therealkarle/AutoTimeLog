<#
.SYNOPSIS
  Einzeiler-Start fuer neue PCs: laedt das neueste AutoTiming-Release und startet Setup-AutoTiming.
  Aufruf in PowerShell (nur bei oeffentlichem Repo):
    irm https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/Get-AutoTiming.ps1 | iex
#>
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$repo = 'therealkarle/AutoTimeLog'
$headers = @{ 'User-Agent' = 'AutoTiming-Setup' }

$rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers $headers
$work = Join-Path $env:TEMP "AutoTiming-setup-$($rel.tag_name)"
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $work | Out-Null
$zip = Join-Path $work 'paket.zip'
$asset = @($rel.assets) | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
$url = if ($asset) { $asset.browser_download_url } else { $rel.zipball_url }
Write-Host "Lade AutoTiming $($rel.tag_name) ..."
Invoke-WebRequest $url -Headers $headers -OutFile $zip -UseBasicParsing
Unblock-File $zip
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($zip, (Join-Path $work 'x'))
$setup = Get-ChildItem (Join-Path $work 'x') -Recurse -Filter 'Setup-AutoTiming.ps1' | Select-Object -First 1
if (-not $setup) { throw 'Setup-AutoTiming.ps1 nicht im Paket gefunden.' }
& "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File $setup.FullName
