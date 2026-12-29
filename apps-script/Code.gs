/**
 * AutoTiming – automatische Arbeitszeiterfassung im Google Kalender.
 *
 * Web-App-Endpunkte (POST, JSON-Body, jeweils optional mit settings:{…} aus der config.json):
 *   {token, action:"start",    ts:"2026-11-26T07:23:10+01:00", trigger:"Anmeldung"}
 *   {token, action:"recalc",   week:"2026-11-23"}   // week optional, Standard: aktuelle Woche
 *   {token, action:"settings"}                     // Einstellungen prüfen und speichern, Konto melden
 *   {token, action:"future", source:"lunch"|"day"|"newest", weeks:4, dryRun:true}
 *                                                  // Pause künftiger Tage abgleichen (Vorschau mit dryRun)
 *   {token, action:"plan", weeks:8, series:true, planStart:"08:00", dryRun:true}
 *                                                  // künftige Tagestermine: fehlende als Serie anlegen, Wochen durchrechnen
 *   {action:"claim"}                               // ohne Token: einmalige Tokenübergabe an das Setup
 *
 * Formular je Tagestermin (ganztägig, Titel "<Name> HH:MM-HH:MM"):
 *   Pause: 60 min
 *   Netto: 8:00 h
 *   Woche: 16:00 / 40:00 h        (optional "/backfill" am Zeilenende)
 *   Rest: 24:00 h
 *
 *   ---
 *
 *   Abzug: 0 min
 *   Zusatz: 0 min
 *   <freie Notizen>
 *
 * Mittagspause: Ein Termin mit Uhrzeit, dessen Titel "Mittagspause" enthält (Einstellung
 * MittagspauseImTitel: "irgendwo" als Wortanfang, "anfang" nur am Titelanfang), gibt die
 * Standardpause des Tages vor (seine Dauer). Wird "Pause:" im Tagestermin geändert, wird
 * die Dauer des Mittagspausentermins angepasst (Beginn bleibt, Ende verschiebt sich).
 * Wurden seit dem letzten Lauf beide geändert, gilt die neuere Änderung (getLastUpdated).
 * Mit PauseUm ("12:00" oder "termin" = Beginn des Mittagspausentermins) entscheidet statt des
 * Tagessolls die Uhrzeit: Endet der Tag vor der Mittagspause, gibt es keine Pause. Bleibt nach der
 * Pause weniger Arbeitszeit als MindestzeitNachPause (Standard 30 min, 0 = aus), entfällt sie ebenfalls.
 * Die Pause folgt derselben Logik wie das Ende: berechnet steht sie an geplanten und freien Tagen
 * mit "%" ("Pause: %60 min") und wird neu gerechnet. Ohne "%" (Wert geändert oder "%" entfernt) gilt
 * sie als von Hand gesetzt und bleibt stehen, mit "*" immer. Ist-Tage zeigen kein "%".
 *
 * Wochenplan: Künftige Arbeitstage bekommen Ende und Netto mit ihrem Tagessoll, der letzte Arbeitstag
 * den Rest bis zum Wochensoll (bei 0 wird der Tag davor gekürzt). Berechnete Enden schreibt das Skript
 * mit "%" ("Name 07:00 - %16:00") und rechnet nur diese neu. Ein Ende ohne "%" hat ein Mensch gesetzt und
 * bleibt stehen (sobald der Tag einmal mit "%" geschrieben wurde, Stand "marked"), ebenso mit "*".
 * Zählt der Tag als Ist, entfällt das "%" erst am Folgetag (heute bleibt es stehen). "*" vor dem Start ("Name *07:30-…") hält den Start
 * auch beim PC-Start fest. ">" bzw. "<" vor einer Uhrzeit setzt ein frühestes bzw. spätestes Ende/Start
 * ("Name 06:45-<12:20"); greift die Grenze nicht, steht sie hinter der berechneten Zeit ("11:45<12:20").
 * Berechnete Enden liegen nie vor dem letzten Termin des Tages (EndeNachTerminen).
 * Berechnete Enden liegen nie in einem Außer-Haus-Termin (Abwesenheit oder Titel "Außer Haus");
 * hört er vor TermineBis auf, wird danach weitergearbeitet und die Zeit abgezogen. Sonst rückt das
 * Ende auf dessen Beginn, die fehlenden Stunden übernehmen die übrigen Tage.
 * In der Beschreibung wirken "*", ">" und "<" auch vor "Netto:" und "Rest:" geplanter Tage
 * ("Netto: *9:00 h", "Rest: < 5:00 h"); die übrigen geplanten Tage gleichen aus.
 * Noch berechenbares Netto (heute und künftig) steht mit "%" ("Netto: %8:00 h"), es entfällt am Folgetag;
 * an diesen Tagen gilt ein Netto ohne "%" als von Hand gesetzt.
 * "Netto: -" (oder der Titel "Name -") macht den Tag komplett frei: sein Tagessoll fällt aus dem Wochensoll,
 * der Titel wird "Name 🏝️". Ohne das "-" kommt der vorherige Titel zurück.
 * Beim Aktualisieren (recalc) wird auch das heutige Ende neu geplant, solange die aktuelle Uhrzeit
 * davor liegt und es vom Skript stammt ("%"); danach zählt der Tag als Ist.
 */

/**
 * Steht bewusst als erste Funktion in der Datei: Der Apps-Script-Editor wählt sie dadurch vor.
 * Einmalig nach dem Kopieren ausführen: Kalenderzugriff erlauben, Token erzeugen.
 * Ein vorhandener Token bleibt erhalten (sonst müssten alle PCs neu eingerichtet werden).
 */
function einrichten() {
  var props = PropertiesService.getScriptProperties();
  var t = props.getProperty('TOKEN');
  if (!t) {
    t = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('TOKEN', t);
    props.setProperty('TOKEN_UNCLAIMED', String(Date.now()));   // Setup-AutoTiming darf ihn einmal abholen
  }
  Logger.log('Konto:    ' + CalendarApp.getDefaultCalendar().getId());
  Logger.log('Kalender: ' + CalendarApp.getDefaultCalendar().getName());
  Logger.log('TOKEN:    ' + t);
  Logger.log('Weiter: Bereitstellen → Neue Bereitstellung → Web-App, dann Install-AutoTiming.ps1 auf dem PC.');
}

/**
 * Standardwerte. Pro Person werden sie durch die "Einstellungen" aus der config.json auf dem PC
 * überschrieben (siehe normalizeSettings). Der PC schickt die Einstellungen bei jedem Aufruf mit,
 * der Server speichert den letzten gültigen Stand in den Skripteigenschaften (SETTINGS).
 */
var DEFAULTS = {
  TITLE_PREFIX: '',                        // Name im Titel, z. B. "Florian"
  TZ: 'Europe/Berlin',
  PLAN: [480, 480, 480, 480, 480, 0, 0],   // Tagessoll Mo..So in Minuten (0 = kein Arbeitstag)
  WEEK_SOLL: null,                         // Wochensoll in Minuten, null = Summe von PLAN
  LUNCH: 60,                               // Pausenvorgabe ohne Mittagspausentermin
  LUNCH_NAME: 'Mittagspause',              // Titel des Mittagspausentermins, '' = nicht auswerten
  LUNCH_ANYWHERE: true,                    // true = irgendwo im Titel, false = nur am Titelanfang
  LUNCH_TITLE: lunchRe_('Mittagspause', true), // daraus gebildet, null = aus
  LUNCH_MIN_TAGSOLL: 6 * 60,               // ab diesem Tagessoll gibt es Pause (vgl. § 4 ArbZG)
  LUNCH_AT: null,                          // feste Uhrzeit der Mittagspause (Minuten), null = Stundenregel
  LUNCH_AT_EVENT: false,                   // true = Beginn des Mittagspausentermins als Uhrzeit (sonst LUNCH_AT)
  LUNCH_MIN_AFTER: 30,                     // Uhrzeitregel: bleiben nach der Pause weniger Minuten Arbeit, entfällt die Pause (0 = aus)
  GRID: [0, 10, 15, 20, 30, 40, 45, 50],   // erlaubte Minuten beim Abrunden der Startzeit
  AUTO_CREATE: true,                       // fehlenden Tagestermin an Arbeitstagen anlegen
  END_AFTER_EVENTS: true,                  // berechnetes Ende nie vor dem Ende des letzten Termins des Tages
  EVENTS_UNTIL: 18 * 60,                   // Termine, die später enden, zählen dabei nicht (null = alle)
  VAC_CAL: 'digitalagenten.com_i3rur7meupe3g78emgkqdt30ls@group.calendar.google.com', // Urlaubskalender, null = aus
  VAC_NAMES: null                          // Namen im Urlaubskalender, null = aus der E-Mail (vorname.nachname)
};

/** Markierung für Urlaubstage im Titel. */
var VAC_ICON = '🏝️';
var VAC_PREFIX_RE_ = /^\s*🏝️?\s*/;
var VAC_SUFFIX_RE_ = /\s*-?\s*🏝️?[^]*$/;

var CONFIG = {};
var WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
resetConfig();

function resetConfig() {
  for (var k in DEFAULTS) CONFIG[k] = Array.isArray(DEFAULTS[k]) ? DEFAULTS[k].slice() : DEFAULTS[k];
}

/** Wochensoll, solange es im Formular nicht geändert wurde. */
function defaultWeekSoll() {
  if (CONFIG.WEEK_SOLL !== null && CONFIG.WEEK_SOLL !== undefined) return CONFIG.WEEK_SOLL;
  return CONFIG.PLAN.reduce(function (a, b) { return a + b; }, 0);
}

/** 'YYYY-MM-DD' → 0 (Mo) … 6 (So). */
function dowIdx(dateStr) { return (new Date(dateStr + 'T12:00:00Z').getUTCDay() + 6) % 7; }

function escapeRe_(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Muster für den Mittagspausentermin: nur am Titelanfang oder irgendwo als Wortanfang. */
function lunchRe_(name, anywhere) {
  if (!name) return null;
  var pre = anywhere ? '(?:^|[^0-9A-Za-zÄÖÜäöüß])' : '^\\s*';
  return new RegExp(pre + escapeRe_(name), 'i');
}

/**
 * Einstellungen aus der config.json prüfen und in CONFIG-Felder übersetzen.
 *   {Name, Arbeitstage:{Mo:"8:00",…,So:0}, Wochensoll, Pause, PauseAbTagessoll, PauseUm, MindestzeitNachPause,
 *    Mittagspausentermin, MittagspauseImTitel, Rundung, TermineAnlegen, Zeitzone}
 * → {cfg:{…}, errors:[…]}
 */
function normalizeSettings(s) {
  var errors = [], cfg = {};
  s = s || {};
  var name = String(s.Name || '').trim();
  if (!name) errors.push('Name fehlt');
  else if (/\d{1,2}[:.]\d{2}/.test(name)) errors.push('Name darf keine Uhrzeit enthalten');
  cfg.TITLE_PREFIX = name;

  if (s.Arbeitstage !== undefined && s.Arbeitstage !== null) {
    cfg.PLAN = WEEKDAYS.map(function (d) {
      var v = s.Arbeitstage[d];
      if (v === undefined || v === null || v === '' || v === false) return 0;
      var m = parseDur(String(v), 'h');
      if (m === null || m < 0 || m > 24 * 60) { errors.push('Arbeitstage.' + d + ' ungültig: ' + v); return 0; }
      return m;
    });
    if (!cfg.PLAN.some(function (m) { return m > 0; })) errors.push('Kein Arbeitstag mit Stunden über 0');
  }
  if (s.Wochensoll !== undefined && s.Wochensoll !== null && s.Wochensoll !== '') {
    cfg.WEEK_SOLL = parseDur(String(s.Wochensoll), 'h');
    if (cfg.WEEK_SOLL === null || cfg.WEEK_SOLL <= 0) errors.push('Wochensoll ungültig: ' + s.Wochensoll);
  }
  if (s.Pause !== undefined && s.Pause !== null && s.Pause !== '') {
    cfg.LUNCH = parseDur(String(s.Pause), 'min');
    if (cfg.LUNCH === null || cfg.LUNCH < 0 || cfg.LUNCH > 240) errors.push('Pause ungültig: ' + s.Pause);
  }
  if (s.PauseAbTagessoll !== undefined && s.PauseAbTagessoll !== null && s.PauseAbTagessoll !== '') {
    cfg.LUNCH_MIN_TAGSOLL = parseDur(String(s.PauseAbTagessoll), 'h');
    if (cfg.LUNCH_MIN_TAGSOLL === null || cfg.LUNCH_MIN_TAGSOLL < 0) errors.push('PauseAbTagessoll ungültig: ' + s.PauseAbTagessoll);
  }
  // PauseUm: "12:00" = feste Uhrzeit, "termin" = Beginn des Mittagspausentermins,
  // "termin 12:00" = Termin, ohne Termin 12:00. Leer = Stundenregel (PauseAbTagessoll).
  cfg.LUNCH_AT = null; cfg.LUNCH_AT_EVENT = false;
  if (s.PauseUm !== undefined && s.PauseUm !== null && !/^\s*-?\s*$/.test(String(s.PauseUm))) {
    var pu = String(s.PauseUm).trim().toLowerCase(), mu;
    if (/^termin\b/.test(pu)) { cfg.LUNCH_AT_EVENT = true; pu = pu.replace(/^termin[\s,;]*/, ''); }
    if (pu) {
      mu = pu.match(/^(\d{1,2})[:.](\d{2})$/);
      if (mu && parseInt(mu[1], 10) < 24 && parseInt(mu[2], 10) < 60) cfg.LUNCH_AT = parseInt(mu[1], 10) * 60 + parseInt(mu[2], 10);
      else errors.push('PauseUm ungültig (z. B. 12:00, termin oder termin 12:00): ' + s.PauseUm);
    }
  }
  // MindestzeitNachPause: weniger Arbeit als diese Minuten nach der Pause = keine Pause (nur mit PauseUm), 0 = aus
  if (s.MindestzeitNachPause !== undefined && s.MindestzeitNachPause !== null && String(s.MindestzeitNachPause).trim() !== '') {
    cfg.LUNCH_MIN_AFTER = parseDur(String(s.MindestzeitNachPause), 'min');
    if (cfg.LUNCH_MIN_AFTER === null || cfg.LUNCH_MIN_AFTER < 0 || cfg.LUNCH_MIN_AFTER > 240) errors.push('MindestzeitNachPause ungültig: ' + s.MindestzeitNachPause);
  }
  cfg.LUNCH_NAME = s.Mittagspausentermin !== undefined ? String(s.Mittagspausentermin || '').trim() : DEFAULTS.LUNCH_NAME;
  cfg.LUNCH_ANYWHERE = DEFAULTS.LUNCH_ANYWHERE;
  if (s.MittagspauseImTitel !== undefined && s.MittagspauseImTitel !== null && s.MittagspauseImTitel !== '') {
    var pos = String(s.MittagspauseImTitel).trim();
    if (/^(irgendwo|überall|ueberall)$/i.test(pos)) cfg.LUNCH_ANYWHERE = true;
    else if (/^(anfang|titelanfang|beginn)$/i.test(pos)) cfg.LUNCH_ANYWHERE = false;
    else errors.push('MittagspauseImTitel ungültig (irgendwo oder anfang): ' + pos);
  }
  cfg.LUNCH_TITLE = lunchRe_(cfg.LUNCH_NAME, cfg.LUNCH_ANYWHERE);
  if (s.Rundung !== undefined && s.Rundung !== null && s.Rundung !== '') {
    var g = s.Rundung, grid = null;
    if (typeof g === 'number' || /^\s*\d+\s*$/.test(String(g))) {
      var step = parseInt(g, 10);
      if (step >= 1 && step <= 60) { grid = []; for (var i = 0; i < 60; i += step) grid.push(i); }
    } else {
      grid = (Array.isArray(g) ? g : String(g).split(/[,;\s]+/))
        .filter(function (x) { return String(x) !== ''; })
        .map(function (x) { return parseInt(x, 10); });
      if (!grid.length || grid.some(function (x) { return isNaN(x) || x < 0 || x > 59; })) grid = null;
      else { grid.sort(function (a, b) { return a - b; }); if (grid[0] !== 0) grid.unshift(0); }
    }
    if (!grid) errors.push('Rundung ungültig: ' + g); else cfg.GRID = grid;
  }
  if (s.TermineAnlegen !== undefined && s.TermineAnlegen !== null) {
    cfg.AUTO_CREATE = s.TermineAnlegen === true || /^(ja|j|true|1)$/i.test(String(s.TermineAnlegen));
  }
  if (s.EndeNachTerminen !== undefined && s.EndeNachTerminen !== null) {
    cfg.END_AFTER_EVENTS = s.EndeNachTerminen === true || /^(ja|j|true|1)$/i.test(String(s.EndeNachTerminen));
  }
  if (s.TermineBis !== undefined && s.TermineBis !== null) {
    var tb = String(s.TermineBis).trim();
    if (tb === '' || tb === '-') cfg.EVENTS_UNTIL = null;
    else {
      cfg.EVENTS_UNTIL = parseDur(tb, 'h');
      if (cfg.EVENTS_UNTIL === null || cfg.EVENTS_UNTIL < 0 || cfg.EVENTS_UNTIL > 24 * 60) errors.push('TermineBis ungültig: ' + s.TermineBis);
    }
  }
  // Urlaubskalender: leer = Standard, "-" = aus, sonst Kalender-ID
  if (s.Urlaubskalender !== undefined && s.Urlaubskalender !== null && String(s.Urlaubskalender).trim() !== '') {
    var uk = String(s.Urlaubskalender).trim();
    cfg.VAC_CAL = uk === '-' ? null : uk;
  }
  if (s.UrlaubName !== undefined && s.UrlaubName !== null && String(s.UrlaubName).trim() !== '') {
    cfg.VAC_NAMES = String(s.UrlaubName).split(/[,;]/).map(function (x) { return x.trim(); }).filter(String);
  }
  if (s.Zeitzone) cfg.TZ = String(s.Zeitzone);
  return { cfg: cfg, errors: errors };
}

/** Einstellungen anwenden (vorher auf Standard zurücksetzen). Liefert die Fehlerliste. */
function applySettings(s) {
  var n = normalizeSettings(s);
  if (n.errors.length) return n.errors;
  resetConfig();
  for (var k in n.cfg) CONFIG[k] = n.cfg[k];
  return [];
}

/** Lesbare Zusammenfassung der aktiven Einstellungen. */
function describeConfig() {
  return {
    name: CONFIG.TITLE_PREFIX,
    tage: WEEKDAYS.map(function (d, i) { return d + ' ' + (CONFIG.PLAN[i] ? fmtHM(CONFIG.PLAN[i]) : 'frei'); }).join(', '),
    wochensoll: fmtHM(defaultWeekSoll()),
    pause: CONFIG.LUNCH + ' min ' + describeLunchAt_(),
    mittagspausentermin: CONFIG.LUNCH_TITLE ? CONFIG.LUNCH_NAME + (CONFIG.LUNCH_ANYWHERE ? ' (irgendwo im Titel)' : ' (am Titelanfang)') : 'aus',
    rundung: CONFIG.GRID.join(','),
    termineAnlegen: CONFIG.AUTO_CREATE,
    endeNachTerminen: CONFIG.END_AFTER_EVENTS ? 'ja, Termine mit Ende bis ' + (CONFIG.EVENTS_UNTIL === null ? '24:00' : fmtClock(CONFIG.EVENTS_UNTIL)) : 'nein',
    urlaubskalender: CONFIG.VAC_CAL ? CONFIG.VAC_CAL + (CONFIG.VAC_NAMES ? ' (Namen: ' + CONFIG.VAC_NAMES.join(', ') + ')' : '') : 'aus',
    zeitzone: CONFIG.TZ
  };
}

/** Wann es Pause gibt, als Text. */
function describeLunchAt_() {
  var hours = 'ab ' + fmtHM(CONFIG.LUNCH_MIN_TAGSOLL) + ' h Tagessoll';
  var rest = CONFIG.LUNCH_MIN_AFTER > 0 ? ', unter ' + CONFIG.LUNCH_MIN_AFTER + ' min Arbeit danach auch keine' : '';
  if (CONFIG.LUNCH_AT_EVENT) return 'ab Beginn des Mittagspausentermins, ohne Termin ' +
    (CONFIG.LUNCH_AT !== null ? 'ab ' + fmtClock(CONFIG.LUNCH_AT) : hours) + ' (Ende davor = keine Pause' + rest + ')';
  if (CONFIG.LUNCH_AT !== null) return 'ab ' + fmtClock(CONFIG.LUNCH_AT) + ' (Ende davor = keine Pause' + rest + ')';
  return hours;
}

/* ===================================================================
 * Reine Logik (ohne Google-Dienste, lokal mit Node testbar)
 * =================================================================== */

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/** Minuten → "H:MM" (negativ mit Minus). */
function fmtHM(min) {
  if (min === null || min === undefined || isNaN(min)) return '';
  var sign = min < 0 ? '-' : '';
  var a = Math.abs(Math.round(min));
  return sign + Math.floor(a / 60) + ':' + pad2(a % 60);
}

/** Minuten des Tages → "HH:MM". */
function fmtClock(min) {
  var m = ((Math.round(min) % 1440) + 1440) % 1440;
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
}

/**
 * Dauer-Text → Minuten.
 *   "60" / "60 min" → 60 | "1:15" / "1:15 h" → 75 | "1.5 h" / "1,5h" → 90 | "" → null
 * defaultUnit: 'min' oder 'h' für reine Zahlen ohne Einheit.
 */
function parseDur(str, defaultUnit) {
  if (str === null || str === undefined) return null;
  var s = String(str).trim().toLowerCase();
  if (!s) return null;
  var neg = false;
  if (s.charAt(0) === '-') { neg = true; s = s.slice(1).trim(); }
  var m, v = null;
  if ((m = s.match(/^(\d{1,3}):(\d{1,2})\s*(h|std)?$/))) {
    v = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  } else if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*(min|m)$/))) {
    v = Math.round(parseFloat(m[1].replace(',', '.')));
  } else if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*(h|std)$/))) {
    v = Math.round(parseFloat(m[1].replace(',', '.')) * 60);
  } else if ((m = s.match(/^(\d+(?:[.,]\d+)?)$/))) {
    var x = parseFloat(m[1].replace(',', '.'));
    v = Math.round(defaultUnit === 'h' ? x * 60 : x);
  }
  if (v === null) return null;
  return neg ? -v : v;
}

/** Uhrzeit (Minuten des Tages) auf das 10/15-Raster abrunden. */
function roundDownGrid(minOfDay) {
  var h = Math.floor(minOfDay / 60), mm = minOfDay % 60, best = 0;
  for (var i = 0; i < CONFIG.GRID.length; i++) if (CONFIG.GRID[i] <= mm) best = CONFIG.GRID[i];
  return h * 60 + best;
}

/**
 * Titel lesen. Je Uhrzeit (Start, Ende) optional:
 *   "*07:00"        fixiert (Skript ändert die Uhrzeit nicht)
 *   ">07:00"        frühestens 07:00 (Wert zugleich 07:00)
 *   "<12:20"        spätestens 12:20 (Wert zugleich 12:20)
 *   "11:45<12:20"   Wert 11:45, spätestens 12:20 (so schreibt das Skript nicht greifende Grenzen)
 * "Florian 6:30- 17:00" → {start:390, end:1020, fixStart:false, fixEnd:false,
 *                          minStart:null, maxStart:null, minEnd:null, maxEnd:null} oder null.
 * "Florian 07:00-" bzw. "Florian 07:00-auto" → end:null (Ende berechnet das Skript).
 */
var SLOT_RE_ = '([*<>%]?)\\s*(\\d{1,2})[:.](\\d{2})((?:\\s*[<>]\\s*\\d{1,2}[:.]\\d{2}){0,2})';

function parseTitle(title) {
  var t = String(title || '');
  var m = t.match(new RegExp(SLOT_RE_ + '\\s*-\\s*' + SLOT_RE_));
  if (m) {
    var a = slot_(m[1], m[2], m[3], m[4]), b = slot_(m[5], m[6], m[7], m[8]);
    return { start: a.v, end: b.v, fixStart: a.fix, fixEnd: b.fix, autoEnd: b.auto, boundEnd: b.bound,
             minStart: a.min, maxStart: a.max, minEnd: b.min, maxEnd: b.max };
  }
  m = t.match(new RegExp(SLOT_RE_ + '\\s*-\\s*(auto)?\\s*$', 'i'));
  if (m) {
    var c = slot_(m[1], m[2], m[3], m[4]);
    return { start: c.v, end: null, fixStart: c.fix, fixEnd: false, autoEnd: false, boundEnd: false,
             minStart: c.min, maxStart: c.max, minEnd: null, maxEnd: null };
  }
  return null;
}

/** Eine Uhrzeit mit Vorzeichen und angehängten Grenzen lesen. */
function slot_(mark, h, mm, tail) {
  var v = parseInt(h, 10) * 60 + parseInt(mm, 10);
  var r = { v: v, fix: mark === '*', auto: mark === '%', bound: mark === '<' || mark === '>', min: mark === '>' ? v : null, max: mark === '<' ? v : null };
  var re = /([<>])\s*(\d{1,2})[:.](\d{2})/g, b;
  while ((b = re.exec(tail || ''))) {
    var x = parseInt(b[2], 10) * 60 + parseInt(b[3], 10);
    if (b[1] === '>') r.min = x; else r.max = x;
  }
  return r;
}

/**
 * Uhrzeit schreiben: fixiert "*", greifende Grenze als Vorzeichen, sonst Grenzen angehängt.
 * auto: vom Skript berechnete Uhrzeit, bekommt "%" (nicht bei greifender Grenze, das Vorzeichen genügt).
 */
function renderSlot_(v, fix, min, max, auto) {
  if (fix) return '*' + fmtClock(v);
  min = (min === undefined) ? null : min; max = (max === undefined) ? null : max;
  if (min !== null && v === min) return '>' + fmtClock(v) + (max !== null ? '<' + fmtClock(max) : '');
  if (max !== null && v === max) return '<' + fmtClock(v) + (min !== null ? '>' + fmtClock(min) : '');
  return (auto ? '%' : '') + fmtClock(v) + (min !== null ? '>' + fmtClock(min) : '') + (max !== null ? '<' + fmtClock(max) : '');
}

/**
 * Titel schreiben; Markierungen (*, >, <) aus dem gelesenen Titel t bleiben erhalten.
 * autoEnd: Ende wurde vom Skript berechnet → "%" davor.
 */
function renderTitle(start, end, t, autoEnd, vac) {
  t = t || {};
  var times = renderSlot_(start, t.fixStart, t.minStart, t.maxStart) + ' - ' +
              renderSlot_(end, t.fixEnd, t.minEnd, t.maxEnd, autoEnd);
  if (vac && !vac.half) return vacTitle_(vac) + ' ' + times;
  return CONFIG.TITLE_PREFIX + ' ' + times + (vac ? vacSuffix_(vac) : '');
}

/* ---------- Urlaub ---------- */

/** Ganztägiger Urlaub: "🏝️ Florian Urlaub" (bzw. Titel des Eintrags, z. B. Feiertag). */
function vacTitle_(vac) { return VAC_ICON + ' ' + CONFIG.TITLE_PREFIX + ' ' + (vac.label || 'Urlaub'); }

/** Titel eines mit "-" freigegebenen Tages: "Florian 🏝️". */
function freeTitle_() { return CONFIG.TITLE_PREFIX + ' ' + VAC_ICON; }

/** Halbtags: " - 🏝️ Vormittag frei" hinter dem normalen Titel. */
function vacSuffix_(vac) { return ' - ' + VAC_ICON + ' ' + (vac.part ? vac.part + ' frei' : 'halbtags frei'); }

/** Titel ohne Urlaubsmarkierung (für parseTitle) und Art der Markierung: 'full', 'half' oder ''. */
function stripVacation_(title) {
  var s = String(title || '');
  if (VAC_PREFIX_RE_.test(s)) return { core: s.replace(VAC_PREFIX_RE_, ''), mark: 'full' };
  if (VAC_SUFFIX_RE_.test(s)) return { core: s.replace(VAC_SUFFIX_RE_, ''), mark: 'half' };
  return { core: s, mark: '' };
}

/** Namen, unter denen die Person im Urlaubskalender steht: Einstellung UrlaubName, sonst aus der E-Mail. */
function vacNames_(email) {
  if (CONFIG.VAC_NAMES && CONFIG.VAC_NAMES.length) return CONFIG.VAC_NAMES;
  var local = String(email || '').split('@')[0];
  if (!local) return [];
  return [local.split(/[._-]+/).filter(String).join(' ')];
}

/** Steht der Name als ganze Wortfolge im Titel? */
function titleHasName_(title, names) {
  var b = '[^0-9A-Za-zÄÖÜäöüß]';
  return (names || []).some(function (n) {
    var words = n.trim().split(/\s+/).map(escapeRe_).join('\\s+');
    return !!words && new RegExp('(?:^|' + b + ')' + words + '(?:$|' + b + ')', 'i').test(String(title || ''));
  });
}

/**
 * Eintrag des Urlaubskalenders deuten.
 *   "Florian Zahn"                     → ganztägig, Titel "🏝️ Florian Urlaub"
 *   "Florian Zahn (First Half-Day)"    → halbtags, Vormittag frei
 *   "Florian Zahn (Second Half-Day)"   → halbtags, Nachmittag frei
 *   "Tag der deutschen Einheit"        → ganztägig, Titel "🏝️ Florian Tag der deutschen Einheit"
 * Auch deutsch: "Vormittag", "Nachmittag", "halb", "½".
 * → {half, part: 'Vormittag'|'Nachmittag'|'', label}
 */
function classifyVacation(title, names) {
  var t = String(title || '');
  var part = /first\s*half|vormittag|\bvorm\b/i.test(t) ? 'Vormittag'
           : /second\s*half|nachmittag|\bnachm\b/i.test(t) ? 'Nachmittag' : '';
  var half = !!part || /half[\s-]*day|halbtag|halber\s+tag|\bhalb\b|½/i.test(t);
  var label = t.replace(/\([^)]*\)/g, ' ')
               .replace(/\b(first|second)\s*half[\s-]*day\b|\bhalf[\s-]*day\b|halbtags?|halber\s+tag|vormittags?|nachmittags?|½/gi, ' ')
               .replace(/[\s,;:–-]+/g, ' ').trim();
  if (!label || (names || []).some(function (n) { return n.trim().toLowerCase() === label.toLowerCase(); }) ||
      /^urlaub$/i.test(label)) label = 'Urlaub';
  return { half: half, part: part, label: label };
}

/** Zwei Einträge am selben Tag zusammenführen: ganztägig geht vor halbtags. */
function mergeVacation_(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (!a.half) return a;
  if (!b.half) return b;
  return a.part && b.part && a.part !== b.part ? { half: false, part: '', label: 'Urlaub' } : a;
}

/** Minuten, um die ein Urlaubstag das Wochensoll senkt (ganztags Tagessoll, halbtags die Hälfte). */
function vacReduce_(date, vac) {
  var plan = CONFIG.PLAN[dowIdx(date)];
  return vac ? (vac.half ? Math.round(plan / 2) : plan) : 0;
}

/**
 * Ende von Hand festgelegt? Mit "*" immer. Ohne "%" (und ohne "<"/">" davor), sobald das Skript für
 * diesen Tag schon einmal ein "%"-Ende geschrieben hat (marked). So zählen alte Titel und unberührte
 * Serientermine bei der Einführung nicht als fest.
 */
function manualEnd_(t, marked) {
  if (!t || t.end === null) return false;
  if (t.fixEnd) return true;
  return !!marked && !t.autoEnd && !t.boundEnd;
}

/** Wert in [min, max] halten (null = keine Grenze). */
function clamp_(v, min, max) {
  if (min !== null && min !== undefined && v < min) v = min;
  if (max !== null && max !== undefined && v > max) v = max;
  return v;
}

/**
 * Beschreibung lesen. Liefert:
 *   structured  – true, wenn das Formular (Zeile "Pause:") vorhanden ist
 *   pause, abzug, zusatz (Minuten oder null)
 *   soll (Minuten oder null), backfill (bool)
 *   notes – Freitext (Zeilen nach "Zusatz:" bzw. gesamter Alttext)
 *   legacyNetto – bei Alttext eine erkennbare Netto-Angabe ("8h", "= 7:25")
 */
function parseDescription(desc) {
  var text = String(desc || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r/g, '');
  var r = { structured: false, pause: null, pauseMark: '', abzug: null, zusatz: null,
            soll: null, backfill: false, notes: '', legacyNetto: null, nettoB: null, restB: null,
            nettoV: null, nettoMark: '', nettoFree: false };
  var lines = text.split('\n');

  var pauseIdx = -1, zusatzIdx = -1, abzugIdx = -1;
  for (var i = 0; i < lines.length; i++) {
    var L = lines[i], m;
    if ((m = L.match(/^\s*Pause:\s*([%*]?)\s*(.*)$/i))) {
      r.structured = true; pauseIdx = i; r.pauseMark = m[1];
      var ps = parsePauseSum_(m[2]);
      r.pause = ps.total; r.pauseParts = ps.parts;
    }
    else if ((m = L.match(/^\s*Abzug:\s*(.*)$/i))) { abzugIdx = i; r.abzug = parseDur(m[1].replace(/\s*min\s*$/i, ''), 'min'); }
    else if ((m = L.match(/^\s*Zusatz:\s*(.*)$/i))) { zusatzIdx = i; r.zusatz = parseDur(m[1].replace(/\s*min\s*$/i, ''), 'min'); }
    else if ((m = L.match(/^\s*Netto:\s*(.*)$/i))) {
      var ns = m[1].replace(/\s*(h|std)\.?\s*$/i, '').trim();
      r.nettoMark = ns.charAt(0) === '%' ? '%' : '';
      ns = ns.replace(/^%\s*/, '');
      r.nettoFree = /^[-–—]$/.test(ns);                       // "Netto: -" = Tag komplett frei
      r.nettoB = parseBound_(ns);
      if (!r.nettoB && !r.nettoFree) r.nettoV = parseDur(ns, 'h');
    }
    else if ((m = L.match(/^\s*Rest:\s*(.*)$/i))) r.restB = parseBound_(m[1]);
    else if ((m = L.match(/^\s*Woche:\s*([^\/]*)\/\s*([0-9:.,]+)\s*h?\s*(\/\s*backfill)?/i))) {
      r.soll = parseDur(m[2], 'h');
      r.backfill = !!m[3];
    }
  }
  if (r.pause !== null && r.pause < 0) r.pause = -r.pause; // "-30 min" als 30 lesen

  if (r.structured) {
    var last = Math.max(zusatzIdx, abzugIdx, pauseIdx);
    // alles, was nach dem letzten Formularfeld kommt und kein Formularfeld ist
    var known = /^\s*(Pause|Netto|Woche|Rest|Abzug|Zusatz):|^\s*-{3,}\s*$/i;
    var rest = [];
    for (var j = last + 1; j < lines.length; j++) if (!known.test(lines[j])) rest.push(lines[j]);
    r.notes = rest.join('\n').replace(/^\s+|\s+$/g, '');
  } else {
    r.notes = text.replace(/^\s+|\s+$/g, '');
    // Alttext: eine Zeile wie "8h", "= 7:25", "7.5 h" als Netto deuten
    for (var k = 0; k < lines.length; k++) {
      var mm = lines[k].match(/^\s*=?\s*(\d{1,2}(?:[:.,]\d{1,2})?)\s*h?\s*$/i);
      if (mm && /h|:|=/.test(lines[k])) { r.legacyNetto = parseDur(mm[1], 'h'); break; }
    }
  }
  return r;
}

/**
 * Netto- bzw. Rest-Angabe mit Anweisung lesen (nur mit Vorzeichen, sonst null):
 *   "*9:00 h"     fixiert (Skript übernimmt den Wert)
 *   ">7:00"       mindestens 7:00 (Wert zugleich 7:00)
 *   "< 5:00 h"    höchstens 5:00
 *   "8:00<9:00"   Wert 8:00, höchstens 9:00 (so schreibt das Skript nicht greifende Grenzen)
 * → {v, fix, min, max} (Minuten) oder null
 */
var BOUND_DUR_ = '-?\\d{1,3}(?:[:.,]\\d{1,2})?';
function parseBound_(s) {
  s = String(s || '').replace(/\s*(h|std)\.?\s*$/i, '').trim();
  var m = s.match(new RegExp('^([*<>]?)\\s*(' + BOUND_DUR_ + ')\\s*((?:[<>]\\s*' + BOUND_DUR_ + '\\s*){0,2})$'));
  if (!m) return null;
  var v = parseDur(m[2], 'h');
  if (v === null) return null;
  var r = { v: v, fix: m[1] === '*', min: m[1] === '>' ? v : null, max: m[1] === '<' ? v : null };
  var re = new RegExp('([<>])\\s*(' + BOUND_DUR_ + ')', 'g'), b;
  while ((b = re.exec(m[3]))) {
    var x = parseDur(b[2], 'h');
    if (x === null) continue;
    if (b[1] === '>') r.min = x; else r.max = x;
  }
  return (r.fix || r.min !== null || r.max !== null) ? r : null;
}

/**
 * Von Hand eingetragenes Netto (Minuten) oder null (dann rechnet das Skript). Gleiche %-Logik wie bei Ende und
 * Pause: "Netto: %8:00 h" wird neu gerechnet; ohne "%" (Wert geändert oder "%" entfernt) bleibt der Wert stehen.
 * st: letzter Abgleich {v: geschriebenes Netto, m: von Hand, pct: mit "%" geschrieben} oder undefined
 */
function handNetto_(p, st) {
  if (!st || p.nettoV === null || p.nettoMark === '%') return null;
  return (p.nettoV !== st.v || st.m || st.pct) ? p.nettoV : null;
}

/** Netto-Zeile: "-" (frei), Anweisung ("*", ">", "<"), berechnet ("%") oder von Hand (ohne Zeichen). */
function renderNetto_(f) {
  if (f.nettoFree) return '-';
  if (f.netto === null) return '';
  if (f.nettoHand !== null && f.nettoHand !== undefined) return fmtHM(f.nettoHand);
  var text = renderBound_(f.netto, f.nettoB);
  return (/^\d|^-/.test(text) ? f.nettoMark || '' : '') + text;
}

/** Wert mit Anweisung schreiben: fixiert "*" (mit dem Wert des Nutzers), greifende Grenze als Vorzeichen, sonst angehängt. */
function renderBound_(v, b) {
  if (v === null || v === undefined) return '';
  if (!b) return fmtHM(v);
  if (b.fix) return '*' + fmtHM(b.v);
  if (b.min !== null && v === b.min) return '>' + fmtHM(v) + (b.max !== null ? '<' + fmtHM(b.max) : '');
  if (b.max !== null && v === b.max) return '<' + fmtHM(v) + (b.min !== null ? '>' + fmtHM(b.min) : '');
  return fmtHM(v) + (b.min !== null ? '>' + fmtHM(b.min) : '') + (b.max !== null ? '<' + fmtHM(b.max) : '');
}

/**
 * Pausenwert lesen, auch als Summe mehrerer Pausen: "35 + 10 min", "35 + 10 = 45 min", "30 min + 1:15 h".
 * Ein "= Ergebnis" am Ende wird ignoriert (das Skript rechnet selbst).
 * → {total: Minuten|null, parts: [Minuten] (nur bei mindestens zwei Teilen, sonst null)}
 */
function parsePauseSum_(s) {
  s = String(s || '').replace(/=.*$/, '');
  var segs = s.split('+'), parts = [], total = 0;
  if (segs.length < 2) return { total: parseDur(s.replace(/\s*min\s*$/i, ''), 'min'), parts: null };
  for (var i = 0; i < segs.length; i++) {
    var v = parseDur(segs[i].replace(/\s*min\s*$/i, ''), 'min');
    if (v === null) return { total: null, parts: null };
    parts.push(v); total += v;
  }
  return { total: total, parts: parts };
}

/** Pause als Text: mehrere Teile als Rechnung "35 + 10 = 45", sonst nur der Wert. */
function renderPause_(f) {
  if (f.pause === null) return '';
  var mark = f.pauseMark || '';
  if (f.pauseParts && f.pauseParts.length > 1 && mark !== '%') {
    var sum = 0;
    for (var i = 0; i < f.pauseParts.length; i++) sum += f.pauseParts[i];
    if (sum === f.pause) return mark + f.pauseParts.join(' + ') + ' = ' + f.pause;
  }
  return mark + f.pause;
}

function renderDescription(f) {
  var woche = (f.woche === null || f.woche === undefined ? '' : fmtHM(f.woche)) + ' / ' + fmtHM(f.soll) + ' h';
  var out = [
    'Pause: ' + renderPause_(f) + ' min',
    'Netto: ' + renderNetto_(f) + ' h',
    'Woche: ' + woche,
    'Rest: ' + (f.rest === null || f.rest === undefined ? '' : renderBound_(f.rest, f.restB)) + ' h',
    '',
    '---',
    '',
    'Abzug: ' + (f.abzug || 0) + ' min',
    'Zusatz: ' + (f.zusatz || 0) + ' min'
  ].join('\n');
  if (f.notes) out += '\n\n' + f.notes;
  return out;
}

/**
 * Wochensoll je Tag auflösen. Eine Änderung füllt ab ihrem Tag alle Resttage der Woche
 * und ersetzt dort frühere Änderungen.
 * days:  [{date, soll (aus Termin, Minuten|null), backfill}]
 * state: {written:{date:min}, anchors:{date:min}} (letzter Stand des Skripts)
 * → {soll:[min...], anchors:{...}, changed:[date...]}
 */
function resolveSoll(days, state, base) {
  var std = defaultWeekSoll();
  if (base === undefined || base === null) base = std;
  var written = (state && state.written) || {};
  var anchors = {};
  var k;
  for (k in ((state && state.anchors) || {})) anchors[k] = state.anchors[k];
  var changed = [];

  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    if (d.soll === null || d.soll === undefined) continue;
    // noch nie geschrieben: Standard und um Urlaub gekürztes Soll gelten beide als unverändert
    var same = written.hasOwnProperty(d.date) ? d.soll === written[d.date] : (d.soll === std || d.soll === base);
    if (!same || d.backfill) {
      changed.push(d.date);
      for (k in anchors) if (k > d.date) delete anchors[k];   // Resttage übernehmen den neuen Wert
      if (d.backfill) {
        for (var j = 0; j <= i; j++) anchors[days[j].date] = d.soll;
      } else {
        anchors[d.date] = d.soll;
      }
    }
  }
  var soll = [], cur = base;
  for (var n = 0; n < days.length; n++) {
    if (anchors.hasOwnProperty(days[n].date)) cur = anchors[days[n].date];
    soll.push(cur);
  }
  return { soll: soll, anchors: anchors, changed: changed };
}

/**
 * Pause eines Tages zwischen Formular und Mittagspausentermin abgleichen (gleiche Logik wie beim Ende):
 *   "Pause: %60 min"  vom Skript berechnet, wird bei jedem Lauf neu gerechnet
 *   "Pause: 60 min"   von Hand gesetzt (Wert geändert oder "%" entfernt), bleibt stehen
 *   "Pause: *60 min"  immer fest
 * descPause: Wert aus "Pause:" (Minuten|null), mark: '%', '*' oder '', lunch: Dauer des Mittagspausentermins (Minuten|null)
 * st: letzter Abgleich {p: geschriebene Pause, l: Termindauer, m: von Hand, pct: mit "%" geschrieben} oder undefined
 * lunchNewer: true, wenn der Mittagspausentermin nach dem Tagestermin geändert wurde
 *   (entscheidet, falls seit dem letzten Lauf beide geändert wurden: die neuere Änderung gilt)
 * → {v: Pause|null (null = Skript rechnet), explicit, fix, fromDesc, noSync}
 *   explicit – Pause von Hand festgelegt, fix – mit "*"
 *   noSync   – vergangener Tag ohne Abgleichstand: Formular gilt, Termin bleibt unangetastet
 *   fromDesc – Pause wurde im Formular geändert → Mittagspausentermin nachziehen
 */
function pickPause(descPause, mark, lunch, st, isPast, lunchNewer) {
  var fix = mark === '*' && descPause !== null, auto = mark === '%' || descPause === null;
  if (st) {
    var descChanged = !auto && descPause !== st.p;
    var lunchChanged = lunch !== null && lunch !== st.l;
    // von Hand: "*", Wert geändert, schon vorher von Hand oder "%" entfernt
    var manual = fix || (!auto && (descChanged || !!st.m || !!st.pct));
    if (lunchChanged && (!descChanged || lunchNewer)) return manual ? { v: lunch, explicit: true, fix: fix } : { v: null, explicit: false };
    if (descChanged) return { v: descPause, explicit: true, fix: fix, fromDesc: true };
    return manual ? { v: descPause, explicit: true, fix: fix } : { v: null, explicit: false };
  }
  if (isPast) return { v: auto ? null : descPause, explicit: !auto, fix: fix, noSync: true };
  if (auto || (!fix && descPause === CONFIG.LUNCH)) return { v: null, explicit: false };
  return { v: descPause, explicit: true, fix: fix, fromDesc: true };
}

/**
 * Quelle der Wahrheit für künftige Tage erzwingen (Abgleich-Mittagspause.bat).
 * source: 'lunch' = Mittagspausentermin gibt die Pause vor (Skript rechnet, "%"), 'day' = "Pause:" passt den
 * Mittagspausentermin an, 'newest' = die zuletzt geänderte Seite gilt. null = kein Eingriff.
 */
function forcePause_(source, descPause, mark, lunch, lunchNewer) {
  if (!source || lunch === null) return null;
  var auto = mark === '%' || descPause === null;
  if (source === 'newest') source = (auto || lunchNewer) ? 'lunch' : 'day';
  if (source === 'lunch') return { v: null, explicit: false };
  if (source === 'day' && !auto) return { v: descPause, explicit: true, fix: mark === '*', fromDesc: true };
  return null;
}

/**
 * Woche berechnen.
 * days:  [{date, title, desc, lunch, lunchStart, updated, lunchUpdated, lastEnd}] Mo–So (nur vorhandene Termine), aufsteigend
 *        lunch = Dauer des Mittagspausentermins in Minuten oder null, lunchStart = sein Beginn (Minuten des Tages)
 *        updated/lunchUpdated = letzte Änderung von Tages- bzw. Mittagspausentermin (ms, optional)
 *        lastEnd = Ende des letzten Kalendertermins des Tages (Minuten des Tages, optional)
 *        away = [[von, bis], …] Außer-Haus-Termine des Tages (Minuten des Tages, optional)
 * opts:  {today:'YYYY-MM-DD', mode:'start'|'recalc', startMin:Minuten (bei start), state,
 *         nowMin: aktuelle Uhrzeit in Minuten (bei recalc: nur für ein heutiges Ende ohne "%", siehe openToday_),
 *         lunchSource: 'lunch'|'day'|'newest' (optional, nur für Tage nach today)}
 * → {days:[{date, title, desc, changed, info}], state}
 *
 * Geplante Tage (heute beim Start und alle künftigen Arbeitstage) bekommen Ende und Netto so,
 * als würde an jedem Tag das Tagessoll gearbeitet. Der letzte geplante Tag gleicht die Differenz
 * zum Wochensoll aus; reicht er nicht (0 h), wird der Tag davor gekürzt usw.
 * Mit "*" fixierte Enden bleiben stehen und zählen fest, alle anderen werden neu berechnet. Ein mit "*"
 * fixierter Start ersetzt beim PC-Start die gemeldete Uhrzeit. Ein berechnetes Ende liegt nie vor dem
 * Ende des letzten Termins des Tages (END_AFTER_EVENTS); der Mehraufwand wird ebenfalls ausgeglichen.
 */
function computeWeek(days, opts) {
  var st = opts.state || {};
  var pauseState = st.pauses || {};
  var markedState = st.marked || {};
  var netState = st.nets || {};
  var vacation = opts.vacation || {}, vacOrigState = st.vacOrig || {}, vacOrig = {};
  var freeOrigState = st.freeOrig || {}, freeOrig = {};
  var parsed = days.map(function (d) {
    var p = parseDescription(d.desc), vac = vacation[d.date] || null;
    var sv = stripVacation_(d.title), t = parseTitle(sv.core);
    if (vac && !vac.half && sv.mark !== 'full') {
      // Tag wird zum Urlaubstag: ursprünglichen Titel merken; geplante Uhrzeiten (heute/künftig, Ende nicht
      // von Hand) entfallen, damit nur eingetragene Stunden zählen. Vergangene Uhrzeiten bleiben.
      vacOrig[d.date] = sv.core;
      if (t && d.date >= opts.today && !manualEnd_(t, markedState[d.date])) t = null;
    } else if (vac && !vac.half && vacOrigState[d.date]) vacOrig[d.date] = vacOrigState[d.date];
    else if ((!vac || vac.half) && sv.mark === 'full' && !t) {
      // Urlaub gestrichen oder nur noch halbtags: ursprünglichen Titel wiederherstellen
      var back = vacOrigState[d.date] || newDayTitle_(8 * 60);
      t = parseTitle(back);
    }
    // Tag per "-" frei: im Formular ("Netto: -") oder als Titel "Name -"
    var bare = String(d.title || '').trim();
    if (bare.indexOf(CONFIG.TITLE_PREFIX) === 0 && /^\s*[-–—]$/.test(bare.slice(CONFIG.TITLE_PREFIX.length))) p.nettoFree = true;
    if (p.nettoFree && !(vac && !vac.half)) {
      if (t) freeOrig[d.date] = sv.core;
      else if (freeOrigState[d.date]) freeOrig[d.date] = freeOrigState[d.date];
    } else if (!vac && bare === freeTitle_()) {
      // "-" entfernt: vorherigen Titel wiederherstellen
      t = parseTitle(freeOrigState[d.date] || newDayTitle_(8 * 60));
    }
    return { date: d.date, title: d.title, desc: d.desc, p: p, t: t, vac: vac };
  });
  var vacBase = defaultWeekSoll();
  for (var vd in vacation) vacBase -= vacReduce_(vd, vacation[vd]);   // opts.vacation enthält nur Tage dieser Woche
  // "Netto: -": der Tag ist frei, sein Tagessoll fällt aus dem Wochensoll (nichts wandert auf andere Tage)
  parsed.forEach(function (x) {
    x.free = x.p.nettoFree && !(x.vac && !x.vac.half);
    if (x.free) vacBase -= CONFIG.PLAN[dowIdx(x.date)] - (x.vac ? vacReduce_(x.date, x.vac) : 0);
  });
  var res = resolveSoll(parsed.map(function (x) {
    return { date: x.date, soll: x.p.soll, backfill: x.p.backfill };
  }), opts.state, Math.max(0, vacBase));
  var maxPlan = Math.max.apply(null, CONFIG.PLAN);

  // 1) Tage einordnen: actual (Ist aus dem Titel), plan (Projektion), future (nur Soll/Pause)
  var items = parsed.map(function (x, i) {
    var lunch = (days[i].lunch === undefined || days[i].lunch === null) ? null : days[i].lunch;
    var lunchNewer = !!(days[i].lunchUpdated && days[i].updated && days[i].lunchUpdated > days[i].updated);
    var isPast = x.date < opts.today, isToday = x.date === opts.today;
    var pk = pickPause(x.p.pause, x.p.pauseMark, lunch, pauseState[x.date], isPast, lunchNewer);
    var forced = x.date > opts.today ? forcePause_(opts.lunchSource, x.p.pause, x.p.pauseMark, lunch, lunchNewer) : null;
    if (forced) pk = forced;
    var plan = CONFIG.PLAN[dowIdx(x.date)], kind, planMin = 0, start = null;
    if (x.vac) plan = x.vac.half ? Math.round(plan / 2) : 0;   // Urlaub: Tagessoll halbiert bzw. 0
    if (x.free) { plan = 0; kind = 'free'; }
    else if (x.vac && !x.vac.half && (!x.t || x.t.end === null)) kind = 'vacation';  // ganztags ohne eingetragene Stunden
    else if (x.vac && !x.vac.half) kind = 'actual';                             // ganztags mit Stunden "von–bis"
    else if (isToday && opts.mode === 'start') {
      kind = 'plan'; planMin = plan > 0 ? plan : maxPlan;
      start = !x.t ? opts.startMin : x.t.fixStart ? x.t.start : clamp_(opts.startMin, x.t.minStart, x.t.maxStart);
    }
    else if (isToday && x.t && opts.mode === 'recalc' && openToday_(x.t, opts.nowMin, markedState[x.date])) {
      // heute beim Aktualisieren: Ende neu planen, solange es nicht von Hand festgelegt ist
      kind = 'plan'; planMin = plan > 0 ? plan : maxPlan; start = x.t.start;
    }
    else if (isPast || isToday) kind = 'actual';
    else if (x.t && plan > 0) { kind = 'plan'; planMin = plan; start = x.t.start; }
    else kind = 'future';
    var le = days[i].lastEnd;
    var it = { x: x, i: i, kind: kind, planMin: planMin, start: start, lunch: lunch, pk: pk,
               base: lunch !== null ? lunch : CONFIG.LUNCH, soll: res.soll[i],
               abzug: x.p.abzug || 0, zusatz: x.p.zusatz || 0,
               lastEnd: (CONFIG.END_AFTER_EVENTS && le !== undefined && le !== null) ? le : null,
               away: days[i].away || [],
               minEnd: x.t ? x.t.minEnd : null, maxEnd: x.t ? x.t.maxEnd : null,
               lunchAt: lunchAt_(days[i].lunchStart),
               netHand: handNetto_(x.p, netState[x.date]) };
    if (kind === 'plan') {
      it.manual = manualEnd_(x.t, markedState[x.date]);
      it.nettoB = x.p.nettoB; it.restB = x.p.restB;
      // Netto von Hand (ohne "%") wirkt wie "*": Ende folgt daraus, die übrigen Tage gleichen aus
      if (!it.nettoB && it.netHand !== null) it.nettoB = { v: it.netHand, fix: true, min: null, max: null };
    }
    return it;
  });

  // 2) Projektion der geplanten Tage
  var planned = items.filter(function (it) { return it.kind === 'plan'; });
  var result = {}, projRest = {};
  if (planned.length) {
    var cumBefore = 0;
    items.forEach(function (it) {
      if (it.kind === 'actual') cumBefore += actualNetto_(it).netto;
      else if (it.kind === 'vacation' || it.kind === 'free') cumBefore += it.zusatz - it.abzug;
    });
    var fixedNet = {};
    planned.forEach(function (it) {
      if (it.manual) { result[it.i] = manualNetto_(it); fixedNet[it.i] = result[it.i].netto; }
    });
    // Termine und Titelgrenzen verschieben nur eine Grenze des Tages, sie legen ihn nicht fest: eine
    // Untergrenze (letzter Termin, ">") lässt weiteren Aufschlag zu, eine Obergrenze ("<", Außer Haus) Kürzungen.
    var floor = {}, ceil = {}, atBound = {};
    for (var guard = 0; guard <= 3 * planned.length; guard++) {
      var alloc = allocate_(planned.map(function (it) { return planSlot_(it, fixedNet, floor[it.i], ceil[it.i]); }), cumBefore);
      var moved = 0;
      planned.forEach(function (it, k) {
        if (fixedNet.hasOwnProperty(it.i)) return;
        // Tag liegt genau auf seiner Grenze: deren Ergebnis behalten (Pause passt zum verschobenen Ende)
        var hit = atBound[it.i];
        if (hit && hit.netto === alloc[k]) { result[it.i] = hit; return; }
        var r = planDay_(it, alloc[k]);
        result[it.i] = r;
        if (!r.bumped) return;
        var bound = (r.bumped === 'spätestens' || r.bumped === 'Außer Haus') ? ceil : floor;
        // Grenze bringt nichts Neues und die Verteilung weicht trotzdem ab: Tag festhalten
        if (bound[it.i] === r.netto) { if (r.netto === alloc[k]) return; fixedNet[it.i] = r.netto; }
        else { bound[it.i] = r.netto; atBound[it.i] = r; }
        moved++;
      });
      if (!moved) break;
    }
    var pc = cumBefore;
    planned.forEach(function (it) { pc += result[it.i].netto; projRest[it.i] = it.soll - pc; });
  }

  // 3) Ausgabe
  // heute als Ist (Ende von Hand): ein "%" bleibt bis zum nächsten Tag
  function keepPct(x) { return x.date === opts.today && !!x.t && !!x.t.autoEnd; }
  var cum = 0, out = [], written = {}, pauses = {}, marked = {}, nets = {};
  for (var n = 0; n < items.length; n++) {
    var it = items[n], x = it.x, soll = it.soll;
    var f = { pause: x.p.pause, pauseParts: x.p.pauseParts, netto: null, woche: null, rest: null, soll: soll,
              abzug: it.abzug, zusatz: it.zusatz, notes: x.p.notes };
    var title = x.title, info = '';

    if (it.kind === 'plan') {
      var r = result[it.i];
      f.pause = r.pause; f.netto = r.netto;
      f.nettoB = it.nettoB; f.restB = it.restB;
      if (!x.p.nettoB) f.nettoHand = it.netHand;
      var fixStart = !!(x.t && x.t.fixStart);
      title = renderTitle(it.start, r.end, x.t, !it.manual, x.vac);
      cum += f.netto; f.woche = cum; f.rest = soll - cum; // künftige Tage: voraussichtlicher Stand am Tagesende
      info = (x.date === opts.today ? 'Start ' + fmtClock(it.start) + (fixStart ? ' (fest)' : '') + ', ' : 'Plan ') +
             'Netto ' + fmtHM(f.netto) + ', Pause ' + f.pause + ' min, Ende ' + fmtClock(r.end) +
             (it.manual ? (x.t.fixEnd ? ' (fest)' : ' (von Hand)') : r.bumped ? ' (' + r.bumped + ')' : '') +
             (r.away ? ', Außer Haus -' + fmtHM(r.away) : '');
      if (it.nettoB) info += boundInfo_('Netto', f.netto, it.nettoB);
      if (it.restB) info += boundInfo_('Rest', projRest[it.i], it.restB);
    } else if (it.kind === 'actual') {
      if (!x.t || x.t.end === null) {
        info = 'Titel ohne Uhrzeiten, übersprungen';
        out.push({ date: x.date, title: x.title, desc: x.desc, changed: false, info: info });
        continue;
      }
      var a = actualNetto_(it);
      f.pause = a.pause; f.netto = a.netto;
      f.nettoHand = it.netHand;
      cum += f.netto;
      f.woche = cum; f.rest = soll - cum;
      // heute bleibt das "%" stehen (Tag noch nicht abgeschlossen), es entfällt erst an einem späteren Tag
      title = renderTitle(x.t.start, x.t.end, x.t, keepPct(x), x.vac);
      info = (x.vac && !x.vac.half ? 'Urlaub mit Stunden, ' : '') + 'Netto ' + fmtHM(f.netto) + ', Woche ' + fmtHM(cum) + ' / ' + fmtHM(soll) +
             (a.away ? ', Außer Haus -' + fmtHM(a.away) : '');
    } else if (it.kind === 'vacation') {
      // ganztägiger Urlaub ohne Uhrzeiten: Tagessoll 0, es zählen nur Zusatz und Abzug
      f.pause = null; f.netto = it.zusatz - it.abzug;
      cum += f.netto; f.woche = cum; f.rest = soll - cum;
      title = vacTitle_(x.vac);
      info = 'Urlaub' + (f.netto ? ', Netto ' + fmtHM(f.netto) : '') + ', Woche ' + fmtHM(cum) + ' / ' + fmtHM(soll);
    } else if (it.kind === 'free') {
      // "Netto: -": keine Pause, kein Tagessoll, Titel "Name 🏝️"; es zählen nur Zusatz und Abzug
      title = freeTitle_();
      f.pause = null; f.netto = it.zusatz - it.abzug; f.nettoFree = true;
      cum += f.netto; f.woche = cum; f.rest = soll - cum;
      info = 'Frei (Netto -), Soll ' + fmtHM(soll);
    } else {
      // Zukunft ohne Plan (freier Tag): nur Soll nachführen, Ist-Felder leer lassen
      f.pause = it.pk.v !== null ? it.pk.v : it.base;
      if (it.netHand !== null) f.netto = f.nettoHand = it.netHand;
      info = 'Soll ' + fmtHM(soll);
    }

    // Mittagspausentermin nur nachziehen, wenn die Pause im Formular geändert wurde (nicht bei Pause 0)
    // berechnete Pause an geplanten und freien Tagen mit "%", fest mit "*", Ist-Tage ohne Zeichen
    f.pauseMark = it.pk.fix && f.pause !== null ? '*' : (!it.pk.explicit && it.kind !== 'actual' && f.pause !== null ? '%' : '');
    var lunch = it.lunch;
    var lunchTarget = (it.pk.fromDesc && lunch !== null && f.pause > 0 && f.pause !== lunch) ? f.pause : null;
    if (lunchTarget !== null) info += ', Mittagspause ' + lunch + ' → ' + lunchTarget + ' min';
    pauses[x.date] = { p: f.pause, l: lunchTarget !== null ? lunchTarget : lunch, m: !!it.pk.explicit, pct: f.pauseMark === '%' };

    // noch berechenbares Netto (heute und künftig) mit "%", ab dem ersten Lauf am Folgetag und von Hand ohne Zeichen
    f.nettoMark = x.date >= opts.today && (f.nettoHand === null || f.nettoHand === undefined) ? '%' : '';
    var byHand = f.nettoHand !== null && f.nettoHand !== undefined;
    nets[x.date] = { v: byHand ? f.nettoHand : f.netto, m: byHand, pct: f.nettoMark === '%' };

    var desc = renderDescription(f);
    written[x.date] = soll;
    if (markedState[x.date] || /%/.test(title)) marked[x.date] = true;
    out.push({ date: x.date, title: title, desc: desc,
               changed: title !== x.title || desc !== normalizeDesc(x.desc),
               lunchTarget: lunchTarget, pause: f.pause, lunch: lunch,
               info: info, netto: f.netto, woche: f.woche, rest: f.rest, soll: soll });
  }
  return { days: out, state: { written: written, anchors: res.anchors, pauses: pauses, marked: marked, vacOrig: vacOrig, freeOrig: freeOrig, nets: nets },
           sollChanged: res.changed };
}

/** Info-Zusatz, wenn eine Netto-/Rest-Anweisung nicht eingehalten werden kann. */
function boundInfo_(label, v, b) {
  var miss = b.fix ? v !== b.v : ((b.min !== null && v < b.min) || (b.max !== null && v > b.max));
  return ', ' + label + ' ' + renderBound_(v, b) + (miss ? ' nicht erreichbar (' + fmtHM(v) + ')' : '');
}

/**
 * Geplanten Tag für die Verteilung beschreiben.
 *   fixed      Netto steht fest (Ende von Hand) oder null
 *   lo/hi      Netto-Grenzen aus "Netto: *…", ">…", "<…" sowie aus Terminen und Titelgrenzen (mindestens 0)
 *   cumLo/Hi   Grenzen für die Woche bis einschließlich dieses Tages aus "Rest: …" (Rest = Soll − Woche)
 */
function planSlot_(it, fixedNet, floor, ceil) {
  var nb = it.nettoB, rb = it.restB, INF = Infinity;
  var lo = 0, hi = INF, cumLo = -INF, cumHi = INF;
  if (nb) {
    if (nb.fix) { lo = hi = nb.v; }
    else { if (nb.min !== null) lo = nb.min; if (nb.max !== null) hi = nb.max; }
  }
  if (rb) {
    if (rb.fix) { cumLo = cumHi = it.soll - rb.v; }
    else { if (rb.max !== null) cumLo = it.soll - rb.max; if (rb.min !== null) cumHi = it.soll - rb.min; }
  }
  if (floor !== undefined) lo = Math.max(lo, floor);
  if (ceil !== undefined) hi = Math.min(hi, ceil);
  lo = Math.max(0, lo); if (hi < lo) lo = hi = Math.max(0, hi); // "<" geht vor
  if (cumHi < cumLo) cumLo = cumHi;
  return { fixed: fixedNet.hasOwnProperty(it.i) ? fixedNet[it.i] : null, plan: it.planMin,
           lo: lo, hi: hi, cumLo: cumLo, cumHi: cumHi, soll: it.soll };
}

/**
 * Stunden auf die geplanten Tage verteilen (slots siehe planSlot_, base = Ist-Stunden der Woche davor).
 * Jeder freie Tag bekommt sein Tagessoll, begrenzt durch Netto- und Rest-Anweisungen; der letzte freie Tag
 * bekommt den Rest bis zum Wochensoll (bzw. bis zur Rest-Anweisung des letzten Tages). Kann er das nicht
 * aufnehmen (unter 0 oder außerhalb seiner Grenzen), werden die Tage davor rückwärts angepasst,
 * soweit ihre eigenen Grenzen es zulassen.
 */
function allocate_(slots, base) {
  var n = slots.length, a = [], last = -1, i;
  for (i = 0; i < n; i++) if (slots[i].fixed === null) last = i;
  var cum = base;
  for (i = 0; i < n; i++) {
    var s = slots[i];
    if (s.fixed !== null) a[i] = s.fixed;
    else if (i === last) a[i] = 0;
    else a[i] = clamp_(clamp_(s.plan, s.cumLo - cum, s.cumHi - cum), s.lo, s.hi);
    // Rest-Anweisung, die der Tag selbst nicht erfüllen kann: Tage davor anpassen
    if (i !== last) {
      var c0 = cum + a[i], want = clamp_(c0, s.cumLo, s.cumHi);
      if (want !== c0) cum += want - c0 - shiftBack_(slots, a, base, i, want - c0);
    }
    cum += a[i];
  }
  if (last < 0) return a;

  var fin = slots[n - 1], ls = slots[last];
  var need = clamp_(fin.soll, fin.cumLo, fin.cumHi) - cum; // cum enthält a[last] = 0
  var before = base;
  for (i = 0; i < last; i++) before += a[i];
  var v = need;
  if (last < n - 1) v = clamp_(v, ls.cumLo - before, ls.cumHi - before);
  a[last] = clamp_(v, ls.lo, ls.hi);
  shiftBack_(slots, a, base, last, need - a[last]);
  return a;
}

/**
 * delta Minuten rückwärts auf die freien Tage vor upTo verteilen (positiv = mehr), soweit Netto-Grenzen
 * und die Rest-Anweisungen der Tage j … upTo-1 es zulassen (deren Wochenstand ändert sich mit).
 * Ändert a, liefert den nicht verteilbaren Rest.
 */
function shiftBack_(slots, a, base, upTo, delta) {
  for (var j = upTo - 1; j >= 0 && delta !== 0; j--) {
    var sj = slots[j];
    if (sj.fixed !== null) continue;
    var up = delta > 0, room = up ? sj.hi - a[j] : a[j] - sj.lo, c = base;
    for (var k = 0; k < upTo; k++) {
      c += a[k];
      if (k >= j) room = Math.min(room, up ? slots[k].cumHi - c : c - slots[k].cumLo);
    }
    var step = Math.max(0, Math.min(room, Math.abs(delta)));
    a[j] += up ? step : -step;
    delta += up ? -step : step;
  }
  return delta;
}

/**
 * Geplanten Tag aus dem Tagessoll rechnen. Ende mindestens bis zum letzten Termin und zum ">"-Wert,
 * höchstens bis zum "<"-Wert (geht vor). bumped nennt den Grund, wenn das Ende verschoben wurde;
 * die Verteilung merkt sich das als Unter- bzw. Obergrenze, die übrigen Tage gleichen aus.
 */
function planDay_(it, tagSoll) {
  var fp = formPause_(it), fixedPause = fp !== null, pause;
  var work = it.start + tagSoll - it.zusatz + it.abzug;   // Ende ohne Pause und ohne Außer Haus
  if (fixedPause) pause = fp;
  else if (it.lunchAt !== null) {
    // Uhrzeitregel: endet der Tag ohne Pause spätestens zur Mittagspause, gibt es keine
    var e0 = awayEnd_(it, work, 0).end;
    pause = e0 > it.lunchAt ? windowPause_(it, it.start, e0 + it.base) : 0;
  } else pause = tagSoll >= CONFIG.LUNCH_MIN_TAGSOLL ? it.base : 0;
  var shifted = awayEnd_(it, work + pause, pause);
  var end = shifted.end, bumped = shifted.cut ? 'Außer Haus' : false;
  // "Netto: *…" geht vor dem letzten Termin des Tages
  if (it.lastEnd !== null && end < it.lastEnd && !(it.nettoB && it.nettoB.fix)) { end = it.lastEnd; bumped = 'letzter Termin'; }
  if (it.minEnd !== null && it.minEnd !== undefined && end < it.minEnd) { end = it.minEnd; bumped = 'frühestens'; }
  if (it.maxEnd !== null && it.maxEnd !== undefined && end > it.maxEnd) { end = Math.max(it.maxEnd, it.start); bumped = 'spätestens'; }
  // Außer Haus geht allem anderen vor
  var out = beforeAway_(end, it.away);
  if (out < end) { end = Math.max(out, it.start); bumped = 'Außer Haus'; }
  if (bumped && (!fixedPause || pause > end - it.start)) pause = autoPause_(it, it.start, end);
  var gone = awayMin_(it, it.start, end, pause);
  return { end: end, pause: pause, netto: end - it.start - pause - it.abzug + it.zusatz - gone, away: gone, bumped: bumped };
}

/** Liegt end in einem Außer-Haus-Termin, rückt es auf dessen Beginn. Aneinandergrenzende Termine zählen als einer. */
function beforeAway_(end, away) {
  var blocks = mergeAway_(away);
  for (var i = 0; i < blocks.length; i++) if (end > blocks[i][0] && end < blocks[i][1]) return blocks[i][0];
  return end;
}

/** Außer-Haus-Termine sortiert, aneinandergrenzende und überlappende zusammengefasst. */
function mergeAway_(away) {
  var out = [];
  (away || []).slice().sort(function (a, b) { return a[0] - b[0]; }).forEach(function (a) {
    var last = out[out.length - 1];
    if (!last || a[0] > last[1]) out.push([a[0], a[1]]);
    else last[1] = Math.max(last[1], a[1]);
  });
  return out;
}

/** Ab dieser Uhrzeit endet der Tag: ein Außer-Haus-Termin, der so spät aufhört, wird nicht mehr nachgearbeitet. */
function awayLimit_() { return CONFIG.EVENTS_UNTIL === null ? 24 * 60 : CONFIG.EVENTS_UNTIL; }

/** Minuten eines Außer-Haus-Abschnitts [from, to], die nicht schon als Mittagspause abgezogen sind. */
function awayNet_(it, from, to, end, pause) {
  var lunch = (it.lunchAt !== null && end > it.lunchAt)
    ? Math.max(0, Math.min(to, it.lunchAt + pause) - Math.max(from, it.lunchAt)) : 0;
  return Math.max(0, to - from - lunch);
}

/**
 * Berechnetes Ende um die Außer-Haus-Zeit verschieben: hört ein Termin vor Tagesende (TermineBis) auf, geht
 * es danach weiter. Sonst endet der Tag an seinem Beginn (cut).
 */
function awayEnd_(it, end, pause) {
  var blocks = mergeAway_(it.away);
  for (var i = 0; i < blocks.length; i++) {
    var from = Math.max(blocks[i][0], it.start), to = blocks[i][1];
    if (to <= it.start) continue;
    if (end <= from) break;
    if (to >= awayLimit_() && end < to) return { end: from, cut: true };
    end = Math.max(to, end + awayNet_(it, from, to, end, pause));
  }
  return { end: end, cut: false };
}

/** Abzug für Außer Haus zwischen Start und Ende (Unterbrechungen, nach denen weitergearbeitet wird). */
function awayMin_(it, start, end, pause) {
  var sum = 0;
  mergeAway_(it.away).forEach(function (b) {
    var from = Math.max(b[0], start), to = Math.min(b[1], end);
    // reicht der Termin über ein von Hand gesetztes Ende bis zum Tagesende, bleibt die Zeit wie eingetragen
    if (to > from && (b[1] <= end || b[1] < awayLimit_())) sum += awayNet_(it, from, to, end, pause);
  });
  return sum;
}

/** Außer-Haus-Termin: Kalender-Abwesenheit oder Titel "Außer Haus". */
function isAway_(type, title) {
  return /OUT_OF_OFFICE/i.test(String(type || '')) || /au(ß|ss)er[\s-]*haus/i.test(String(title || ''));
}

/**
 * Heutiges Ende beim Aktualisieren noch offen? Abgeschlossen ist ein Tag erst am nächsten Kalendertag: ein berechnetes
 * Ende ("%") wird heute auch dann neu geplant, wenn es schon erreicht ist. Offen ist es nie bei von Hand festgelegtem
 * Ende (ohne "%" oder mit "*"). Ein Ende ohne "%" an einem vom Skript noch nie geschriebenen Tag (Serientermin) wird
 * geplant, solange es nach der aktuellen Uhrzeit (nowMin) liegt, danach gilt es als eingetragene Arbeitszeit.
 */
function openToday_(t, nowMin, marked) {
  if (manualEnd_(t, marked)) return false;
  if (t.end === null || t.autoEnd || t.boundEnd) return true;
  return nowMin !== undefined && nowMin !== null && nowMin < t.end;
}

/** Geplanter Tag mit fixiertem Ende ("*"): Netto aus Start und eingetragenem Ende. */
function manualNetto_(it) {
  var gross = it.x.t.end - it.start, fp = formPause_(it);
  var pause = fp !== null ? fp : autoPause_(it, it.start, it.x.t.end);
  var gone = awayMin_(it, it.start, it.x.t.end, pause);
  return { end: it.x.t.end, pause: pause, netto: gross - pause - it.abzug + it.zusatz - gone, away: gone };
}

/** Vergangener Tag bzw. heute nach dem Start: Ist aus dem Titel. */
function actualNetto_(it) {
  var x = it.x;
  if (!x.t || x.t.end === null) return { pause: null, netto: it.netHand || 0 };
  var gross = x.t.end - x.t.start, pause = it.pk.v;
  // Uhrzeitregel: Pause aus dem Formular gilt, sonst entscheidet die Lage von Start und Ende
  if (it.lunchAt !== null && x.p.legacyNetto === null) {
    var fp = formPause_(it);
    pause = fp !== null ? fp : windowPause_(it, x.t.start, x.t.end);
  } else if (pause === null) {
    if (x.p.legacyNetto !== null) pause = Math.max(0, gross - it.abzug + it.zusatz - x.p.legacyNetto);
    else pause = (gross - awayMin_(it, x.t.start, x.t.end, 0) - it.base >= CONFIG.LUNCH_MIN_TAGSOLL) ? it.base : 0;
  }
  var gone = awayMin_(it, x.t.start, x.t.end, pause);
  return { pause: pause, away: gone, netto: it.netHand !== null ? it.netHand : gross - pause - it.abzug + it.zusatz - gone };
}

/** Uhrzeit der Mittagspause eines Tages: Beginn des Termins (PauseUm "termin") oder feste Uhrzeit, sonst null. */
function lunchAt_(lunchStart) {
  if (CONFIG.LUNCH_AT_EVENT && lunchStart !== undefined && lunchStart !== null) return lunchStart;
  return CONFIG.LUNCH_AT;
}

/**
 * Von Hand festgelegte Pause (ohne "%" bzw. mit "*") oder null (dann rechnet das Skript).
 */
function formPause_(it) {
  return (it.pk.explicit && it.pk.v !== null) ? it.pk.v : null;
}

/** Pause nach Uhrzeitregel: der Teil der Mittagspause [lunchAt, lunchAt + Dauer], der in Start–Ende liegt. */
function windowPause_(it, start, end) {
  var ov = Math.min(end, it.lunchAt + it.base) - Math.max(start, it.lunchAt);
  var pause = Math.max(0, Math.min(it.base, ov));
  // Bleibt nach der Pause weniger als die Mindestzeit, lohnt sie nicht: keine Pause
  if (pause > 0 && CONFIG.LUNCH_MIN_AFTER > 0 &&
      end - Math.max(start, it.lunchAt + it.base) < CONFIG.LUNCH_MIN_AFTER) return 0;
  return pause;
}

/** Pause ohne Vorgabe aus dem Formular für einen Tag mit Start und Ende. */
function autoPause_(it, start, end) {
  if (it.lunchAt !== null) return windowPause_(it, start, end);
  var work = end - start - it.abzug + it.zusatz - awayMin_(it, start, end, 0);
  return (work - it.base >= CONFIG.LUNCH_MIN_TAGSOLL) ? it.base : 0;
}

function normalizeDesc(desc) {
  return String(desc || '').replace(/\r/g, '');
}

/** 'YYYY-MM-DD' → Montag derselben Woche (ISO). */
function mondayOf(dateStr) {
  var d = new Date(dateStr + 'T12:00:00Z');
  var dow = (d.getUTCDay() + 6) % 7; // Mo=0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr, n) {
  var d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ===================================================================
 * Google-Kalender-Anbindung
 * =================================================================== */

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) {}
  return handle_(body);
}

function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function handle_(req) {
  var props = PropertiesService.getScriptProperties();
  if (req.action === 'claim') return json_(claimToken_(props));
  if (!req.token || req.token !== props.getProperty('TOKEN')) return json_({ ok: false, error: 'unauthorized' });
  if (props.getProperty('TOKEN_UNCLAIMED')) props.deleteProperty('TOKEN_UNCLAIMED');   // Token ist in Gebrauch

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ ok: false, error: 'busy' });
  try {
    var settings = req.settings;
    if (typeof settings === 'string') { try { settings = JSON.parse(settings); } catch (e1) { settings = null; } }
    var errors = loadSettings_(settings || null);
    if (errors.length) return json_({ ok: false, error: 'settings', details: errors });
    if (req.action === 'settings') {
      return json_({ ok: true, status: 'settings_saved', account: CalendarApp.getDefaultCalendar().getId(),
                     calendar: CalendarApp.getDefaultCalendar().getName(), settings: describeConfig(),
                     vacationCalendar: CONFIG.VAC_CAL ? (vacCalendar_() ? vacCalendar_().getName() : 'nicht erreichbar') : 'aus' });
    }
    if (req.action === 'start') return json_(startDay_(req.ts ? new Date(req.ts) : new Date(), req.trigger || ''));
    if (req.action === 'recalc') return json_(recalc_(req.week || null));
    if (req.action === 'plan') return json_(plan_(req.weeks, req.series !== false && req.series !== 'false',
                                                   req.dryRun === true || req.dryRun === 'true', req.planStart));
    if (req.action === 'future') return json_(future_(req.source, req.weeks, req.dryRun === true || req.dryRun === 'true'));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.stack || err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Einmalige Tokenübergabe an Setup-AutoTiming.ps1: Nur in den ersten 60 Minuten nach "einrichten"
 * und nur, solange der Token noch nie benutzt wurde. Danach liefert claim nichts mehr.
 */
function claimToken_(props) {
  var since = Number(props.getProperty('TOKEN_UNCLAIMED') || 0);
  var token = props.getProperty('TOKEN');
  if (!token || !since || Date.now() - since > 60 * 60 * 1000) return { ok: false, error: 'claim_closed' };
  props.deleteProperty('TOKEN_UNCLAIMED');
  return { ok: true, token: token, account: CalendarApp.getDefaultCalendar().getId() };
}

/**
 * Mitgeschickte Einstellungen prüfen und speichern, sonst die gespeicherten laden.
 * Liefert eine Fehlerliste (leer = in Ordnung).
 */
function loadSettings_(incoming) {
  var props = PropertiesService.getScriptProperties();
  var s = incoming;
  if (!s) {
    var raw = props.getProperty('SETTINGS');
    if (!raw) return ['Keine Einstellungen gespeichert. Install-AutoTiming.ps1 auf dem PC ausführen.'];
    s = JSON.parse(raw);
  }
  if (!s.Zeitzone) s.Zeitzone = Session.getScriptTimeZone();
  var errors = applySettings(s);
  if (!errors.length && incoming) props.setProperty('SETTINGS', JSON.stringify(s));
  return errors;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function today_(date) { return Utilities.formatDate(date || new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }

/** Tagestermin (ganztägig "<Name> …") und Mittagspausentermin (mit Uhrzeit) eines Tages. */
function dayEvents_(cal, dateStr) {
  var day = Utilities.parseDate(dateStr + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var main = null, mainHasTime = false, lunch = null, lastEnd = null, away = [];
  cal.getEventsForDay(day).forEach(function (ev) {
    var t = ev.getTitle();
    if (ev.isAllDayEvent()) {
      // Termin mit Uhrzeiten im Titel bevorzugen (z. B. vor "Florian Geburtstag")
      if (isDayTitle_(t) && (!main || (!mainHasTime && (parseTitle(t) || t === freeTitle_())))) {
        main = ev; mainHasTime = !!parseTitle(t) || t === freeTitle_();
      }
    } else if (CONFIG.LUNCH_TITLE && CONFIG.LUNCH_TITLE.test(t)) {
      // eigener Termin bevorzugt
      if (!lunch || (!lunch.isOwnedByMe() && ev.isOwnedByMe())) lunch = ev;
    } else {
      var declined = false, type = 'DEFAULT';
      try { declined = ev.getMyStatus() === CalendarApp.GuestStatus.NO; } catch (e) {}
      try { type = String(ev.getEventType()); } catch (e2) {}
      var endEv = ev.getEndTime();
      var sameDay = Utilities.formatDate(endEv, CONFIG.TZ, 'yyyy-MM-dd') === dateStr;
      var em = clockMin_(endEv);
      if (isAway_(type, t)) {
        // auf den Tag begrenzt, Abwesenheiten können über mehrere Tage gehen
        var startEv = ev.getStartTime();
        var startDay = Utilities.formatDate(startEv, CONFIG.TZ, 'yyyy-MM-dd');
        var endDay = Utilities.formatDate(endEv, CONFIG.TZ, 'yyyy-MM-dd');
        if (!declined) away.push([startDay < dateStr ? 0 : clockMin_(startEv), endDay > dateStr ? 24 * 60 : em]);
      } else if (countsAsLastEvent(type, declined, sameDay, em) && (lastEnd === null || em > lastEnd)) lastEnd = em;
    }
  });
  return { main: main, lunch: lunch, lastEnd: lastEnd, away: away };
}

/**
 * Zählt ein Termin für "Ende nicht vor dem letzten Termin"? Nicht: Abwesenheiten und Arbeitsort-Einträge,
 * abgesagte Termine, Termine über Mitternacht und Termine, die nach TermineBis (Standard 18:00) enden.
 */
function countsAsLastEvent(type, declined, sameDay, endMin) {
  if (declined || !sameDay) return false;
  if (/OUT_OF_OFFICE|WORKING_LOCATION/i.test(String(type || ''))) return false;
  return CONFIG.EVENTS_UNTIL === null || endMin <= CONFIG.EVENTS_UNTIL;
}

function eventForDate_(cal, dateStr) { return dayEvents_(cal, dateStr).main; }

/** Tagestermin-Titel: beginnt mit dem Namen, auch mit Urlaubsmarkierung davor ("🏝️ Florian Urlaub"). */
function isDayTitle_(t) {
  return String(t || '').indexOf(CONFIG.TITLE_PREFIX) === 0 ||
         (VAC_PREFIX_RE_.test(t) && String(t).replace(VAC_PREFIX_RE_, '').indexOf(CONFIG.TITLE_PREFIX) === 0);
}

/** Urlaubskalender (CONFIG.VAC_CAL) oder null, wenn aus oder nicht erreichbar. */
function vacCalendar_() {
  if (!CONFIG.VAC_CAL) return null;
  try { return CalendarApp.getCalendarById(CONFIG.VAC_CAL); } catch (e) { return null; }
}

/**
 * Urlaub der Person in der Woche ab monday: {datum: {half, part, label}}.
 * Zählt Einträge, die die Person selbst angelegt hat oder die ihren Namen im Titel tragen (vacNames_).
 * Ganztägige Einträge über mehrere Tage gelten für jeden Tag, Einträge mit Uhrzeit für ihren Starttag.
 */
function loadVacation_(monday) {
  var cal = vacCalendar_(), res = {};
  if (!cal) return res;
  var me = String(CalendarApp.getDefaultCalendar().getId()).toLowerCase(), names = vacNames_(me);
  var from = Utilities.parseDate(monday + ' 00:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var to = Utilities.parseDate(addDays(monday, 7) + ' 00:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var sunday = addDays(monday, 6);
  cal.getEvents(from, to).forEach(function (ev) {
    var title = ev.getTitle(), mine = false;
    try { mine = ev.getCreators().some(function (c) { return String(c).toLowerCase() === me; }); } catch (e) {}
    if (!mine && !titleHasName_(title, names)) return;
    var vac = classifyVacation(title, names), d, last;
    if (ev.isAllDayEvent()) {
      d = Utilities.formatDate(ev.getAllDayStartDate(), CONFIG.TZ, 'yyyy-MM-dd');
      last = addDays(Utilities.formatDate(ev.getAllDayEndDate(), CONFIG.TZ, 'yyyy-MM-dd'), -1);
    } else d = last = Utilities.formatDate(ev.getStartTime(), CONFIG.TZ, 'yyyy-MM-dd');
    for (; d <= last; d = addDays(d, 1)) if (d >= monday && d <= sunday) res[d] = mergeVacation_(res[d], vac);
  });
  return res;
}

function clockMin_(date) {
  var hm = Utilities.formatDate(date, CONFIG.TZ, 'HH:mm').split(':');
  return parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
}

function durMin_(ev) { return Math.round((ev.getEndTime().getTime() - ev.getStartTime().getTime()) / 60000); }

/** virtual: {datum: Startminute} = Tage ohne Termin, die für eine Vorschau wie frisch angelegt behandelt werden. */
function loadWeek_(cal, monday, virtual) {
  var list = [];
  for (var i = 0; i < 7; i++) {
    var ds = addDays(monday, i), d = dayEvents_(cal, ds), ev = d.main;
    if (!ev && virtual && virtual[ds] !== undefined) {
      list.push({ date: ds, title: newDayTitle_(virtual[ds]), desc: newDayDesc_(), ev: null, updated: 0,
                  lunchEv: d.lunch, lunch: d.lunch ? durMin_(d.lunch) : null,
                  lunchStart: d.lunch ? clockMin_(d.lunch.getStartTime()) : null,
                  lunchUpdated: d.lunch ? d.lunch.getLastUpdated().getTime() : null, lastEnd: d.lastEnd, away: d.away });
      continue;
    }
    if (ev) list.push({ date: ds, title: ev.getTitle(), desc: ev.getDescription(), ev: ev,
                        updated: ev.getLastUpdated().getTime(),
                        lunchEv: d.lunch, lunch: d.lunch ? durMin_(d.lunch) : null,
                        lunchStart: d.lunch ? clockMin_(d.lunch.getStartTime()) : null,
                        lunchUpdated: d.lunch ? d.lunch.getLastUpdated().getTime() : null,
                        lastEnd: d.lastEnd, away: d.away });
  }
  return list;
}

function loadState_(monday) {
  var raw = PropertiesService.getScriptProperties().getProperty('week_' + monday);
  return raw ? JSON.parse(raw) : { written: {}, anchors: {}, pauses: {}, marked: {} };
}

function saveState_(monday, state) {
  PropertiesService.getScriptProperties().setProperty('week_' + monday, JSON.stringify(state));
}

/** Woche berechnen und geänderte Termine schreiben. */
function processWeek_(cal, monday, today, mode, startMin, extra) {
  extra = extra || {};
  var week = loadWeek_(cal, monday, extra.virtual);
  var result = computeWeek(week, { today: today, mode: mode, startMin: startMin, state: loadState_(monday), vacation: loadVacation_(monday),
                                   lunchSource: extra.lunchSource || null, nowMin: clockMin_(new Date()) });
  var summary = [];
  for (var i = 0; i < result.days.length; i++) {
    var r = result.days[i], ev = week[i].ev;
    if (!extra.dryRun && ev) {
      if (r.changed) {
        if (r.title !== week[i].title) ev.setTitle(r.title);
        ev.setDescription(r.desc);
      }
      if (r.lunchTarget !== null && week[i].lunchEv) {
        var ls = week[i].lunchEv.getStartTime();
        week[i].lunchEv.setTime(ls, new Date(ls.getTime() + r.lunchTarget * 60000));
      }
    }
    summary.push({ date: r.date, title: r.title, netto: fmtHM(r.netto), woche: fmtHM(r.woche),
                   soll: fmtHM(r.soll), rest: fmtHM(r.rest), changed: r.changed, lunch: r.lunchTarget,
                   pause: r.pause === undefined ? null : r.pause, lunchBefore: r.lunch === undefined ? null : r.lunch,
                   info: r.info });
  }
  if (!extra.dryRun) saveState_(monday, result.state);
  return summary;
}

/**
 * Pause künftiger Tage zwischen Tagestermin und Mittagspausentermin abgleichen.
 * source 'lunch'|'day'|'newest', weeks 1–26 ab der laufenden Woche, dryRun = nur anzeigen.
 * Vergangene Tage und heute werden dabei normal neu gerechnet (wie recalc), gemeldet werden nur künftige.
 */
function future_(source, weeks, dryRun) {
  if (['lunch', 'day', 'newest'].indexOf(source) < 0) return { ok: false, error: 'source muss lunch, day oder newest sein' };
  weeks = Math.max(1, Math.min(26, parseInt(weeks, 10) || 4));
  var cal = CalendarApp.getDefaultCalendar(), today = today_(), monday = mondayOf(today), days = [];
  for (var w = 0; w < weeks; w++) {
    processWeek_(cal, addDays(monday, 7 * w), today, 'recalc', null, { lunchSource: source, dryRun: !!dryRun })
      .forEach(function (d) { if (d.date > today) days.push(d); });
  }
  return { ok: true, status: dryRun ? 'preview' : 'applied', source: source, weeks: weeks, days: days };
}

function startDay_(date, trigger) {
  var props = PropertiesService.getScriptProperties();
  var today = today_(date);
  if (props.getProperty('lastStartDate') === today) return { ok: true, status: 'already_set', date: today };

  var cal = CalendarApp.getDefaultCalendar();
  var created = false;
  if (!eventForDate_(cal, today)) {
    if (!CONFIG.AUTO_CREATE || !CONFIG.PLAN[dowIdx(today)]) return { ok: true, status: 'no_event', date: today };
    createDayEvent_(cal, today);
    created = true;
  }

  var hm = Utilities.formatDate(date, CONFIG.TZ, 'HH:mm').split(':');
  var raw = parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
  var startMin = roundDownGrid(raw);
  var monday = mondayOf(today);

  var prev = null;
  // erster Arbeitstag der Woche → Vorwoche abschließen
  var earlier = loadWeek_(cal, monday).filter(function (d) { return d.date < today; });
  if (!earlier.length) prev = processWeek_(cal, addDays(monday, -7), today, 'recalc', null);

  var week = processWeek_(cal, monday, today, 'start', startMin);
  props.setProperty('lastStartDate', today);
  // tatsächlich gesetzter Start (mit "*" fixiert oder durch ">"/"<" begrenzt)
  week.forEach(function (d) { var t = d.date === today ? parseTitle(d.title) : null; if (t) startMin = t.start; });
  return { ok: true, status: 'started', created: created, date: today, trigger: trigger,
           raw: fmtClock(raw), start: fmtClock(startMin), week: week, previousWeek: prev };
}

/** Titel eines neuen Tagestermins; mit startMin (Serie) "Name 08:00 - auto", das Ende rechnet processWeek_. */
function newDayTitle_(startMin) {
  return CONFIG.TITLE_PREFIX + (startMin === undefined || startMin === null ? ' 00:00 - 00:00' : ' ' + fmtClock(startMin) + ' - auto');
}
function newDayDesc_() {
  return renderDescription({ pause: null, netto: null, woche: null, rest: null, soll: defaultWeekSoll(),
                             abzug: 0, zusatz: 0, notes: '' });
}

/** Leeren Tagestermin anlegen; Titel und Formular füllt danach processWeek_. */
function createDayEvent_(cal, dateStr) {
  var day = Utilities.parseDate(dateStr + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  return cal.createAllDayEvent(newDayTitle_(), day, { description: newDayDesc_() });
}

/**
 * Vorhandene Tagestermine ab "from" bis vor "to": {dates: {datum: true}, series: true, wenn einer davon zu einer Serie gehört}.
 * Als Tagestermin zählt ein ganztägiger Termin mit Name und Uhrzeiten im Titel (oder frisch angelegt "Name 00:00 - 00:00").
 */
function scanDayEvents_(cal, from, to) {
  var start = Utilities.parseDate(from + ' 00:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var end = Utilities.parseDate(to + ' 00:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var res = { dates: {}, series: false };
  cal.getEvents(start, end).forEach(function (ev) {
    if (!ev.isAllDayEvent()) return;
    var t = ev.getTitle();
    if (!isDayTitle_(t) || !(parseTitle(t) || t === newDayTitle_() || t === freeTitle_() || VAC_PREFIX_RE_.test(t))) return;
    res.dates[Utilities.formatDate(ev.getAllDayStartDate(), CONFIG.TZ, 'yyyy-MM-dd')] = true;
    if (ev.isRecurringEvent()) res.series = true;
  });
  return res;
}

/** Ganztägige Serie "Name 08:00 - auto" an allen Wochentagen mit Tagessoll, ohne die Tage in "exclude". */
function createDaySeries_(cal, startDate, exclude, startMin) {
  var all = [CalendarApp.Weekday.MONDAY, CalendarApp.Weekday.TUESDAY, CalendarApp.Weekday.WEDNESDAY,
             CalendarApp.Weekday.THURSDAY, CalendarApp.Weekday.FRIDAY, CalendarApp.Weekday.SATURDAY, CalendarApp.Weekday.SUNDAY];
  var rec = CalendarApp.newRecurrence().addWeeklyRule()
    .onlyOnWeekdays(all.filter(function (w, i) { return CONFIG.PLAN[i] > 0; }));
  exclude.forEach(function (ds) { rec.addDateExclusion(Utilities.parseDate(ds + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm')); });
  var day = Utilities.parseDate(startDate + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  return cal.createAllDayEventSeries(newDayTitle_(startMin), day, rec, { description: newDayDesc_() });
}

/**
 * Künftige Tagestermine einrichten (Setup bzw. Termine-Planen.ps1):
 * - series: Gibt es noch keine Serie, wird ab morgen eine ganztägige Serie für alle künftigen Arbeitstage angelegt
 *   (wie ein von Hand angelegter Serientermin Mo–Fr), Titel "Name <planStart> - auto". Der PC-Start ersetzt den
 *   geplanten Start durch den echten. Tage, die schon einen Tagestermin haben, bleiben ausgenommen.
 * - Danach werden die nächsten "weeks" Wochen durchgerechnet (Ende, Netto, Woche, Rest, Pause).
 * dryRun: nichts schreiben; neue Tage werden als frisch angelegte Termine simuliert.
 */
function plan_(weeks, series, dryRun, planStart) {
  weeks = Math.max(1, Math.min(26, parseInt(weeks, 10) || 8));
  var ps = String(planStart || '08:00').match(/^(\d{1,2}):(\d{2})$/);
  var startMin = ps ? parseInt(ps[1], 10) * 60 + parseInt(ps[2], 10) : 480;
  if (startMin >= 24 * 60) return { ok: false, error: 'planStart muss eine Uhrzeit hh:mm sein' };
  var cal = CalendarApp.getDefaultCalendar(), today = today_(), monday = mondayOf(today);
  var rangeEnd = addDays(monday, 7 * weeks), scanEnd = addDays(monday, 7 * 26);
  var scan = scanDayEvents_(cal, today, scanEnd);
  var plan = null, created = {};
  if (series && !scan.series) {
    var first = null, exclude = [];
    for (var d = addDays(today, 1); d < scanEnd; d = addDays(d, 1)) {
      if (!CONFIG.PLAN[dowIdx(d)]) continue;
      if (scan.dates[d]) { if (first) exclude.push(d); } else if (!first) first = d;
    }
    if (first) {
      plan = { start: first, title: newDayTitle_(startMin), weekdays: WEEKDAYS.filter(function (w, i) { return CONFIG.PLAN[i] > 0; }).join(', '),
               excluded: exclude.length };
      for (var e = first; e < rangeEnd; e = addDays(e, 1)) if (CONFIG.PLAN[dowIdx(e)] && !scan.dates[e]) created[e] = startMin;
      if (!dryRun) { createDaySeries_(cal, first, exclude, startMin); Utilities.sleep(2000); }
    }
  }
  var days = [];
  for (var w = 0; w < weeks; w++) {
    processWeek_(cal, addDays(monday, 7 * w), today, 'recalc', null, { dryRun: !!dryRun, virtual: dryRun ? created : null })
      .forEach(function (x) { if (x.date >= today) { x.created = created[x.date] !== undefined; days.push(x); } });
  }
  return { ok: true, status: dryRun ? 'preview' : 'applied', weeks: weeks, existingSeries: scan.series,
           series: plan, days: days };
}

function recalc_(weekDate) {
  var cal = CalendarApp.getDefaultCalendar();
  var today = today_();
  var monday = mondayOf(weekDate || today);
  return { ok: true, status: 'recalculated', monday: monday, week: processWeek_(cal, monday, today, 'recalc', null) };
}

/* ---------- Manuell im Editor ausführbar ---------- */

/** Aktuelle Woche neu berechnen (ohne Startzeit zu ändern). */
function manualRecalc() { loadSettings_(null); Logger.log(JSON.stringify(recalc_(null), null, 2)); }

/** Vorwoche neu berechnen. */
function manualRecalcLastWeek() { loadSettings_(null); Logger.log(JSON.stringify(recalc_(addDays(today_(), -7)), null, 2)); }

/** Neuen Token erzeugen (z. B. wenn er weitergegeben wurde). Danach Install-AutoTiming.ps1 erneut ausführen. */
function setupToken() {
  var t = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', t);
  Logger.log('TOKEN: ' + t);
}

/** Trockenlauf ohne Kalenderänderung. */
function testRun() {
  var errors = loadSettings_(null);
  if (errors.length) { Logger.log(errors.join('\n')); return; }
  Logger.log(JSON.stringify(describeConfig(), null, 2));
  var cal = CalendarApp.getDefaultCalendar(), today = today_(), monday = mondayOf(today);
  var res = computeWeek(loadWeek_(cal, monday), { today: today, mode: 'recalc', state: loadState_(monday), vacation: loadVacation_(monday) });
  res.days.forEach(function (d) { Logger.log(d.date + ' | ' + d.title + ' | ' + d.info + (d.changed || d.lunchTarget !== null ? ' | würde geändert' : '')); });
}

if (typeof module !== 'undefined') {
  module.exports = { CONFIG: CONFIG, applySettings: applySettings, normalizeSettings: normalizeSettings,
    describeConfig: describeConfig, describeLunchAt: describeLunchAt_, defaultWeekSoll: defaultWeekSoll, fmtHM: fmtHM, fmtClock: fmtClock, parseDur: parseDur, roundDownGrid: roundDownGrid,
    parseTitle: parseTitle, parseDescription: parseDescription, renderDescription: renderDescription,
    resolveSoll: resolveSoll, classifyVacation: classifyVacation, titleHasName: titleHasName_, vacNames: vacNames_, countsAsLastEvent: countsAsLastEvent, pickPause: pickPause, forcePause: forcePause_, computeWeek: computeWeek, mondayOf: mondayOf, addDays: addDays };
}
