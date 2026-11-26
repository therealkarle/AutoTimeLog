# SEO- und GEO-Bestandsaufnahme: konstanzer-laeufe.de

Stand: 26.11.2026 | Domain: https://konstanzer-laeufe.de | System: WordPress

## Datenbasis und Grenzen

- Quellen: Direktabruf (Startseite, /hoernlelauf/, /hoernlelauf/faq/, /welcome/, robots.txt, Sitemaps), LibreCrawl (Site-Check, Schema-Check, PageSpeed), Sistrix (Sichtbarkeit, Keywords, AI Check).
- Der Voll-Crawl (LibreCrawl) ist nicht angelaufen (0 Seiten, abgebrochen). Seitenebene wurde stichprobenartig geprüft (4 von 22 URLs). Die Befunde zu den restlichen URLs sind nicht belegt.
- Die Seitenabrufe liefern Markdown-Konvertierungen. Meta Description und Open Graph sind deshalb "laut Abruf nicht vorhanden" und sollten im Quelltext gegengeprüft werden. Kein JSON-LD ist durch den Schema-Check direkt bestätigt.
- Search-Console-, Bing- und Logfile-Daten liegen nicht vor.

---

## I. Gesamtbild: Technik solide, Sichtbarkeit und Auszeichnung fehlen

| Bereich | Status |
|---|---|
| HTTPS, www-Redirect, robots.txt, Sitemap | in Ordnung |
| Meta Descriptions | fehlen (alle 4 geprüften Seiten) |
| Strukturierte Daten (Schema.org) | fehlen vollständig |
| Open Graph / Twitter Cards | fehlen laut Abruf |
| Überschriftenstruktur | fehlerhaft (mehrere H1, H1 direkt zu H4/H5) |
| Alt-Texte | überwiegend leer |
| Veraltete Inhalte indexierbar | ja (/welcome/ Stand 2020, /news/ Stand 2016) |
| Mobile Performance (Lab) | 63/100, LCP 27,1 s |
| Organische Sichtbarkeit | praktisch null (Sistrix-Index 0,0001 bis 0,0003) |
| KI-Sichtbarkeit | vorhanden, Domain wird in Google AI Overviews zitiert |

---

## II. Technisches SEO

### 1. Crawling und Indexierung: Basis korrekt
- robots.txt sperrt nur `/wp-admin/`, erlaubt `admin-ajax.php`, verweist auf `wp-sitemap.xml`. Keine wichtigen Bereiche blockiert (LibreCrawl Site-Check, 26.11.2026).
- HTTP leitet per 301 auf HTTPS um. `www` leitet per 301 auf die Non-www-Version. Kanonische Host-Variante ist `konstanzer-laeufe.de`.
- Canonical ist auf den geprüften Seiten selbstreferenziell.
- Robots-Meta enthält nur `max-image-preview:large`, kein explizites `index`/`noindex`.

### 2. Sitemap: 22 URLs, darunter Altlasten
- Sitemap-Index enthält eine Child-Sitemap (`wp-sitemap-posts-page-1.xml`) mit 22 URLs. Keine Post-, Kategorie- oder Bild-Sitemap.
- `lastmod` fehlt im Index, auf URL-Ebene vorhanden (2016 bis 11/2026).
- Fragliche URLs in der Sitemap:
  - `/news/` (lastmod 2016-05-11)
  - `/welcome/` (Altstadtlauf 18.10.2020, lastmod 2025-05-08)
  - `/race/` (Zweck nicht erkennbar)
  - `/hoernlelauf/ergebnisslisten/` (Tippfehler im Slug, Dublette zu `/hoernlelauf/ergebnisse/`)
- Anmeldeseiten (`/anmeldung-einzellauf/`, `/anmeldung-firmenlauf-firma/`, `/anmeldung-firmenlauf-teilnehmer/`) sind in der Sitemap. Formularseiten ohne Suchnutzen sollten auf `noindex` gesetzt oder aus der Sitemap entfernt werden.

### 3. Meta-Daten: Descriptions fehlen durchgehend
- Keine Meta Description auf Startseite, /hoernlelauf/, /hoernlelauf/faq/ und /welcome/.
- Titles sind kurz und generisch: "FAQ | Die Konstanzer Läufe" (30 Zeichen), "Willkommen | Die Konstanzer Läufe", "Hörnlelauf | Die Konstanzer Läufe" (33 Zeichen). Datum, Ort und Jahr fehlen.
- Startseiten-Title: "Die Konstanzer Läufe | Kuscheltierlauf, TriWaldlon, Hörnlelauf" (ca. 68 Zeichen, wird in den SERPs voraussichtlich gekürzt).

### 4. Überschriften: Hierarchie gebrochen
- Startseite: mehrere H1 (Claim plus drei Eventdaten), dann H2, dann H4, H3 fehlt.
- /hoernlelauf/: H1 mehrfach ("Konstanzer", "Hörnlelauf", "Wann", "Wo", "Preise", "Anreise", "Verpflegung", "Sponsoren Pakete").
- /hoernlelauf/faq/: H1 "Haben Sie Fragen?" ohne Keyword, Fragen als H5.
- /welcome/: vier H1 (Datum, drei Abschnitte).

### 5. Strukturierte Daten: nicht vorhanden
- Schema-Check Startseite: 0 Schema-Typen (LibreCrawl, 26.11.2026).
- Für drei Events mit festen Terminen 2027 (25.04., 16.10., 17.10.) fehlt `SportsEvent`/`Event`. Sichtbarkeit in Google Events und in KI-Antworten hängt direkt an dieser Auszeichnung.

### 6. Performance und Zugänglichkeit
- PageSpeed Mobile (26.11.2026): Performance 63, SEO 92, Accessibility 85, Best Practices 96.
- Lab-Werte: FCP 3,6 s, LCP 27,1 s, TBT 118 ms, CLS 0,005, Speed Index 5,5 s. Der LCP-Wert ist extrem und sollte per Wiederholungsmessung bestätigt werden (möglicher Ausreißer durch Slider/Hero-Bild oder Video). Feld-Daten (CrUX) sind nicht verfügbar, zu wenig Traffic.
- Größte Einsparung laut Tool: ungenutztes JavaScript (ca. 600 ms).
- Viewport enthält `maximum-scale=1.0, user-scalable=0` (Zoom deaktiviert, WCAG 1.4.4). Auf Startseite und /hoernlelauf/ bestätigt.

### 7. Bilder und Alt-Texte
- /hoernlelauf/: Alt-Texte leer bei Plakat, Lageplan, Sponsorenlogos (10 Stück), Teilnehmerkategorie-Grafiken und Verbandslogo. Title-Attribute enthalten teils Dateinamen ("Screenshot", "Emblem_Triwaldlon").
- Startseite: Sponsorenlogos mit leerem Alt.

### 8. Inhaltliche Altlasten
- `/welcome/` zeigt den Altstadtlauf 2020 (Countdown, Anmeldung, 28 Laufkategorien) und ist indexierbar. Risiko: veraltete Snippets, Verwirrung bei Suchanfragen zum Altstadtlauf.
- Datumsangabe auf /hoernlelauf/: "Samstag" ohne Datum bei der Startnummernausgabe (16.10.2027 laut Seitenlogik).
- Anrede wechselt zwischen du, ihr und Sie (Hörnlelauf, FAQ).

### 9. WordPress-Hinweise
- Generator-Tag ist im Head sichtbar. Die abgelesene Version "7.1.5" ist nicht verifiziert.
- Sitemap kommt aus WordPress-Core (`wp-sitemap`). Ein SEO-Plugin (Yoast, Rank Math, SEOPress) ist nicht erkennbar. Das erklärt fehlende Descriptions, OG-Tags und Schema in einem Zug.

---

## III. Organische Sichtbarkeit (Sistrix, Stand 23.11.2026)

| Kennzahl | Wert |
|---|---|
| Sichtbarkeitsindex | 0,0001 (Min 13.04.2026) bis 0,0003 (Max 10.03.2025) |
| Keywords gesamt | 48 |
| Keywords Top 10 | 45 |
| Geschätzte Klicks (Gesamtdomain) | ca. 12,7 pro Monat, 100 % auf die Startseite |

- 43 von 48 Keywords liegen auf der Startseite (42 in den Top 10). Fast alle Rankings dürften Brand- und Eventnamen sein.
- `/hoernlelauf/` rankt mit 3 Keywords, `/welcome/` mit 3, alle weiteren Unterseiten mit 1 bis 2 Keywords.
- Unterseiten mit Suchpotenzial (Anmeldung, FAQ, Ergebnisse, Training, Kuscheltierlauf, Triwaldlon) haben keine Rankings.
- Backlink-Daten: Sistrix-Abruf aktuell nicht möglich ("link data is currently being updated"). Nicht belegt.

---

## IV. GEO: KI-Sichtbarkeit

### 1. Sistrix AI Check (Deutschland, Google AI Overviews)
- 4 relevante Prompts, ausschließlich AIO. ChatGPT und AI Mode: keine Treffer.
- In den ausgelesenen Prompts erscheint konstanzer-laeufe.de jeweils als zitierte Quelle:
  - "konstanzer altstadtlauf": Hörnlelauf, Kuscheltierlauf und TriWaldlon werden korrekt beschrieben.
  - "altstadtlauf konstanz": Hörnlelauf wird als Fortführung des Altstadtlaufs genannt.
  - "marathon konstanz": Domain als Quelle für lokale Läufe, Hauptantwort kommt von Sparkasse 3-Länder-Marathon und Bodensee-Marathon.
- Beteiligte Konkurrenz-Quellen: suedkurier.de, konstanz.de, facebook.com, running.life, bodensee-marathon.de.

### 2. Befund
- Die Marke "Altstadtlauf" ist der wichtigste Einstieg in KI-Antworten. Die Domain wird dafür zitiert, obwohl die einzige Seite mit dem Begriff die veraltete `/welcome/` (Stand 2020) ist.
- KI-Antworten übernehmen vor allem Eventnamen, Zielgruppen und Orte (Bodenseestadion, Mainau Erlebniswald). Termine, Preise und Startzeiten fehlen in den Antworten. Ursache: keine maschinenlesbare Auszeichnung.

### 3. Technische GEO-Voraussetzungen
- robots.txt: keine Regeln für GPTBot, ClaudeBot, PerplexityBot, Google-Extended. Alle KI-Crawler dürfen laut Wildcard-Regel crawlen. Gewollt oder nicht, sollte bewusst entschieden werden.
- `llms.txt`: nicht vorhanden (Abruf fehlgeschlagen). Der Nutzen ist nicht belegt, der Aufwand gering.
- Schema.org: fehlt (siehe II.5). Für KI-Zitierfähigkeit der wichtigste Hebel.
- FAQ: nur 4 Fragen, Antworten 10 bis 65 Wörter, H5-Auszeichnung, kein FAQPage-Markup. Anreise und Parken in einer Antwort gemischt.
- Entitätssignale: keine `Organization`-Auszeichnung, keine `sameAs`-Verknüpfung zu Instagram, TikTok, Facebook, TVK Leichtathletik. Ein Google-Business-Profil für die Veranstaltungsorte ist nicht erkennbar.

---

## V. Befunde nach Priorität

### Hoch
1. Strukturierte Daten ergänzen: `SportsEvent` je Lauf (Hörnlelauf 17.10.2027, TriWaldlon, Kuscheltierlauf) mit `startDate`, `location`, `organizer`, `offers`, `eventStatus`. Dazu `Organization` mit `sameAs` und `BreadcrumbList`.
2. SEO-Plugin einsetzen und Meta Descriptions samt Open Graph für alle Seiten pflegen.
3. `/welcome/` (Altstadtlauf 2020) bereinigen: Redirect auf `/hoernlelauf/` (301) oder als Archiv mit aktuellem Hinweis. Gleiches für `/news/` (2016) und `/race/` prüfen.
4. Überschriften korrigieren: je Seite genau eine H1 mit Hauptkeyword, Abschnitte als H2, Unterabschnitte als H3.
5. Alt-Texte für Sponsorenlogos, Plakat und Lageplan setzen.

### Mittel
6. Titles mit Event, Ort und Jahr formulieren (z. B. "Hörnlelauf Konstanz 2027: Termin, Strecken, Anmeldung").
7. Formular- und Anmeldeseiten sowie `/hoernlelauf/ergebnisslisten/` (Slug-Fehler, Dublette) aus Index und Sitemap nehmen oder zusammenführen.
8. Viewport-Zoomsperre entfernen.
9. LCP-Messung wiederholen, Hero/Slider und ungenutztes JavaScript prüfen.
10. FAQ ausbauen (mind. 10 bis 15 Fragen je Lauf), Fragen als H2/H3, Anreise und Parken trennen, FAQPage-Markup ergänzen.
11. Datum bei der Startnummernausgabe ergänzen, Anrede vereinheitlichen.

### Niedrig bis strategisch
12. Entscheidung zu KI-Crawlern in der robots.txt dokumentieren, `llms.txt` als Test anlegen.
13. Eigene Seiten für Altstadtlauf-Historie und Ergebnisarchiv (raceresult-Daten als Inhaltsbasis) aufbauen, um den Suchbegriff "Altstadtlauf Konstanz" gezielt zu bedienen.
14. Google-Business-Profil und lokale Einträge für Bodenseestadion und Mainau Erlebniswald verknüpfen.

---

## VI. Ergänzende Datenquellen und Synergien

1. **Google Search Console**: Impressionen, Klicks und Indexabdeckung je URL. Klärt, ob `/welcome/` und Anmeldeseiten indexiert sind und welche Suchanfragen zum Altstadtlauf laufen.
2. **Voll-Crawl nachholen**: LibreCrawl-Lauf wiederholen (Upstream war blockiert) oder Screaming Frog. Deckt Kanonikalisierung, Statuscodes, Redirectketten und interne Verlinkung für alle 22 URLs ab.
3. **raceresult-Daten**: Teilnehmerzahlen, Altersklassen und Jahresvergleiche als Inhaltsbasis und Vertrauenssignal. Aus dem Ergebnisarchiv lassen sich Unterseiten je Jahr und Lauf generieren.
4. **Social-Kanäle** (Instagram, TikTok, Facebook): Inhalte für die Impressionen-Seite, `sameAs`-Verknüpfung und Event-Plattformen.
5. **Event-Plattformen und Laufkalender**: Eintrag in regionalen Laufkalendern und Google Events. Laufkalender wie running.life tauchen bereits in KI-Antworten auf und sind Quellen für Backlinks.
6. **Rekursive Nutzung**: Die Event-Schema-Auszeichnung lässt sich als Template für alle Läufe und Folgejahre anlegen. Daraus entsteht ein jährlich fortschreibbares Datenmodell (Event, Teilrennen, Preise, Ergebnisse), das Website, KI-Antworten und Eventportale gleichzeitig bedient.
7. **Backlink-Analyse**: Sistrix-Abruf wiederholen, sobald die Linkdaten aktualisiert sind. Sponsoren (ca. 10) und TVK Leichtathletik sind natürliche Linkgeber.

---

## Quellen

- LibreCrawl Site-Check, Schema-Check, PageSpeed (26.11.2026)
- Sistrix Domain, Keywords, AI Check (Datenstand 23.11.2026)
- Direktabruf: [Startseite](https://konstanzer-laeufe.de), [robots.txt](https://konstanzer-laeufe.de/robots.txt), [Sitemap](https://konstanzer-laeufe.de/wp-sitemap-posts-page-1.xml), [Hörnlelauf](https://konstanzer-laeufe.de/hoernlelauf/), [FAQ](https://konstanzer-laeufe.de/hoernlelauf/faq/), [Welcome](https://konstanzer-laeufe.de/welcome/)

[26.11.2026 - 08:58]
