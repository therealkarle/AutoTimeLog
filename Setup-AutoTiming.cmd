@echo off
rem Ersteinrichtung per Doppelklick: Werkzeuge, eigenes Apps Script, Web-App, Token, Assistent.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-AutoTiming.ps1" %*
