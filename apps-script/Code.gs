/**
 * AutoTiming – automatische Arbeitszeiterfassung im Google Kalender.
 *
 * Web-App-Endpunkte (POST, JSON-Body):
 *   {token, action:"start",  ts:"2026-11-26T07:23:10+01:00", trigger:"Anmeldung"}
 *   {token, action:"recalc", week:"2026-11-23"}   // week optional, Standard: aktuelle Woche
 *
 * Formular je Tagestermin (ganztägig, Titel "Florian HH:MM-HH:MM"):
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
 * Mittagspause: Ein Termin mit Uhrzeit, dessen Titel mit "Mittagspause" beginnt, gibt die
 * Standardpause des Tages vor (seine Dauer). Wird "Pause:" im Tagestermin geändert, wird
 * die Dauer des Mittagspausentermins angepasst (Beginn bleibt, Ende verschiebt sich).
 */

var CONFIG = {
  TITLE_PREFIX: 'Florian',
  TZ: 'Europe/Berlin',
  DEFAULT_SOLL: 40 * 60,      // Wochensoll in Minuten
  DAY_MAX: 8 * 60,            // max. Tagessoll
  LUNCH: 60,                  // Pausenvorgabe ohne Mittagspausentermin
  LUNCH_TITLE: /^\s*Mittagspause/i,
  LUNCH_MIN_TAGSOLL: 4 * 60,  // ab diesem Tagessoll gibt es Pause
  GRID: [0, 10, 15, 20, 30, 40, 45, 50]
};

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

/** "Florian 6:30- 17:00" → {start:390, end:1020} oder null. */
function parseTitle(title) {
  var m = String(title || '').match(/(\d{1,2})[:.](\d{2})\s*-\s*(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  return {
    start: parseInt(m[1], 10) * 60 + parseInt(m[2], 10),
    end: parseInt(m[3], 10) * 60 + parseInt(m[4], 10)
  };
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
    var ref = written.hasOwnProperty(d.date) ? written[d.date] : CONFIG.DEFAULT_SOLL;
    if (d.soll !== ref || d.backfill) {
      changed.push(d.date);
      if (d.backfill) {
        for (var j = 0; j <= i; j++) anchors[days[j].date] = d.soll;
      } else {
        anchors[d.date] = d.soll;
      }
    }
  }
  var soll = [], cur = CONFIG.DEFAULT_SOLL;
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
 * → {v: Pause|null (null = Vorgabe verwenden), explicit, noSync}
 *   explicit – Pause wurde vom Nutzer gesetzt (Formular oder Termin), nicht nur Vorgabe
 *   noSync   – vergangener Tag ohne Abgleichstand: Formular gilt, Termin bleibt unangetastet
 *   fromDesc – Pause wurde im Formular geändert → Mittagspausentermin nachziehen
 */
function pickPause(descPause, lunch, st, isPast) {
  if (st) {
    if (descPause !== null && descPause !== st.p) return { v: descPause, explicit: true, fromDesc: true };
    if (lunch !== null && lunch !== st.l) return { v: lunch, explicit: true };
    return { v: descPause, explicit: !!st.x };
  }
  if (isPast) return { v: descPause, explicit: descPause !== null, noSync: true };
  if (descPause === null || descPause === CONFIG.LUNCH) return { v: null, explicit: false };
  return { v: descPause, explicit: true, fromDesc: true };
}

/**
 * Woche berechnen.
 * days:  [{date, title, desc, lunch}] Mo–Fr (nur vorhandene Termine), aufsteigend
 *        lunch = Dauer des Mittagspausentermins in Minuten oder null
 * opts:  {today:'YYYY-MM-DD', mode:'start'|'recalc', startMin:Minuten (bei start), state}
 * → {days:[{date, title, desc, changed, info}], state}
 */
function computeWeek(days, opts) {
  var parsed = days.map(function (d) {
    var p = parseDescription(d.desc);
    return { date: d.date, title: d.title, desc: d.desc, p: p, t: parseTitle(d.title) };
  });
  var res = resolveSoll(parsed.map(function (x) {
    return { date: x.date, soll: x.p.soll, backfill: x.p.backfill };
  }), opts.state);

  var pauseState = (opts.state && opts.state.pauses) || {};
  var cum = 0, out = [], written = {}, pauses = {};
  for (var i = 0; i < parsed.length; i++) {
    var x = parsed[i], p = x.p, soll = res.soll[i];
    var lunch = (days[i].lunch === undefined || days[i].lunch === null) ? null : days[i].lunch;
    var base = lunch !== null ? lunch : CONFIG.LUNCH;
    var abzug = p.abzug || 0, zusatz = p.zusatz || 0;
    var f = { pause: p.pause, netto: null, woche: null, rest: null, soll: soll,
              abzug: abzug, zusatz: zusatz, notes: p.notes };
    var title = x.title, info = '';

    var isPast = x.date < opts.today;
    var isToday = x.date === opts.today;
    var pk = pickPause(p.pause, lunch, pauseState[x.date], isPast);

    if (isToday && opts.mode === 'start') {
      var start = opts.startMin;
      var tagSoll = Math.max(0, Math.min(CONFIG.DAY_MAX, soll - cum));
      var defPause = tagSoll >= CONFIG.LUNCH_MIN_TAGSOLL ? base : 0;
      var pause = (pk.explicit && pk.v !== null) ? pk.v : defPause;
      var end = start + tagSoll + pause - zusatz + abzug;
      f.pause = pause;
      f.netto = end - start - pause - abzug + zusatz;
      cum += f.netto;
      f.woche = cum; f.rest = soll - cum;
      title = renderTitle(start, end);
      info = 'Start ' + fmtClock(start) + ', Tagessoll ' + fmtHM(tagSoll) + ', Pause ' + pause + ' min, Ende ' + fmtClock(end);
    } else if (isPast || (isToday && opts.mode === 'recalc')) {
      if (!x.t) {
        info = 'Titel ohne Uhrzeiten, übersprungen';
        out.push({ date: x.date, title: x.title, desc: x.desc, changed: false, info: info });
        continue;
      }
      var gross = x.t.end - x.t.start;
      f.pause = pk.v;
      if (f.pause === null) {
        if (p.legacyNetto !== null) f.pause = Math.max(0, gross - abzug + zusatz - p.legacyNetto);
        else f.pause = (gross - base >= CONFIG.LUNCH_MIN_TAGSOLL) ? base : 0;
      }
      f.netto = gross - f.pause - abzug + zusatz;
      cum += f.netto;
      f.woche = cum; f.rest = soll - cum;
      title = renderTitle(x.t.start, x.t.end);
      info = 'Netto ' + fmtHM(f.netto) + ', Woche ' + fmtHM(cum) + ' / ' + fmtHM(soll);
    } else {
      // Zukunft: nur Soll nachführen, Ist-Felder leer lassen
      f.pause = pk.v !== null ? pk.v : base;
      info = 'Soll ' + fmtHM(soll);
    }

    // Mittagspausentermin nur nachziehen, wenn die Pause im Formular geändert wurde (nicht bei Pause 0)
    var lunchTarget = (pk.fromDesc && lunch !== null && f.pause > 0 && f.pause !== lunch) ? f.pause : null;
    if (lunchTarget !== null) info += ', Mittagspause ' + lunch + ' → ' + lunchTarget + ' min';
    pauses[x.date] = { p: f.pause, l: lunchTarget !== null ? lunchTarget : lunch, x: pk.explicit };

    var desc = renderDescription(f);
    written[x.date] = soll;
    out.push({ date: x.date, title: title, desc: desc,
               changed: title !== x.title || desc !== normalizeDesc(x.desc),
               lunchTarget: lunchTarget,
               info: info, netto: f.netto, woche: f.woche, rest: f.rest, soll: soll });
  }
  return { days: out, state: { written: written, anchors: res.anchors, pauses: pauses }, sollChanged: res.changed };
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
    if (req.action === 'start') return json_(startDay_(req.ts ? new Date(req.ts) : new Date(), req.trigger || ''));
    if (req.action === 'recalc') return json_(recalc_(req.week || null));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.stack || err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function today_(date) { return Utilities.formatDate(date || new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }

/** Tagestermin (ganztägig "Florian …") und Mittagspausentermin (mit Uhrzeit) eines Tages. */
function dayEvents_(cal, dateStr) {
  var day = Utilities.parseDate(dateStr + ' 12:00', CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var main = null, lunch = null;
  cal.getEventsForDay(day).forEach(function (ev) {
    var t = ev.getTitle();
    if (ev.isAllDayEvent()) {
      if (!main && t.indexOf(CONFIG.TITLE_PREFIX) === 0) main = ev;
    } else if (CONFIG.LUNCH_TITLE.test(t)) {
      // eigener Termin bevorzugt
      if (!lunch || (!lunch.isOwnedByMe() && ev.isOwnedByMe())) lunch = ev;
    }
  });
  return { main: main, lunch: lunch };
}

function eventForDate_(cal, dateStr) { return dayEvents_(cal, dateStr).main; }

function durMin_(ev) { return Math.round((ev.getEndTime().getTime() - ev.getStartTime().getTime()) / 60000); }

function loadWeek_(cal, monday) {
  var list = [];
  for (var i = 0; i < 5; i++) {
    var ds = addDays(monday, i), d = dayEvents_(cal, ds), ev = d.main;
    if (ev) list.push({ date: ds, title: ev.getTitle(), desc: ev.getDescription(), ev: ev,
                        lunchEv: d.lunch, lunch: d.lunch ? durMin_(d.lunch) : null });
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
function processWeek_(cal, monday, today, mode, startMin) {
  var week = loadWeek_(cal, monday);
  var result = computeWeek(week, { today: today, mode: mode, startMin: startMin, state: loadState_(monday) });
  var summary = [];
  for (var i = 0; i < result.days.length; i++) {
    var r = result.days[i], ev = week[i].ev;
    if (r.changed) {
      if (r.title !== week[i].title) ev.setTitle(r.title);
      ev.setDescription(r.desc);
    }
    if (r.lunchTarget !== null && week[i].lunchEv) {
      var ls = week[i].lunchEv.getStartTime();
      week[i].lunchEv.setTime(ls, new Date(ls.getTime() + r.lunchTarget * 60000));
    }
    summary.push({ date: r.date, title: r.title, netto: fmtHM(r.netto), woche: fmtHM(r.woche),
                   soll: fmtHM(r.soll), rest: fmtHM(r.rest), changed: r.changed, lunch: r.lunchTarget, info: r.info });
  }
  saveState_(monday, result.state);
  return summary;
}

function startDay_(date, trigger) {
  var props = PropertiesService.getScriptProperties();
  var today = today_(date);
  if (props.getProperty('lastStartDate') === today) return { ok: true, status: 'already_set', date: today };

  var cal = CalendarApp.getDefaultCalendar();
  if (!eventForDate_(cal, today)) return { ok: true, status: 'no_event', date: today };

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
  return { ok: true, status: 'started', date: today, trigger: trigger,
           raw: fmtClock(raw), start: fmtClock(startMin), week: week, previousWeek: prev };
}

function recalc_(weekDate) {
  var cal = CalendarApp.getDefaultCalendar();
  var today = today_();
  var monday = mondayOf(weekDate || today);
  return { ok: true, status: 'recalculated', monday: monday, week: processWeek_(cal, monday, today, 'recalc', null) };
}

/* ---------- Manuell im Editor ausführbar ---------- */

/** Aktuelle Woche neu berechnen (ohne Startzeit zu ändern). */
function manualRecalc() { Logger.log(JSON.stringify(recalc_(null), null, 2)); }

/** Vorwoche neu berechnen. */
function manualRecalcLastWeek() { Logger.log(JSON.stringify(recalc_(addDays(today_(), -7)), null, 2)); }

/** Einmalig ausführen: zufälligen Token erzeugen und im Log anzeigen. */
function setupToken() {
  var t = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', t);
  Logger.log('TOKEN: ' + t);
}

/** Trockenlauf ohne Kalenderänderung. */
function testRun() {
  [428, 447, 472].forEach(function (m) { Logger.log(fmtClock(m) + ' → ' + fmtClock(roundDownGrid(m))); });
  var cal = CalendarApp.getDefaultCalendar(), today = today_(), monday = mondayOf(today);
  var res = computeWeek(loadWeek_(cal, monday), { today: today, mode: 'recalc', state: loadState_(monday) });
  res.days.forEach(function (d) { Logger.log(d.date + ' | ' + d.title + ' | ' + d.info + (d.changed || d.lunchTarget !== null ? ' | würde geändert' : '')); });
}

if (typeof module !== 'undefined') {
  module.exports = { CONFIG: CONFIG, fmtHM: fmtHM, fmtClock: fmtClock, parseDur: parseDur, roundDownGrid: roundDownGrid,
    parseTitle: parseTitle, parseDescription: parseDescription, renderDescription: renderDescription,
    resolveSoll: resolveSoll, pickPause: pickPause, computeWeek: computeWeek, mondayOf: mondayOf, addDays: addDays };
}
