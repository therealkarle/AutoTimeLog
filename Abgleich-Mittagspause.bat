@echo off
rem Pause kuenftiger Tage zwischen Tagestermin und Mittagspausentermin abgleichen (mit Abfrage im Terminal).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Abgleich-Mittagspause.ps1" %*
