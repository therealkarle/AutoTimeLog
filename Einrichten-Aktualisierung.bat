@echo off
rem Geplante Kalender-Aktualisierung einrichten oder Uhrzeiten aendern (Abfrage hh:mm,hh:mm im Terminal).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Einrichten-Aktualisierung.ps1" %*
