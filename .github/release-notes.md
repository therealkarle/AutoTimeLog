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


## Neu in 1.4.1

- Das `%` am berechneten Ende bleibt heute auch nach Erreichen des Feierabends stehen und entfällt erst am nächsten Tag


## Neu in 1.4.0

- Urlaubserkennung im Kalender
- `Future-Aktualisieren.bat`: Termine weiter in der Zukunft aktualisieren
- Mehrere Pausen pro Tag
