# AutoTiming

**Automatische Arbeitszeiterfassung im eigenen Google Kalender, für Windows und macOS.**

> Entstanden für die internen Abläufe der [digitalagenten](https://digitalagenten.com/) und offen für alle, die ihre Arbeitszeit ebenso unkompliziert erfassen möchten.

Beim ersten Einschalten des Rechners am Tag trägt AutoTiming die Startzeit in einen Termin im eigenen Google Kalender ein und rechnet daraus Feierabend, Pause, Nettozeit und Wochenstand aus. Kein Server, kein Konto bei einem Drittanbieter: Die Daten bleiben im eigenen Google-Konto.

```
Anna 07:30 - %16:00

Pause: 30 min
Netto: 8:00 h
Woche: 24:00 / 40:00 h
Rest: 16:00 h
```

## Funktionen
- **Startzeit automatisch:** Erste Anmeldung, Entsperren oder Aufwachen des Tages zählt als Arbeitsbeginn, auf Wunsch gerundet.
- **Feierabend vorgeschlagen:** Ende = Start + Tagessoll + Pause, markiert mit `%`. Der letzte Arbeitstag der Woche gleicht Plus- und Minusstunden bis zum Wochensoll aus.
- **Eigenes Arbeitszeitmodell:** Stunden je Wochentag, Halbtage, freie Tage, abweichendes Wochensoll.
- **Pause aus dem Kalender:** Ein Termin „Mittagspause“ gibt die Pausendauer vor, sonst gilt die Standardpause.
- **Termine berücksichtigt:** Das vorgeschlagene Ende liegt nie vor dem Ende des letzten Termins des Tages.
- **Außer Haus:** Hört der Termin vor `TermineBis` (18:00) auf, wird danach weitergearbeitet und die Zeit abgezogen. Sonst endet der Tag an seinem Beginn.
- **Manuell übersteuerbar:** Uhrzeit im Titel überschreiben, und sie bleibt stehen. Alle Schreibweisen in [FORMULAR.md](FORMULAR.md).
- **Selbstaktualisierend:** Neue Versionen werden automatisch aus den GitHub-Releases installiert, Einstellungen bleiben erhalten.

## Installation in ca. 5 Minuten

### Voraussetzungen
- Windows 10/11 oder macOS 12 und neuer, keine Administratorrechte nötig.
- Google-Konto mit Google Kalender (privat oder Google Workspace).
- Bei Google Workspace: Die Verwaltung muss Web-Apps mit Zugriff „Jeder“ erlauben (siehe [Grenzen](#voraussetzungen-und-grenzen)).

### Windows
1. **[AutoTiming-Setup.exe](https://github.com/therealkarle/AutoTimeLog/releases/latest)** aus dem neuesten Release laden und doppelklicken.
   Die Datei ist nicht signiert. Erscheint „Der Computer wurde durch Windows geschützt“, auf **Weitere Informationen → Trotzdem ausführen** klicken.
2. Den Schritten im Fenster folgen (siehe [Ablauf des Setups](#ablauf-des-setups)).

Alternative ohne EXE, in PowerShell:
```powershell
irm https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/Get-AutoTiming.ps1 | iex
```
Oder `AutoTiming.zip` aus dem Release entpacken und `Setup-AutoTiming.cmd` doppelklicken.

### macOS
1. **[AutoTiming-macOS.pkg](https://github.com/therealkarle/AutoTimeLog/releases/latest)** aus dem neuesten Release laden und öffnen. Installiert wird nur für den eigenen Benutzer nach `~/Applications/AutoTiming`.
   Das Paket ist nicht signiert. Meldet macOS „kann nicht geöffnet werden“, unter **Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen** bestätigen (ältere macOS-Versionen: Rechtsklick auf das Paket → Öffnen).
2. Danach öffnet sich das Setup im Terminal, Ablauf wie unter Windows.

Alternative ohne Installer, im Terminal:
```bash
zsh -c "$(curl -fsSL https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/mac/get.sh)"
```

### Ablauf des Setups
Das Setup führt durch alle Schritte. Erneut starten ist gefahrlos, fertige Schritte werden übersprungen.

1. **Werkzeuge:** Node.js (portabel) und clasp werden ohne Administratorrechte installiert. Ein vorhandenes Node.js ab Version 20 wird mitbenutzt.
2. **Apps Script API einschalten:** Das Setup öffnet [script.google.com/home/usersettings](https://script.google.com/home/usersettings). Dort den Schalter „Google Apps Script API“ einmalig auf **An** stellen.
3. **Google-Anmeldung:** Im Browser anmelden. Das Setup legt im eigenen Konto das Projekt `AutoTimeLog` an, lädt den Code hoch und stellt die Web-App bereit.
4. **Kalenderzugriff erlauben:** Im geöffneten Apps-Script-Editor prüfen, dass oben in der Funktionsauswahl `einrichten` steht (ist vorausgewählt) → **Ausführen** → Zugriff erlauben. Der Button **Zulassen** steht unten rechts und ist sehr klein. Das Ausführungsprotokoll zeigt danach Konto, Kalender und Token; stehen dort nur „Ausführung begonnen/abgeschlossen“, war eine andere Funktion gewählt. Diesen einen Schritt lässt Google nicht automatisieren.
5. **Arbeitszeitmodell:** Der Assistent fragt Name, Stunden je Wochentag, Pause und Rundung ab (siehe [Einstellungen](#einstellungen)). Die Verbindung ist bereits vorbelegt.
6. **Tagestermine planen:** Üblicher Arbeitsbeginn und Zahl der Wochen eingeben. Nach einer Vorschau wird erst mit `j` geschrieben.
7. **Tägliche Neuberechnung (optional):** Uhrzeiten wie `09:00,13:00,17:00` angeben, zu denen die Woche neu berechnet wird.

Ab dem nächsten Rechnerstart läuft alles automatisch.

## Im Alltag
- **Nichts tun:** Rechner einschalten, Startzeit und Feierabend stehen im Kalender.
- **Sofort neu berechnen:** `Kalender-Aktualisieren.bat` bzw. `Kalender-Aktualisieren.command` doppelklicken. Der Assistent fragt unter „4) Desktopverknüpfung“, ob dafür eine Verknüpfung „AutoTiming - Kalender aktualisieren“ auf dem Desktop angelegt werden soll (Standard `j`, `n` entfernt sie wieder; `config.json`: `"Desktopverknuepfung"`).

### Syntax im Kalendertitel: Zeichen steuern Start und Ende
Die Zeichen stehen direkt vor der Uhrzeit, ohne Leerzeichen. `%` betrifft nur das Ende, `*`, `<` und `>` wirken an Start und Ende und lassen sich kombinieren, z. B. `Anna *07:30 - *15:00`.

| Zeichen | Bedeutung | Beispiel | Wirkung |
|---|---|---|---|
| `%` | Vom Skript berechnet | `Anna 07:30 - %16:00` | Ende wird bei jedem Lauf neu berechnet. Das gilt auch heute nach Erreichen der Uhrzeit: Abgeschlossen ist ein Tag erst am nächsten Kalendertag, dann entfernt das Skript das `%`. Ein von Hand festgelegtes Ende wird wieder freigegeben, indem `%` davorgesetzt, die Uhrzeit gelöscht (`Anna 07:30 -`) oder `auto` statt der Uhrzeit geschrieben wird (`Anna 07:30 - auto`). |
| *(ohne Zeichen)* | Von Hand festgelegt | `Anna 07:30 - 15:00` | Ende bleibt stehen, die übrigen Tage der Woche gleichen aus. |
| `*` | Fixiert | `Anna *07:30 - 16:00` | Start bleibt 07:30, auch bei späterem PC-Start (z. B. Arbeitsbeginn unterwegs). Am Ende hält `*15:00` die Uhrzeit fest, auch wenn sie dem berechneten Wert entspricht. |
| `<` | Spätestens | `Anna 07:00 - <12:20` | Ende spätestens 12:20. Am Start: `<08:00` setzt bei PC-Start 08:30 den Start auf 08:00. |
| `>` | Frühestens | `Anna 07:00 - >15:00` | Ende frühestens 15:00. Am Start: `>07:00` setzt bei PC-Start 06:30 den Start auf 07:00. |
| `%…<…` / `%…>…` | Grenze greift nicht | `Anna 07:00 - %11:45<12:20` | Berechnete Uhrzeit mit angehängter Grenze, beide Grenzen zusammen möglich: `%16:00>15:00<17:00`. |

Alle Regeln und Felder des Termins: [FORMULAR.md](FORMULAR.md).

### Terminbeschreibung: Pause, Abzug, Zusatz und Wochensoll
Die Beschreibung des Tagestermins hat ein festes Formular. Die Felder über `---` füllt das Skript, die Felder darunter und die Pause dürfen von Hand geändert werden. Notizen nach `Zusatz:` bleiben immer erhalten.

```
Pause: 30 min
Netto: 8:00 h
Woche: 24:00 / 40:00 h
Rest: 16:00 h

---

Abzug: 120 min
Zusatz: 0 min
Zahnarzt
```

| Feld | Gepflegt von | Wirkung |
|---|---|---|
| `Pause` | Skript, änderbar | Tatsächliche Pause in Minuten (auch `1:15 h`). Berechnet mit `%` (`Pause: %60 min`), von Hand ohne `%` (bleibt stehen), fest mit `*`. |
| `Netto` | Skript | Ende − Start − Pause − Abzug + Zusatz |
| `Woche` | Skript / Nutzer | Vor `/` die Summe von Montag bis zu diesem Tag (an künftigen Tagen voraussichtlich, aus den geplanten Stunden), hinter `/` das Wochensoll (änderbar, siehe unten) |
| `Rest` | Skript | Wochensoll − Woche |
| `Abzug` | Nutzer | Unterbrechung innerhalb von Start–Ende, z. B. Arzttermin. Zählt nicht als Arbeitszeit. |
| `Zusatz` | Nutzer | Arbeit außerhalb von Start–Ende, z. B. im Zug oder abends. Zählt zusätzlich. |

**Abzug und Zusatz verschieben das Ende:** An geplanten Tagen (heute und künftig) verlängert ein Abzug das vorgeschlagene Ende um dieselbe Zeit, ein Zusatz verkürzt es. Beispiel: Tagessoll 8:00, Start 07:30, Pause 30 min, `Zusatz: 60 min` → Ende `%15:00` statt `%16:00`. An vergangenen Tagen ändern beide nur Netto und Wochenstand, die übrigen geplanten Tage der Woche gleichen aus.

#### Netto und Rest fixieren oder begrenzen
An geplanten Tagen (heute und künftig) nehmen `Netto:` und `Rest:` dieselben Vorzeichen wie die Uhrzeiten im Titel. Das Skript rechnet daraus das Ende, die übrigen geplanten Tage gleichen aus.

```
Pause: 60 min
Netto: *9:00 h
Woche: 35:00 / 40:00 h
Rest: < 5:00 h
```

| Eintrag | Wirkung |
|---|---|
| `Netto: *9:00 h` | Der Tag hat genau 9:00 netto, das Ende folgt daraus (geht auch vor dem letzten Kalendertermin). |
| `Netto: >7:00 h` / `Netto: <5:00 h` | Mindestens bzw. höchstens so viel netto an diesem Tag. |
| `Rest: < 5:00 h` | Nach diesem Tag bleiben höchstens 5:00 bis zum Wochensoll; der Tag (sonst die Tage davor) wird verlängert. |
| `Rest: >3:00 h` / `Rest: *2:00 h` | Mindestens bzw. genau so viel bleibt offen. Am letzten Arbeitstag heißt `Rest: *2:00 h`: Die Woche endet bewusst 2 h unter Soll. |

- Berechnetes Netto von heute und künftigen Tagen steht mit `%` da und wird nur dann neu gerechnet; am Folgetag entfällt das `%`. Ohne `%` gilt der Wert als von Hand gesetzt (auch freitags).
- `Netto: -` macht den Tag komplett frei: sein Tagessoll fällt aus dem Wochensoll, der Titel wird `Florian 🏝️`.
- `Rest` ohne Vorzeichen wird bei jedem Lauf neu berechnet.
- Greift eine Grenze nicht, steht der berechnete Wert davor: `Rest: 8:00<12:00 h`. Lässt sich eine Anweisung nicht erfüllen (z. B. wegen eines von Hand gesetzten Endes oder `<` im Titel), meldet das Protokoll „nicht erreichbar“.
- An künftigen Tagen zeigt `Rest` den voraussichtlichen Wert. Sobald ein Tag als Ist zählt, entfallen die Vorzeichen.

#### Pause: Vorgabe, Mittagspausentermin und Abgleich
- **Vorgabe:** Dauer des Kalendertermins „Mittagspause“ des jeweiligen Tages, ohne Termin die *Standardpause*. Jeder Tag wird einzeln gelesen, eine längere Mittagspause am Dienstag zählt also nur am Dienstag.
- **Keine Pause an kurzen Tagen:** Liegt die Arbeitszeit unter *Pause ab Tagessoll* (z. B. Halbtag 4:00 bei Grenze 6:00), wird keine Pause angesetzt.
- **Pause nach Uhrzeit (*Mittagspause um*):** Statt der Stundengrenze entscheidet die Lage der Mittagspause. Endet der Tag spätestens zu ihrem Beginn oder beginnt er danach, gibt es keine Pause; endet er mitten darin, zählt nur der Teil bis zum Ende. Beispiel `12:00`, Halbtag 4:00: Start 07:00 → Ende 11:00 ohne Pause, Start 09:00 → Ende 14:00 mit Pause.
- **Abgleich in beide Richtungen:** Wird der Mittagspausentermin verlängert oder gekürzt, übernimmt `Pause:` beim nächsten Lauf die neue Dauer. Wird `Pause:` im Tagestermin geändert, verschiebt das Skript das Ende des Mittagspausentermins, der Beginn bleibt. Bei `Pause: 0` bleibt der Termin unverändert.
- **Beide geändert:** Es gilt die zuletzt gespeicherte Änderung, erkannt am Änderungszeitpunkt der beiden Termine.
- **Berechnet oder von Hand (`%`):** Wie beim Ende im Titel steht eine berechnete Pause an geplanten Tagen mit `%` und wird bei jedem Lauf neu gerechnet. Wert ändern oder `%` entfernen = von Hand, bleibt stehen. `*` = immer fest. `%` wieder davor = Skript rechnet wieder.
- **Vergangene Tage** ohne bisherigen Abgleich werden nicht rückwirkend angepasst, dort gilt der Wert im Formular.
- **Mehrere Wochen auf einmal abgleichen:** `Abgleich-Mittagspause.bat` (siehe [Weitere Werkzeuge](#weitere-werkzeuge)) legt für alle künftigen Tage fest, welche Seite gilt: Mittagspausentermin, `Pause:` im Tagestermin oder die jeweils neuere Änderung. Sinnvoll nach dem Anlegen oder Umplanen einer Mittagspausen-Serie.
- Der Mittagspausentermin zählt nie als letzter Termin des Tages und verlängert das Ende daher nicht.

#### Wochensoll ändern und Woche ausgleichen
- **Ab einem Tag:** Wert hinter `/` an einem beliebigen Tag ändern, z. B. am Mittwoch `Woche: 16:00 / 32:00 h`. Das neue Soll gilt für alle Resttage bis Sonntag und ersetzt dort frühere Änderungen, Montag und Dienstag behalten 40:00.
- **Für die ganze Woche:** `/backfill` anhängen (`Woche: 16:00 / 32:00 h /backfill`). Das Soll gilt dann rückwirkend ab Montag, der Marker wird danach entfernt.
- **Ausgleich am Wochenende:** Der letzte Arbeitstag mit Tagestermin bekommt den Rest bis zum Wochensoll, auch über 8 h bei Minusstunden. Reicht der Rest nicht, wird der Tag davor gekürzt, danach der davor.
- **Urlaub und Feiertage automatisch:** Einträge im Kalender „Urlaub digitalagenten“ senken das Wochensoll und markieren den Tagestermin, siehe [FORMULAR.md](FORMULAR.md#urlaub-aus-dem-urlaubskalender). Ganztags: Titel `🏝️ Florian Urlaub`, Tagessoll 0. Halbtags: halbes Tagessoll, Titel `Florian 07:00 - %11:00 - 🏝️ Nachmittag frei`.
- **Feiertag oder Urlaub ohne Urlaubskalender:** Tagestermin löschen. Fehlt der Freitag, gleicht der Donnerstag aus. Zusätzlich das Wochensoll senken, z. B. `32:00 h /backfill`, sonst verteilt sich der fehlende Tag auf die übrigen.
- **Arbeit an einem freien Tag:** Wird an einem Tag mit Tagessoll 0 ein Tagestermin angelegt, gilt der längste Arbeitstag als Tagessoll; die Woche gleicht entsprechend aus.
- **Wochenabschluss:** Beim ersten Start in einer neuen Woche wird die Vorwoche noch einmal durchgerechnet und abgeschlossen.

## Einstellungen
Zum Ändern den Assistenten erneut starten: Windows `Install-AutoTiming.cmd`, macOS `AutoTiming-Einstellungen.command`. Bisherige Werte sind vorbelegt, Änderungen gelten ab der laufenden Woche. Alternativ `config.json` im Installationsordner direkt bearbeiten.

| Frage | Beispiel | Wirkung |
|---|---|---|
| Name | `Anna` | Termintitel `Anna 07:30-16:00` |
| Stunden je Wochentag | Mo–Mi `8:00`, Do `4:00`, Fr `0` | Tagessoll; `0` = frei, `4:00` = halber Tag |
| Wochensoll | leer | Standard = Summe der Tage; abweichend z. B. `38,5` |
| Standardpause | `30` | Pause in Minuten, wenn kein Mittagspausentermin existiert |
| Pause ab Tagessoll | `6:00` | Kürzere Tage ohne Pause (Halbtage); gilt, solange *Mittagspause um* nicht gesetzt ist |
| Mittagspause um | `12:00`, `termin`, `termin 12:00` oder `-` | Pause nach Uhrzeit statt nach Tagessoll: Endet der Tag vor der Mittagspause, gibt es keine. `termin` = Beginn des Mittagspausentermins des Tages, ohne Termin gilt die Stundenregel bzw. die angehängte Uhrzeit. `-` = aus |
| Mittagspausentermin | `Mittagspause` | Titel des Kalendertermins, dessen Dauer die Pause vorgibt; `-` = aus |
| Mittagspause im Titel | `irgendwo` | `irgendwo` = Wort steht irgendwo im Titel (z. B. „Lange Mittagspause mit Lauf“), `anfang` = Titel muss damit beginnen |
| Rundung | `0,15,30,45` oder `15` | Startzeit wird auf diese Minuten abgerundet |
| Tagestermin anlegen | `j` | Fehlt an einem Arbeitstag der Termin, wird er angelegt; keine Serie nötig |
| Ende nach Terminen | `j` | Berechnetes Ende nie vor dem Ende des letzten Kalendertermins des Tages |
| Termine zählen bis | `18:00` | Später endende Termine (z. B. Sport am Abend) zählen dafür nicht; `-` = alle |
| `Urlaubskalender` (nur `config.json`) | leer | Kalender-ID des Urlaubskalenders; leer = „Urlaub digitalagenten“, `-` = aus |
| `UrlaubName` (nur `config.json`) | `Florian Zahn, FZN` | Namen, unter denen die Person im Urlaubskalender steht; leer = aus der E-Mail (`vorname.nachname`) |

Der Assistent prüft alles gegen die eigene Web-App und speichert erst, wenn die Verbindung steht.

## Weitere Werkzeuge
Alle Werkzeuge liegen im Installationsordner, auf dem Mac als `.command` mit gleichem Namen.

| Werkzeug | Zweck |
|---|---|
| `Termine-Planen.bat` | Künftige Tagestermine als Serie anlegen und durchrechnen |
| `Kalender-Aktualisieren.bat` | Laufende Woche sofort neu berechnen, optional Datum für eine andere Woche |
| `Einrichten-Aktualisierung.bat` | Tägliche Neuberechnung zu festen Uhrzeiten einrichten, ändern oder mit `-` entfernen |
| `Future-Aktualisieren.bat` | Alle Tagestermine der nächsten 52 Wochen neu berechnen; `-Einrichten` legt die wöchentliche Aufgabe an (nur Windows) |
| `Abgleich-Mittagspause.bat` | Pause künftiger Tage zwischen Tagestermin und Mittagspausentermin abgleichen |
| `Upgrade-AutoTiming.bat` | Neueste Version sofort installieren, `-Force` installiert erneut (Reparatur) |
| `Deinstallieren.bat` | AutoTiming vollständig vom Rechner entfernen, siehe [Deinstallation](#deinstallation) |

**Tagestermine planen:** Gibt es noch keine Serie, legt `Termine-Planen` ab morgen eine ganztägige Serie `Name 08:00 - auto` an allen Arbeitstagen an, ohne Enddatum. Tage mit vorhandenem Tagestermin bleiben ausgenommen. Danach werden die gewählten Wochen durchgerechnet; die Vorschau zeigt jeden Tag mit „neu (Serie)“ oder „wird angepasst“. Ändert sich später das Arbeitszeitmodell (z. B. Freitag frei), die Serie im Kalender kürzen und `Termine-Planen` erneut ausführen.

**Zukunft aktualisieren:** `Future-Aktualisieren` rechnet Woche für Woche ab der laufenden Woche bis zu 53 Wochen durch (Standard 52), genau wie `Kalender-Aktualisieren` für eine einzelne Woche. Es passt nur vorhandene Tagestermine an (Ende, Netto, Woche, Rest, Pause) und legt keine an. Die Aufgabe `AutoTiming-Zukunft` läuft einmal pro Woche (Standard montags 11:00), ein verpasster Lauf wird beim nächsten Einschalten nachgeholt. Ergebnis im Log mit `[Zukunft]`. Sinnvoll nach Änderungen am Arbeitszeitmodell, an Urlaub oder Feiertagen weit im Voraus.

**Mittagspause abgleichen:** Abfrage der maßgeblichen Quelle (1 = Mittagspausentermin überschreibt `Pause:`, 2 = `Pause:` im Tagestermin passt den Mittagspausentermin an, 3 = neuere Änderung gilt) und der Wochenzahl. Angepasst werden nur Tage ab morgen, die bereits einen Tagestermin haben.

**Ohne Abfrage (Skripting):**
```powershell
Termine-Planen.ps1 -Wochen 12 -Beginn 07:30 -Ja          # -OhneSerie: nur anpassen
Einrichten-Aktualisierung.ps1 -Zeiten "09:00,17:00"      # -Entfernen
Future-Aktualisieren.ps1 -Wochen 52                      # einmalig, ohne Rückfrage
Future-Aktualisieren.ps1 -Einrichten -Tag Mo -Uhrzeit 11:00   # wöchentlich; -Entfernen
Abgleich-Mittagspause.ps1 -Quelle Mittagspause -Wochen 8 -Ja
```
Auf dem Mac dieselben Parameter in Kleinschreibung mit `--`, z. B. `run.sh plan --wochen 12 --beginn 07:30 --ja`, `run.sh aktualisierung --zeiten "09:00,17:00"`.

## Updates
- **Automatisch:** Nach dem ersten Start des Tages prüft AutoTiming im Hintergrund das neueste GitHub-Release (höchstens alle 20 Stunden). Ergebnis im Log mit `[Update]`.
- **Abschalten:** im Assistenten unter „3) Updates“ `n` wählen oder in `config.json` `"AutoUpdate": false` setzen.
- **Manuell:** `Upgrade-AutoTiming.bat` doppelklicken.
- **Was erhalten bleibt:** Einstellungen, Token, Log, geplante Aufgaben und Google-Anmeldung. Neue Einstellungen kommen mit ihrem Standardwert dazu, die vorige Version liegt in `backup\<Version>`.
- **Sicher:** Der geänderte Apps-Script-Code wird hochgeladen, die Web-App-URL bleibt gleich. Schlägt ein Schritt fehl, bleibt die alte Version aktiv.
- **Neue Google-Berechtigungen:** Meldet das Update „Web-App antwortet nicht mit JSON“, im Apps-Script-Editor einmal `einrichten` ausführen und `Upgrade-AutoTiming.bat -Force` starten.
- **Fork oder privates Repo:** In `config.json` `"UpdateRepo": "owner/name"` setzen, bei privatem Repo zusätzlich `"GitHubToken"` (fein granularer Token, nur Leserecht „Contents“).

## Deinstallation
**Doppelklick genügt:** `Deinstallieren.bat` (Windows) bzw. `Deinstallieren.command` (macOS) im Installationsordner starten und mit `j` bestätigen. Installationsordner: Windows `%LOCALAPPDATA%\AutoTiming` (im Explorer in die Adresszeile eingeben), macOS `~/Applications/AutoTiming` oder `~/Library/Application Support/AutoTiming` (Finder → Gehe zu → Gehe zum Ordner). Administratorrechte sind nicht nötig.

Das Skript entfernt:
- die automatischen Aufgaben (Windows: geplante Aufgaben `AutoTiming*`, macOS: launchd-Agenten `io.github.therealkarle.autotiming.*`),
- die Desktopverknüpfung „AutoTiming - Kalender aktualisieren“,
- die Installationsordner mit Einstellungen, Token, Log, portablem Node.js und clasp,
- auf Nachfrage die clasp-Anmeldung `.clasprc.json` (nur „n“ wählen, wenn clasp auch für andere Projekte genutzt wird).

Danach zeigt es, was im Google-Konto noch übrig ist, und öffnet auf Wunsch die passenden Seiten:
- **Apps-Script-Projekt `AutoTimeLog`:** unter **Bereitstellen → Bereitstellungen verwalten** die Web-App archivieren, dann das Projekt in den Papierkorb verschieben. Damit ist die Web-App-URL nicht mehr erreichbar.
- **Kalenderzugriff widerrufen:** [myaccount.google.com/connections](https://myaccount.google.com/connections), Zugriff für `AutoTimeLog` und gegebenenfalls clasp entfernen.
- **Tagestermine:** bleiben als Nachweis der erfassten Arbeitszeit im Kalender. Wer sie nicht mehr braucht, löscht die Serie `Name 08:00 - auto` ab einem gewünschten Tag mit „Dieser und alle folgenden Termine“.

**Nur pausieren statt deinstallieren:** `Install-AutoTiming.ps1 -Uninstall` (macOS: `run.sh install --uninstall`) entfernt nur die Startaufgabe; Einstellungen und Token bleiben, ein erneuter Lauf des Assistenten richtet sie wieder ein.

**Ohne Rückfrage (Skripting, Softwareverteilung):** `Deinstallieren.ps1 -Ja` bzw. `Deinstallieren.command --ja`; mit `-ClaspBehalten` bzw. `--clasp-behalten` bleibt die clasp-Anmeldung erhalten.

## Voraussetzungen und Grenzen
- **Google Workspace:** Die Verwaltung muss Web-Apps mit Zugriff „Jeder“ erlauben. Ist nur „Jeder in der Organisation“ freigegeben, kann der Rechner die Web-App ohne Anmeldung nicht aufrufen.
- **Sicherheit:** Die Web-App-URL ist öffentlich erreichbar und durch einen Token geschützt. `config.json` daher nicht weitergeben. Neuer Token: im Editor `setupToken` ausführen, dann den Assistenten erneut starten.
- **Datenhaltung:** Alle Daten liegen im eigenen Google Kalender und im eigenen Apps-Script-Projekt. Es gibt keinen zentralen Server.
- **Nicht signiert:** Setup-EXE und macOS-Paket sind nicht signiert. Der Quellcode liegt vollständig in diesem Repository.

## Fehlersuche
| | Windows | macOS |
|---|---|---|
| Installationsordner | `%LOCALAPPDATA%\AutoTiming` | `~/Library/Application Support/AutoTiming` |
| Log | `autotiming.log` im Installationsordner | `autotiming.log` im Installationsordner |
| Teststart | `Start-AutoTiming.ps1 -Trigger Test -Force` | `run.sh start --trigger Test --force` |
| Aufgaben prüfen | Aufgabenplanung, Aufgaben `AutoTiming*` | `launchctl list \| grep autotiming` |
| Deinstallieren | `Deinstallieren.bat` | `Deinstallieren.command` |

- **Trockenlauf ohne Änderung:** im Apps-Script-Editor Funktion `testRun` ausführen.
- **Startzeit am selben Tag erneut setzen:** Skripteigenschaft `lastStartDate` im Apps-Script-Projekt löschen und Teststart ausführen.
- **Bestehendes Apps-Script-Projekt verknüpfen:** `Setup-AutoTiming.cmd -Verknuepfen` (macOS: `AutoTiming-Setup.command --verknuepfen`) und die Script-ID eingeben (Editor → Projekteinstellungen). Danach aktualisieren Updates auch den Apps-Script-Code.

## Manuelle Einrichtung
Nur nötig, wenn das Setup nicht genutzt werden kann, etwa weil clasp von der IT gesperrt ist.

1. [script.google.com](https://script.google.com) → **Neues Projekt**, Name `AutoTimeLog`.
2. Inhalt von `apps-script/Code.gs` in `Code.gs` einfügen.
3. Projekteinstellungen → „Manifestdatei appsscript.json im Editor anzeigen“ aktivieren, Inhalt von `apps-script/appsscript.json` einfügen.
4. Funktion `einrichten` auswählen → **Ausführen** → Kalenderzugriff erlauben (**Zulassen** unten rechts, sehr klein). Das Protokoll zeigt Konto, Kalender und **Token**.
5. **Bereitstellen → Neue Bereitstellung → Web-App**, „Ausführen als: Ich“, „Zugriff: Jeder“. **Web-App-URL** kopieren.
6. `Install-AutoTiming.cmd` doppelklicken und Web-App-URL und Token eingeben. Der Assistent richtet die geplante Aufgabe ein (Anmeldung, Entsperren, Aufwachen).

## Funktionsweise
- **Windows:** Eine geplante Aufgabe meldet Anmeldung, Entsperren und Aufwachen an `Start-AutoTiming.ps1`. Nur der erste Start des Tages zählt.
- **macOS:** Ein launchd-Agent läuft bei Anmeldung und danach jede Minute, beendet sich aber sofort, wenn heute schon gemeldet wurde oder der Mac seit über 2 Minuten unbenutzt ist. Fällt das Netz aus, bleibt die zuerst erkannte Startzeit erhalten und wird erneut gesendet.
- **Google Apps Script:** Jede Person hat ein eigenes Projekt, das als Web-App die Startzeit entgegennimmt, die Woche berechnet und in den eigenen Kalender schreibt.
- **Neuberechnung:** Optional zu festen Uhrzeiten (`AutoTiming-Aktualisierung` bzw. `io.github.therealkarle.autotiming.aktualisierung`), verpasste Zeitpunkte werden nachgeholt.

## Für Entwickler und Organisationen

### Aufbau des Repositorys
| Teil | Zweck |
|---|---|
| `apps-script/Code.gs`, `appsscript.json` | Rechenlogik, läuft je Person als eigenes Apps-Script-Projekt |
| `apps-script/test.js` | Test der Rechenlogik: `node apps-script/test.js` |
| `Setup-AutoTiming.*`, `Get-AutoTiming.ps1` | Ersteinrichtung inkl. Apps-Script-Projekt, Einzeiler-Download |
| `Install-AutoTiming.*` | Assistent: Verbindung, Arbeitszeitmodell, geplante Aufgabe |
| `Start-AutoTiming.ps1`, `Update-AutoTiming.ps1` | Meldet den ersten Start des Tages, berechnet die Woche neu |
| `Upgrade-AutoTiming.*` | Updates aus den GitHub-Releases |
| `Deinstallieren.*`, `mac/Deinstallieren.command` | Vollständige Deinstallation inkl. Aufgaben, Verknüpfung und Ordnern |
| `AutoTiming.Common.ps1`, `AutoTiming.Clasp.ps1` | Gemeinsame Funktionen, Node.js/clasp und Apps-Script-Bereitstellung |
| `mac/` | Mac-Client (`autotiming.mjs`, Node.js) mit Doppelklick-Startern `*.command` |
| `build/` | Setup-EXE (`SetupLauncher.cs`, `Build-SetupExe.ps1`) und Mac-Installer (`Build-MacPkg.sh`, `macos/`) |
| `config.example.json` | Vorlage mit Standardwerten für den Assistenten, z. B. für eine Verteilung im Unternehmen |
| `VERSION` | Versionsnummer; eine Erhöhung auf `main` erzeugt automatisch ein Release |

### Release erstellen
1. Änderungen auf `main` bringen, `node apps-script/test.js` muss ohne `FAIL` laufen.
2. `VERSION` erhöhen (z. B. `1.0.0` → `1.1.0`), committen, pushen.
3. Der Workflow `.github/workflows/release.yml` testet, baut `AutoTiming.zip` (ohne Tests und Entwicklungsdateien, siehe `.gitattributes`), `AutoTiming-Setup.exe` auf Windows sowie `AutoTiming-macOS.pkg` auf macOS (inkl. Testinstallation) und legt das Release `v1.1.0` an. Den Text über den automatisch erzeugten Änderungen (Link zur Installation, welche Datei für welches System) liefert `.github/release-notes.md`.

Nur testen ohne Release: Actions → Release → „Run workflow“ mit „nur_bauen“, die Dateien liegen dann als Artefakte am Lauf.

Lokal bauen: Setup-EXE mit `build\Build-SetupExe.ps1` (nur Git und .NET Framework 4 nötig, Ergebnis in `build\out`), Mac-Installer auf einem Mac mit `build/Build-MacPkg.sh`. Enthalten ist der committete Stand (`-Ref` für einen anderen).

### Entwicklung mit clasp
`.clasp.example.json` nach `.clasp.json` kopieren und die eigene Script-ID eintragen (Apps-Script-Editor → Projekteinstellungen). `.clasp.json` bleibt lokal und wird nicht eingecheckt.

## Lizenz
MIT, siehe [LICENSE](LICENSE). Entwickelt von [digitalagenten](https://digitalagenten.com/).
