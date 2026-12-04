@echo off
rem Doppelklick: AutoTiming vollstaendig von diesem Rechner entfernen (fragt vorher nach).
rem Die Datei selbst wird beim Deinstallieren geloescht. "(goto)" beendet deshalb vorher den Batch-Kontext,
rem der Rest der Zeile laeuft ohne die Datei weiter (Pfade sind bereits eingesetzt).
cd /d "%TEMP%" & (goto) 2>nul & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Deinstallieren.ps1" %*
