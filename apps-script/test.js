// Lokaler Test der Rechenlogik: node apps-script/test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');
const mod = { exports: {} };
vm.runInNewContext(src, { module: mod });
const A = mod.exports;

let fails = 0;
function eq(name, got, exp) {
  const ok = JSON.stringify(got) === JSON.stringify(exp);
  if (!ok) fails++;
  console.log((ok ? 'OK   ' : 'FAIL ') + name + (ok ? '' : `  got=${JSON.stringify(got)} exp=${JSON.stringify(exp)}`));
}
const T = (h, m) => h * 60 + m;
const PT = (title, keys) => { const r = A.parseTitle(title); return r && Object.fromEntries((keys || ['start', 'end', 'fixStart', 'fixEnd']).map(k => [k, r[k]])); };
const BK = ['start', 'end', 'minStart', 'maxStart', 'minEnd', 'maxEnd'];
// Serientermin 07:00 - 16:00 (wie im Kalender von Florian)
const SER = 'Florian 07:00 - 16:00';

// Profil wie bisher (Florian): Mo–Fr 8 h, Pause 60 ab 4 h Tagessoll
const FLORIAN = { Name: 'Florian', Arbeitstage: { Mo: '8:00', Di: '8:00', Mi: '8:00', Do: '8:00', Fr: '8:00' },
  Pause: 60, PauseAbTagessoll: '4:00', Mittagspausentermin: 'Mittagspause', Rundung: '0,10,15,20,30,40,45,50' };
eq('Einstellungen gültig', A.applySettings(FLORIAN), []);
eq('Wochensoll aus Tagen', A.fmtHM(A.defaultWeekSoll()), '40:00');
const TEMPLATE = 'Pause: 60 min\nNetto: 8:00 h\nWoche:  / 40:00 h\nRest:  h\n\n---\n\nAbzug: 0 min\nZusatz: 0 min';

// Rundung
eq('round 07:08', A.fmtClock(A.roundDownGrid(T(7, 8))), '07:00');
eq('round 07:19', A.fmtClock(A.roundDownGrid(T(7, 19))), '07:15');
eq('round 07:27', A.fmtClock(A.roundDownGrid(T(7, 27))), '07:20');
eq('round 07:52', A.fmtClock(A.roundDownGrid(T(7, 52))), '07:50');
eq('round 07:44', A.fmtClock(A.roundDownGrid(T(7, 44))), '07:40');

// Parser
eq('title legacy', PT('Florian 6:30- 17:00'), { start: 390, end: 1020, fixStart: false, fixEnd: false });
eq('title Stern', PT('Florian *07:00-* 15:30'), { start: 420, end: 930, fixStart: true, fixEnd: true });
eq('title Stern nur Ende', PT('Florian 07:00 - *15:30'), { start: 420, end: 930, fixStart: false, fixEnd: true });
eq('title spaces', PT('Florian 08:30 - 16:30'), { start: 510, end: 990, fixStart: false, fixEnd: false });
eq('title spätestens', PT('Florian 06:45 - <12:20', BK), { start: 405, end: 740, minStart: null, maxStart: null, minEnd: null, maxEnd: 740 });
eq('title frühestens', PT('Florian >07:00 - >15:00', BK), { start: 420, end: 900, minStart: 420, maxStart: null, minEnd: 900, maxEnd: null });
eq('title Grenze angehängt', PT('Florian 07:00 - 11:45<12:20', BK), { start: 420, end: 705, minStart: null, maxStart: null, minEnd: null, maxEnd: 740 });
eq('title beide Grenzen', PT('Florian 07:00 - 16:00 >15:00 <17:00', BK), { start: 420, end: 960, minStart: null, maxStart: null, minEnd: 900, maxEnd: 1020 });
eq('title Start mit Grenze, ohne Ende', PT('Florian 07:20>07:00-', BK), { start: 440, end: null, minStart: 420, maxStart: null, minEnd: null, maxEnd: null });
eq('dur 1:15 h', A.parseDur('1:15 h'), 75);
eq('dur 1,5h', A.parseDur('1,5h'), 90);
const p = A.parseDescription(TEMPLATE + '\nZahnarzt 10 Uhr');
eq('desc template', [p.structured, p.pause, p.soll, p.backfill, p.notes], [true, 60, 2400, false, 'Zahnarzt 10 Uhr']);
eq('desc backfill', A.parseDescription('Pause: 30 min\nWoche: 16:00 / 32:00 h /backfill').backfill, true);
eq('legacy netto 8h', A.parseDescription('8h\n\nkum: 10h').legacyNetto, 480);

// Woche: Mo/Di Alttext, Mi = heute Start 07:23
const week = [
  { date: '2026-11-23', title: 'Florian 08:30- 17:30', desc: '8h\n\nkum: 10h' },
  { date: '2026-11-24', title: 'Florian 08:00- 16:00', desc: '8h' },
  { date: '2026-11-25', title: 'Florian 07:00- 16:00', desc: TEMPLATE, seriesTitle: SER },
  { date: '2026-11-26', title: 'Florian 07:00- 16:00', desc: TEMPLATE, seriesTitle: SER },
  { date: '2026-11-27', title: 'Florian 07:00- 16:00', desc: TEMPLATE, seriesTitle: SER },
];
let r = A.computeWeek(week, { today: '2026-11-25', mode: 'start', startMin: A.roundDownGrid(T(7, 23)), state: null });
eq('Mo netto', A.fmtHM(r.days[0].netto), '8:00');
eq('Di netto (Pause 0 aus Alttext)', A.fmtHM(r.days[1].netto), '8:00');
eq('Mi Titel', r.days[2].title, 'Florian 07:20 - %16:20');
eq('Mi Woche/Rest', [A.fmtHM(r.days[2].woche), A.fmtHM(r.days[2].rest)], ['24:00', '16:00']);
eq('Do: Woche voraussichtlich am Tagesende', [A.fmtHM(r.days[3].woche), A.fmtHM(r.days[3].rest)], ['32:00', '8:00']);
console.log('\n--- Beschreibung Mi ---\n' + r.days[2].desc + '\n---');
console.log('--- Beschreibung Mo (Alttext als Notiz) ---\n' + r.days[0].desc + '\n---');

// Freitag mit WocheBisher 37:30 → TagSoll 2:30, keine Pause
const fri = [
  { date: '2026-11-30', title: 'Florian 07:00 - 17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-01', title: 'Florian 07:00 - 17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-02', title: 'Florian 07:00 - 17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-03', title: 'Florian 07:00 - 15:00', desc: TEMPLATE.replace('60 min', '30 min') }, // 7:30
  { date: '2026-12-04', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, seriesTitle: SER },
];
r = A.computeWeek(fri, { today: '2026-12-04', mode: 'start', startMin: T(7, 0), state: null });
eq('Fr Titel', r.days[4].title, 'Florian 07:00 - %09:30');
eq('Fr Pause 0', A.parseDescription(r.days[4].desc).pause, 0);
eq('Fr Rest 0', A.fmtHM(r.days[4].rest), '0:00');

// Pause nachträglich geändert → Folgetag zieht nach
const w2 = r.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
w2[3].desc = w2[3].desc.replace('Pause: 30 min', 'Pause: 90 min');
r = A.computeWeek(w2, { today: '2026-12-07', mode: 'recalc', state: r.state });
eq('Do Pause 90 → Netto 6:30', A.fmtHM(r.days[3].netto), '6:30');

// Wochensoll ab Mittwoch 32:00
let w3 = week.map(d => ({ ...d }));
let st = A.computeWeek(w3, { today: '2026-11-23', mode: 'recalc', state: null });
w3 = st.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
w3[2].desc = w3[2].desc.replace('/ 40:00 h', '/ 32:00 h');
r = A.computeWeek(w3, { today: '2026-11-25', mode: 'recalc', state: st.state });
eq('Soll ab Mi', r.days.map(d => A.fmtHM(d.soll)), ['40:00', '40:00', '32:00', '32:00', '32:00']);
// stabil beim nächsten Lauf
let w4 = r.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
let r2 = A.computeWeek(w4, { today: '2026-11-26', mode: 'recalc', state: r.state });
eq('Soll stabil', r2.days.map(d => A.fmtHM(d.soll)), ['40:00', '40:00', '32:00', '32:00', '32:00']);
// backfill am Donnerstag mit 30:00
w4 = r2.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
w4[3].desc = w4[3].desc.replace(/Woche: (.*) \/ 32:00 h/, 'Woche: $1 / 30:00 h /backfill');
const r3 = A.computeWeek(w4, { today: '2026-11-26', mode: 'recalc', state: r2.state });
eq('Backfill', r3.days.map(d => A.fmtHM(d.soll)), ['30:00', '30:00', '30:00', '30:00', '30:00']);
eq('Backfill-Marker entfernt', r3.days[3].desc.includes('backfill'), false);
// nachträgliche normale Änderung am Freitag nach backfill
const w5 = r3.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
w5[4].desc = w5[4].desc.replace('/ 30:00 h', '/ 35:00 h');
const r4 = A.computeWeek(w5, { today: '2026-11-26', mode: 'recalc', state: r3.state });
eq('Änderung nach Backfill', r4.days.map(d => A.fmtHM(d.soll)), ['30:00', '30:00', '30:00', '30:00', '35:00']);

// frühere Änderung am Mittwoch füllt auch Resttage mit eigener Änderung (Freitag)
const w5b = r4.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
w5b[2].desc = w5b[2].desc.replace('/ 30:00 h', '/ 20:00 h');
eq('Resttage ausgefüllt', A.computeWeek(w5b, { today: '2026-11-26', mode: 'recalc', state: r4.state }).days.map(d => A.fmtHM(d.soll)),
  ['30:00', '30:00', '20:00', '20:00', '20:00']);

// Idempotenz: zweiter Lauf ändert nichts
const w6 = r4.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
const r5 = A.computeWeek(w6, { today: '2026-11-26', mode: 'recalc', state: r4.state });
eq('keine Änderung beim 2. Lauf', r5.days.map(d => d.changed), [false, false, false, false, false]);

// ---------- Mittagspausentermin ----------
const lw = [
  { date: '2026-12-07', title: 'Florian 08:00 - 17:00', desc: TEMPLATE, lunch: 80 },  // Vergangenheit ohne Abgleich
  { date: '2026-12-08', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, lunch: 45, seriesTitle: SER },  // heute
  { date: '2026-12-09', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, lunch: 60, seriesTitle: SER },
  { date: '2026-12-10', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, lunch: null, seriesTitle: SER },
];
let L = A.computeWeek(lw, { today: '2026-12-08', mode: 'start', startMin: T(7, 0), state: null });
eq('Lunch: Vortag ohne Abgleich bleibt 60', A.parseDescription(L.days[0].desc).pause, 60);
eq('Lunch: Vortag Termin unangetastet', L.days[0].lunchTarget, null);
eq('Lunch: heute Pause aus Termin 45', A.parseDescription(L.days[1].desc).pause, 45);
eq('Lunch: heute Ende 07:00+8h+45', L.days[1].title, 'Florian 07:00 - %15:45');
eq('Lunch: heute kein Resize', L.days[1].lunchTarget, null);
eq('Lunch: ohne Termin Vorgabe 60', A.parseDescription(L.days[3].desc).pause, 60);

// Termin am Mittwoch auf 30 min verkürzt → Pause 30
let lw2 = L.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw[i].lunch }));
lw2[2].lunch = 30;
let L2 = A.computeWeek(lw2, { today: '2026-12-08', mode: 'recalc', state: L.state });
eq('Lunch: Termin 30 → Pause 30', A.parseDescription(L2.days[2].desc).pause, 30);
eq('Lunch: Termin 30 → kein Resize', L2.days[2].lunchTarget, null);

// Pause im Formular am Dienstag auf 90 → Termin wird 90
let lw3 = L2.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw2[i].lunch }));
lw3[1].desc = lw3[1].desc.replace('Pause: %45 min', 'Pause: 90 min');
let L3 = A.computeWeek(lw3, { today: '2026-12-08', mode: 'recalc', state: L2.state });
eq('Lunch: Formular 90 → Termin 90', L3.days[1].lunchTarget, 90);
eq('Lunch: Formular 90 → heute noch offen, Ende rückt', [L3.days[1].title, A.fmtHM(L3.days[1].netto)], ['Florian 07:00 - %16:30', '8:00']);
// Folgelauf mit angepasstem Termin: stabil
let lw4 = L3.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: i === 1 ? 90 : lw3[i].lunch }));
let L4 = A.computeWeek(lw4, { today: '2026-12-08', mode: 'recalc', state: L3.state });
eq('Lunch: stabil', L4.days.map(d => [d.changed, d.lunchTarget]), [[false, null], [false, null], [false, null], [false, null]]);
// Vortag mit Abgleichstand: Formular-Änderung passt Termin an
let lw5 = L4.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw4[i].lunch }));
lw5[0].desc = lw5[0].desc.replace('Pause: 60 min', 'Pause: 70 min');
let L5 = A.computeWeek(lw5, { today: '2026-12-09', mode: 'recalc', state: L4.state });
eq('Lunch: Vortag Formular 70 → Termin 70', L5.days[0].lunchTarget, 70);

// Beide seit dem letzten Lauf geändert → die neuere Änderung gilt (Mittwoch: Pause 60, Termin 30)
const both = (lunchTs, descTs) => {
  const w = L4.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw4[i].lunch }));
  w[2].desc = w[2].desc.replace(/Pause: %?\d+ min/, 'Pause: 75 min');
  w[2].lunch = 100; w[2].updated = descTs; w[2].lunchUpdated = lunchTs;
  return A.computeWeek(w, { today: '2026-12-08', mode: 'recalc', state: L4.state }).days[2];
};
let B = both(2000, 1000);
eq('Beide geändert, Termin neuer → Pause 100', A.parseDescription(B.desc).pause, 100);
eq('Beide geändert, Termin neuer → kein Resize', B.lunchTarget, null);
B = both(1000, 2000);
eq('Beide geändert, Formular neuer → Pause 75', A.parseDescription(B.desc).pause, 75);
eq('Beide geändert, Formular neuer → Termin 75', B.lunchTarget, 75);
B = both(null, null);
eq('Beide geändert, ohne Zeitstempel → Formular gilt', A.parseDescription(B.desc).pause, 75);

// Abgleich künftiger Tage mit fester Quelle (heute 08.12., Do 10.12. künftig: Pause 75, Termin 110)
const fut = (source, lunchTs, descTs) => {
  const w = L4.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw4[i].lunch }));
  w[3].desc = w[3].desc.replace(/Pause: %?\d+ min/, 'Pause: 75 min');
  w[3].lunch = 110; w[3].updated = descTs; w[3].lunchUpdated = lunchTs;
  w[1].desc = w[1].desc.replace(/Pause: %?\d+ min/, 'Pause: 20 min'); // heute: bleibt unberührt von der Quelle
  return A.computeWeek(w, { today: '2026-12-08', mode: 'recalc', state: L4.state, lunchSource: source }).days;
};
let F = fut('lunch', 1, 2);
eq('Zukunft Quelle Termin → Pause 110', A.parseDescription(F[3].desc).pause, 110);
eq('Zukunft Quelle Termin → kein Resize', F[3].lunchTarget, null);
eq('Zukunft Quelle Termin → heute unverändert', F[1].lunchTarget, 20);
F = fut('day', 2, 1);
eq('Zukunft Quelle Tagestermin → Pause 75', A.parseDescription(F[3].desc).pause, 75);
eq('Zukunft Quelle Tagestermin → Termin 75', F[3].lunchTarget, 75);
eq('Zukunft newest, Termin neuer', A.parseDescription(fut('newest', 2, 1)[3].desc).pause, 110);
eq('Zukunft newest, Tagestermin neuer', fut('newest', 1, 2)[3].lunchTarget, 75);
eq('forcePause ohne Mittagspausentermin', A.forcePause('lunch', 60, '', null, false), null);

// Kurzer Tag (Tagessoll < 4 h): Pause 0, Termin bleibt, Folgelauf stabil
const sw = [0, 1, 2, 3].map(i => ({ date: A.addDays('2026-12-14', i), title: 'Florian 07:00 - 17:00', desc: TEMPLATE.replace('60 min', '0 min'), lunch: 60 }));
sw.push({ date: '2026-12-18', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, lunch: 60, seriesTitle: SER });
let S = A.computeWeek(sw, { today: '2026-12-18', mode: 'start', startMin: T(7, 0), state: null });
eq('Kurztag: Pause 0', A.parseDescription(S.days[4].desc).pause, 0);
eq('Kurztag: Termin unverändert', S.days[4].lunchTarget, null);
let sw2 = S.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: 60 }));
let S2 = A.computeWeek(sw2, { today: '2026-12-18', mode: 'recalc', state: S.state });
eq('Kurztag: Folgelauf Pause bleibt 0', A.parseDescription(S2.days[4].desc).pause, 0);

// ---------- Projektion: Freitag gleicht die Woche aus ----------
const day = (date, title, extra) => Object.assign({ date, title, desc: TEMPLATE, seriesTitle: SER }, extra || {});
// Mo–Mi je 9:30, Do heute 8:00 → 36:30; Fr bekommt 3:30 ohne Pause
let P = A.computeWeek([
  day('2026-12-21', 'Florian 07:00 - 17:30'), day('2026-12-22', 'Florian 07:00 - 17:30'), day('2026-12-23', 'Florian 07:00 - 17:30'),
  day('2026-12-24', 'Florian 07:00 - 16:00'), day('2026-12-25', 'Florian 07:00 - 16:00'),
], { today: '2026-12-24', mode: 'recalc', state: null });
eq('Projektion: Fr Ende 10:30', P.days[4].title, 'Florian 07:00 - %10:30');
eq('Projektion: Fr Netto 3:30', A.fmtHM(P.days[4].netto), '3:30');
eq('Projektion: Fr Woche voraussichtlich 40:00', A.fmtHM(P.days[4].woche), '40:00');

// Mo–Mi je 11:00 = 33:00 → Do+Fr 7:00: Fr 0, Do wird gekürzt
const ow = [
  day('2026-12-21', 'Florian 07:00 - 19:00'), day('2026-12-22', 'Florian 07:00 - 19:00'), day('2026-12-23', 'Florian 07:00 - 19:00'),
  day('2026-12-24', 'Florian 07:00 - 16:00'), day('2026-12-25', 'Florian 07:00 - 16:00'),
];
P = A.computeWeek(ow, { today: '2026-12-23', mode: 'recalc', state: null });
eq('Fr 0 → Do gekürzt: Do 07:00 - 15:00', P.days[3].title, 'Florian 07:00 - %15:00');
eq('Fr 0 → Fr 07:00 - 07:00', P.days[4].title, 'Florian 07:00 - %07:00');
let P2 = A.computeWeek(P.days.map(d => ({ date: d.date, title: d.title, desc: d.desc })), { today: '2026-12-23', mode: 'recalc', state: P.state });
eq('Projektion stabil', P2.days.map(d => d.changed), [false, false, false, false, false]);

// Fr mit "*" auf 12:00 → bleibt, Do übernimmt den Rest (7:00 − 4:00 = 3:00, ohne Pause)
const mw = P2.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
mw[4].title = 'Florian 07:00 - *12:00';
let M = A.computeWeek(mw, { today: '2026-12-23', mode: 'recalc', state: P2.state });
eq('Fixiertes Ende bleibt', M.days[4].title, 'Florian 07:00 - *12:00');
eq('Fixiertes Ende: Do 07:00 - 10:00', M.days[3].title, 'Florian 07:00 - %10:00');
// auch am Freitag beim Start: Start wird gesetzt, Ende bleibt
let M2 = A.computeWeek(M.days.map(d => ({ date: d.date, title: d.title, desc: d.desc })),
  { today: '2026-12-25', mode: 'start', startMin: T(7, 20), state: M.state });
eq('Fixiertes Ende beim Start', M2.days[4].title, 'Florian 07:20 - *12:00');
// Stern durch "%" ersetzen gibt das Ende wieder frei
const aw = M2.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
aw[4].title = 'Florian 07:20 - %12:00';
let M3 = A.computeWeek(aw, { today: '2026-12-24', mode: 'recalc', state: M2.state });
eq('Ende mit % wieder automatisch (Fr 4:00 + Pause)', M3.days[4].title, 'Florian 07:20 - %12:20');
// nur Stern entfernen: Ende ohne "%" gilt weiter als von Hand gesetzt
aw[4].title = 'Florian 07:20 - 12:00';
eq('Stern weg, ohne % = von Hand', A.computeWeek(aw, { today: '2026-12-24', mode: 'recalc', state: M2.state }).days[4].title, 'Florian 07:20 - 12:00');
aw[4].title = 'Florian 07:20-auto';
eq('"-auto" weiterhin automatisch', A.computeWeek(aw, { today: '2026-12-24', mode: 'recalc', state: M2.state }).days[4].title, 'Florian 07:20 - %12:20');
// Ende von Hand geändert ("%" überschrieben) → bleibt ohne Stern stehen, Do gleicht aus
const uw = P2.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
eq('Geplantes Ende trägt %', uw[4].title, 'Florian 07:00 - %07:00');
eq('Stand merkt markierte Tage', P2.state.marked['2026-12-25'], true);
uw[4].title = 'Florian 07:00 - 12:00';
let U = A.computeWeek(uw, { today: '2026-12-23', mode: 'recalc', state: P2.state });
eq('Von Hand gesetztes Ende bleibt ohne Stern', U.days[4].title, 'Florian 07:00 - 12:00');
eq('Von Hand: Do gleicht aus', U.days[3].title, 'Florian 07:00 - %10:00');
eq('Von Hand: Info', /\(von Hand\)/.test(U.days[4].info), true);
// ohne Markierung im Stand (Einführung, unberührte Serie) zählt ein Ende ohne "%" nicht als fest
eq('Ohne Stand: Ende ohne % wird geplant', A.computeWeek(uw, { today: '2026-12-23', mode: 'recalc', state: null }).days[4].title, 'Florian 07:00 - %07:00');
// Ende von Hand auf "<"-Grenze: bleibt Grenze, nicht fest
uw[4].title = 'Florian 07:00 - <12:00';
eq('Grenze von Hand bleibt Grenze', A.computeWeek(uw, { today: '2026-12-23', mode: 'recalc', state: P2.state }).days[4].title, 'Florian 07:00 - %07:00<12:00');
// vergangener Tag: "%" verschwindet
eq('Vergangener Tag ohne %', A.computeWeek([day('2026-12-21', 'Florian 07:00 - %16:00'), day('2026-12-22', 'Florian 07:00 - %16:00')],
  { today: '2026-12-22', mode: 'recalc', state: null }).days[0].title, 'Florian 07:00 - 16:00');
eq('Parser %', PT('Florian 07:00 - %16:00', ['end', 'fixEnd', 'autoEnd']), { end: 960, fixEnd: false, autoEnd: true });
// Serientermin mit abweichendem Ende ohne Stern wird neu geplant
P = A.computeWeek([day('2026-12-28', 'Florian 07:00 - 16:00'), day('2027-01-01', 'Florian 07:00 - 13:00')],
  { today: '2026-12-28', mode: 'recalc', state: null });
eq('Serie abweichend ohne Stern = berechnet', P.days[1].title, 'Florian 07:00 - %16:00');

// Fixierter Start: PC-Start um 08:10 ändert "*07:30" nicht, Ende rechnet ab 07:30
P = A.computeWeek([day('2026-12-24', 'Florian *07:30 - 16:00'), day('2026-12-25', 'Florian 07:00 - 16:00')],
  { today: '2026-12-24', mode: 'start', startMin: T(8, 10), state: { written: {}, anchors: { '2026-12-24': T(16, 0) } } });
eq('Fixierter Start bleibt', P.days[0].title, 'Florian *07:30 - %16:30');
eq('Fixierter Start: Info', /Start 07:30 \(fest\)/.test(P.days[0].info), true);
// ohne Stern überschreibt der PC-Start
P = A.computeWeek([day('2026-12-24', 'Florian 07:30 - 16:00'), day('2026-12-25', 'Florian 07:00 - 16:00')],
  { today: '2026-12-24', mode: 'start', startMin: T(8, 10), state: { written: {}, anchors: { '2026-12-24': T(16, 0) } } });
eq('Start ohne Stern wird gesetzt', P.days[0].title, 'Florian 08:10 - %17:10');
// Start und Ende fixiert, vergangener Tag: Sterne bleiben, Netto aus den Zeiten
P = A.computeWeek([day('2026-12-21', 'Florian *06:45 - *15:45'), day('2026-12-22', 'Florian 07:00 - 16:00')],
  { today: '2026-12-22', mode: 'recalc', state: null });
eq('Vergangener Tag mit Sternen', [P.days[0].title, A.fmtHM(P.days[0].netto)], ['Florian *06:45 - *15:45', '8:00']);

// ---------- Grenzen > und < ----------
// Mo–Mi je 8:00, Do und Fr geplant (Wochensoll 40:00 → Do 8:00, Fr 8:00)
const bw = (doT, frT) => [
  day('2026-12-21', 'Florian 07:00 - 16:00'), day('2026-12-22', 'Florian 07:00 - 16:00'), day('2026-12-23', 'Florian 07:00 - 16:00'),
  day('2026-12-24', doT), day('2026-12-25', frT),
];
// Do spätestens 12:20: greift (Ende wäre 16:00) → "<12:20" bleibt, Fr gleicht aus
P = A.computeWeek(bw('Florian 07:00 - <12:20', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('Spätestens greift: Do', P.days[3].title, 'Florian 07:00 - <12:20');
eq('Spätestens greift: Do Netto 4:20 (mit Pause)', A.fmtHM(P.days[3].netto), '4:20');
eq('Spätestens greift: Fr gleicht aus', P.days[4].title, 'Florian 07:00 - %19:40');
eq('Spätestens greift: Info', /spätestens/.test(P.days[3].info), true);
// Do spätestens 18:00: greift nicht → berechnete Zeit + Grenze angehängt
P = A.computeWeek(bw('Florian 07:00 - <18:00', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('Spätestens greift nicht: Grenze angehängt', P.days[3].title, 'Florian 07:00 - %16:00<18:00');
let P3 = A.computeWeek(P.days.map(d => ({ date: d.date, title: d.title, desc: d.desc })), { today: '2026-12-23', mode: 'recalc', state: P.state });
eq('Spätestens: Folgelauf stabil', P3.days.map(d => d.changed), [false, false, false, false, false]);
// Do frühestens 17:00 → Do bis 17:00, Fr kürzer
P = A.computeWeek(bw('Florian 07:00 - >17:00', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('Frühestens greift: Do', P.days[3].title, 'Florian 07:00 - >17:00');
eq('Frühestens greift: Fr 07:00 - 15:00', P.days[4].title, 'Florian 07:00 - %15:00');
// frühestens 15:00 greift nicht
P = A.computeWeek(bw('Florian 07:00 - >15:00', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('Frühestens greift nicht', P.days[3].title, 'Florian 07:00 - %16:00>15:00');
// spätestens vor letztem Termin: "<" geht vor
P = A.computeWeek(bw('Florian 07:00 - <15:00', 'Florian 07:00 - 16:00').map((d, i) => i === 3 ? { ...d, lastEnd: T(17, 0) } : d),
  { today: '2026-12-23', mode: 'recalc', state: null });
eq('Spätestens vor letztem Termin', P.days[3].title, 'Florian 07:00 - <15:00');
// Start beim PC-Start: frühestens 07:00, PC um 06:30
const sb = (title, startMin) => A.computeWeek([day('2026-12-24', title), day('2026-12-25', 'Florian 07:00 - 16:00')],
  { today: '2026-12-24', mode: 'start', startMin, state: { written: {}, anchors: { '2026-12-24': T(16, 0) } } }).days[0].title;
eq('Start frühestens greift', sb('Florian >07:00 - 16:00', T(6, 30)), 'Florian >07:00 - %16:00');
eq('Start frühestens greift nicht', sb('Florian >07:00 - 16:00', T(7, 20)), 'Florian 07:20>07:00 - %16:20');
eq('Start spätestens greift', sb('Florian <08:00 - 16:00', T(8, 30)), 'Florian <08:00 - %17:00');
eq('Start spätestens greift nicht', sb('Florian <08:00 - 16:00', T(7, 40)), 'Florian 07:40<08:00 - %16:40');
// vergangener Tag: angehängte Grenze ändert das Ist nicht
P = A.computeWeek([day('2026-12-21', 'Florian 07:00 - 15:45<16:00'), day('2026-12-22', 'Florian 07:00 - 16:00')],
  { today: '2026-12-22', mode: 'recalc', state: null });
eq('Vergangener Tag mit Grenze', [P.days[0].title, A.fmtHM(P.days[0].netto)], ['Florian 07:00 - 15:45<16:00', '7:45']);

// Letzter Termin: Do Meeting bis 18:00 → Do 10 h, Fr 6 h
const ev = [
  day('2026-12-21', 'Florian 07:00 - 16:00'), day('2026-12-22', 'Florian 07:00 - 16:00'), day('2026-12-23', 'Florian 07:00 - 16:00'),
  day('2026-12-24', 'Florian 07:00 - 16:00', { lastEnd: T(18, 0) }), day('2026-12-25', 'Florian 07:00 - 16:00'),
];
P = A.computeWeek(ev, { today: '2026-12-23', mode: 'recalc', state: null });
eq('Letzter Termin: Do bis 18:00', P.days[3].title, 'Florian 07:00 - %18:00');
eq('Letzter Termin: Fr 07:00 - 14:00', P.days[4].title, 'Florian 07:00 - %14:00');
// Fr 0 h, aber Termin bis 11:00 → Fr 4:00 (Pause 0), Do gekürzt
const ev2 = ow.map(d => ({ ...d }));
ev2[4].lastEnd = T(11, 0);
P = A.computeWeek(ev2, { today: '2026-12-23', mode: 'recalc', state: null });
eq('Termin am freien Fr: Fr 07:00 - 11:00', P.days[4].title, 'Florian 07:00 - %11:00');
eq('Termin am freien Fr: Do 3:00', P.days[3].title, 'Florian 07:00 - %10:00');
// heute beim Start: Ende nicht vor dem letzten Termin, Rest geht vom Freitag ab
P = A.computeWeek([day('2026-12-24', 'Florian 07:00 - 16:00', { lastEnd: T(17, 0) }), day('2026-12-25', 'Florian 07:00 - 16:00')],
  { today: '2026-12-24', mode: 'start', startMin: T(7, 0), state: { written: {}, anchors: { '2026-12-24': T(16, 0) } } });
eq('Start mit Termin bis 17:00', P.days[0].title, 'Florian 07:00 - %17:00');
eq('Start mit Termin: Do 9:00, Fr 7:00 bei Soll 16:00', A.fmtHM(P.days[1].netto), '7:00');
// Außer Haus: Do ab 15:00 → Do endet 15:00, Fr gleicht aus
const awayDays = (away, extra) => ev.map((d, i) => i === 3 ? { ...d, lastEnd: undefined, away, ...extra } : d);
const AW = (away, extra) => A.computeWeek(awayDays(away, extra), { today: '2026-12-23', mode: 'recalc', state: null });
P = AW([[T(15, 0), T(23, 30)]]);
eq('Außer Haus: Do bis 15:00', P.days[3].title, 'Florian 07:00 - %15:00');
eq('Außer Haus: Fr länger', P.days[4].title, 'Florian 07:00 - %17:00');
eq('Außer Haus geht vor letztem Termin', AW([[T(15, 0), T(23, 30)]], { lastEnd: T(17, 0) }).days[3].title, 'Florian 07:00 - %15:00');
eq('Außer Haus aneinander', AW([[T(15, 30), T(18, 0)], [T(14, 0), T(15, 30)]]).days[3].title, 'Florian 07:00 - %14:00');
P = AW([[T(10, 30), T(12, 0)]]);
eq('Außer Haus beendet vor Ende: danach weiter', P.days[3].title, 'Florian 07:00 - %17:30');
eq('Außer Haus beendet vor Ende: Netto bleibt 8:00', A.fmtHM(P.days[3].netto), '8:00');
eq('Außer Haus beendet vor Ende: Fr unverändert', P.days[4].title, 'Florian 07:00 - %16:00');
eq('Außer Haus über das Ende hinaus, vor 18:00 vorbei', AW([[T(15, 0), T(17, 0)]]).days[3].title, 'Florian 07:00 - %18:00');
eq('Außer Haus zweimal', AW([[T(9, 0), T(10, 0)], [T(16, 30), T(17, 0)]]).days[3].title, 'Florian 07:00 - %17:30');
eq('Außer Haus früh und abends', AW([[T(10, 0), T(11, 0)], [T(16, 0), T(22, 0)]]).days[3].title, 'Florian 07:00 - %16:00');
// vergangener Tag und Ende von Hand: Unterbrechung wird abgezogen
const awayPast = A.computeWeek(awayDays([[T(10, 30), T(12, 0)]]), { today: '2026-12-25', mode: 'recalc', state: null });
eq('Außer Haus am vergangenen Tag', A.fmtHM(awayPast.days[3].netto), '6:30');
eq('Außer Haus bei festem Ende', A.fmtHM(AW([[T(10, 30), T(12, 0)]], { title: 'Florian 07:00 - *16:00' }).days[3].netto), '6:30');
eq('Außer Haus ganzer Tag', AW([[0, T(24, 0)]]).days[3].title, 'Florian 07:00 - %07:00');
// abschaltbar
A.applySettings(Object.assign({}, FLORIAN, { EndeNachTerminen: false }));
P = A.computeWeek(ev, { today: '2026-12-23', mode: 'recalc', state: null });
eq('EndeNachTerminen aus', P.days[3].title, 'Florian 07:00 - %16:00');
A.applySettings(FLORIAN);
// Unterzeit: Fr bekommt den Rest auch über 8 h
P = A.computeWeek([
  day('2026-12-21', 'Florian 07:00 - 15:00'), day('2026-12-22', 'Florian 07:00 - 15:00'), day('2026-12-23', 'Florian 07:00 - 15:00'),
  day('2026-12-24', 'Florian 07:00 - 15:00'), day('2026-12-25', 'Florian 07:00 - 16:00'),
], { today: '2026-12-24', mode: 'recalc', state: null });
eq('Unterzeit: Fr 12:00 h', A.fmtHM(P.days[4].netto), '12:00');
eq('Titel ohne Ende', PT('Florian 7:00 -'), { start: 420, end: null, fixStart: false, fixEnd: false });

// Filter für den letzten Termin
eq('Letzter Termin: normaler Termin 15:50', A.countsAsLastEvent('DEFAULT', false, true, T(15, 50)), true);
eq('Letzter Termin: Abwesenheit zählt nicht', A.countsAsLastEvent('OUT_OF_OFFICE', false, true, T(17, 0)), false);
eq('Letzter Termin: Arbeitsort zählt nicht', A.countsAsLastEvent('WORKING_LOCATION', false, true, T(17, 0)), false);
eq('Letzter Termin: abgesagt zählt nicht', A.countsAsLastEvent('DEFAULT', true, true, T(15, 0)), false);
eq('Letzter Termin: Ende 18:00 zählt', A.countsAsLastEvent('DEFAULT', false, true, T(18, 0)), true);
eq('Letzter Termin: Ende 18:30 zählt nicht', A.countsAsLastEvent('DEFAULT', false, true, T(18, 30)), false);
eq('Letzter Termin: über Mitternacht zählt nicht', A.countsAsLastEvent('DEFAULT', false, false, T(1, 0)), false);
A.applySettings(Object.assign({}, FLORIAN, { TermineBis: '20:00' }));
eq('TermineBis 20:00', A.countsAsLastEvent('DEFAULT', false, true, T(19, 30)), true);
A.applySettings(Object.assign({}, FLORIAN, { TermineBis: '-' }));
eq('TermineBis aus', A.countsAsLastEvent('DEFAULT', false, true, T(23, 0)), true);
eq('TermineBis ungültig', A.normalizeSettings(Object.assign({}, FLORIAN, { TermineBis: 'abends' })).errors.length, 1);
A.applySettings(FLORIAN);

// ---------- Einstellungen: Validierung ----------
const n = A.normalizeSettings({ Arbeitstage: { Mo: 'acht' }, Pause: 'x', Rundung: '0,75' });
eq('Validierung: 5 Fehler (Name, Mo, kein Arbeitstag, Pause, Rundung)', n.errors.length, 5);
eq('Validierung: Name mit Uhrzeit', A.normalizeSettings({ Name: 'Anna 08:00' }).errors, ['Name darf keine Uhrzeit enthalten']);
eq('Rundung als Schritt 15', A.normalizeSettings({ Name: 'A', Rundung: 15 }).cfg.GRID, [0, 15, 30, 45]);
eq('Rundung als Liste ohne 0', A.normalizeSettings({ Name: 'A', Rundung: '30' }).cfg.GRID, [0, 30]);
eq('Mittagspausentermin aus', A.normalizeSettings({ Name: 'A', Mittagspausentermin: '' }).cfg.LUNCH_TITLE, null);
eq('Mittagspausentermin mit Sonderzeichen', A.normalizeSettings({ Name: 'A', Mittagspausentermin: 'Lunch (Team)' }).cfg.LUNCH_TITLE.test('Lunch (Team) Kantine'), true);
const lre = (s, t) => { const c = A.normalizeSettings(Object.assign({ Name: 'A' }, s)).cfg.LUNCH_TITLE; return !!c && c.test(t); };
eq('Mittagspause Standard: irgendwo im Titel', lre({}, 'Lange Mittagspause mit Lauf'), true);
eq('Mittagspause Standard: Titelanfang', lre({}, 'Mittagspause'), true);
eq('Mittagspause Standard: kein Treffer im Wortinneren', lre({}, 'Nachmittagspause'), false);
eq('Mittagspause anfang: mitten im Titel nein', lre({ MittagspauseImTitel: 'anfang' }, 'Lange Mittagspause mit Lauf'), false);
eq('Mittagspause anfang: Titelanfang ja', lre({ MittagspauseImTitel: 'Anfang' }, '  mittagspause lang'), true);
eq('Mittagspause eigener Titel irgendwo', lre({ Mittagspausentermin: 'Lunch (Team)' }, 'Langer Lunch (Team)'), true);
eq('MittagspauseImTitel ungültig', A.normalizeSettings({ Name: 'A', MittagspauseImTitel: 'mitte' }).errors.length, 1);
eq('Beschreibung Mittagspause', (A.applySettings({ Name: 'A' }), A.describeConfig().mittagspausentermin), 'Mittagspause (irgendwo im Titel)');
eq('TermineAnlegen "nein"', A.normalizeSettings({ Name: 'A', TermineAnlegen: 'nein' }).cfg.AUTO_CREATE, false);

// ---------- Teilzeit: Mo–Mi 8 h, Do 4 h (halbtags), Fr frei, Pause 30 ab 6 h ----------
eq('Teilzeit gültig', A.applySettings({ Name: 'Anna', Arbeitstage: { Mo: 8, Di: '8:00', Mi: '8', Do: '4:00', Fr: 0 },
  Pause: 30, PauseAbTagessoll: '6:00', Rundung: 15 }), []);
eq('Teilzeit Wochensoll 28', A.fmtHM(A.defaultWeekSoll()), '28:00');
eq('Teilzeit Rundung 07:44 → 07:30', A.fmtClock(A.roundDownGrid(T(7, 44))), '07:30');
const TPL_A = 'Pause: 30 min\nNetto:  h\nWoche:  / 28:00 h\nRest:  h\n\n---\n\nAbzug: 0 min\nZusatz: 0 min';
const tz = [
  { date: '2026-11-23', title: 'Anna 08:00 - 16:30', desc: TPL_A }, // 8:00
  { date: '2026-11-24', title: 'Anna 08:00 - 16:30', desc: TPL_A }, // 8:00
  { date: '2026-11-25', title: 'Anna 08:00 - 17:30', desc: TPL_A }, // 9:00
  { date: '2026-11-26', title: 'Anna 00:00 - 00:00', desc: TPL_A },
];
let Z = A.computeWeek(tz, { today: '2026-11-26', mode: 'start', startMin: T(8, 0), state: null });
eq('Halbtag Do: Rest 3 h, keine Pause', Z.days[3].title, 'Anna 08:00 - %11:00');
eq('Halbtag Do: Woche voll', A.fmtHM(Z.days[3].rest), '0:00');
const tz2 = tz.slice(0, 3).map(d => ({ ...d, title: d.title.replace('17:30', '16:30') }));
tz2.push({ date: '2026-11-26', title: 'Anna 00:00 - 00:00', desc: TPL_A });
Z = A.computeWeek(tz2, { today: '2026-11-26', mode: 'start', startMin: T(8, 0), state: null });
eq('Halbtag Do: 4 h ohne Pause', Z.days[3].title, 'Anna 08:00 - %12:00');
// freier Freitag trotzdem gearbeitet: Rest bis zum längsten Plantag
const tz3 = tz2.slice(0, 3).concat([{ date: '2026-11-27', title: 'Anna 00:00 - 00:00', desc: TPL_A }]);
Z = A.computeWeek(tz3, { today: '2026-11-27', mode: 'start', startMin: T(8, 0), state: null });
eq('Freier Tag: Rest 4 h', Z.days[3].title, 'Anna 08:00 - %12:00');

// ---------- Pause nach Uhrzeit (PauseUm) ----------
eq('PauseUm ungültig', A.normalizeSettings(Object.assign({}, FLORIAN, { PauseUm: 'mittags' })).errors.length, 1);
eq('PauseUm 12:00', (A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00' })), A.CONFIG.LUNCH_AT), 720);
eq('PauseUm Text', A.describeConfig().pause, '60 min ab 12:00 (Ende davor = keine Pause, unter 30 min Arbeit danach auch keine)');
eq('MindestzeitNachPause Standard', A.CONFIG.LUNCH_MIN_AFTER, 30);
eq('MindestzeitNachPause ungültig', A.normalizeSettings(Object.assign({}, FLORIAN, { MindestzeitNachPause: 'bald' })).errors.length, 1);
eq('MindestzeitNachPause 45', A.normalizeSettings(Object.assign({}, FLORIAN, { MindestzeitNachPause: '45' })).cfg.LUNCH_MIN_AFTER, 45);
// Do spätestens 11:30 → Ende vor 12:00, keine Pause (Stundenregel hätte 60 min abgezogen)
P = A.computeWeek(bw('Florian 07:00 - <11:30', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: Ende vor 12:00 ohne Pause', [P.days[3].pause, A.fmtHM(P.days[3].netto)], [0, '4:30']);
eq('PauseUm: Fr gleicht aus', P.days[4].title, 'Florian 07:00 - %19:30');
// Ende mitten in der Pause: nach der Pause bleibt keine Arbeitszeit → mit Mindestzeit keine Pause
P = A.computeWeek(bw('Florian 07:00 - <12:30', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: Ende 12:30 → keine Pause (Mindestzeit)', P.days[3].pause, 0);
// Mindestzeit 0 = aus: nur der Teil bis zum Ende zählt
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00', MindestzeitNachPause: 0 }));
P = A.computeWeek(bw('Florian 07:00 - <12:30', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: Mindestzeit 0, Ende 12:30 → 30 min Pause', P.days[3].pause, 30);
// Mindestzeit 30: Ende 13:20 (20 min nach der Pause) ohne, 13:30 mit Pause
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00' }));
P = A.computeWeek(bw('Florian 07:00 - <13:20', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: 20 min nach der Pause → keine Pause', P.days[3].pause, 0);
P = A.computeWeek(bw('Florian 07:00 - <13:30', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: 30 min nach der Pause → Pause', P.days[3].pause, 60);
// Normaler Tag bleibt unverändert
P = A.computeWeek(bw('Florian 07:00 - 16:00', 'Florian 07:00 - 16:00'), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm: normaler Tag', [P.days[3].title, P.days[3].pause], ['Florian 07:00 - %16:00', 60]);
// Vergangener Tag mit Abgleichstand: früh gegangen → Pause entfällt
const early = [day('2026-12-21', 'Florian 07:00 - 11:30'), day('2026-12-22', 'Florian 07:00 - 16:00')];
const stEarly = { written: {}, anchors: {}, pauses: { '2026-12-21': { p: 60, l: null, x: false } } };
P = A.computeWeek(early, { today: '2026-12-22', mode: 'recalc', state: stEarly });
eq('PauseUm: Ist-Tag früh beendet', [P.days[0].pause, A.fmtHM(P.days[0].netto)], [0, '4:30']);
// Pause im Formular gesetzt → bleibt
P = A.computeWeek([day('2026-12-21', 'Florian 07:00 - 11:30', { desc: TEMPLATE.replace('Pause: 60', 'Pause: 15') }), early[1]],
  { today: '2026-12-22', mode: 'recalc', state: stEarly });
eq('PauseUm: Formularpause gilt', P.days[0].pause, 15);
// Halbtag geplant: 4 h ab 07:00 enden um 11:00 ohne Pause, ab 09:00 mit Pause
const half = (st, week = '28:00') => A.computeWeek(bw('Florian 00:00 - 00:00', 'x').slice(0, 4).map(d => ({ ...d, desc: TEMPLATE.replace('40:00', week) })), { today: '2026-12-24', mode: 'start', startMin: st, state: null }).days[3];
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00', Arbeitstage: { Mo: 8, Di: 8, Mi: 8, Do: '4:00', Fr: 0 } }));
eq('PauseUm: Halbtag 07:00 ohne Pause', half(T(7, 0)).title, 'Florian 07:00 - %11:00');
eq('PauseUm: Halbtag 09:00 mit Pause', half(T(9, 0)).title, 'Florian 09:00 - %14:00');
// Plantag: Start 07:00, Soll 5:10 → Ende ohne Pause 12:10 (10 min nach 12:00) → keine Pause
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00', Arbeitstage: { Mo: 8, Di: 8, Mi: 8, Do: '5:10', Fr: 0 } }));
eq('PauseUm: Plantag knapp nach 12:00 ohne Pause', half(T(7, 0), '29:10').title, 'Florian 07:00 - %12:10');
// Soll 5:40 → Ende ohne Pause 12:40 (40 min nach 12:00 ≥ 30) → Pause, Ende 13:40
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: '12:00', Arbeitstage: { Mo: 8, Di: 8, Mi: 8, Do: '5:40', Fr: 0 } }));
eq('PauseUm: Plantag 5:40 mit Pause', half(T(7, 0), '29:40').title, 'Florian 07:00 - %13:40');
// Uhrzeit aus dem Mittagspausentermin (Beginn 13:00, 30 min)
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: 'termin' }));
const withLunch = (doT, extra) => bw(doT, 'Florian 07:00 - 16:00').map((d, i) => i === 3 ? { ...d, ...extra } : d);
P = A.computeWeek(withLunch('Florian 07:00 - <12:50', { lunch: 30, lunchStart: T(13, 0) }), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm termin: Ende vor Terminbeginn', P.days[3].pause, 0);
P = A.computeWeek(withLunch('Florian 07:00 - 16:00', { lunch: 30, lunchStart: T(13, 0) }), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm termin: Termindauer als Pause', [P.days[3].title, P.days[3].pause], ['Florian 07:00 - %15:30', 30]);
// ohne Termin: Stundenregel (4 h) → Pause trotz Ende 11:30
P = A.computeWeek(withLunch('Florian 07:00 - <12:30', {}), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm termin ohne Termin: Stundenregel', P.days[3].pause, 60);
// ohne Termin mit Ersatzuhrzeit
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: 'termin 12:00' }));
P = A.computeWeek(withLunch('Florian 07:00 - <11:30', {}), { today: '2026-12-23', mode: 'recalc', state: null });
eq('PauseUm termin 12:00 ohne Termin', P.days[3].pause, 0);
// geänderte Termindauer gibt nur die Länge vor, Ende vor der Pause bleibt pausenfrei
P = A.computeWeek(withLunch('Florian 07:00 - <11:30', { lunch: 45, lunchStart: T(12, 0) }),
  { today: '2026-12-23', mode: 'recalc', state: { written: {}, anchors: {}, pauses: { '2026-12-24': { p: 60, l: 60, x: false } } } });
eq('PauseUm termin: Termin geändert, Ende davor', P.days[3].pause, 0);
A.applySettings(FLORIAN);

// ---------- Aktualisieren plant das heutige Ende neu (Fall 27.11.2026) ----------
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: 'termin' }));
// Mo–Do ohne Pause zusammen 35:25 h
const P0 = { desc: TEMPLATE.replace('Pause: 60 min', 'Pause: 0 min') };
const tw = (frTitle) => [
  day('2026-11-23', 'Florian 07:00 - 16:00', P0), day('2026-11-24', 'Florian 07:00 - 15:00', P0),
  day('2026-11-25', 'Florian 07:00 - 16:00', P0), day('2026-11-26', 'Florian 07:00 - 16:25', P0),
  day('2026-11-27', frTitle, { lunch: 60, lunchStart: T(12, 0), lastEnd: T(9, 55) }),
];
const TW = (frTitle, nowMin) => A.computeWeek(tw(frTitle), { today: '2026-11-27', mode: 'recalc', nowMin, state: null }).days[4];
eq('Heute vor Ende: Ende neu (Rest 4:35, keine Pause)', TW('Florian 06:45 - 12:20', T(9, 0)).title, 'Florian 06:45 - %11:20');
eq('Heute vor Ende: Rest 0', A.fmtHM(TW('Florian 06:45 - 12:20', T(9, 0)).rest), '0:00');
eq('Heute nach Ende: Ist bleibt', TW('Florian 06:45 - 12:20', T(12, 30)).title, 'Florian 06:45 - 12:20');
eq('Heute nach Ende: berechnetes Ende bleibt offen', TW('Florian 06:45 - %12:20', T(12, 30)).title, 'Florian 06:45 - %11:20');
// Außer Haus nachträglich: altes, schon erreichtes Ende wird am selben Tag neu gerechnet, am Folgetag nicht mehr
const late = (today) => A.computeWeek(awayDays([[T(14, 0), T(16, 0)]], { title: 'Florian 07:00 - %14:00' }),
  { today, mode: 'recalc', nowMin: T(20, 0), state: null }).days[3].title;
eq('Heute nach Ende: Außer Haus verlängert noch', late('2026-12-24'), 'Florian 07:00 - %18:00');
eq('Folgetag: Tag abgeschlossen', late('2026-12-25'), 'Florian 07:00 - 14:00');
eq('Heute mit Stern: Ende bleibt', TW('Florian 06:45 - *12:20', T(9, 0)).title, 'Florian 06:45 - *12:20');
eq('Heute ohne Uhrzeit (Test/alt): Ist bleibt', TW('Florian 06:45 - 12:20', undefined).title, 'Florian 06:45 - 12:20');
A.applySettings(FLORIAN);

// ---------- Netto/Rest mit Anweisung in der Beschreibung ----------
A.applySettings(FLORIAN);
const PB = (s) => A.parseDescription('Pause: 60 min\nNetto: ' + s + '\nRest: ' + s);
eq('Netto * lesen', PB('*9:00 h').nettoB, { v: 540, fix: true, min: null, max: null });
eq('Rest < mit Leerzeichen', PB('< 5:00 h').restB, { v: 300, fix: false, min: null, max: 300 });
eq('Netto angehängte Grenze', PB('8:00<9:00 h').nettoB, { v: 480, fix: false, min: null, max: 540 });
eq('Netto ohne Anweisung', PB('8:00 h').nettoB, null);
const WD = (pre, extra) => TEMPLATE.replace('Netto: 8:00 h', 'Netto: ' + (pre.n || '8:00') + ' h').replace('Rest:  h', 'Rest: ' + (pre.r || '') + ' h') + (extra || '');
const nw = (descs) => ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
  .map((d, i) => day(d, 'Florian 07:00 - 16:00', { desc: descs[i] || TEMPLATE }));
const NW = (descs, today) => A.computeWeek(nw(descs), { today: today || '2026-12-14', mode: 'start', startMin: T(7, 0), state: null });
let N = NW([null, null, WD({ n: '*9:00' })]);
eq('Netto *9:00 Mi: Ende 17:00', N.days[2].title, 'Florian 07:00 - %17:00');
eq('Netto *9:00 Mi: bleibt im Formular', /Netto: \*9:00 h/.test(N.days[2].desc), true);
eq('Netto *9:00 Mi: Fr gleicht aus (7:00)', A.fmtHM(N.days[4].netto), '7:00');
N = NW([null, null, null, WD({ r: '< 5:00' })]);
eq('Rest <5:00 Do: Do 11:00', A.fmtHM(N.days[3].netto), '11:00');
eq('Rest <5:00 Do: Fr 5:00', A.fmtHM(N.days[4].netto), '5:00');
eq('Rest <5:00 Do: Formular', /Rest: <5:00 h/.test(N.days[3].desc), true);
N = NW([null, null, null, WD({ r: '<12:00' })]);
eq('Rest <12:00 greift nicht: Wert + Grenze', /Rest: 8:00<12:00 h/.test(N.days[3].desc), true);
N = NW([null, null, null, null, WD({ n: '<5:00' })]);
eq('Netto <5:00 Fr: Do übernimmt 3 h', [A.fmtHM(N.days[3].netto), A.fmtHM(N.days[4].netto)], ['11:00', '5:00']);
N = NW([null, null, null, null, WD({ r: '*2:00' })]);
eq('Rest *2:00 Fr: Woche endet bei 38 h', A.fmtHM(N.days[4].netto), '6:00');
// Beispiel: Mo/Di je 13 h Ist, heute Mi Netto *9:00 und Rest <5:00 → Woche 35:00, Do/Fr teilen sich 5 h
const ex = nw([null, null, WD({ n: '*9:00', r: '< 5:00' })]);
ex[0].title = ex[1].title = 'Florian 07:00 - 21:00';
N = A.computeWeek(ex, { today: '2026-12-16', mode: 'start', startMin: T(7, 0), state: null });
eq('Beispiel Mi: Ende 17:00, Woche 35, Rest 5', [N.days[2].title, A.fmtHM(N.days[2].woche), A.fmtHM(N.days[2].rest)], ['Florian 07:00 - %17:00', '35:00', '5:00']);
eq('Beispiel Mi: Formular', N.days[2].desc.split('\n').slice(0, 4).join(' | '), 'Pause: %60 min | Netto: *9:00 h | Woche: 35:00 / 40:00 h | Rest: <5:00 h');
eq('Beispiel Do/Fr', [A.fmtHM(N.days[3].netto), A.fmtHM(N.days[4].netto)], ['5:00', '0:00']);
// Rest-Anweisung, die der Tag selbst nicht erfüllen kann (Netto fest): Tage davor gleichen aus
N = NW([null, null, WD({ n: '*9:00', r: '<5:00' })]);
eq('Rest am festen Tag: Di übernimmt', [A.fmtHM(N.days[1].netto), A.fmtHM(N.days[2].rest)], ['18:00', '5:00']);
// stabil beim zweiten Lauf
const N2 = A.computeWeek(N.days.map(d => day(d.date, d.title, { desc: d.desc })), { today: '2026-12-14', mode: 'start', startMin: T(7, 0), state: N.state });
eq('Netto/Rest stabil', N2.days.map(d => d.changed), [false, false, false, false, false]);
// Ist-Tage verlieren die Anweisung
N = NW([WD({ n: '*9:00' })], '2026-12-15');
eq('Ist-Tag ohne Anweisung', /Netto: 8:00 h/.test(N.days[0].desc), true);

// ---------- Pause mit "%" (gleiche Logik wie das Ende), Fall 04.12.2026 ----------
A.applySettings(Object.assign({}, FLORIAN, { PauseUm: 'termin 12:00' }));
const PW = (frTitle, frDesc, st, frLunch) => A.computeWeek(
  [['2026-11-30', 'Florian 06:40 - 15:00'], ['2026-12-01', 'Florian 07:00 - 16:00'], ['2026-12-02', 'Florian 07:00 - 16:00'],
   ['2026-12-03', 'Florian 07:00 - %16:00'], ['2026-12-04', frTitle]]
    .map(([d, t], i) => ({ date: d, title: t, desc: i === 4 ? frDesc : TEMPLATE, lunch: i === 4 && frLunch ? frLunch : 60, lunchStart: T(12, 0) })),
  { today: '2026-12-03', mode: 'recalc', nowMin: T(10, 0), state: st });
const FR = '2026-12-04', MK = { [FR]: true };
// alter Stand mit fester Pause (x) → Pause ohne "%" gilt als berechnet, Ende 12:00 → keine Pause
let Q = PW('Florian 07:00 - 12:00', TEMPLATE, { pauses: { [FR]: { p: 60, l: 60, x: 'd' } }, marked: MK });
eq('Pause %: alter Stand, Ende 12:00 → Pause 0', [Q.days[4].pause, A.fmtHM(Q.days[4].netto)], [0, '5:00']);
eq('Pause %: geschrieben mit %', /^Pause: %0 min/.test(Q.days[4].desc), true);
eq('Pause %: Ist-Tag ohne %', /^Pause: 60 min/.test(Q.days[0].desc), true);
// Folgelauf stabil
let Q2 = A.computeWeek(Q.days.map(d => ({ date: d.date, title: d.title, desc: d.desc, lunch: 60, lunchStart: T(12, 0) })),
  { today: '2026-12-03', mode: 'recalc', nowMin: T(10, 0), state: Q.state });
eq('Pause %: stabil', [Q2.days[4].pause, Q2.days[4].changed], [0, false]);
// "%" entfernt → von Hand, bleibt stehen
Q2 = PW(Q.days[4].title, Q.days[4].desc.replace('Pause: %0', 'Pause: 0'), Q.state);
eq('Pause %: % entfernt bleibt', [Q2.days[4].pause, /^Pause: 0 min/.test(Q2.days[4].desc)], [0, true]);
// Wert geändert (ohne %) → von Hand, gilt auch vor der Mittagspause, Termin wird angepasst
Q2 = PW(Q.days[4].title, Q.days[4].desc.replace('Pause: %0', 'Pause: 30'), Q.state);
eq('Pause %: von Hand 30', [Q2.days[4].pause, A.fmtHM(Q2.days[4].netto), Q2.days[4].lunchTarget], [30, '4:30', 30]);
const Q3 = PW(Q2.days[4].title, Q2.days[4].desc, Q2.state, 30);
eq('Pause %: von Hand bleibt beim Folgelauf', [Q3.days[4].pause, /^Pause: 30 min/.test(Q3.days[4].desc)], [30, true]);
// "%" wieder davor → Skript rechnet wieder
Q2 = PW(Q3.days[4].title, Q3.days[4].desc.replace('Pause: 30', 'Pause: %30'), Q3.state, 30);
eq('Pause %: % davor → wieder berechnet', Q2.days[4].pause, 0);
// "*" fest
Q2 = PW(Q.days[4].title, Q.days[4].desc.replace('Pause: %0', 'Pause: *45'), Q.state);
eq('Pause *: fest', [Q2.days[4].pause, /^Pause: \*45 min/.test(Q2.days[4].desc)], [45, true]);
A.applySettings(FLORIAN);

// Urlaub
A.applySettings(FLORIAN);
const NAMES = A.vacNames('florian.zahn@example.com');
eq('Urlaub: Name aus E-Mail', NAMES, ['florian zahn']);
eq('Urlaub: Name im Titel', [A.titleHasName('Florian Zahn (Second Half-Day)', NAMES), A.titleHasName('Florian See', NAMES)], [true, false]);
eq('Urlaub: ganztags', A.classifyVacation('Florian Zahn', NAMES), { half: false, part: '', label: 'Urlaub' });
eq('Urlaub: 2. Hälfte', A.classifyVacation('Florian Zahn (Second Half-Day)', NAMES), { half: true, part: 'Nachmittag', label: 'Urlaub' });
eq('Urlaub: 1. Hälfte', A.classifyVacation('Florian Zahn (First Half-Day)', NAMES).part, 'Vormittag');
eq('Urlaub: Feiertag', A.classifyVacation('Tag der deutschen Einheit', NAMES).label, 'Tag der deutschen Einheit');
const VW = (fri, extra) => [
  { date: '2026-12-07', title: 'Florian 07:00 - 16:00', desc: TEMPLATE },
  { date: '2026-12-08', title: 'Florian 07:00 - 16:00', desc: TEMPLATE },
  { date: '2026-12-09', title: 'Florian 07:00 - %16:00', desc: TEMPLATE },
  { date: '2026-12-10', title: 'Florian 07:00 - %16:00', desc: TEMPLATE },
  { date: '2026-12-11', title: fri || 'Florian 07:00 - %16:00', desc: (extra || TEMPLATE) },
];
const FULL = { '2026-12-11': { half: false, part: '', label: 'Urlaub' } };
let V = A.computeWeek(VW(), { today: '2026-12-08', mode: 'recalc', state: null, vacation: FULL });
eq('Urlaub: Titel ganztags', V.days[4].title, '🏝️ Florian Urlaub');
eq('Urlaub: Wochensoll 32', A.fmtHM(V.days[0].soll), '32:00');
eq('Urlaub: Do bekommt Rest 8:00', V.days[3].title, 'Florian 07:00 - %16:00');
eq('Urlaub: Tag Netto 0', A.fmtHM(V.days[4].netto), '0:00');
// Folgelauf stabil
let V2 = A.computeWeek(V.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc })), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: FULL });
eq('Urlaub: stabil', V2.days.map(d => d.changed), [false, false, false, false, false]);
// Zusatz am Urlaubstag zählt, die übrigen Tage werden kürzer
V2 = A.computeWeek(V.days.map((d, i) => ({ date: d.date, title: d.title, desc: i === 4 ? d.desc.replace('Zusatz: 0', 'Zusatz: 120') : d.desc })), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: FULL });
eq('Urlaub: Zusatz zählt', [A.fmtHM(V2.days[4].netto), V2.days[3].title], ['2:00', 'Florian 07:00 - %14:00']);
// Stunden von–bis am Urlaubstag
V2 = A.computeWeek(VW('🏝️ Florian Urlaub 10:00-12:00', V.days[4].desc), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: FULL });
eq('Urlaub: von–bis zählt', [V2.days[4].title, A.fmtHM(V2.days[4].netto)], ['🏝️ Florian Urlaub 10:00 - 12:00', '2:00']);
// Urlaub gestrichen → ursprünglicher Titel
V2 = A.computeWeek(VW(V.days[4].title, V.days[4].desc), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: {} });
eq('Urlaub gestrichen', [V2.days[4].title, A.fmtHM(V2.days[4].soll)], ['Florian 07:00 - %16:00', '40:00']);
// Halbtags: Tagessoll 4:00, keine Pause (unter 4 h-Regel: FLORIAN ab 4:00 → Pause), Titel mit Zusatz
const HALF = { '2026-12-10': { half: true, part: 'Vormittag', label: 'Urlaub' } };
V = A.computeWeek(VW(), { today: '2026-12-08', mode: 'recalc', state: null, vacation: HALF });
eq('Halbtags: Titel', V.days[3].title, 'Florian 07:00 - %12:00 - 🏝️ Vormittag frei');
eq('Halbtags: Wochensoll 36', A.fmtHM(V.days[0].soll), '36:00');
V2 = A.computeWeek(V.days.map(d => ({ date: d.date, title: d.title, desc: d.desc })), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: HALF });
eq('Halbtags: stabil', V2.days.map(d => d.changed), [false, false, false, false, false]);
V2 = A.computeWeek(V.days.map(d => ({ date: d.date, title: d.title, desc: d.desc })), { today: '2026-12-08', mode: 'recalc', state: V.state, vacation: {} });
eq('Halbtags gestrichen', V2.days[3].title, 'Florian 07:00 - %16:00');


// Mehrere Pausen: "Pause: 35 + 10 min" → 45, Ausgabe "35 + 10 = 45"
eq('Pausensumme parse', A.parseDescription('Pause: 35 + 10 min\nNetto: h').pause, 45);
eq('Pausensumme mit Ergebnis', A.parseDescription('Pause: 35 + 10 = 45 min').pause, 45);
eq('Pausensumme Einheiten', A.parseDescription('Pause: 30 min + 1:15 h').pause, 105);
eq('Pausensumme dreifach', A.parseDescription('Pause: 20 + 10 + 5').pause, 35);
eq('Pausensumme ungültig', A.parseDescription('Pause: 35 + x min').pause, null);
const PS = { Name: 'Florian', Arbeitstage: { Mo: '8:00', Di: '8:00', Mi: '8:00', Do: '8:00', Fr: '8:00' }, Pause: 60, PauseAbTagessoll: '4:00', Mittagspausentermin: 'Mittagspause' };
A.applySettings(PS);
const psw = [
  { date: '2026-12-07', title: 'Florian 07:00 - 16:00', desc: TEMPLATE.replace('Pause: 60 min', 'Pause: 35 + 10 min') },
  { date: '2026-12-08', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, seriesTitle: SER },
  { date: '2026-12-09', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, seriesTitle: SER },
  { date: '2026-12-10', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, seriesTitle: SER },
  { date: '2026-12-11', title: 'Florian 07:00 - 16:00', desc: TEMPLATE, seriesTitle: SER },
];
let PR = A.computeWeek(psw, { today: '2026-12-08', mode: 'recalc', state: null });
eq('Pausensumme Ausgabe', PR.days[0].desc.split('\n')[0], 'Pause: 35 + 10 = 45 min');
eq('Pausensumme Netto', A.fmtHM(PR.days[0].netto), '8:15');
let PR2 = A.computeWeek(PR.days.map(d => ({ date: d.date, title: d.title, desc: d.desc, seriesTitle: SER })), { today: '2026-12-08', mode: 'recalc', state: PR.state });
eq('Pausensumme stabil', PR2.days[0].desc.split('\n')[0], 'Pause: 35 + 10 = 45 min');

// Wochensoll explizit (z. B. 38,5 h bei 5 × 8 h Plan)
A.applySettings({ Name: 'Ben', Wochensoll: '38,5' });
eq('Wochensoll explizit', A.fmtHM(A.defaultWeekSoll()), '38:30');

// ---------- Netto "-" (frei) und Netto mit "%" ----------
A.applySettings(FLORIAN);
const nfW = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']
  .map(date => ({ date, title: 'Florian 07:00 - 16:00', desc: TEMPLATE }));
const nfKeep = res => res.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
const nfLine = d => d.desc.split('\n')[1];
const nfRun = (w, state, today) => A.computeWeek(w, { today: today || '2027-01-04', mode: 'recalc', nowMin: T(8, 0), state });
const NF1 = nfRun(nfW, null);
eq('Netto berechnet mit %', nfLine(NF1.days[4]), 'Netto: %8:00 h');
let nfX = nfKeep(NF1);
nfX[2].desc = nfX[2].desc.replace('Netto: %8:00 h', 'Netto: - h');
let NF2 = nfRun(nfX, NF1.state);
eq('frei: Netto bleibt -', nfLine(NF2.days[2]), 'Netto: - h');
eq('frei: Wochensoll 32', NF2.days.map(d => A.fmtHM(d.soll)), Array(5).fill('32:00'));
eq('frei: Freitag bleibt 8 h', nfLine(NF2.days[4]), 'Netto: %8:00 h');
let NF3 = nfRun(nfKeep(NF2), NF2.state);
eq('frei: stabil', NF3.days.map(d => d.changed), Array(5).fill(false));
nfX = nfKeep(NF3); nfX[2].desc = nfX[2].desc.replace('Netto: - h', 'Netto: % h');
let NF4 = nfRun(nfX, NF3.state);
eq('frei aufgehoben', [nfLine(NF4.days[2]), A.fmtHM(NF4.days[4].soll)], ['Netto: %8:00 h', '40:00']);
// Freitag von Hand (ohne %): bleibt stehen, die Tage davor gleichen aus
nfX = nfKeep(NF1); nfX[4].desc = nfX[4].desc.replace('Netto: %8:00 h', 'Netto: 5:00 h');
let NF5 = nfRun(nfX, NF1.state);
eq('Fr von Hand bleibt', [nfLine(NF5.days[4]), NF5.days[4].title], ['Netto: 5:00 h', 'Florian 07:00 - %13:00']);
eq('Fr von Hand: Do gleicht aus', nfLine(NF5.days[3]), 'Netto: %11:00 h');
let NF6 = nfRun(nfKeep(NF5), NF5.state);
eq('Fr von Hand stabil', NF6.days.map(d => d.changed), Array(5).fill(false));
// nur "%" entfernt: gleicher Wert gilt als von Hand
nfX = nfKeep(NF1); nfX[4].desc = nfX[4].desc.replace('Netto: %8:00 h', 'Netto: 8:00 h'); nfX[0].desc = nfX[0].desc.replace('Netto: %8:00 h', 'Netto: - h');
eq('Fr ohne % wird nicht neu gerechnet', nfLine(nfRun(nfX, NF1.state).days[4]), 'Netto: 8:00 h');
// wieder freigeben mit "%"
nfX = nfKeep(NF6); nfX[4].desc = nfX[4].desc.replace('Netto: 5:00 h', 'Netto: %5:00 h');
eq('Fr mit % wieder berechnet', nfLine(nfRun(nfX, NF6.state).days[4]), 'Netto: %8:00 h');
// Freitag selbst frei: Donnerstag bekommt nichts draufgeschlagen
nfX = nfKeep(NF1); nfX[4].desc = nfX[4].desc.replace('Netto: %8:00 h', 'Netto: - h');
eq('Fr frei: Do bleibt 8 h', nfLine(nfRun(nfX, NF1.state).days[3]), 'Netto: %8:00 h');

// "-" setzt den Titel auf "Name 🏝️", ohne "-" kommt der alte Titel zurück
const FR1 = nfRun(nfX, NF1.state);
eq('Frei: Titel Insel', FR1.days[4].title, 'Florian 🏝️');
const FR2 = nfRun(nfKeep(FR1), FR1.state);
eq('Frei: stabil', FR2.days.map(d => d.changed), Array(5).fill(false));
const back = nfKeep(FR2); back[4].desc = back[4].desc.replace('Netto: - h', 'Netto: % h');
eq('Frei aufgehoben: Titel zurück', nfRun(back, FR2.state).days[4].title, NF1.days[4].title);
const bare = nfKeep(NF1); bare[4].title = 'Florian -';
const FR3 = nfRun(bare, NF1.state);
eq('Titel "-": frei', [FR3.days[4].title, nfLine(FR3.days[4])], ['Florian 🏝️', 'Netto: - h']);

// heute nach Erreichen des Endes: % bleibt, am Folgetag entfällt es
const nfT = A.computeWeek(nfKeep(NF1), { today: '2027-01-04', mode: 'recalc', nowMin: T(20, 0), state: NF1.state });
eq('heute Ist: Netto mit %', nfLine(nfT.days[0]), 'Netto: %8:00 h');
const nfU = nfRun(nfKeep(nfT), nfT.state, '2027-01-05');
eq('Folgetag: % entfernt', [nfLine(nfU.days[0]), nfLine(nfU.days[1])], ['Netto: 8:00 h', 'Netto: %8:00 h']);
eq('Folgetag: stabil', nfRun(nfKeep(nfU), nfU.state, '2027-01-05').days.map(d => d.changed), Array(5).fill(false));

// ---------- Untergrenze durch Termine: der letzte Arbeitstag nimmt weiter den Rest auf ----------
A.applySettings(FLORIAN);
const lbW = [
  ['2026-12-28', 'Florian 06:45 - 18:00', 150, null, []],
  ['2026-12-29', 'Florian 07:00 - %16:00', 110, null, []],
  ['2026-12-30', 'Florian 07:00 - %16:00', 180, null, [[T(15, 0), T(23, 30)]]],
  ['2026-12-31', 'Florian 07:00 - %16:00', 120, T(13, 50), []],
  ['2027-01-01', 'Florian 07:00 - %16:00', null, null, []],
].map(([date, title, lunch, lastEnd, away]) => ({ date, title, desc: TEMPLATE, lunch, lastEnd, away }));
const lbVac = { '2026-12-31': { half: true, part: 'Nachmittag', label: 'Silvester' }, '2027-01-01': { half: false, part: '', label: 'Neujahrstag' } };
const LB = A.computeWeek(lbW, { today: '2026-12-28', mode: 'recalc', nowMin: T(18, 30), state: null, vacation: lbVac });
eq('Termin-Untergrenze: Di normal, Do bekommt den Rest', LB.days.slice(1, 4).map(d => d.title.slice(0, 22).trim()),
  ['Florian 07:00 - %16:50', 'Florian 07:00 - %15:00', 'Florian 07:00 - %15:15']);
eq('Termin-Untergrenze: Woche voll', A.fmtHM(LB.days[3].rest), '0:00');

console.log(fails ? `\n${fails} Fehler` : '\nAlle Tests bestanden');
process.exit(fails ? 1 : 0);
