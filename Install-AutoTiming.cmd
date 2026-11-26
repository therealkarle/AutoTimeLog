@echo off
rem Doppelklick-Start des Einrichtungsassistenten (umgeht die Skriptsperre nur für diesen Aufruf).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-AutoTiming.ps1" %*
