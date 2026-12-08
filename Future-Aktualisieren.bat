@echo off
rem Alle Tagestermine bis zu einem Jahr im Voraus neu berechnen. -Einrichten legt die woechentliche Aufgabe an, -Entfernen entfernt sie.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Future-Aktualisieren.ps1" %*
