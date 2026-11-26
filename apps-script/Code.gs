/**
 * AutoTiming – automatische Arbeitszeiterfassung im Google Kalender.
 *
 * Web-App-Endpunkte (POST, JSON-Body, jeweils optional mit settings:{…} aus der config.json):
 *   {token, action:"start",    ts:"2026-11-26T07:23:10+01:00", trigger:"Anmeldung"}
 *   {token, action:"recalc",   week:"2026-11-23"}   // week optional, Standard: aktuelle Woche
 *   {token, action:"settings"}                     // Einstellungen prüfen und speichern, Konto melden
 *   {token, action:"future", source:"lunch"|"day"|"newest", weeks:4, dryRun:true}
 *                                                  // Pause künftiger Tage abgleichen (Vorschau mit dryRun)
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
 *
 * Wochenplan: Künftige Arbeitstage bekommen Ende und Netto mit ihrem Tagessoll, der letzte Arbeitstag
 * den Rest bis zum Wochensoll (bei 0 wird der Tag davor gekürzt). Manuell geänderte Enden bleiben,
 * berechnete Enden liegen nie vor dem letzten Termin des Tages (EndeNachTerminen).
 */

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
  GRID: [0, 10, 15, 20, 30, 40, 45, 50],   // erlaubte Minuten beim Abrunden der Startzeit
  AUTO_CREATE: true,                       // fehlenden Tagestermin an Arbeitstagen anlegen
  END_AFTER_EVENTS: true,                  // berechnetes Ende nie vor dem Ende des letzten Termins des Tages
  EVENTS_UNTIL: 18 * 60                    // Termine, die später enden, zählen dabei nicht (null = alle)
};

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
 *   {Name, Arbeitstage:{Mo:"8:00",…,So:0}, Wochensoll, Pause, PauseAbTagessoll,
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
    pause: CONFIG.LUNCH + ' min ab ' + fmtHM(CONFIG.LUNCH_MIN_TAGSOLL) + ' h Tagessoll',
    mittagspausentermin: CONFIG.LUNCH_TITLE ? CONFIG.LUNCH_NAME + (CONFIG.LUNCH_ANYWHERE ? ' (irgendwo im Titel)' : ' (am Titelanfang)') : 'aus',
    rundung: CONFIG.GRID.join(','),
    termineAnlegen: CONFIG.AUTO_CREATE,
    endeNachTerminen: CONFIG.END_AFTER_EVENTS ? 'ja, Termine mit Ende bis ' + (CONFIG.EVENTS_UNTIL === null ? '24:00' : fmtClock(CONFIG.EVENTS_UNTIL)) : 'nein',
    zeitzone: CONFIG.TZ
  };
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
 * "Florian 6:30- 17:00" → {start:390, end:1020} oder null.
 * "Florian 07:00-" bzw. "Florian 07:00-auto" → {start:420, end:null} (Ende berechnet wieder das Skript).
 */
function parseTitle(title) {
  var t = String(title || ''), m = t.match(/(\d{1,2})[:.](\d{2})\s*-\s*(\d{1,2})[:.](\d{2})/);
  if (m) return {
    start: parseInt(m[1], 10) * 60 + parseInt(m[2], 10),
    end: parseInt(m[3], 10) * 60 + parseInt(m[4], 10)
  };
  m = t.match(/(\d{1,2})[:.](\d{2})\s*-\s*(auto)?\s*$/i);
  if (m) return { start: parseInt(m[1], 10) * 60 + parseInt(m[2], 10), end: null };
  return null;
}

function renderTitle(start, end) {
  return CONFIG.TITLE_PREFIX + ' ' + fmtClock(start) + '-' + fmtClock(end);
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
  var r = { structured: false, pause: null, abzug: null, zusatz: null,
            soll: null, backfill: false, notes: '', legacyNetto: null };
  var lines = text.split('\n');

  var pauseIdx = -1, zusatzIdx = -1, abzugIdx = -1;
  for (var i = 0; i < lines.length; i++) {
    var L = lines[i], m;
    if ((m = L.match(/^\s*Pause:\s*(.*)$/i))) { r.structured = true; pauseIdx = i; r.pause = parseDur(m[1].replace(/\s*min\s*$/i, ''), 'min'); }
    else if ((m = L.match(/^\s*Abzug:\s*(.*)$/i))) { abzugIdx = i; r.abzug = parseDur(m[1].replace(/\s*min\s*$/i, ''), 'min'); }
    else if ((m = L.match(/^\s*Zusatz:\s*(.*)$/i))) { zusatzIdx = i; r.zusatz = parseDur(m[1].replace(/\s*min\s*$/i, ''), 'min'); }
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

function renderDescription(f) {
  var woche = (f.woche === null || f.woche === undefined ? '' : fmtHM(f.woche)) + ' / ' + fmtHM(f.soll) + ' h';
  var out = [
    'Pause: ' + (f.pause === null ? '' : f.pause) + ' min',
    'Netto: ' + (f.netto === null ? '' : fmtHM(f.netto)) + ' h',
    'Woche: ' + woche,
    'Rest: ' + (f.rest === null ? '' : fmtHM(f.rest)) + ' h',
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
 * Wochensoll je Tag auflösen.
 * days:  [{date, soll (aus Termin, Minuten|null), backfill}]
 * state: {written:{date:min}, anchors:{date:min}} (letzter Stand des Skripts)
 * → {soll:[min...], anchors:{...}, changed:[date...]}
 */
function resolveSoll(days, state) {
  var written = (state && state.written) || {};
  var anchors = {};
  var k;
  for (k in ((state && state.anchors) || {})) anchors[k] = state.anchors[k];
  var changed = [];

  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    if (d.soll === null || d.soll === undefined) continue;
    var ref = written.hasOwnProperty(d.date) ? written[d.date] : defaultWeekSoll();
    if (d.soll !== ref || d.backfill) {
      changed.push(d.date);
      if (d.backfill) {
        for (var j = 0; j <= i; j++) anchors[days[j].date] = d.soll;
      } else {
        anchors[d.date] = d.soll;
      }
    }
  }
  var soll = [], cur = defaultWeekSoll();
  for (var n = 0; n < days.length; n++) {
    if (anchors.hasOwnProperty(days[n].date)) cur = anchors[days[n].date];
    soll.push(cur);
  }
  return { soll: soll, anchors: anchors, changed: changed };
}

/**
 * Pause eines Tages zwischen Formular und Mittagspausentermin abgleichen.
 * descPause: Wert aus "Pause:" (Minuten|null), lunch: Dauer des Mittagspausentermins (Minuten|null)
 * st: letzter Abgleich {p: geschriebene Pause, l: Termindauer, x: explizit} oder undefined
 * lunchNewer: true, wenn der Mittagspausentermin nach dem Tagestermin geändert wurde
 *   (entscheidet, falls seit dem letzten Lauf beide geändert wurden: die neuere Änderung gilt)
 * → {v: Pause|null (null = Vorgabe verwenden), explicit, noSync}
 *   explicit – Pause wurde vom Nutzer gesetzt (Formular oder Termin), nicht nur Vorgabe
 *   noSync   – vergangener Tag ohne Abgleichstand: Formular gilt, Termin bleibt unangetastet
 *   fromDesc – Pause wurde im Formular geändert → Mittagspausentermin nachziehen
 */
function pickPause(descPause, lunch, st, isPast, lunchNewer) {
  if (st) {
    var descChanged = descPause !== null && descPause !== st.p;
    var lunchChanged = lunch !== null && lunch !== st.l;
    if (lunchChanged && (!descChanged || lunchNewer)) return { v: lunch, explicit: true };
    if (descChanged) return { v: descPause, explicit: true, fromDesc: true };
    return { v: descPause, explicit: !!st.x };
  }
  if (isPast) return { v: descPause, explicit: descPause !== null, noSync: true };
  if (descPause === null || descPause === CONFIG.LUNCH) return { v: null, explicit: false };
  return { v: descPause, explicit: true, fromDesc: true };
}

/**
 * Quelle der Wahrheit für künftige Tage erzwingen (Abgleich-Mittagspause.bat).
 * source: 'lunch' = Mittagspausentermin überschreibt "Pause:", 'day' = "Pause:" passt den
 * Mittagspausentermin an, 'newest' = die zuletzt geänderte Seite gilt. null = kein Eingriff.
 */
function forcePause_(source, descPause, lunch, lunchNewer) {
  if (!source || lunch === null) return null;
  if (source === 'newest') source = (descPause === null || lunchNewer) ? 'lunch' : 'day';
  if (source === 'lunch') return { v: lunch, explicit: true };
  if (source === 'day' && descPause !== null) return { v: descPause, explicit: true, fromDesc: true };
  return null;
}

/**
 * Woche berechnen.
 * days:  [{date, title, desc, lunch, updated, lunchUpdated, lastEnd, seriesTitle}] Mo–So (nur vorhandene Termine), aufsteigend
 *        lunch = Dauer des Mittagspausentermins in Minuten oder null
 *        updated/lunchUpdated = letzte Änderung von Tages- bzw. Mittagspausentermin (ms, optional)
 *        lastEnd = Ende des letzten Kalendertermins des Tages (Minuten des Tages, optional)
 *        seriesTitle = Titel der Serie, falls der Tagestermin zu einer Serie gehört (optional)
 * opts:  {today:'YYYY-MM-DD', mode:'start'|'recalc', startMin:Minuten (bei start), state,
 *         lunchSource: 'lunch'|'day'|'newest' (optional, nur für Tage nach today)}
 * → {days:[{date, title, desc, changed, info}], state}
 *
 * Geplante Tage (heute beim Start und alle künftigen Arbeitstage) bekommen Ende und Netto so,
 * als würde an jedem Tag das Tagessoll gearbeitet. Der letzte geplante Tag gleicht die Differenz
 * zum Wochensoll aus; reicht er nicht (0 h), wird der Tag davor gekürzt usw.
 * Manuell eingetragene Enden bleiben stehen und zählen fest. Ein berechnetes Ende liegt nie vor dem
 * Ende des letzten Termins des Tages (END_AFTER_EVENTS); der Mehraufwand wird ebenfalls ausgeglichen.
 */
function computeWeek(days, opts) {
  var st = opts.state || {};
  var pauseState = st.pauses || {}, endState = st.ends || {}, manualState = st.manual || {};
  var parsed = days.map(function (d) {
    var p = parseDescription(d.desc);
    return { date: d.date, title: d.title, desc: d.desc, p: p, t: parseTitle(d.title) };
  });
  var res = resolveSoll(parsed.map(function (x) {
    return { date: x.date, soll: x.p.soll, backfill: x.p.backfill };
  }), opts.state);
  var maxPlan = Math.max.apply(null, CONFIG.PLAN);

  // 1) Tage einordnen: actual (Ist aus dem Titel), plan (Projektion), future (nur Soll/Pause)
  var items = parsed.map(function (x, i) {
    var lunch = (days[i].lunch === undefined || days[i].lunch === null) ? null : days[i].lunch;
    var lunchNewer = !!(days[i].lunchUpdated && days[i].updated && days[i].lunchUpdated > days[i].updated);
    var isPast = x.date < opts.today, isToday = x.date === opts.today;
    var pk = pickPause(x.p.pause, lunch, pauseState[x.date], isPast, lunchNewer);
    var forced = x.date > opts.today ? forcePause_(opts.lunchSource, x.p.pause, lunch, lunchNewer) : null;
    if (forced) pk = forced;
    var plan = CONFIG.PLAN[dowIdx(x.date)], kind, planMin = 0, start = null;
    if (isToday && opts.mode === 'start') { kind = 'plan'; planMin = plan > 0 ? plan : maxPlan; start = opts.startMin; }
    else if (isPast || isToday) kind = 'actual';
    else if (x.t && plan > 0) { kind = 'plan'; planMin = plan; start = x.t.start; }
    else kind = 'future';
    var le = days[i].lastEnd;
    var it = { x: x, i: i, kind: kind, planMin: planMin, start: start, lunch: lunch, pk: pk,
               base: lunch !== null ? lunch : CONFIG.LUNCH, soll: res.soll[i],
               abzug: x.p.abzug || 0, zusatz: x.p.zusatz || 0,
               lastEnd: (CONFIG.END_AFTER_EVENTS && le !== undefined && le !== null) ? le : null };
    if (kind === 'plan') it.manual = isManualEnd_(x, days[i].seriesTitle, endState, manualState);
    return it;
  });

  // 2) Projektion der geplanten Tage
  var planned = items.filter(function (it) { return it.kind === 'plan'; });
  var result = {};
  if (planned.length) {
    var cumBefore = 0;
    items.forEach(function (it) { if (it.kind === 'actual') cumBefore += actualNetto_(it).netto; });
    var avail = planned[planned.length - 1].soll - cumBefore;
    planned.forEach(function (it) {
      if (it.manual) { result[it.i] = manualNetto_(it); avail -= result[it.i].netto; }
    });
    var free = planned.filter(function (it) { return !it.manual; });
    for (var guard = 0; guard <= planned.length && free.length; guard++) {
      var alloc = allocate_(free.map(function (it) { return it.planMin; }), avail);
      var bumped = [];
      free.forEach(function (it, k) {
        var r = planDay_(it, alloc[k]);
        result[it.i] = r;
        if (r.bumped) bumped.push(it);
      });
      if (!bumped.length) break;
      // durch Termine verlängerte Tage festhalten, Rest neu verteilen
      bumped.forEach(function (it) { avail -= result[it.i].netto; });
      free = free.filter(function (it) { return bumped.indexOf(it) < 0; });
    }
  }

  // 3) Ausgabe
  var cum = 0, out = [], written = {}, pauses = {}, ends = {}, manual = {};
  for (var n = 0; n < items.length; n++) {
    var it = items[n], x = it.x, soll = it.soll;
    var f = { pause: x.p.pause, netto: null, woche: null, rest: null, soll: soll,
              abzug: it.abzug, zusatz: it.zusatz, notes: x.p.notes };
    var title = x.title, info = '';

    if (it.kind === 'plan') {
      var r = result[it.i];
      f.pause = r.pause; f.netto = r.netto;
      title = renderTitle(it.start, r.end);
      if (it.manual) manual[x.date] = true; else ends[x.date] = r.end;
      if (x.date === opts.today) { cum += f.netto; f.woche = cum; f.rest = soll - cum; }
      info = (x.date === opts.today ? 'Start ' + fmtClock(it.start) + ', ' : 'Plan ') + 'Netto ' + fmtHM(f.netto) +
             ', Pause ' + f.pause + ' min, Ende ' + fmtClock(r.end) +
             (it.manual ? ' (manuell)' : r.bumped ? ' (letzter Termin)' : '');
    } else if (it.kind === 'actual') {
      if (!x.t || x.t.end === null) {
        info = 'Titel ohne Uhrzeiten, übersprungen';
        out.push({ date: x.date, title: x.title, desc: x.desc, changed: false, info: info });
        continue;
      }
      var a = actualNetto_(it);
      f.pause = a.pause; f.netto = a.netto;
      cum += f.netto;
      f.woche = cum; f.rest = soll - cum;
      title = renderTitle(x.t.start, x.t.end);
      info = 'Netto ' + fmtHM(f.netto) + ', Woche ' + fmtHM(cum) + ' / ' + fmtHM(soll);
    } else {
      // Zukunft ohne Plan (freier Tag): nur Soll nachführen, Ist-Felder leer lassen
      f.pause = it.pk.v !== null ? it.pk.v : it.base;
      info = 'Soll ' + fmtHM(soll);
    }

    // Mittagspausentermin nur nachziehen, wenn die Pause im Formular geändert wurde (nicht bei Pause 0)
    var lunch = it.lunch;
    var lunchTarget = (it.pk.fromDesc && lunch !== null && f.pause > 0 && f.pause !== lunch) ? f.pause : null;
    if (lunchTarget !== null) info += ', Mittagspause ' + lunch + ' → ' + lunchTarget + ' min';
    pauses[x.date] = { p: f.pause, l: lunchTarget !== null ? lunchTarget : lunch, x: it.pk.explicit };

    var desc = renderDescription(f);
    written[x.date] = soll;
    out.push({ date: x.date, title: title, desc: desc,
               changed: title !== x.title || desc !== normalizeDesc(x.desc),
               lunchTarget: lunchTarget, pause: f.pause, lunch: lunch,
               info: info, netto: f.netto, woche: f.woche, rest: f.rest, soll: soll });
  }
  return { days: out, state: { written: written, anchors: res.anchors, pauses: pauses, ends: ends, manual: manual },
           sollChanged: res.changed };
}

/**
 * Ende manuell eingetragen? Vergleich mit dem zuletzt vom Skript geschriebenen Ende, sonst mit der Serie.
 * Einmal manuell bleibt manuell, bis das Ende im Titel entfernt wird ("Name 07:00-" oder "Name 07:00-auto").
 */
function isManualEnd_(x, seriesTitle, endState, manualState) {
  if (!x.t || x.t.end === null) return false;
  if (manualState[x.date]) return true;
  if (endState.hasOwnProperty(x.date)) return x.t.end !== endState[x.date];
  if (seriesTitle) { var s = parseTitle(seriesTitle); return !!s && s.end !== null && s.end !== x.t.end; }
  return !(x.t.start === 0 && x.t.end === 0); // Einzeltermin: nur der leere Platzhalter gilt als nicht manuell
}

/**
 * Stunden auf Tage verteilen: jeder Tag sein Tagessoll, der letzte bekommt den Rest.
 * Wird der Rest negativ, steht der letzte Tag auf 0 und die Tage davor werden rückwärts gekürzt.
 */
function allocate_(plans, avail) {
  var alloc = plans.slice(), last = alloc.length - 1, others = 0;
  for (var i = 0; i < last; i++) others += alloc[i];
  alloc[last] = avail - others;
  if (alloc[last] < 0) {
    var d = -alloc[last];
    alloc[last] = 0;
    for (var j = last - 1; j >= 0 && d > 0; j--) { var take = Math.min(d, alloc[j]); alloc[j] -= take; d -= take; }
  }
  return alloc;
}

/** Geplanten Tag aus dem Tagessoll rechnen; Ende mindestens bis zum letzten Termin. */
function planDay_(it, tagSoll) {
  var fixedPause = it.pk.explicit && it.pk.v !== null;
  var pause = fixedPause ? it.pk.v : (tagSoll >= CONFIG.LUNCH_MIN_TAGSOLL ? it.base : 0);
  var end = it.start + tagSoll + pause - it.zusatz + it.abzug, bumped = false;
  if (it.lastEnd !== null && end < it.lastEnd) {
    end = it.lastEnd; bumped = true;
    if (!fixedPause) pause = (end - it.start - it.abzug + it.zusatz - it.base >= CONFIG.LUNCH_MIN_TAGSOLL) ? it.base : 0;
  }
  return { end: end, pause: pause, netto: end - it.start - pause - it.abzug + it.zusatz, bumped: bumped };
}

/** Geplanter Tag mit manuellem Ende: Netto aus Start und eingetragenem Ende. */
function manualNetto_(it) {
  var gross = it.x.t.end - it.start;
  var pause = (it.pk.explicit && it.pk.v !== null) ? it.pk.v : ((gross - it.base >= CONFIG.LUNCH_MIN_TAGSOLL) ? it.base : 0);
  return { end: it.x.t.end, pause: pause, netto: gross - pause - it.abzug + it.zusatz };
}

/** Vergangener Tag bzw. heute nach dem Start: Ist aus dem Titel. */
function actualNetto_(it) {
  var x = it.x;
  if (!x.t || x.t.end === null) return { pause: null, netto: 0 };
  var gross = x.t.end - x.t.start, pause = it.pk.v;
  if (pause === null) {
    if (x.p.legacyNetto !== null) pause = Math.max(0, gross - it.abzug + it.zusatz - x.p.legacyNetto);
    else pause = (gross - it.base >= CONFIG.LUNCH_MIN_TAGSOLL) ? it.base : 0;
  }
  return { pause: pause, netto: gross - pause - it.abzug + it.zusatz };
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
  if (!req.token || req.token !== props.getProperty('TOKEN')) return json_({ ok: false, error: 'unauthorized' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ ok: false, error: 'busy' });
  try {
    var settings = req.settings;
    if (typeof settings === 'string') { try { settings = JSON.parse(settings); } catch (e1) { settings = null; } }
    var errors = loadSettings_(settings || null);
    if (errors.length) return json_({ ok: false, error: 'settings', details: errors });
    if (req.action === 'settings') {
      return json_({ ok: true, status: 'settings_saved', account: CalendarApp.getDefaultCalendar().getId(),
                     calendar: CalendarApp.getDefaultCalendar().getName(), settings: describeConfig() });
    }
    if (req.action === 'start') return json_(startDay_(req.ts ? new Date(req.ts) : new Date(), req.trigger || ''));
    if (req.action === 'recalc') return json_(recalc_(req.week || null));
    if (req.action === 'future') return json_(future_(req.source, req.weeks, req.dryRun === true || req.dryRun === 'true'));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.stack || err) });
  } finally {
    lock.releaseLock();
  }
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
  var main = null, mainHasTime = false, lunch = null, lastEnd = null;
  cal.getEventsForDay(day).forEach(function (ev) {
    var t = ev.getTitle();
    if (ev.isAllDayEvent()) {
      // Termin mit Uhrzeiten im Titel bevorzugen (z. B. vor "Florian Geburtstag")
      if (t.indexOf(CONFIG.TITLE_PREFIX) === 0 && (!main || (!mainHasTime && parseTitle(t)))) {
        main = ev; mainHasTime = !!parseTitle(t);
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
      var hm = Utilities.formatDate(endEv, CONFIG.TZ, 'HH:mm').split(':');
      var em = parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
      if (countsAsLastEvent(type, declined, sameDay, em) && (lastEnd === null || em > lastEnd)) lastEnd = em;
    }
  });
  return { main: main, lunch: lunch, lastEnd: lastEnd };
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

/** Titel der Serie, zu der der Tagestermin gehört, sonst null. */
function seriesTitle_(ev) {
  try { return ev.isRecurringEvent() ? ev.getEventSeries().getTitle() : null; } catch (e) { return null; }
}

function eventForDate_(cal, dateStr) { return dayEvents_(cal, dateStr).main; }

function durMin_(ev) { return Math.round((ev.getEndTime().getTime() - ev.getStartTime().getTime()) / 60000); }

function loadWeek_(cal, monday) {
  var list = [];
  for (var i = 0; i < 7; i++) {
    var ds = addDays(monday, i), d = dayEvents_(cal, ds), ev = d.main;
    if (ev) list.push({ date: ds, title: ev.getTitle(), desc: ev.getDescription(), ev: ev,
                        updated: ev.getLastUpdated().getTime(),
                        lunchEv: d.lunch, lunch: d.lunch ? durMin_(d.lunch) : null,
                        lunchUpdated: d.lunch ? d.lunch.getLastUpdated().getTime() : null,
                        lastEnd: d.lastEnd, seriesTitle: seriesTitle_(ev) });
  }
  return list;
}

function loadState_(monday) {
  var raw = PropertiesService.getScriptProperties().getProperty('week_' + monday);
  return raw ? JSON.parse(raw) : { written: {}, anchors: {}, pauses: {} };
}

function saveState_(monday, state) {
  PropertiesService.getScriptProperties().setProperty('week_' + monday, JSON.stringify(state));
}

/** Woche berechnen und geänderte Termine schreiben. */
function processWeek_(cal, monday, today, mode, startMin, extra) {
  extra = extra || {};
  var week = loadWeek_(cal, monday);
  var result = computeWeek(week, { today: today, mode: mode, startMin: startMin, state: loadState_(monday),
                                   lunchSource: extra.lunchSource || null });
  var summary = [];
  for (var i = 0; i < result.days.length; i++) {
    var r = result.days[i], ev = week[i].ev;
    if (!extra.dryRun) {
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
  return { ok: true, status: 'started', created: created, date: today, trigger: trigger,
           raw: fmtClock(raw), start: fmtClock(startMin), week: week, previousWeek: prev };
}

/** Leeren Tagestermin anlegen; Titel und Formular füllt danach processWeek_. */
function createDayEvent_(cal, dateStr) {
  var day = Utilities.parseDate(dateStr + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var desc = renderDescription({ pause: null, netto: null, woche: null, rest: null, soll: defaultWeekSoll(),
                                 abzug: 0, zusatz: 0, notes: '' });
  return cal.createAllDayEvent(CONFIG.TITLE_PREFIX + ' 00:00-00:00', day, { description: desc });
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

/**
 * Einmalig nach dem Kopieren ausführen: Kalenderzugriff erlauben, Token erzeugen.
 * Ein vorhandener Token bleibt erhalten (sonst müssten alle PCs neu eingerichtet werden).
 */
function einrichten() {
  var props = PropertiesService.getScriptProperties();
  var t = props.getProperty('TOKEN');
  if (!t) { t = Utilities.getUuid().replace(/-/g, ''); props.setProperty('TOKEN', t); }
  Logger.log('Konto:    ' + CalendarApp.getDefaultCalendar().getId());
  Logger.log('Kalender: ' + CalendarApp.getDefaultCalendar().getName());
  Logger.log('TOKEN:    ' + t);
  Logger.log('Weiter: Bereitstellen → Neue Bereitstellung → Web-App, dann Install-AutoTiming.ps1 auf dem PC.');
}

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
  var res = computeWeek(loadWeek_(cal, monday), { today: today, mode: 'recalc', state: loadState_(monday) });
  res.days.forEach(function (d) { Logger.log(d.date + ' | ' + d.title + ' | ' + d.info + (d.changed || d.lunchTarget !== null ? ' | würde geändert' : '')); });
}

if (typeof module !== 'undefined') {
  module.exports = { CONFIG: CONFIG, applySettings: applySettings, normalizeSettings: normalizeSettings,
    describeConfig: describeConfig, defaultWeekSoll: defaultWeekSoll, fmtHM: fmtHM, fmtClock: fmtClock, parseDur: parseDur, roundDownGrid: roundDownGrid,
    parseTitle: parseTitle, parseDescription: parseDescription, renderDescription: renderDescription,
    resolveSoll: resolveSoll, countsAsLastEvent: countsAsLastEvent, pickPause: pickPause, forcePause: forcePause_, computeWeek: computeWeek, mondayOf: mondayOf, addDays: addDays };
}
