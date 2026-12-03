<#
.SYNOPSIS
  Baut AutoTiming-Setup.exe: packt den Git-Stand (git archive, ohne Dateien mit export-ignore) als AutoTiming.zip
  und bettet ihn in den kleinen C#-Starter SetupLauncher.cs ein. Benötigt nur Git und das .NET Framework 4.
.PARAMETER Ref
  Git-Stand für das Paket. Standard: HEAD (nicht committete Änderungen sind nicht enthalten).
.PARAMETER OutDir
  Zielordner für AutoTiming.zip und AutoTiming-Setup.exe. Standard: build\out
#>
param(
    [string]$Ref = 'HEAD',
    [string]$OutDir
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $PSScriptRoot 'out' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$zip = Join-Path $OutDir 'AutoTiming.zip'
$exe = Join-Path $OutDir 'AutoTiming-Setup.exe'

git -C $root archive --format=zip --prefix=AutoTiming/ -o $zip $Ref
if ($LASTEXITCODE -ne 0) { throw 'git archive fehlgeschlagen.' }

$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
if (-not (Test-Path "$fw\csc.exe")) { $fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319' }

& "$fw\csc.exe" /nologo /target:exe /optimize+ /platform:anycpu "/out:$exe" `
    "/resource:$zip,AutoTiming.zip" `
    "/reference:$fw\System.IO.Compression.dll" "/reference:$fw\System.IO.Compression.FileSystem.dll" `
    (Join-Path $PSScriptRoot 'SetupLauncher.cs')
if ($LASTEXITCODE -ne 0) { throw 'csc fehlgeschlagen.' }
Get-Item $zip, $exe | Select-Object Name, @{ n = 'KB'; e = { [math]::Round($_.Length / 1KB) } }
