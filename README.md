# AutoTiming – Einrichtung

Setzt beim ersten PC-Start des Tages die Startzeit im Zeiterfassungstermin (Google Kalender), berechnet Soll-Ende, Pause, Netto und Wochenkumulierung. Feldbeschreibung: [FORMULAR.md](FORMULAR.md).

## Dateien
| Datei | Zweck |
|---|---|
| `apps-script/Code.gs` | Logik + Kalenderzugriff (läuft in Google Apps Script) |
| `apps-script/appsscript.json` | Manifest (Zeitzone Europe/Berlin, Kalender-Berechtigung) |
| `apps-script/test.js` | Lokaler Test der Rechenlogik: `node apps-script/test.js` |
| `Start-AutoTiming.ps1` | Wird von der Aufgabenplanung gestartet, meldet den Start |
| `Update-AutoTiming.ps1` | Manuelle Neuberechnung einer Woche |
| `Install-AutoTiming.ps1` | Legt die geplante Aufgabe an (`-Uninstall` entfernt sie) |
| `config.example.json` | Vorlage für `config.json` |

## 1. Apps Script anlegen (einmalig, ca. 5 min)
1. script.google.com → **Neues Projekt**, Name `AutoTiming`.
2. Inhalt von `apps-script/Code.gs` in `Code.gs` einfügen.
3. Projekteinstellungen → „Manifestdatei appsscript.json im Editor anzeigen“ aktivieren, Inhalt von `apps-script/appsscript.json` einfügen.
4. Funktion `setupToken` auswählen → **Ausführen** → Kalender-Berechtigung erteilen. Token aus dem Ausführungsprotokoll kopieren.
5. Funktion `testRun` ausführen → Protokoll zeigt die Berechnung der aktuellen Woche, ohne etwas zu ändern.
6. **Bereitstellen → Neue Bereitstellung → Web-App**, „Ausführen als: Ich“, „Zugriff: Jeder“. Web-App-URL kopieren.

## 2. PC einrichten
```powershell
Copy-Item config.example.json config.json
```
URL und Token in `config.json` eintragen, dann:
```powershell
.\Install-AutoTiming.ps1
```
```powershell
.\Start-AutoTiming.ps1 -Trigger Test -Force
```
Log: `%LOCALAPPDATA%\AutoTiming\autotiming.log`

## Hinweise
- Nach Änderungen an `Code.gs`: **Bereitstellungen verwalten → Bearbeiten → Neue Version**, sonst läuft die alte Version weiter.
- Der Token schützt die öffentliche Web-App-URL; `config.json` nicht weitergeben.
- Zum erneuten Setzen der Startzeit am selben Tag: im Apps-Script-Editor unter Projekteinstellungen → Skripteigenschaften `lastStartDate` löschen und `Start-AutoTiming.ps1 -Force` ausführen.
