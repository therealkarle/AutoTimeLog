# AutoTiming – Einrichtung

Setzt beim ersten PC-Start des Tages die Startzeit im eigenen Zeiterfassungstermin (Google Kalender) und berechnet Soll-Ende, Pause, Netto und Wochenstand. Jede Person nutzt ihren eigenen Kalender, ihr eigenes Apps-Script-Projekt und ihr eigenes Arbeitszeitmodell. Feldbeschreibung des Termins: [FORMULAR.md](FORMULAR.md).

## Aufbau
| Teil | Wo | Zweck |
|---|---|---|
| `apps-script/Code.gs`, `appsscript.json` | Google Apps Script, je Person eine Kopie | Rechnet und schreibt in den eigenen Kalender |
| `AutoTiming-Setup.exe` | Release | Doppelklick-Einrichtung, enthält das komplette Paket (empfohlen) |
| `Setup-AutoTiming.cmd` / `.ps1` | PC | Komplette Ersteinrichtung inkl. eigenem Apps-Script-Projekt |
| `Termine-Planen.bat` / `.ps1` | PC | Künftige Tagestermine als Serie anlegen und durchrechnen (Vorschau, dann Bestätigung) |
| `Get-AutoTiming.ps1` | GitHub | Einzeiler: lädt das neueste Release und startet das Setup |
| `Install-AutoTiming.cmd` / `.ps1` | PC | Assistent: Verbindung, Arbeitszeitmodell, geplante Aufgabe |
| `Upgrade-AutoTiming.bat` / `.ps1` | PC | Neueste Version aus den GitHub-Releases installieren (auch automatisch) |
| `AutoTiming.Clasp.ps1` | PC | Node.js/clasp bereitstellen, Apps Script hochladen und bereitstellen |
| `AutoTiming-macOS.pkg` | Release | macOS-Installer, Installation ohne Adminrechte, startet danach das Setup |
| `mac/` | Mac | Mac-Client (`autotiming.mjs`, Node.js) mit Doppelklick-Startern `*.command`, siehe [macOS](#macos) |
| `build/` | Entwicklung | `SetupLauncher.cs` und `Build-SetupExe.ps1` für die Setup-EXE, `Build-MacPkg.sh` und `macos/` für den Mac-Installer |
| `VERSION` | Repo | Versionsnummer; eine Erhöhung auf `main` erzeugt automatisch ein Release |
| `Start-AutoTiming.ps1` | PC | Meldet den ersten PC-Start des Tages |
| `Update-AutoTiming.ps1` | PC | Woche neu berechnen (manuell oder mit `-Geplant` durch die Aufgabenplanung) |
| `Einrichten-Aktualisierung.bat` / `.ps1` | PC | Geplante Aufgabe für die tägliche Neuberechnung zu festen Uhrzeiten |
| `Kalender-Aktualisieren.bat` | PC | Laufende Woche sofort neu berechnen (Doppelklick), optional Datum als Argument für eine andere Woche |
| `AutoTiming.Common.ps1` | PC | Gemeinsame Funktionen |
| `config.example.json` | Verteilordner | Organisationsvorlage mit Standardwerten für den Assistenten |
| `apps-script/test.js` | Entwicklung | Test der Rechenlogik: `node apps-script/test.js` |

Installiert wird nach `%LOCALAPPDATA%\AutoTiming` (Skripte, `config.json`, Log, `tools\` mit Node.js und clasp, `gas\` mit der Verknüpfung zum eigenen Apps-Script-Projekt). Der Verteilordner kann danach wegfallen.

## Schnellstart für neue Kolleginnen und Kollegen (ca. 5 min)
1. `AutoTiming-Setup.exe` aus dem neuesten GitHub-Release laden und doppelklicken.
   Die EXE ist nicht signiert: Bei „Der Computer wurde durch Windows geschützt“ auf **Weitere Informationen → Trotzdem ausführen** klicken.
   Alternativ `AutoTiming.zip` entpacken und `Setup-AutoTiming.cmd` doppelklicken, bei öffentlichem Repo auch in PowerShell: `irm https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/Get-AutoTiming.ps1 | iex`
2. Das Setup erledigt der Reihe nach:
   - Node.js (portabel) und clasp nach `%LOCALAPPDATA%\AutoTiming	ools`, ohne Administratorrechte. Ein vorhandenes Node.js ab Version 20 wird mitbenutzt.
   - Öffnet [script.google.com/home/usersettings](https://script.google.com/home/usersettings): Schalter „Google Apps Script API“ einmalig auf **An**.
   - Google-Anmeldung im Browser (clasp), legt das Projekt `AutoTimeLog` im eigenen Konto an, lädt den Code hoch und stellt die Web-App bereit.
   - Öffnet den Apps-Script-Editor: Funktion `einrichten` → **Ausführen** → Zugriff erlauben. Das ist der einzige Klick, den Google nicht automatisieren lässt (Zustimmung zum Kalenderzugriff).
   - Holt den Token automatisch ab (einmalig, nur in den ersten 60 Minuten nach `einrichten`) und startet den Einrichtungsassistenten mit vorbelegter Verbindung.
   - Richtet die künftigen Tagestermine ein (siehe unten): Vorschau, dann erst nach `j` schreiben.
   - Fragt optional die tägliche Neuberechnung zu festen Uhrzeiten ab.
3. Erneut starten ist gefahrlos: Fertige Schritte werden erkannt und übersprungen.

**Künftige Tagestermine:** `Termine-Planen.bat` (läuft auch im Setup) fragt den üblichen Arbeitsbeginn und die Zahl der Wochen ab. Gibt es noch keine Serie, legt es ab morgen eine ganztägige Serie `Name 08:00 - auto` an allen Wochentagen mit Tagessoll an, ohne Enddatum, so wie ein von Hand angelegter Serientermin Mo–Fr. Tage mit vorhandenem Tagestermin bleiben ausgenommen. Danach rechnet es die gewählten Wochen durch (Ende mit `%`, Netto, Pause). Die Vorschau zeigt jeden Tag mit „neu (Serie)“ oder „wird angepasst“, geschrieben wird erst nach `j`. Der PC-Start ersetzt den geplanten Beginn durch den echten. Ohne Abfrage: `Termine-Planen.ps1 -Wochen 12 -Beginn 07:30 -Ja`, nur anpassen ohne Serie: `-OhneSerie`. Ändert sich später das Arbeitszeitmodell (z. B. Freitag frei), passt sich die bestehende Serie nicht an; Serie im Kalender kürzen und `Termine-Planen.bat` erneut ausführen.

**Bestehende Einrichtung verknüpfen:** Wer Apps Script von Hand angelegt hat, führt `Setup-AutoTiming.cmd -Verknuepfen` aus und gibt die Script-ID ein (Editor → Projekteinstellungen). Danach aktualisieren Updates auch den Apps-Script-Code; die Web-App-URL bleibt gleich.

## Updates
- **Automatisch:** Nach dem ersten erfolgreichen PC-Start des Tages prüft `Upgrade-AutoTiming.ps1` im Hintergrund das neueste GitHub-Release (höchstens alle 20 Stunden). Ergebnis im Log mit `[Update]`.
- **Abschalten:** in `%LOCALAPPDATA%\AutoTiming\config.json` `"AutoUpdate": false` setzen oder im Assistenten unter „3) Updates“ `n` wählen.
- **Manuell:** `Upgrade-AutoTiming.bat` doppelklicken, `-Force` installiert die aktuelle Version erneut (Reparatur).
- **Was erhalten bleibt:** `config.json` (Einstellungen, Token, Schalter), Log, Status, geplante Aufgaben und ihre Uhrzeiten, Google-Anmeldung. Neue Einstellungen einer Version kommen mit ihrem Standardwert dazu. Die vorige Version liegt in `backup\<Version>`.
- **Ablauf:** Paket laden → geänderten Apps-Script-Code hochladen und die bestehende Bereitstellung auf die neue Version setzen (URL bleibt) → `Install-AutoTiming -Unattended` aus dem neuen Paket, das die Einstellungen gegen die neue Web-App prüft. Schlägt ein Schritt fehl, bleibt die alte Version aktiv.
- **Ohne Verknüpfung:** Ändert ein Release den Apps-Script-Code und das Projekt ist nicht verknüpft, setzt das automatische Update aus und schreibt den Hinweis ins Log.
- **Privates Repo:** `"GitHubToken"` (fein granularer Token, nur Leserecht „Contents“ auf dieses Repo) in die `config.json` eintragen. Abweichendes Repo (Fork): `"UpdateRepo": "owner/name"`.
- **Neue Berechtigungen:** Fordert eine Version zusätzliche Google-Berechtigungen an, meldet das Update „Web-App antwortet nicht mit JSON“. Dann im Editor einmal `einrichten` ausführen und `Upgrade-AutoTiming.bat -Force` starten.

## Manuelle Einrichtung pro Person (ca. 10 min)
Nur nötig, wenn das Setup nicht genutzt werden kann (z. B. clasp durch die IT gesperrt).

### 1. Apps Script anlegen
1. [script.google.com](https://script.google.com) → **Neues Projekt**, Name `AutoTimeLog`.
2. Inhalt von `apps-script/Code.gs` in `Code.gs` einfügen.
3. Projekteinstellungen → „Manifestdatei appsscript.json im Editor anzeigen“ aktivieren, Inhalt von `apps-script/appsscript.json` einfügen.
4. Funktion `einrichten` auswählen → **Ausführen** → Kalenderzugriff erlauben. Das Protokoll zeigt Konto, Kalender und **Token**.
5. **Bereitstellen → Neue Bereitstellung → Web-App**, „Ausführen als: Ich“, „Zugriff: Jeder“. **Web-App-URL** kopieren.

### 2. PC einrichten
`Install-AutoTiming.cmd` doppelklicken. Der Assistent fragt ab:

| Frage | Beispiel | Wirkung |
|---|---|---|
| Web-App-URL, Token | aus Schritt 1 | Verbindung zum eigenen Apps Script |
| Name | `Anna` | Termintitel `Anna 07:30-16:00` |
| Stunden je Wochentag | Mo–Mi `8:00`, Do `4:00`, Fr `0` | Tagessoll; `0` = frei, `4:00` = halber Tag |
| Wochensoll | leer | Standard = Summe der Tage; abweichend z. B. `38,5` |
| Standardpause | `30` | Pause in Minuten, wenn kein Mittagspausentermin existiert |
| Pause ab Tagessoll | `6:00` | Kürzere Tage ohne Pause (Halbtage); gilt, solange *Mittagspause um* nicht gesetzt ist |
| Mittagspause um | `12:00`, `termin`, `termin 12:00` oder `-` | Pause nach Uhrzeit statt nach Tagessoll: Endet der Tag vor der Mittagspause, gibt es keine (`PauseUm`). `termin` = Beginn des Mittagspausentermins des Tages, ohne Termin gilt die Stundenregel bzw. die angehängte Uhrzeit. `-` = aus |
| Mittagspausentermin | `Mittagspause` | Titel des Kalendertermins, dessen Dauer die Pause vorgibt; `-` = aus |
| Mittagspause im Titel | `irgendwo` | `irgendwo` = Wort steht irgendwo im Titel (z. B. „Lange Mittagspause mit Lauf“), `anfang` = Titel muss damit beginnen |
| Rundung | `0,15,30,45` oder `15` | Startzeit wird auf diese Minuten abgerundet |
| Tagestermin anlegen | `j` | Fehlt an einem Arbeitstag der Termin, wird er angelegt; keine Serie nötig |
| Ende nach Terminen | `j` | Berechnetes Ende nie vor dem Ende des letzten Kalendertermins des Tages (`EndeNachTerminen`) |
| Termine zählen bis | `18:00` | Termine, die später enden (z. B. Sport am Abend), zählen dafür nicht; `-` = alle (`TermineBis`) |

Der Assistent prüft alles gegen die Web-App, zeigt Konto und erkannte Einstellungen und legt erst dann die geplante Aufgabe an (Anmeldung, Entsperren, Aufwachen). Bei Fehlern wird nichts gespeichert.

**Pause künftiger Tage abgleichen:** `Abgleich-Mittagspause.bat` doppelklicken (liegt auch in `%LOCALAPPDATA%\AutoTiming`). Abfrage der Quelle der Wahrheit (1 = Mittagspausentermin überschreibt `Pause:`, 2 = `Pause:` im Tagestermin passt den Mittagspausentermin an, 3 = neuere Änderung gilt) und der Wochenzahl ab der laufenden Woche. Danach folgt eine Vorschau; geschrieben wird erst nach `j`. Nur Tage ab morgen, die bereits einen Tagestermin haben, werden angepasst. Ohne Abfrage: `Abgleich-Mittagspause.ps1 -Quelle Mittagspause -Wochen 8 -Ja`.

**Kalender automatisch aktualisieren:** `Einrichten-Aktualisierung.bat` doppelklicken (liegt auch in `%LOCALAPPDATA%\AutoTiming`). Abfrage der Uhrzeiten im Format `hh:mm,hh:mm`, z. B. `09:00,13:00,17:00`. Die Aufgabe `AutoTiming-Aktualisierung` berechnet dann täglich zu diesen Zeiten die laufende Woche neu (Netto, Woche, Rest); verpasste Zeitpunkte werden nach dem Einschalten nachgeholt. Erneut starten ändert die Uhrzeiten, `-` entfernt die Aufgabe. Ohne Abfrage: `Einrichten-Aktualisierung.ps1 -Zeiten "09:00,17:00"` bzw. `-Entfernen`. Ergebnisse stehen im Log mit `[Aktualisierung]`.

**Einstellungen ändern:** Assistent erneut starten (`%LOCALAPPDATA%\AutoTiming\Install-AutoTiming.ps1` oder wieder das `.cmd`). Bisherige Werte sind vorbelegt. Alternativ `config.json` dort direkt bearbeiten; sie wird bei jedem Aufruf mitgeschickt. Änderungen gelten ab der laufenden Woche.


## macOS
Gleiche Web-App, gleiche `config.json`, gleiche Abläufe wie unter Windows. Der Mac-Client ist ein Node.js-Skript (`mac/autotiming.mjs`); fehlt Node.js ab Version 20, lädt das Setup eine portable Version (Prüfsumme von nodejs.org) nach `~/Library/Application Support/AutoTiming/tools`.

**Einrichtung:**
1. `AutoTiming-macOS.pkg` aus dem neuesten GitHub-Release laden und öffnen. Installiert wird nur für den eigenen Benutzer nach `~/Applications/AutoTiming`, ohne Administratorrechte.
   Das Paket ist nicht signiert: Meldet macOS „kann nicht geöffnet werden“, unter **Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen** bestätigen (ältere macOS-Versionen: Rechtsklick auf das Paket → Öffnen).
   Ohne Installer, im Terminal: `zsh -c "$(curl -fsSL https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/mac/get.sh)"`
2. Nach der Installation öffnet sich das Setup im Terminal, Ablauf wie unter Windows (Apps Script API, Google-Anmeldung, `einrichten` im Editor, Assistent, Tagestermine, tägliche Neuberechnung).

**Installiert** wird nach `~/Library/Application Support/AutoTiming` (Skripte, `config.json`, `autotiming.log`, `tools/`, `gas/`). Die Aufgaben sind launchd-Agenten in `~/Library/LaunchAgents`:
- `io.github.therealkarle.autotiming.start`: läuft bei Anmeldung und danach jede Minute, beendet sich aber sofort, wenn heute schon gemeldet wurde oder der Mac seit über 2 Minuten unbenutzt ist. Damit zählt die erste Aktivität des Tages, auch nach Ruhezustand oder Entsperren (launchd kennt dafür keine eigenen Auslöser). Fällt das Netz aus, bleibt die zuerst erkannte Startzeit erhalten und wird jede Minute erneut gesendet.
- `io.github.therealkarle.autotiming.aktualisierung`: tägliche Neuberechnung zu festen Uhrzeiten; verpasste Zeitpunkte holt macOS nach dem Aufwachen nach.

**Doppelklick-Starter** in `~/Library/Application Support/AutoTiming` und `~/Applications/AutoTiming`:

| Datei | Entspricht unter Windows |
|---|---|
| `AutoTiming-Setup.command` (`--verknuepfen` im Terminal) | `Setup-AutoTiming.cmd` |
| `AutoTiming-Einstellungen.command` | `Install-AutoTiming.cmd` |
| `Kalender-Aktualisieren.command` | `Kalender-Aktualisieren.bat` |
| `Termine-Planen.command` | `Termine-Planen.bat` |
| `Abgleich-Mittagspause.command` | `Abgleich-Mittagspause.bat` |
| `Einrichten-Aktualisierung.command` | `Einrichten-Aktualisierung.bat` |
| `Upgrade-AutoTiming.command` | `Upgrade-AutoTiming.bat` |

Parameter wie unter Windows, in Kleinschreibung mit `--`, z. B. `run.sh plan --wochen 12 --beginn 07:30 --ja`, `run.sh aktualisierung --zeiten "09:00,17:00"`, `run.sh install --uninstall`.

**Fehlersuche:** Log `~/Library/Application Support/AutoTiming/autotiming.log`, Test `"~/Library/Application Support/AutoTiming/run.sh" start --trigger Test --force`, Status der Agenten `launchctl list | grep autotiming`.

## Voraussetzungen und Grenzen
- Windows mit PowerShell 5.1 (Standard) oder macOS 12 und neuer, Google-Konto mit Kalender.
- Die Workspace-Verwaltung muss Web-Apps mit Zugriff „Jeder“ erlauben. Ist nur „Jeder in der Organisation“ freigegeben, kann der PC die Web-App ohne Anmeldung nicht aufrufen.
- Der Token schützt die öffentliche Web-App-URL; `config.json` nicht weitergeben. Neuer Token: Funktion `setupToken` ausführen, dann Assistent erneut starten.

## Fehlersuche
- Log: `%LOCALAPPDATA%\AutoTiming\autotiming.log`
- Test: `%LOCALAPPDATA%\AutoTiming\Start-AutoTiming.ps1 -Trigger Test -Force`
- Trockenlauf ohne Änderung: im Apps-Script-Editor Funktion `testRun`.
- Startzeit am selben Tag erneut setzen: Skripteigenschaft `lastStartDate` löschen und Test ausführen.
- Aufgabe entfernen: `Install-AutoTiming.ps1 -Uninstall`.

## Release erstellen
1. Änderungen auf `main` bringen, `node apps-script/test.js` muss ohne `FAIL` laufen.
2. `VERSION` erhöhen (z. B. `1.0.0` → `1.1.0`), committen, pushen.
3. Der Workflow `.github/workflows/release.yml` testet, baut `AutoTiming.zip` (ohne Tests und Entwicklungsdateien, siehe `.gitattributes`) und `AutoTiming-Setup.exe` auf Windows sowie `AutoTiming-macOS.pkg` auf macOS (inkl. Testinstallation) und legt das Release `v1.1.0` an.

Nur testen ohne Release: Actions → Release → „Run workflow“ mit „nur_bauen“, die Dateien liegen dann als Artefakte am Lauf.

Setup-EXE lokal bauen (nur Git und .NET Framework 4 nötig): `build\Build-SetupExe.ps1`, Ergebnis in `build\out`. Mac-Installer lokal auf einem Mac: `build/Build-MacPkg.sh`. Enthalten ist der committete Stand (`-Ref` für einen anderen). Die PCs ziehen es beim nächsten ersten PC-Start des Tages.

## Entwicklung mit clasp
Wer den Apps-Script-Code per [clasp](https://github.com/google/clasp) hochladen will: `.clasp.example.json` nach `.clasp.json` kopieren und die eigene Script-ID eintragen (Apps-Script-Editor → Projekteinstellungen). `.clasp.json` bleibt lokal und wird nicht eingecheckt.

## Lizenz
MIT, siehe [LICENSE](LICENSE).
