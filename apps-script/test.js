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

console.log(fails ? `\n${fails} Fehler` : '\nAlle Tests bestanden');
process.exit(fails ? 1 : 0);
