# Formular Zeiterfassungstermin

Ganztägiger Termin je Arbeitstag im Primärkalender. Fehlt er an einem Arbeitstag, legt das Skript ihn beim ersten PC-Start an (Einstellung `TermineAnlegen`). Kursiv gesetzte Werte wie *Standardpause* stammen aus den eigenen Einstellungen (siehe README).

## Titel
```
Name 07:20 - %16:20
```
- Start setzt das Skript beim ersten PC-Start des Tages, abgerundet auf die *Rundung* (Standard :00 :10 :15 :20 :30 :40 :45 :50).
- Ende ist ein Vorschlag (Start + Tagessoll + Pause), erkennbar am `%`. An einem freien Tag mit Termin gilt der längste Arbeitstag als Tagessoll.
- Künftige Arbeitstage werden bei jedem Lauf mitgeplant: Jeder Tag bekommt sein Tagessoll, der **letzte Arbeitstag der Woche (meist Freitag) bekommt den Rest bis zum Wochensoll**, auch über 8 h bei Minusstunden. Reicht der Rest nicht (Freitag 0 h, Titel z. B. `07:00 - 07:00`), wird der Tag davor gekürzt, danach der davor. Fehlt der Freitagstermin (Feiertag) oder ist der Freitag frei, gleicht der Donnerstag aus, auch als halber Tag. Ein letzter Termin ist nur eine Untergrenze: Der Tag kann darüber hinaus den Rest aufnehmen. Bei geplanten Tagen steht `Netto` als Plan, `Woche` und `Rest` zeigen den voraussichtlichen Stand am Ende dieses Tages.
- Ein berechnetes Ende liegt **nie vor dem Ende des letzten Kalendertermins** des Tages (Termine mit Uhrzeit, die spätestens um *TermineBis* enden, Standard 18:00; nicht gezählt werden Mittagspause, Abwesenheiten, Arbeitsort-Einträge, abgesagte und über Mitternacht laufende Termine). Die dadurch längere Zeit wird an den übrigen geplanten Tagen abgezogen. Abschaltbar mit *EndeNachTerminen* = nein.
- **Außer Haus** (Abwesenheit oder „Außer Haus“ im Titel): Hört der Termin vor `TermineBis` (Standard 18:00) auf, geht der Tag danach weiter; das berechnete Ende rückt um die Dauer nach hinten und die Zeit wird abgezogen (Überschneidung mit der Mittagspause nur einmal). Dauert er bis `TermineBis` oder länger, endet der Tag an seinem Beginn und die übrigen geplanten Tage übernehmen die fehlenden Stunden. Der Abzug gilt auch für vergangene Tage und von Hand gesetzte Enden; das Feld `Abzug` bleibt unverändert, dort also nicht zusätzlich eintragen.
- **Vom Skript berechnete Enden tragen ein `%`**: `Florian 07:00 - %16:00`. Nur diese Enden rechnet das Skript bei jedem Lauf neu.
- **Ende von Hand festlegen:** Uhrzeit einfach überschreiben, das `%` fällt dabei weg: `Florian 07:00 - 15:00`. Ein Ende ohne `%` bleibt stehen und zählt fest, die übrigen Tage gleichen aus. Ein `*` ist nicht nötig.
- **Ende wieder freigeben:** `%` davorsetzen (`%15:00`), das Ende löschen (`Florian 07:00 -`) oder `auto` schreiben. Beim nächsten Lauf rechnet das Skript neu.
- Das `%` entfernt das Skript erst, wenn der Tag vergangen ist. Heute bleibt es stehen und das Ende wird weiter neu geplant, auch wenn die Uhrzeit schon erreicht ist. Vergangene Tage stehen ohne Markierung im Kalender.
- Bei der Einführung und bei unberührten Serienterminen zählt ein Ende ohne `%` noch nicht als fest. Das gilt erst, nachdem das Skript den Tag einmal mit `%` geschrieben hat.
- `*` funktioniert weiterhin: `Florian 07:00 - *15:00` hält das Ende fest, auch wenn es genau dem berechneten Wert entspricht. Beim Start am Morgen wird nur der Start gesetzt.
- **Startzeit fixieren** funktioniert genauso: `Florian *07:30 - 16:00` behält den Start 07:30, auch wenn der PC später eingeschaltet wird (z. B. Arbeitsbeginn unterwegs). Das Ende wird ab 07:30 berechnet. Beides kombinierbar: `Florian *07:30 - *15:00`.
- **Früheste und späteste Uhrzeit mit `>` und `<`** direkt vor der Uhrzeit:

  | Titel | Wirkung |
  |---|---|
  | `Florian 06:45 - <12:20` | Ende spätestens 12:20 |
  | `Florian 07:00 - >15:00` | Ende frühestens 15:00 |
  | `Florian >07:00 - 16:00` | Start frühestens 07:00 (PC-Start 06:30 → Start 07:00) |
  | `Florian <08:00 - 16:00` | Start spätestens 08:00 (PC-Start 08:30 → Start 08:00) |

  Greift die Grenze, steht sie mit Vorzeichen als Uhrzeit im Titel (`<12:20`). Greift sie nicht, schreibt das Skript die berechnete Uhrzeit mit `%` und hängt die Grenze an: `Florian 07:00 - %11:45<12:20`. Beide Grenzen gehen auch zusammen: `%16:00>15:00<17:00`. Durch eine Grenze verschobene Stunden gleichen die übrigen Tage aus. `<` geht vor dem letzten Kalendertermin und vor `>`. Grenze entfernen: Vorzeichen bzw. angehängten Teil löschen.
- `*`, `>` und `<` bleiben beim Normalisieren des Titels erhalten. Vergangene Tage werden nicht umgerechnet, dort zählt die eingetragene Uhrzeit (bei `11:45<12:20` also 11:45).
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
| `Pause` | Skript, änderbar | Tatsächliche Pause in Minuten. `%60` = vom Skript berechnet (an geplanten und freien Tagen), wird neu gerechnet; ohne `%` von Hand gesetzt, bleibt stehen; `*60` immer fest (siehe unten). Vorgabe = Dauer des Mittagspausentermins des Tages, ohne Termin die *Standardpause*, bei Tagessoll unter *Pause ab Tagessoll* 0 (mit *Mittagspause um*: 0, wenn der Tag vor der Mittagspause endet). Auch `1:15 h` erlaubt. |
| `Netto` | Skript, Anweisung möglich | Ende − Start − Pause − Abzug + Zusatz (siehe unten) |
| `Woche` vor `/` | Skript | Kumuliert Montag bis einschließlich dieses Tages |
| `Woche` hinter `/` | Nutzer | Wochensoll (siehe unten) |
| `Rest` | Skript, Anweisung möglich | Wochensoll − Woche (siehe unten) |
| `Abzug` | Nutzer | Unterbrechung in Minuten, z. B. Arzttermin |
| `Zusatz` | Nutzer | Zusätzliche Arbeit außerhalb Start–Ende in Minuten, z. B. im Zug |
| Zeilen nach `Zusatz` | Nutzer | Notizen, bleiben immer erhalten |

## Netto und Rest mit Anweisung
An geplanten Tagen (heute beim Start und künftig) wirken `*`, `>` und `<` wie im Titel:

| Eintrag | Wirkung |
|---|---|
| `Netto: *9:00 h` | genau 9:00 netto, Ende = Start + 9:00 + Pause − Zusatz + Abzug (auch vor dem letzten Termin) |
| `Netto: >7:00 h` | mindestens 7:00 netto |
| `Netto: <5:00 h` | höchstens 5:00 netto (überzählige Stunden gehen an die Tage davor) |
| `Rest: < 5:00 h` | nach diesem Tag höchstens 5:00 offen; zuerst wird der Tag selbst verlängert, sonst die Tage davor |
| `Rest: >3:00 h` | mindestens 3:00 offen |
| `Rest: *2:00 h` | genau 2:00 offen (am letzten Arbeitstag: Woche endet 2 h unter Soll) |

- **Berechnetes Netto trägt ein `%`** (`Netto: %8:00 h`, heute und künftige Tage). Nur dieses wird neu gerechnet, auch freitags. Wie beim Ende entfällt das `%` beim ersten Lauf am Folgetag. Ohne `%` (Wert geändert oder `%` entfernt) bleibt der Wert stehen, das Ende folgt daraus, die übrigen Tage gleichen aus. Wieder freigeben: `%` davorsetzen.
- **`Netto: -` = Tag komplett frei:** keine Pause, das Tagessoll fällt aus dem Wochensoll, es wird also nichts auf Freitag oder andere Tage verteilt. `Abzug`/`Zusatz` zählen weiter, der Titel wird `Florian 🏝️`. Gleiches bewirkt der Titel `Florian -`. Ein von Hand geändertes Wochensoll (hinter `/`) wird nicht zusätzlich gekürzt. Aufheben: `-` durch `%` ersetzen, dann kommt der vorherige Titel zurück.
- `Rest` ohne Vorzeichen rechnet das Skript bei jedem Lauf neu.
- `*` behält den eingetragenen Wert. Greift `>`/`<`, steht die Grenze mit Vorzeichen da (`<5:00`), sonst wird sie angehängt (`8:00<12:00`).
- Vorrang: Ende von Hand im Titel und `<`/`>` im Titel gehen vor; die Anweisung bleibt stehen, das Protokoll meldet „nicht erreichbar“.
- Künftige Tage zeigen `Rest` als voraussichtlichen Wert. Ist-Tage verlieren die Vorzeichen.

## Mittagspausentermin
- Termin mit Uhrzeit, dessen Titel den *Mittagspausentermin* (Standard `Mittagspause`) enthält, z. B. Serie 12:00–13:00 oder „Lange Mittagspause mit Lauf“. Mit *Mittagspause im Titel* = `anfang` muss der Titel damit beginnen. Wird für jeden Tag einzeln gelesen, abweichende Tage (z. B. Dienstag 12:30–13:50) zählen also automatisch.
- Seine Dauer ist die Standardpause des Tages. Termin verlängern oder kürzen → `Pause` übernimmt die neue Dauer beim nächsten Lauf.
- `Pause` im Tagestermin ändern → das Ende des Mittagspausentermins wird angepasst (Beginn bleibt). Bei `Pause: 0` bleibt der Termin unverändert.
- Wurden seit dem letzten Lauf beide geändert, gilt die zuletzt gespeicherte Änderung (Änderungszeitpunkt der beiden Termine).
- Tage vor Einführung dieser Regel (vergangene Tage ohne Abgleichstand) werden nicht rückwirkend geändert.
- Der Mittagspausentermin zählt nie als letzter Termin des Tages (siehe Titel).

## Pause nach Uhrzeit (Mittagspause um)
Statt *Pause ab Tagessoll* kann die Uhrzeit der Mittagspause entscheiden (Einstellung `PauseUm`):

| `PauseUm` | Uhrzeit der Mittagspause |
|---|---|
| `12:00` | fest 12:00 |
| `termin` | Beginn des Mittagspausentermins des Tages; ohne Termin gilt *Pause ab Tagessoll* |
| `termin 12:00` | Beginn des Mittagspausentermins, ohne Termin 12:00 |
| leer oder `-` | aus, es gilt *Pause ab Tagessoll* |

- **Endet der Tag spätestens zu Beginn der Mittagspause, gibt es keine Pause.** Beispiel `PauseUm: 12:00`, Halbtag 4 h: Start 07:00 → Ende 11:00 ohne Pause; Start 09:00 → Ende 14:00 mit 60 min Pause.
- Beginnt der Tag erst nach der Mittagspause, gibt es ebenfalls keine.
- **Mindestarbeitszeit nach der Pause** (Einstellung `MindestzeitNachPause`, Standard 30 min, `0` = aus): Bleibt nach der Pause weniger Arbeitszeit, entfällt die Pause. Beispiel `PauseUm: 12:00`, Pause 12:00–13:00: Ende 13:20 → keine Pause, Ende 13:30 → 60 min Pause. Endet der Tag mitten in der Pause (z. B. `<12:30`), bleibt nach der Pause keine Arbeit, also ebenfalls keine Pause. Mit `0` zählt in diesem Fall nur der Teil bis zum Ende (30 min).
- Die Regel gilt nur mit `PauseUm`, nicht bei der Stundenregel *Pause ab Tagessoll*.
- Die Länge der Pause bleibt wie bisher: Dauer des Mittagspausentermins, sonst *Standardpause*.
- Gilt für geplante und vergangene Tage. Eine von Hand gesetzte `Pause` (ohne `%`) bleibt stehen; eine berechnete (`%`) entfällt, wenn der Tag vor der Mittagspause endet.

## Pause mit `%` und `*`
Gleiche Logik wie beim Ende im Titel:

| Eintrag | Wirkung |
|---|---|
| `Pause: %60 min` | Vom Skript berechnet, wird bei jedem Lauf neu gerechnet (z. B. 0, wenn der Tag vor der Mittagspause endet). |
| `Pause: 30 min` | Von Hand gesetzt: Wert geändert oder `%` entfernt. Bleibt stehen, der Mittagspausentermin wird auf die Dauer angepasst. |
| `Pause: *30 min` | Immer fest. |
| `Pause: 35 + 10 min` | Mehrere Pausen: Die Summe zählt, das Skript schreibt `Pause: 35 + 10 = 45 min`. Gilt als von Hand gesetzt, der Mittagspausentermin wird auf 45 min angepasst. Auch `*35 + 10` und Einheiten wie `30 min + 1:15 h`. |

- Zurück zur Berechnung: `%` wieder davor schreiben.
- Ist-Tage zeigen kein `%`, eine berechnete Pause wird dort trotzdem weiter berechnet.
- Wird der Mittagspausentermin geändert, übernimmt eine von Hand gesetzte Pause seine Dauer; eine berechnete rechnet mit der neuen Dauer.

## Urlaub aus dem Urlaubskalender
Bei jedem Lauf liest das Skript den Kalender „Urlaub digitalagenten“ (Einstellung `Urlaubskalender`) für die jeweilige Woche. Es zählen Einträge, die die Person selbst angelegt hat (Ersteller = eigenes Konto) oder deren Titel ihren vollen Namen enthält (`UrlaubName`, Standard aus der E-Mail, z. B. „Florian Zahn“). Feiertage, die die Person selbst einträgt, zählen ebenfalls.

| Eintrag im Urlaubskalender | Tagestermin | Tagessoll | Wochensoll |
|---|---|---|---|
| `Florian Zahn` (ganztägig, auch mehrtägig) | `🏝️ Florian Urlaub` | 0 | − Tagessoll |
| `Tag der deutschen Einheit` (selbst angelegt) | `🏝️ Florian Tag der deutschen Einheit` | 0 | − Tagessoll |
| `Florian Zahn (First Half-Day)` oder „Vormittag“ | `Florian 12:30 - %16:30 - 🏝️ Vormittag frei` | Hälfte | − halbes Tagessoll |
| `Florian Zahn (Second Half-Day)` oder „Nachmittag“ | `Florian 07:00 - %11:00 - 🏝️ Nachmittag frei` | Hälfte | − halbes Tagessoll |

- **Ganztags:** Geplante Uhrzeiten (heute und künftig) entfallen, der Tag zählt 0 h. Vergangene Tage mit eingetragenen Uhrzeiten behalten sie.
- **Trotzdem gearbeitet:** Uhrzeiten an den Titel anhängen (`🏝️ Florian Urlaub 10:00-12:00`) oder `Zusatz: 120 min` in die Beschreibung schreiben. Die Stunden zählen zur Woche, die übrigen geplanten Tage werden entsprechend kürzer.
- **Halbtags:** Ende, Pause (unter *Pause ab Tagessoll* keine) und Ausgleich laufen wie an normalen Tagen, nur mit halbem Tagessoll.
- **Urlaub gestrichen:** Der ursprüngliche Titel wird wiederhergestellt, das Wochensoll steigt wieder.
- Fehlt an einem Urlaubstag der Tagestermin, sinkt das Wochensoll trotzdem.
- Ein von Hand geändertes Wochensoll (Wert hinter `/`) geht vor und wird nicht zusätzlich um Urlaub gekürzt.

## Wochensoll ändern
- Standard: Summe der *Stunden aller Wochentage* (5 × 8:00 = 40:00) oder der feste *Wochensoll*.
- Wert hinter `/` an einem beliebigen Tag ändern → gilt **ab diesem Tag** für alle Resttage der Woche. Frühere Eingaben an diesen Resttagen werden dabei ersetzt.
  `Woche: 16:00 / 32:00 h` am Mittwoch → Mi–Fr 32:00, Mo–Di bleiben 40:00.
- `/backfill` anhängen → gilt für die **ganze Woche**, auch rückwirkend.
  `Woche: 16:00 / 32:00 h /backfill` → Mo–Fr 32:00. Der Marker wird danach entfernt.

## Wann wird gerechnet
- Beim ersten PC-Start des Tages (Anmeldung, Entsperren, Aufwachen): Vortage der Woche (Mo–So) werden nachgerechnet, heute wird gesetzt. Am ersten Arbeitstag der Woche wird zusätzlich die Vorwoche abgeschlossen.
- Jederzeit manuell: `%LOCALAPPDATA%/AutoTiming/Update-AutoTiming.ps1` (aktuelle Woche) oder mit `-Week 2026-11-23`.
- Beim Aktualisieren (manuell oder geplant) wird auch das Ende von heute neu geplant, solange es vom Skript stammt (`%`). Abgeschlossen ist ein Tag erst am nächsten Kalendertag. Wer früher oder später geht, trägt die Uhrzeit ohne `%` ein, dann bleibt sie stehen.

## Beispiele
- Zahnarzt 2 h, 30 min Pause: `Pause: 30 min`, `Abzug: 120 min`, Notiz `Zahnarzt`.
- 1,5 h im Zug gearbeitet: `Zusatz: 90 min`.
- Feiertag am Donnerstag: Termin löschen oder freilassen und am Montag `Woche: … / 32:00 h /backfill`.
