@echo off
rem Kuenftige Tagestermine einrichten (Serie fuer alle Arbeitstage) und durchrechnen, mit Vorschau und Bestaetigung.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Termine-Planen.ps1" %*
