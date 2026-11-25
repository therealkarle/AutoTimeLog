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
const TEMPLATE = 'Pause: 60 min\nNetto: 8:00 h\nWoche:  / 40:00 h\nRest:  h\n\n---\n\nAbzug: 0 min\nZusatz: 0 min';

// Rundung
eq('round 07:08', A.fmtClock(A.roundDownGrid(T(7, 8))), '07:00');
eq('round 07:19', A.fmtClock(A.roundDownGrid(T(7, 19))), '07:15');
eq('round 07:27', A.fmtClock(A.roundDownGrid(T(7, 27))), '07:20');
eq('round 07:52', A.fmtClock(A.roundDownGrid(T(7, 52))), '07:50');
eq('round 07:44', A.fmtClock(A.roundDownGrid(T(7, 44))), '07:40');

// Parser
eq('title legacy', A.parseTitle('Florian 6:30- 17:00'), { start: 390, end: 1020 });
eq('title spaces', A.parseTitle('Florian 08:30 - 16:30'), { start: 510, end: 990 });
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
  { date: '2026-11-25', title: 'Florian 07:00- 16:00', desc: TEMPLATE },
  { date: '2026-11-26', title: 'Florian 07:00- 16:00', desc: TEMPLATE },
  { date: '2026-11-27', title: 'Florian 07:00- 16:00', desc: TEMPLATE },
];
let r = A.computeWeek(week, { today: '2026-11-25', mode: 'start', startMin: A.roundDownGrid(T(7, 23)), state: null });
eq('Mo netto', A.fmtHM(r.days[0].netto), '8:00');
eq('Di netto (Pause 0 aus Alttext)', A.fmtHM(r.days[1].netto), '8:00');
eq('Mi Titel', r.days[2].title, 'Florian 07:20-16:20');
eq('Mi Woche/Rest', [A.fmtHM(r.days[2].woche), A.fmtHM(r.days[2].rest)], ['24:00', '16:00']);
eq('Do unverändert Ist leer', r.days[3].woche, null);
console.log('\n--- Beschreibung Mi ---\n' + r.days[2].desc + '\n---');
console.log('--- Beschreibung Mo (Alttext als Notiz) ---\n' + r.days[0].desc + '\n---');

// Freitag mit WocheBisher 37:30 → TagSoll 2:30, keine Pause
const fri = [
  { date: '2026-11-30', title: 'Florian 07:00-17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-01', title: 'Florian 07:00-17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-02', title: 'Florian 07:00-17:30', desc: TEMPLATE.replace('60 min', '30 min') }, // 10:00
  { date: '2026-12-03', title: 'Florian 07:00-15:00', desc: TEMPLATE.replace('60 min', '30 min') }, // 7:30
  { date: '2026-12-04', title: 'Florian 07:00-16:00', desc: TEMPLATE },
];
r = A.computeWeek(fri, { today: '2026-12-04', mode: 'start', startMin: T(7, 0), state: null });
eq('Fr Titel', r.days[4].title, 'Florian 07:00-09:30');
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

// Idempotenz: zweiter Lauf ändert nichts
const w6 = r4.days.map(d => ({ date: d.date, title: d.title, desc: d.desc }));
const r5 = A.computeWeek(w6, { today: '2026-11-26', mode: 'recalc', state: r4.state });
eq('keine Änderung beim 2. Lauf', r5.days.map(d => d.changed), [false, false, false, false, false]);

// ---------- Mittagspausentermin ----------
const lw = [
  { date: '2026-12-07', title: 'Florian 08:00-17:00', desc: TEMPLATE, lunch: 80 },  // Vergangenheit ohne Abgleich
  { date: '2026-12-08', title: 'Florian 07:00-16:00', desc: TEMPLATE, lunch: 45 },  // heute
  { date: '2026-12-09', title: 'Florian 07:00-16:00', desc: TEMPLATE, lunch: 60 },
  { date: '2026-12-10', title: 'Florian 07:00-16:00', desc: TEMPLATE, lunch: null },
];
let L = A.computeWeek(lw, { today: '2026-12-08', mode: 'start', startMin: T(7, 0), state: null });
eq('Lunch: Vortag ohne Abgleich bleibt 60', A.parseDescription(L.days[0].desc).pause, 60);
eq('Lunch: Vortag Termin unangetastet', L.days[0].lunchTarget, null);
eq('Lunch: heute Pause aus Termin 45', A.parseDescription(L.days[1].desc).pause, 45);
eq('Lunch: heute Ende 07:00+8h+45', L.days[1].title, 'Florian 07:00-15:45');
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
lw3[1].desc = lw3[1].desc.replace('Pause: 45 min', 'Pause: 90 min');
let L3 = A.computeWeek(lw3, { today: '2026-12-08', mode: 'recalc', state: L2.state });
eq('Lunch: Formular 90 → Termin 90', L3.days[1].lunchTarget, 90);
eq('Lunch: Formular 90 → Netto 7:15 (Titel 07:00-15:45)', A.fmtHM(L3.days[1].netto), '7:15');
// Folgelauf mit angepasstem Termin: stabil
let lw4 = L3.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: i === 1 ? 90 : lw3[i].lunch }));
let L4 = A.computeWeek(lw4, { today: '2026-12-08', mode: 'recalc', state: L3.state });
eq('Lunch: stabil', L4.days.map(d => [d.changed, d.lunchTarget]), [[false, null], [false, null], [false, null], [false, null]]);
// Vortag mit Abgleichstand: Formular-Änderung passt Termin an
let lw5 = L4.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: lw4[i].lunch }));
lw5[0].desc = lw5[0].desc.replace('Pause: 60 min', 'Pause: 70 min');
let L5 = A.computeWeek(lw5, { today: '2026-12-09', mode: 'recalc', state: L4.state });
eq('Lunch: Vortag Formular 70 → Termin 70', L5.days[0].lunchTarget, 70);

// Kurzer Tag (Tagessoll < 4 h): Pause 0, Termin bleibt, Folgelauf stabil
const sw = [0, 1, 2, 3].map(i => ({ date: A.addDays('2026-12-14', i), title: 'Florian 07:00-17:00', desc: TEMPLATE.replace('60 min', '0 min'), lunch: 60 }));
sw.push({ date: '2026-12-18', title: 'Florian 07:00-16:00', desc: TEMPLATE, lunch: 60 });
let S = A.computeWeek(sw, { today: '2026-12-18', mode: 'start', startMin: T(7, 0), state: null });
eq('Kurztag: Pause 0', A.parseDescription(S.days[4].desc).pause, 0);
eq('Kurztag: Termin unverändert', S.days[4].lunchTarget, null);
let sw2 = S.days.map((d, i) => ({ date: d.date, title: d.title, desc: d.desc, lunch: 60 }));
let S2 = A.computeWeek(sw2, { today: '2026-12-18', mode: 'recalc', state: S.state });
eq('Kurztag: Folgelauf Pause bleibt 0', A.parseDescription(S2.days[4].desc).pause, 0);

console.log(fails ? `\n${fails} Fehler` : '\nAlle Tests bestanden');
process.exit(fails ? 1 : 0);
