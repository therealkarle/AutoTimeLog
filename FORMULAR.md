# Formular Zeiterfassungstermin

Ganztägiger Termin je Arbeitstag im Primärkalender. Fehlt er an einem Arbeitstag, legt das Skript ihn beim ersten PC-Start an (Einstellung `TermineAnlegen`). Kursiv gesetzte Werte wie *Standardpause* stammen aus den eigenen Einstellungen (siehe README).

## Titel
```
Name 07:20-16:20
```
- Start setzt das Skript beim ersten PC-Start des Tages, abgerundet auf die *Rundung* (Standard :00 :10 :15 :20 :30 :40 :45 :50).
- Ende ist ein Vorschlag (Start + Tagessoll + Pause). An einem freien Tag mit Termin gilt der längste Arbeitstag als Tagessoll.
- Künftige Arbeitstage werden bei jedem Lauf mitgeplant: Jeder Tag bekommt sein Tagessoll, der **letzte Arbeitstag der Woche (meist Freitag) bekommt den Rest bis zum Wochensoll**, auch über 8 h bei Minusstunden. Reicht der Rest nicht (Freitag 0 h, Titel z. B. `07:00-07:00`), wird der Tag davor gekürzt, danach der davor. Fehlt der Freitagstermin (Feiertag), gleicht der Donnerstag aus. Bei geplanten Tagen steht `Netto` als Plan, `Woche`/`Rest` bleiben leer.
- Ein berechnetes Ende liegt **nie vor dem Ende des letzten Kalendertermins** des Tages (Termine mit Uhrzeit, die spätestens um *TermineBis* enden, Standard 18:00; nicht gezählt werden Mittagspause, Abwesenheiten, Arbeitsort-Einträge, abgesagte und über Mitternacht laufende Termine). Die dadurch längere Zeit wird an den übrigen geplanten Tagen abgezogen. Abschaltbar mit *EndeNachTerminen* = nein.
- **Enden werden bei jedem Lauf neu berechnet**, auch wenn sie von Hand geändert wurden. Ein Ende bleibt nur stehen, wenn ein `*` davor steht: `Florian 07:00-*15:00`. Es zählt dann fest, die übrigen Tage gleichen aus. Beim Start am Morgen wird nur der Start gesetzt. Stern entfernen gibt das Ende wieder frei.
- **Startzeit fixieren** funktioniert genauso: `Florian *07:30-16:00` behält den Start 07:30, auch wenn der PC später eingeschaltet wird (z. B. Arbeitsbeginn unterwegs). Das Ende wird ab 07:30 berechnet. Beides kombinierbar: `Florian *07:30-*15:00`.
- Das `*` bleibt beim Normalisieren des Titels erhalten. Vergangene Tage werden ohnehin nicht umgerechnet, dort ist der Stern ohne Wirkung.
- Schreibweise egal (`6:30- 17:00` wird gelesen), das Skript normalisiert auf `HH:MM-HH:MM`.

## Beschreibung
```
Pause: 60 min
Netto: 8:00 h
Woche: 24:00 / 40:00 h
Rest: 16:00 h

---

Abzug: 0 min
Zusatz: 0 min
Freitext-Notizen ab hier
```

| Feld | Wer pflegt | Bedeutung |
|---|---|---|
| `Pause` | Nutzer | Tatsächliche Pause in Minuten. Vorgabe = Dauer des Mittagspausentermins des Tages, ohne Termin die *Standardpause*, bei Tagessoll unter *Pause ab Tagessoll* 0. Auch `1:15 h` erlaubt. |
| `Netto` | Skript | Ende − Start − Pause − Abzug + Zusatz |
| `Woche` vor `/` | Skript | Kumuliert Montag bis einschließlich dieses Tages |
| `Woche` hinter `/` | Nutzer | Wochensoll (siehe unten) |
| `Rest` | Skript | Wochensoll − Woche |
| `Abzug` | Nutzer | Unterbrechung in Minuten, z. B. Arzttermin |
| `Zusatz` | Nutzer | Zusätzliche Arbeit außerhalb Start–Ende in Minuten, z. B. im Zug |
| Zeilen nach `Zusatz` | Nutzer | Notizen, bleiben immer erhalten |

## Mittagspausentermin
- Termin mit Uhrzeit, dessen Titel den *Mittagspausentermin* (Standard `Mittagspause`) enthält, z. B. Serie 12:00–13:00 oder „Lange Mittagspause mit Lauf“. Mit *Mittagspause im Titel* = `anfang` muss der Titel damit beginnen. Wird für jeden Tag einzeln gelesen, abweichende Tage (z. B. Dienstag 12:30–13:50) zählen also automatisch.
- Seine Dauer ist die Standardpause des Tages. Termin verlängern oder kürzen → `Pause` übernimmt die neue Dauer beim nächsten Lauf.
- `Pause` im Tagestermin ändern → das Ende des Mittagspausentermins wird angepasst (Beginn bleibt). Bei `Pause: 0` bleibt der Termin unverändert.
- Wurden seit dem letzten Lauf beide geändert, gilt die zuletzt gespeicherte Änderung (Änderungszeitpunkt der beiden Termine).
- Tage vor Einführung dieser Regel (vergangene Tage ohne Abgleichstand) werden nicht rückwirkend geändert.

## Wochensoll ändern
- Standard: Summe der *Stunden aller Wochentage* (5 × 8:00 = 40:00) oder der feste *Wochensoll*.
- Wert hinter `/` an einem beliebigen Tag ändern → gilt **ab diesem Tag** für den Rest der Woche.
  `Woche: 16:00 / 32:00 h` am Mittwoch → Mi–Fr 32:00, Mo–Di bleiben 40:00.
- `/backfill` anhängen → gilt für die **ganze Woche**, auch rückwirkend.
  `Woche: 16:00 / 32:00 h /backfill` → Mo–Fr 32:00. Der Marker wird danach entfernt.

## Wann wird gerechnet
- Beim ersten PC-Start des Tages (Anmeldung, Entsperren, Aufwachen): Vortage der Woche (Mo–So) werden nachgerechnet, heute wird gesetzt. Am ersten Arbeitstag der Woche wird zusätzlich die Vorwoche abgeschlossen.
- Jederzeit manuell: `%LOCALAPPDATA%/AutoTiming/Update-AutoTiming.ps1` (aktuelle Woche) oder mit `-Week 2026-11-23`.

## Beispiele
- Zahnarzt 2 h, 30 min Pause: `Pause: 30 min`, `Abzug: 120 min`, Notiz `Zahnarzt`.
- 1,5 h im Zug gearbeitet: `Zusatz: 90 min`.
- Feiertag am Donnerstag: Termin löschen oder freilassen und am Montag `Woche: … / 32:00 h /backfill`.
