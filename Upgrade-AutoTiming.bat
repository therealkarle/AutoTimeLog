@echo off
rem Neueste AutoTiming-Version aus GitHub installieren (Einstellungen bleiben erhalten).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Upgrade-AutoTiming.ps1" %*
