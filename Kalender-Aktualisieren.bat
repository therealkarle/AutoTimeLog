@echo off
rem Kalender sofort neu berechnen (Netto, Woche, Rest). Ohne Argument: laufende Woche, sonst z. B. 2026-11-23.
if "%~1"=="" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update-AutoTiming.ps1"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update-AutoTiming.ps1" -Week %1
  pause
)
