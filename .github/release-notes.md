## Installation

Schritt-für-Schritt-Anleitung: **[Installation in ca. 5 Minuten](https://github.com/therealkarle/AutoTimeLog#installation-in-ca-5-minuten)**

## Welche Datei für welches System

| System | Datei | Hinweis |
|---|---|---|
| **Windows 10/11** | `AutoTiming-Setup.exe` | Herunterladen und doppelklicken. Bei „Der Computer wurde durch Windows geschützt“: **Weitere Informationen → Trotzdem ausführen**. |
| **macOS 12 und neuer** | `AutoTiming-macOS.pkg` | Herunterladen und öffnen. Bei „kann nicht geöffnet werden“: **Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen**. |
| Windows und macOS | `AutoTiming.zip` | Nicht für die Erstinstallation nötig. Paket für die automatischen Updates und für die manuelle Installation unter Windows (`Setup-AutoTiming.cmd`). |

Bestehende Installationen mit aktivem AutoUpdate holen sich diese Version beim nächsten ersten Start des Tages selbst, manuell per `Upgrade-AutoTiming.bat`.


## Deinstallation

`Deinstallieren.bat` (Windows) bzw. `Deinstallieren.command` (macOS) im Installationsordner doppelklicken. Details: **[Deinstallation](https://github.com/therealkarle/AutoTimeLog#deinstallation)**


## Neu in 1.5.2

- Außer-Haus-Termine, die vor `TermineBis` (18:00) enden, unterbrechen den Tag nur noch: Danach wird weitergearbeitet, das Ende rückt nach hinten und die Zeit wird abgezogen
- Ein Tag ist erst am nächsten Kalendertag abgeschlossen: Ein berechnetes Ende (`%`) wird heute auch nach Erreichen der Uhrzeit neu geplant. Wer früher oder später geht, trägt die Uhrzeit ohne `%` ein


## Neu in 1.5.1

- Ein später Termin ist nur noch eine Untergrenze: Der letzte Arbeitstag der Woche (auch ein halber Tag) nimmt weiter die Reststunden auf
- Künftige Tage zeigen `Woche` und `Rest` als voraussichtlichen Stand am Tagesende


## Neu in 1.5.0

- Außer-Haus-Termine: Ein berechnetes Ende liegt nie innerhalb eines Außer-Haus-Termins
- Mindestarbeitszeit nach der Pause (`MindestzeitNachPause`, Standard 30 min): Bleibt weniger übrig, entfällt die Pause (nur mit `PauseUm`)
- Berechnetes Netto trägt ein `%`; ein von Hand gesetztes Netto bleibt stehen
- `Netto: -` oder der Titel `Name -` macht den Tag komplett frei, der Titel wird `Name 🏝️`
- Ein geändertes Wochensoll gilt für alle Resttage der Woche und ersetzt dort frühere Eingaben
- Windows: Geplante Läufe starten ohne sichtbares Fenster. Bei bestehenden Installationen dafür `Einrichten-Aktualisierung` erneut ausführen (ebenso `Future-Aktualisieren`, falls als geplanter Lauf eingerichtet)


## Neu in 1.4.1

- Das `%` am berechneten Ende bleibt heute auch nach Erreichen des Feierabends stehen und entfällt erst am nächsten Tag


## Neu in 1.4.0

- Urlaubserkennung im Kalender
- `Future-Aktualisieren.bat`: Termine weiter in der Zukunft aktualisieren
- Mehrere Pausen pro Tag
