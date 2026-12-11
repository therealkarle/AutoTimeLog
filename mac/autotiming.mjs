#!/usr/bin/env node
/*
 * AutoTiming für macOS. Gegenstück zu den PowerShell-Skripten unter Windows, gleiche Web-App, gleiche config.json.
 * Aufruf über run.sh (sucht Node.js) bzw. die .command-Dateien:
 *   setup [--verknuepfen]                Ersteinrichtung inkl. eigenem Apps-Script-Projekt (Setup-AutoTiming)
 *   install [--unattended] [--ohne-aufgabe] [--webapp URL --token T] [--kein-pause] [--uninstall]
 *                                        Einrichtungsassistent (Install-AutoTiming)
 *   start [--trigger X] [--force]        Ersten Rechnerstart des Tages melden (Start-AutoTiming)
 *   update [--week yyyy-mm-dd] [--geplant]  Woche neu berechnen (Update-AutoTiming)
 *   plan [--wochen N] [--beginn hh:mm] [--ohne-serie] [--ja] [--kein-pause]  (Termine-Planen)
 *   abgleich [--quelle Mittagspause|Tagestermin|Neuere] [--wochen N] [--ja]  (Abgleich-Mittagspause)
 *   aktualisierung [--zeiten "09:00,13:00"] [--entfernen]  Feste Uhrzeiten (Einrichten-Aktualisierung)
 *   upgrade [--geplant] [--force]        Neueste Version aus den GitHub-Releases (Upgrade-AutoTiming)
 *   selftest                             Interne Prüfungen ohne Netz (für CI)
 * Benötigt Node.js ab Version 20 (fetch). Installiert wird nach ~/Library/Application Support/AutoTiming.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();
const DATA_DIR = process.env.AUTOTIMING_DATA || path.join(HOME, 'Library', 'Application Support', 'AutoTiming');
const DEFAULT_REPO = 'therealkarle/AutoTimeLog';
const TOOLS_DIR = path.join(DATA_DIR, 'tools');
const GAS_DIR = path.join(DATA_DIR, 'gas');
const CLASP_VERSION = '3.4.1';
const CLASP_JS = path.join(TOOLS_DIR, 'clasp', 'node_modules', '@google', 'clasp', 'build', 'src', 'index.js');
const CLASP_AUTH = path.join(HOME, '.clasprc.json');
const API_SETTINGS_URL = 'https://script.google.com/home/usersettings';
const LAUNCH_DIR = path.join(HOME, 'Library', 'LaunchAgents');
const LABEL_START = 'io.github.therealkarle.autotiming.start';
const LABEL_UPDATE = 'io.github.therealkarle.autotiming.aktualisierung';
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/* ---------- Ausgabe und Eingabe ---------- */

const C = { cyan: '\x1b[36m', green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m', off: '\x1b[0m' };
const tty = process.stdout.isTTY;
function say(text = '', color) { console.log(color && tty ? C[color] + text + C.off : text); }

let rl = null;
async function ask(prompt) {
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return (await rl.question(prompt + ': ')).trim();
}
async function waitEnter(text = 'Enter zum Schließen') { if (process.stdin.isTTY) await ask(text); }
function closeInput() { if (rl) { rl.close(); rl = null; } }

function table(rows, cols) {
  if (!rows.length) return;
  const w = cols.map(([h, f]) => Math.max(h.length, ...rows.map(r => String(f(r) ?? '').length)));
  const line = vals => vals.map((v, i) => String(v ?? '').padEnd(w[i])).join('  ').trimEnd();
  say(line(cols.map(c => c[0])));
  say(line(w.map(n => '-'.repeat(n))));
  for (const r of rows) say(line(cols.map(([, f]) => f(r))));
  say();
}

/* ---------- Dateien, Konfiguration, Log ---------- */

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function readText(f) { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } }
function writeText(f, t) { mkdirp(path.dirname(f)); fs.writeFileSync(f, t, 'utf8'); }

function readConfig(dir = DATA_DIR) {
  const t = readText(path.join(dir, 'config.json'));
  if (t === null) return null;
  return JSON.parse(t.replace(/^\uFEFF/, ''));
}
function saveConfig(cfg, dir = DATA_DIR) { writeText(path.join(dir, 'config.json'), JSON.stringify(cfg, null, 2)); }

// Schreibtisch-Verknüpfung (Symlink) auf Kalender-Aktualisieren.command anlegen oder entfernen
function setDesktopLink(on, verbose) {
  const link = path.join(os.homedir(), 'Desktop', 'AutoTiming - Kalender aktualisieren.command');
  try {
    let exists = false;
    try { fs.lstatSync(link); exists = true; } catch { /* fehlt */ }
    if (on) {
      if (exists) fs.unlinkSync(link);
      fs.symlinkSync(path.join(DATA_DIR, 'Kalender-Aktualisieren.command'), link);
      if (verbose) say(`Schreibtisch-Verknüpfung angelegt: ${link}`, 'green');
    } else if (exists) {
      fs.unlinkSync(link);
      say('Schreibtisch-Verknüpfung entfernt.');
    }
  } catch (e) { say(`Schreibtisch-Verknüpfung nicht möglich: ${e.message}`, 'yellow'); }
}

function pad(n) { return String(n).padStart(2, '0'); }
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function today(d = new Date()) { return stamp(d).slice(0, 10); }
/* Ortszeit mit Offset wie PowerShell "yyyy-MM-ddTHH:mm:sszzz", z. B. 2026-11-26T07:23:10+01:00 */
function isoLocal(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return stamp(d).replace(' ', 'T') + `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
function log(tag, msg) {
  mkdirp(DATA_DIR);
  fs.appendFileSync(path.join(DATA_DIR, 'autotiming.log'), `${stamp()} [${tag}] ${msg}\n`, 'utf8');
}

function getVersion(dir) {
  const t = readText(path.join(dir, 'VERSION'));
  const m = t && t.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  return m ? m.slice(1).map(Number) : [0, 0, 0];
}
function cmpVersion(a, b) { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
function fmtVersion(v) { return v.join('.'); }

/*
 * Paketaufbau: im Repo/Release liegt dieses Skript in <Paket>/mac, Code.gs in <Paket>/apps-script.
 * Installiert liegen beide flach in DATA_DIR (Skripte direkt, apps-script/ daneben).
 */
function packageRoot(dir = SCRIPT_DIR) {
  if (path.basename(dir) === 'mac' && fs.existsSync(path.join(dir, '..', 'apps-script', 'Code.gs'))) return path.resolve(dir, '..');
  return dir;
}

/* Kopiert die Programmdateien eines Pakets nach DATA_DIR. Nutzerdaten bleiben unberührt. */
function copyFiles(root, macDir, target = DATA_DIR) {
  mkdirp(path.join(target, 'apps-script'));
  for (const f of fs.readdirSync(macDir)) {
    const src = path.join(macDir, f);
    if (!fs.statSync(src).isFile() || f === 'config.json') continue;
    fs.copyFileSync(src, path.join(target, f));
    if (/\.(sh|command|mjs)$/.test(f)) fs.chmodSync(path.join(target, f), 0o755);
  }
  for (const f of ['VERSION', 'LICENSE', 'README.md', 'FORMULAR.md', 'config.example.json']) {
    if (fs.existsSync(path.join(root, f)) && root !== target) fs.copyFileSync(path.join(root, f), path.join(target, f));
  }
  for (const f of ['Code.gs', 'appsscript.json']) {
    const src = path.join(root, 'apps-script', f);
    if (fs.existsSync(src) && path.resolve(src) !== path.resolve(target, 'apps-script', f)) fs.copyFileSync(src, path.join(target, 'apps-script', f));
  }
}

/* ---------- Web-App ---------- */

async function api(cfg, payload, timeoutSec = 60) {
  const body = { token: cfg.Token };
  if (cfg.Einstellungen) body.settings = cfg.Einstellungen;
  Object.assign(body, payload);
  return postJson(cfg.WebAppUrl, body, timeoutSec);
}
async function postJson(url, body, timeoutSec = 60) {
  const res = await fetch(url, {
    method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(timeoutSec * 1000),
    headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}
function formatError(res) {
  if (typeof res === 'string') return 'Web-App antwortet nicht mit JSON. Meist fehlt die Google-Berechtigung: im Apps-Script-Editor die Funktion "einrichten" ausführen und Zugriff erlauben.';
  if (res.error === 'settings') return 'Einstellungen ungültig: ' + (res.details || []).join('; ');
  if (res.error === 'unauthorized') return 'Token passt nicht zur Web-App (config.json prüfen).';
  return String(res.error);
}
const sleep = s => new Promise(r => setTimeout(r, s * 1000));

/* ---------- Argumente ---------- */

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2);
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}

/* ---------- launchd ---------- */

function uid() { return process.getuid ? process.getuid() : 0; }
function plistEscape(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function plist(label, args, extra) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${args.map(a => `    <string>${plistEscape(a)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key><string>${plistEscape(DATA_DIR)}</string>
  <key>ProcessType</key><string>Background</string>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>${plistEscape(path.join(DATA_DIR, 'launchd.err.log'))}</string>
${extra}
</dict>
</plist>
`;
}
function plistPath(label) { return path.join(LAUNCH_DIR, label + '.plist'); }
function launchctl(...args) { return spawnSync('/bin/launchctl', args, { encoding: 'utf8' }); }
function loadAgent(label, content) {
  mkdirp(LAUNCH_DIR);
  const p = plistPath(label);
  launchctl('bootout', `gui/${uid()}`, p);
  writeText(p, content);
  const r = launchctl('bootstrap', `gui/${uid()}`, p);
  if (r.status !== 0) throw new Error(`launchctl bootstrap ${label}: ${(r.stderr || r.stdout || '').trim()}`);
}
function removeAgent(label) {
  const p = plistPath(label);
  if (!fs.existsSync(p)) return false;
  launchctl('bootout', `gui/${uid()}`, p);
  fs.unlinkSync(p);
  return true;
}
function agentTimes(label) {
  const t = readText(plistPath(label));
  if (!t) return [];
  const out = [];
  const re = /<key>Hour<\/key>\s*<integer>(\d+)<\/integer>\s*<key>Minute<\/key>\s*<integer>(\d+)<\/integer>/g;
  let m;
  while ((m = re.exec(t))) out.push(`${pad(m[1])}:${pad(m[2])}`);
  return [...new Set(out)].sort();
}

/*
 * Start-Aufgabe: launchd kennt keine Auslöser für Entsperren oder Aufwachen. run.sh läuft deshalb bei
 * Anmeldung und danach jede Minute, beendet sich aber sofort, wenn heute schon gemeldet wurde oder
 * niemand am Rechner ist (Leerlauf > 2 min). So zählt die erste Aktivität des Tages, auch nach Ruhezustand.
 */
function installStartAgent() {
  loadAgent(LABEL_START, plist(LABEL_START, ['/bin/zsh', path.join(DATA_DIR, 'run.sh'), 'tick'],
    '  <key>RunAtLoad</key><true/>\n  <key>StartInterval</key><integer>60</integer>'));
}
function installUpdateAgent(times) {
  const dicts = times.map(t => {
    const [h, m] = t.split(':').map(Number);
    return `    <dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>${m}</integer></dict>`;
  }).join('\n');
  loadAgent(LABEL_UPDATE, plist(LABEL_UPDATE, ['/bin/zsh', path.join(DATA_DIR, 'run.sh'), 'update', '--geplant'],
    `  <key>StartCalendarInterval</key>\n  <array>\n${dicts}\n  </array>`));
}

/* ---------- start ---------- */

async function cmdStart(o) {
  const trigger = o.trigger || 'Manuell';
  const tick = trigger === 'PC-Start';
  const stateFile = path.join(DATA_DIR, 'last.txt');
  const pendingFile = path.join(DATA_DIR, 'pending.txt');
  const failFile = path.join(DATA_DIR, 'start-fail.txt');
  const now = new Date();
  const day = today(now);
  if (!o.force && (readText(stateFile) || '').trim() === day) return 0;

  const cfg = readConfig();
  if (!cfg) { log(trigger, `config.json fehlt in ${DATA_DIR}. Einrichtung ausführen.`); return 1; }

  // Erste Aktivität des Tages festhalten, damit Wiederholungen (z. B. Netz nach dem Aufwachen noch weg) dieselbe Zeit melden
  let ts = isoLocal(now);
  if (tick) {
    const p = (readText(pendingFile) || '').trim();
    if (p.startsWith(day + 'T')) ts = p; else writeText(pendingFile, ts);
  }
  const payload = { action: 'start', ts, trigger };
  const maxTries = tick ? 3 : 5;
  let lastErr = '';
  // Im Minutentakt Fehler höchstens alle 30 Minuten ins Log schreiben
  const failLog = msg => {
    if (tick) {
      try { if (Date.now() - fs.statSync(failFile).mtimeMs < 30 * 60 * 1000) return; } catch { }
      writeText(failFile, isoLocal());
    }
    log(trigger, msg);
  };
  for (let i = 1; i <= maxTries; i++) {
    try {
      const res = await api(cfg, payload);
      if (res && res.ok) {
        writeText(stateFile, day + '\n');
        fs.rmSync(pendingFile, { force: true });
        fs.rmSync(failFile, { force: true });
        if (res.status === 'started') log(trigger, `Start gesetzt: roh ${res.raw} -> ${res.start}${res.created ? ' (Tagestermin neu angelegt)' : ''}`);
        else if (res.status === 'already_set') log(trigger, 'Heute bereits gesetzt (Server).');
        else if (res.status === 'no_event') log(trigger, 'Kein Arbeitstag laut Einstellungen und kein Tagestermin vorhanden.');
        else log(trigger, `Status: ${res.status}`);
        startUpgradeCheck(cfg, trigger);
        return 0;
      }
      failLog(`Fehler vom Server: ${formatError(res)}`);
      if (res && (res.error === 'unauthorized' || res.error === 'settings')) return 1;
    } catch (e) {
      lastErr = e.message;
      if (!tick) log(trigger, `Versuch ${i}/${maxTries} fehlgeschlagen: ${e.message}`);
    }
    if (i < maxTries) await sleep(tick ? 20 : 60);
  }
  if (tick && lastErr) failLog(`Web-App nicht erreichbar (${lastErr}), neuer Versuch jede Minute, Startzeit ${ts} bleibt.`);
  return 1;
}

function startUpgradeCheck(cfg, trigger) {
  if (cfg.AutoUpdate === false || trigger === 'Test') return;
  try {
    const p = spawn(process.execPath, [path.join(SCRIPT_DIR, 'autotiming.mjs'), 'upgrade', '--geplant'],
      { detached: true, stdio: 'ignore', cwd: DATA_DIR });
    p.unref();
  } catch (e) { log(trigger, `Update-Prüfung nicht gestartet: ${e.message}`); }
}

/* ---------- update ---------- */

async function cmdUpdate(o) {
  const cfg = readConfig();
  if (!cfg) {
    const msg = `config.json fehlt in ${DATA_DIR}. Einrichtung ausführen.`;
    if (o.geplant) log('Aktualisierung', msg); else say(msg, 'red');
    return 1;
  }
  const payload = { action: 'recalc' };
  if (typeof o.week === 'string') payload.week = o.week;
  if (o.geplant) {
    for (let i = 1; i <= 3; i++) {
      try {
        const res = await api(cfg, payload, 120);
        if (res && res.ok) {
          const n = (res.week || []).filter(d => d.changed).length;
          log('Aktualisierung', `Woche ab ${res.monday} neu berechnet, ${n} Termin(e) geändert.`);
          return 0;
        }
        log('Aktualisierung', `Fehler vom Server: ${formatError(res)}`);
        return 1;
      } catch (e) {
        log('Aktualisierung', `Versuch ${i}/3 fehlgeschlagen: ${e.message}`);
        if (i < 3) await sleep(60);
      }
    }
    return 1;
  }
  const res = await api(cfg, payload, 120);
  if (!res || !res.ok) { say('Fehler: ' + formatError(res), 'red'); await waitEnter(); return 1; }
  say(`Woche ab ${res.monday}`);
  table(res.week || [], [['date', r => r.date], ['title', r => r.title], ['netto', r => r.netto], ['woche', r => r.woche],
    ['soll', r => r.soll], ['rest', r => r.rest], ['geändert', r => r.changed ? 'ja' : '']]);
  if (typeof o.week !== 'string') await waitEnter();
  return 0;
}

/* ---------- install (Einrichtungsassistent) ---------- */

function prop(obj, p) {
  for (const k of p.split('.')) {
    if (obj === null || obj === undefined || typeof obj !== 'object' || !(k in obj)) return undefined;
    obj = obj[k];
  }
  return obj === null || obj === undefined || obj === '' ? undefined : obj;
}

async function readValue(prompt, def, pattern, hint = '') {
  for (;;) {
    const shown = def !== undefined && def !== null && String(def) !== '' ? ` [${def}]` : '';
    let v = await ask(prompt + shown);
    if (v === '') v = def === undefined || def === null ? '' : String(def);
    if (v === '' && pattern && !pattern.test('')) { say('  Bitte einen Wert eingeben.', 'yellow'); continue; }
    if (pattern && !pattern.test(v)) { say(`  Ungültig. ${hint}`, 'yellow'); continue; }
    return v;
  }
}

async function cmdInstall(o) {
  if (o.uninstall) {
    say(removeAgent(LABEL_START) ? 'Start-Aufgabe entfernt.' : 'Keine Start-Aufgabe vorhanden.');
    say(`Dateien liegen weiter in ${DATA_DIR}.`);
    return 0;
  }
  const root = packageRoot();
  const existing = readConfig(DATA_DIR);
  const tplPath = typeof o.vorlage === 'string' ? o.vorlage : path.join(root, 'config.example.json');
  const tplText = readText(tplPath);
  const template = tplText ? JSON.parse(tplText.replace(/^\uFEFF/, '')) : null;
  const def = (p, fb) => { let v = prop(existing, p); if (v === undefined) v = prop(template, p); return v === undefined ? fb : v; };

  let url = def('WebAppUrl', '');
  if (/DEINE_DEPLOYMENT_ID/.test(url)) url = '';
  let token = def('Token', '');
  if (/TOKEN_AUS/.test(token)) token = '';
  const preset = typeof o.webapp === 'string' && typeof o.token === 'string';
  if (typeof o.webapp === 'string') url = o.webapp;
  if (typeof o.token === 'string') token = o.token;
  let autoUpdate = Boolean(def('AutoUpdate', true));
  // Ohne gespeicherte Wahl (Altinstallation) fragt erst der nächste interaktive Lauf; unbeaufsichtigt bleibt der Schreibtisch unberührt.
  let desktopLink = existing && 'Desktopverknuepfung' in existing ? Boolean(existing.Desktopverknuepfung) : null;

  const s = {
    Name: def('Einstellungen.Name', ''),
    Arbeitstage: {},
    Wochensoll: def('Einstellungen.Wochensoll', ''),
    Pause: def('Einstellungen.Pause', 60),
    PauseAbTagessoll: def('Einstellungen.PauseAbTagessoll', '6:00'),
    PauseUm: String(def('Einstellungen.PauseUm', '')),
    MindestzeitNachPause: Number(def('Einstellungen.MindestzeitNachPause', 30)),
    Mittagspausentermin: def('Einstellungen.Mittagspausentermin', 'Mittagspause'),
    MittagspauseImTitel: def('Einstellungen.MittagspauseImTitel', 'irgendwo'),
    Rundung: def('Einstellungen.Rundung', '0,10,15,20,30,40,45,50'),
    TermineAnlegen: Boolean(def('Einstellungen.TermineAnlegen', true)),
    EndeNachTerminen: Boolean(def('Einstellungen.EndeNachTerminen', true)),
    TermineBis: String(def('Einstellungen.TermineBis', '18:00')),
    Urlaubskalender: String(def('Einstellungen.Urlaubskalender', '')),
    UrlaubName: String(def('Einstellungen.UrlaubName', '')),
  };
  const std = { Mo: '8:00', Di: '8:00', Mi: '8:00', Do: '8:00', Fr: '8:00', Sa: '0', So: '0' };
  for (const d of DAYS) s.Arbeitstage[d] = String(def(`Einstellungen.Arbeitstage.${d}`, std[d]));

  if (!o.unattended) {
    say();
    say('AutoTiming einrichten', 'cyan');
    say('Enter übernimmt den Wert in eckigen Klammern.');
    say();
    say('1) Verbindung zur eigenen Web-App (aus dem Apps-Script-Projekt, siehe README)', 'cyan');
    if (preset) say('Web-App-URL und Token vom Setup übernommen.');
    else {
      url = await readValue('Web-App-URL', url, /^https:\/\/script\.google\.com\/.+\/exec$/, 'Erwartet: https://script.google.com/macros/s/…/exec');
      const t = await ask('Token' + (token ? ` [${token.slice(0, 4)}… (Enter = behalten)]` : ''));
      if (t) token = t;
      while (!token) token = await ask('Token (aus der Funktion einrichten)');
    }
    say();
    say('2) Arbeitszeitmodell', 'cyan');
    s.Name = await readValue('Name im Termintitel (z. B. Vorname)', s.Name, /^[^\d:]+$/, 'Ohne Ziffern und Doppelpunkt.');
    say('Sollstunden je Wochentag: 8:00 = ganzer Tag, 4:00 = halber Tag, 0 = frei');
    const hour = /^(0|\d{1,2}([:.,]\d{1,2})?)$/;
    const toMin = (h) => {
      const v = String(h).replace(',', '.');
      const m = v.match(/^(\d+):(\d+)$/);
      return m ? Number(m[1]) * 60 + Number(m[2]) : Math.round(Number(v) * 60);
    };
    const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr'];
    const simple = new Set(WD.map((d) => toMin(s.Arbeitstage[d]))).size === 1 && toMin(s.Arbeitstage.Sa) === 0 && toMin(s.Arbeitstage.So) === 0;
    if (/^[jJ]/.test(await readValue('Mo–Fr gleiche Stunden, Sa und So frei? (j/n)', simple ? 'j' : 'n', /^[jJnN]/))) {
      const h = await readValue('  Mo–Fr je', s.Arbeitstage.Mo, hour, 'Beispiele: 8:00, 7,5, 4');
      for (const d of WD) s.Arbeitstage[d] = h;
      s.Arbeitstage.Sa = '0';
      s.Arbeitstage.So = '0';
    } else {
      for (const d of DAYS) s.Arbeitstage[d] = await readValue(`  ${d}`, s.Arbeitstage[d], hour, 'Beispiele: 8:00, 7,5, 4, 0');
    }
    let sum = 0;
    for (const d of DAYS) sum += toMin(s.Arbeitstage[d]);
    const sumText = `${Math.floor(sum / 60)}:${pad(sum % 60)}`;
    say(`  Summe: ${sumText} h`);
    const ws = await readValue('Wochensoll (Enter = Summe)', s.Wochensoll || sumText, /^\d{1,2}([:.,]\d{1,2})?$/, 'Beispiel: 38,5 oder 38:30');
    s.Wochensoll = toMin(ws) === sum ? '' : ws;
    s.Pause = Number(await readValue('Standardpause in Minuten (ohne Mittagspausentermin)', s.Pause, /^\d{1,3}$/, 'Minuten als Zahl.'));
    say('Pause nach Uhrzeit: Wer vor der Mittagspause fertig ist, hat keine Pause.');
    say('  hh:mm = feste Uhrzeit, termin = Beginn des Mittagspausentermins, termin 12:00 = Termin, sonst 12:00, - = nach Tagessoll');
    const pu = await readValue('Mittagspause um', s.PauseUm || '-', /^(-|\d{1,2}:\d{2}|termin([ ,]+\d{1,2}:\d{2})?)$/, 'Beispiele: 12:00, termin, termin 12:00, -');
    s.PauseUm = pu === '-' ? '' : pu;
    if (s.PauseUm) s.MindestzeitNachPause = Number(await readValue('Mindestarbeitszeit nach der Pause in Minuten (darunter keine Pause, 0 = aus)', s.MindestzeitNachPause, /^\d{1,3}$/, 'Minuten als Zahl, z. B. 30.'));
    if (!s.PauseUm || /^termin$/.test(s.PauseUm)) s.PauseAbTagessoll = await readValue('Pause erst ab Tagessoll von (Stunden)', s.PauseAbTagessoll, hour, 'Beispiel: 6:00');
    s.Mittagspausentermin = await readValue('Titel des Mittagspausentermins im Kalender ("-" = nicht verwenden)', s.Mittagspausentermin);
    if (s.Mittagspausentermin === '-') s.Mittagspausentermin = '';
    else s.MittagspauseImTitel = await readValue('Mittagspausentermin erkennen: irgendwo im Titel oder nur am Titelanfang? (irgendwo/anfang)', s.MittagspauseImTitel, /^(irgendwo|anfang)$/, 'irgendwo oder anfang');
    s.Rundung = await readValue('Startzeit abrunden auf Minuten (Liste oder Schritt, z. B. 15)', s.Rundung, /^\d{1,2}([,; ]+\d{1,2})*$/, 'Beispiel: 0,15,30,45 oder 15');
    s.TermineAnlegen = /^[jJ]/.test(await readValue('Tagestermin an Arbeitstagen automatisch anlegen? (j/n)', s.TermineAnlegen ? 'j' : 'n', /^[jJnN]/));
    s.EndeNachTerminen = /^[jJ]/.test(await readValue('Ende nie vor dem Ende des letzten Kalendertermins des Tages? (j/n)', s.EndeNachTerminen ? 'j' : 'n', /^[jJnN]/));
    if (s.EndeNachTerminen) s.TermineBis = await readValue('Dabei nur Termine zählen, die spätestens enden um (hh:mm, "-" = alle)', s.TermineBis, /^(-|\d{1,2}:\d{2})$/, 'Beispiel: 18:00');
    say();
    say('3) Updates', 'cyan');
    autoUpdate = /^[jJ]/.test(await readValue('Neue Versionen automatisch installieren (einmal täglich beim ersten Rechnerstart)? (j/n)', autoUpdate ? 'j' : 'n', /^[jJnN]/));
    say();
    say('4) Desktopverknüpfung', 'cyan');
    desktopLink = /^[jJ]/.test(await readValue('Verknüpfung "Kalender aktualisieren" auf dem Schreibtisch anlegen (Woche per Doppelklick neu rechnen)? (j/n)', desktopLink !== false ? 'j' : 'n', /^[jJnN]/));
  }
  if (!s.Wochensoll) delete s.Wochensoll;

  // Übrige Schlüssel bleiben erhalten, neue aus der Vorlage kommen mit Standardwert dazu
  const c = { WebAppUrl: url, Token: token, AutoUpdate: autoUpdate };
  if (desktopLink !== null) c.Desktopverknuepfung = desktopLink;
  for (const src of [existing, template]) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (['WebAppUrl', 'Token', 'AutoUpdate', 'Desktopverknuepfung', 'Einstellungen'].includes(k) || k in c) continue;
      c[k] = v;
    }
  }
  c.Einstellungen = s;
  if (!c.WebAppUrl || !c.Token || !s.Name) { say('Web-App-URL, Token und Name sind Pflicht. Assistent ohne --unattended ausführen.', 'red'); return 1; }

  say();
  say('Prüfe Verbindung und Einstellungen …');
  let res;
  try { res = await api(c, { action: 'settings' }); } catch (e) { res = { ok: false, error: e.message }; }
  if (!res || !res.ok) {
    say('Abbruch: ' + formatError(res), 'red');
    say('Nichts wurde gespeichert. Assistent erneut starten.');
    return 1;
  }
  say(`Verbunden mit ${res.account}, Kalender '${res.calendar}'.`, 'green');
  if (res.settings && typeof res.settings === 'object') {
    for (const [k, v] of Object.entries(res.settings)) say(`${k.padEnd(22)}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  }

  mkdirp(DATA_DIR);
  if (path.resolve(SCRIPT_DIR) !== path.resolve(DATA_DIR)) copyFiles(root, SCRIPT_DIR);
  saveConfig(c);
  if (desktopLink !== null) setDesktopLink(desktopLink, !o.unattended);
  if (o['ohne-aufgabe']) { say(`Installiert in ${DATA_DIR} (ohne Start-Aufgabe).`); return 0; }

  installStartAgent();
  say('Start-Aufgabe angelegt (Anmeldung, danach erste Aktivität des Tages, auch nach Ruhezustand).', 'green');
  say(`Installiert in: ${DATA_DIR}`);
  say(`Log:            ${path.join(DATA_DIR, 'autotiming.log')}`);
  say(`Woche neu rechnen: "${path.join(DATA_DIR, 'Kalender-Aktualisieren.command')}"`);
  say('Einstellungen ändern: "AutoTiming-Einstellungen.command" doppelklicken.');
  say(`Automatische Updates: ${c.AutoUpdate ? 'an' : 'aus'} (Version ${fmtVersion(getVersion(DATA_DIR))})`);
  if (!o.unattended && !o['kein-pause']) await waitEnter();
  return 0;
}

/* ---------- plan (Termine-Planen) ---------- */

async function cmdPlan(o) {
  const cfg = readConfig();
  const close = async () => { if (!o.ja && !o['kein-pause']) await waitEnter(); };
  if (!cfg) { say('config.json fehlt. Zuerst die Einrichtung ausführen.', 'red'); await close(); return 1; }
  say();
  say('Künftige Tagestermine einrichten', 'cyan');
  let beginn = typeof o.beginn === 'string' ? o.beginn : '';
  const defBeginn = cfg.PlanStart || '08:00';
  // Arbeitsbeginn braucht nur eine neue Serie; mit --ohne-serie oder --ja gilt der gespeicherte Wert ohne Rückfrage
  if (!beginn && (o['ohne-serie'] || o.ja)) beginn = defBeginn;
  while (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(beginn)) { beginn = await ask(`Üblicher Arbeitsbeginn für die Planung (hh:mm) [${defBeginn}]`); if (!beginn) beginn = defBeginn; }
  let wochen = Number(o.wochen) || 0;
  while (!(wochen >= 1 && wochen <= 26)) { const w = await ask('Wie viele Wochen ab dieser Woche durchrechnen? [8]'); wochen = w === '' ? 8 : (/^\d{1,2}$/.test(w) ? Number(w) : 0); }
  const payload = { action: 'plan', weeks: wochen, planStart: beginn, series: !o['ohne-serie'] };

  say();
  say('Vorschau …');
  let res = await api(cfg, { ...payload, dryRun: true }, 300);
  if (!res || !res.ok) { say('Fehler: ' + formatError(res), 'red'); await close(); return 1; }
  if (res.series) {
    say(`Neue Serie: '${res.series.title}' an ${res.series.weekdays}, ab ${res.series.start}, ohne Enddatum.`, 'yellow');
    if (res.series.excluded) say(`  ${res.series.excluded} Tag(e) mit vorhandenem Tagestermin bleiben ausgenommen.`);
  } else if (res.existingSeries) say('Serie für die Tagestermine ist bereits vorhanden, es werden nur Termine angepasst.');
  const days = res.days || [];
  table(days, [['Datum', r => r.date], ['Titel', r => r.title], ['Netto', r => r.netto],
    ['Pause', r => r.pause !== null && r.pause !== undefined ? `${r.pause} min` : ''],
    ['Aktion', r => r.created ? 'neu (Serie)' : r.changed ? 'wird angepasst' : '']]);
  const todo = days.filter(d => d.created || d.changed || (d.lunch !== null && d.lunch !== undefined));
  if (!res.series && !todo.length) { say('Alles ist bereits eingerichtet, nichts zu ändern.', 'green'); await close(); return 0; }
  if (!o.ja) {
    const q = res.series ? 'Serie anlegen und Termine anpassen? (j/n) [n]' : `${todo.length} Termin(e) anpassen? (j/n) [n]`;
    if (!/^[jJ]/.test(await ask(q))) { say('Abgebrochen, nichts geändert.'); await close(); return 0; }
  }
  res = await api(cfg, { ...payload, dryRun: false }, 300);
  if (!res || !res.ok) { say('Fehler: ' + formatError(res), 'red'); await close(); return 1; }
  const done = (res.days || []).filter(d => d.changed || (d.lunch !== null && d.lunch !== undefined));
  if (res.series) say(`Serie ab ${res.series.start} angelegt.`, 'green');
  say(`${done.length} Termin(e) angepasst.`, 'green');
  if (cfg.PlanStart !== beginn) { cfg.PlanStart = beginn; saveConfig(cfg); }
  await close();
  return 0;
}

/* ---------- abgleich (Abgleich-Mittagspause) ---------- */

async function cmdAbgleich(o) {
  const cfg = readConfig();
  const close = async () => { if (!o.ja) await waitEnter(); };
  if (!cfg) { say('config.json fehlt. Zuerst die Einrichtung ausführen.', 'red'); await close(); return 1; }
  say();
  say('Mittagspause für künftige Tage abgleichen', 'cyan');
  const map = { Mittagspause: 'lunch', Tagestermin: 'day', Neuere: 'newest' };
  let quelle = typeof o.quelle === 'string' && map[o.quelle] ? o.quelle : '';
  if (!quelle) {
    say();
    say('Welche Angabe ist die Quelle der Wahrheit?');
    say('  1 = Mittagspausentermin  (überschreibt "Pause:" im Tagestermin)');
    say('  2 = Tagestermin          (passt die Dauer des Mittagspausentermins an)');
    say('  3 = Neuere Änderung      (die zuletzt geänderte Seite gilt)');
    let a = '';
    while (!/^[123]$/.test(a)) { a = await ask('Auswahl [1]'); if (a === '') a = '1'; }
    quelle = { 1: 'Mittagspause', 2: 'Tagestermin', 3: 'Neuere' }[a];
  }
  let wochen = Number(o.wochen) || 0;
  while (!(wochen >= 1 && wochen <= 26)) { const w = await ask('Wie viele Wochen ab dieser Woche? [4]'); wochen = w === '' ? 4 : (/^\d{1,2}$/.test(w) ? Number(w) : 0); }
  const source = map[quelle];
  const show = days => table(days, [['Datum', r => r.date],
    ['Pause', r => r.pause !== null && r.pause !== undefined ? `${r.pause} min` : ''],
    ['Mittagspausentermin', r => r.lunchBefore === null || r.lunchBefore === undefined ? '-' : (r.lunch !== null && r.lunch !== undefined ? `${r.lunchBefore} -> ${r.lunch} min` : `${r.lunchBefore} min`)],
    ['Tagestermin', r => r.changed ? 'wird geändert' : '']]);

  say();
  say(`Vorschau (${quelle}, ${wochen} Wochen) …`);
  let res = await api(cfg, { action: 'future', source, weeks: wochen, dryRun: true }, 300);
  if (!res || !res.ok) { say('Fehler: ' + formatError(res), 'red'); await close(); return 1; }
  const days = res.days || [];
  if (!days.length) { say('Keine künftigen Tagestermine im Zeitraum gefunden.'); await close(); return 0; }
  show(days);
  const todo = days.filter(d => d.changed || (d.lunch !== null && d.lunch !== undefined));
  if (!todo.length) { say('Alles stimmt bereits überein, nichts zu ändern.', 'green'); await close(); return 0; }
  if (!o.ja && !/^[jJ]/.test(await ask(`${todo.length} Tag(e) ändern? (j/n) [n]`))) { say('Abgebrochen, nichts geändert.'); await close(); return 0; }
  res = await api(cfg, { action: 'future', source, weeks: wochen, dryRun: false }, 300);
  if (!res || !res.ok) { say('Fehler: ' + formatError(res), 'red'); await close(); return 1; }
  say(`${(res.days || []).filter(d => d.changed || (d.lunch !== null && d.lunch !== undefined)).length} Tag(e) geändert.`, 'green');
  await close();
  return 0;
}

/* ---------- aktualisierung (Einrichten-Aktualisierung) ---------- */

function toTimes(text) {
  const list = [];
  for (const part of String(text).split(/[,; ]+/).filter(Boolean)) {
    const m = part.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!m) return null;
    list.push(`${pad(Number(m[1]))}:${m[2]}`);
  }
  return list.length ? [...new Set(list)].sort() : null;
}

async function cmdAktualisierung(o) {
  const interactive = typeof o.zeiten !== 'string' && !o.entfernen;
  const close = async () => { if (interactive && !o['kein-pause']) await waitEnter(); };
  if (o.entfernen) { say(removeAgent(LABEL_UPDATE) ? 'Aufgabe für die tägliche Neuberechnung entfernt.' : 'Aufgabe ist nicht vorhanden.'); return 0; }
  if (!readConfig()) { say(`Keine config.json in ${DATA_DIR}. Zuerst die Einrichtung ausführen.`, 'red'); await close(); return 1; }
  const current = agentTimes(LABEL_UPDATE);
  const def = current.length ? current.join(',') : '09:00,13:00,17:00';
  let times;
  if (interactive) {
    say();
    say('Automatische Kalender-Aktualisierung einrichten', 'cyan');
    say('Zu diesen Uhrzeiten wird die laufende Woche täglich neu berechnet (Netto, Woche, Rest).');
    if (current.length) say(`Bisher eingerichtet: ${current.join(', ')}`);
    say('Enter übernimmt den Wert in eckigen Klammern, "-" entfernt die Aufgabe.');
    for (;;) {
      let v = await ask(`Uhrzeiten (hh:mm,hh:mm) [${def}]`);
      if (v === '') v = def;
      if (v === '-') { say(removeAgent(LABEL_UPDATE) ? 'Aufgabe entfernt.' : 'Keine Aufgabe vorhanden, nichts geändert.', 'green'); await close(); return 0; }
      times = toTimes(v);
      if (times) break;
      say('  Ungültig. Beispiel: 09:00,12:30,17:15', 'yellow');
    }
  } else {
    times = toTimes(o.zeiten);
    if (!times) { say(`Ungültige Uhrzeiten '${o.zeiten}'. Format: hh:mm,hh:mm`, 'red'); return 1; }
  }
  installUpdateAgent(times);
  say(`Tägliche Neuberechnung eingerichtet: ${times.join(', ')} Uhr (verpasste Zeitpunkte holt macOS nach dem Aufwachen nach).`, 'green');
  say(`Log: ${path.join(DATA_DIR, 'autotiming.log')} (Einträge mit [Aktualisierung])`);
  await close();
  return 0;
}

/* ---------- clasp (eigenes Apps-Script-Projekt) ---------- */

function npmCli() {
  const cands = [
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return cands.find(f => fs.existsSync(f)) || null;
}
function claspReady() { return fs.existsSync(CLASP_JS); }
function installTools() {
  mkdirp(TOOLS_DIR);
  const pkg = path.join(TOOLS_DIR, 'clasp', 'node_modules', '@google', 'clasp', 'package.json');
  const have = fs.existsSync(pkg) ? JSON.parse(readText(pkg)).version : '';
  if (have === CLASP_VERSION) return;
  say(`Installiere clasp ${CLASP_VERSION} …`);
  const cli = npmCli();
  const args = ['install', '--prefix', path.join(TOOLS_DIR, 'clasp'), '--no-audit', '--no-fund', '--loglevel=error', `@google/clasp@${CLASP_VERSION}`];
  const r = cli ? spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit' }) : spawnSync('npm', args, { stdio: 'inherit' });
  if (r.status !== 0 || !claspReady()) throw new Error('clasp konnte nicht installiert werden.');
}
function clasp(args, { interactive = false, cwd = GAS_DIR } = {}) {
  mkdirp(cwd);
  const r = spawnSync(process.execPath, [CLASP_JS, ...args], { cwd, encoding: 'utf8', stdio: interactive ? 'inherit' : 'pipe' });
  return { code: r.status, text: interactive ? '' : `${r.stdout || ''}${r.stderr || ''}` };
}
function apiDisabled(text) { return /Apps Script API|usersettings/.test(text || ''); }
function claspJson(text) { const i = (text || '').indexOf('{'); if (i < 0) return null; try { return JSON.parse(text.slice(i)); } catch { return null; } }
function writeClaspProject(scriptId) { writeText(path.join(GAS_DIR, '.clasp.json'), JSON.stringify({ scriptId, rootDir: 'src' }, null, 2)); }
function gasHash(root) {
  const all = ['Code.gs', 'appsscript.json'].map(f => fs.readFileSync(path.join(root, 'apps-script', f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
  return crypto.createHash('sha256').update(all.join('\n--\n'), 'utf8').digest('hex').toUpperCase();
}
function deployedGasHash() { return (readText(path.join(GAS_DIR, 'deployed.sha256')) || '').trim(); }
function newGasProject(title = 'AutoTimeLog') {
  const tmp = path.join(DATA_DIR, 'gas-create');
  fs.rmSync(tmp, { recursive: true, force: true });
  const r = clasp(['--json', 'create-script', '--type', 'standalone', '--title', title], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
  const res = claspJson(r.text);
  if (r.code !== 0 || !res || !res.scriptId) return { scriptId: null, text: r.text };
  writeClaspProject(res.scriptId);
  return { scriptId: res.scriptId, text: r.text };
}
function publishGas(root, deploymentId, description) {
  const src = path.join(GAS_DIR, 'src');
  fs.rmSync(src, { recursive: true, force: true });
  mkdirp(src);
  for (const f of ['Code.gs', 'appsscript.json']) fs.copyFileSync(path.join(root, 'apps-script', f), path.join(src, f));
  let r = clasp(['push', '-f']);
  if (r.code !== 0) return { ok: false, text: `push: ${r.text}` };
  const args = ['--json', 'create-deployment', '-d', description];
  if (deploymentId) args.push('-i', deploymentId);
  r = clasp(args);
  const res = claspJson(r.text);
  if (r.code !== 0 || !res || !res.deploymentId) return { ok: false, text: `deploy: ${r.text}` };
  writeText(path.join(GAS_DIR, 'deployed.sha256'), gasHash(root));
  return { ok: true, deploymentId: res.deploymentId, text: r.text };
}
function openUrl(u) { spawnSync('/usr/bin/open', [u]); }

/* ---------- setup ---------- */

async function cmdSetup(o) {
  const root = packageRoot();
  const version = fmtVersion(getVersion(root));
  const step = t => { say(); say(t, 'cyan'); };
  const stop = async t => { say(t, 'red'); await waitEnter(); return 1; };
  const savePartial = cfg => saveConfig(cfg);
  let verkn = Boolean(o.verknuepfen);

  say(`AutoTiming Setup für macOS (Version ${version})`, 'cyan');
  say('Dauer ca. 5 Minuten. Es öffnen sich zwei Browserfenster (Google-Anmeldung und Apps-Script-Editor).');
  const cfg = readConfig() || {};
  if (!('AutoUpdate' in cfg)) cfg.AutoUpdate = true;
  if (!('UpdateRepo' in cfg)) cfg.UpdateRepo = DEFAULT_REPO;

  const hasConnection = Boolean(cfg.WebAppUrl && cfg.Token && !/DEINE_DEPLOYMENT_ID/.test(cfg.WebAppUrl));
  const hasScript = Boolean(cfg.ScriptId);
  if (hasConnection && hasScript && !verkn) {
    say();
    say('AutoTiming ist auf diesem Mac bereits mit einem eigenen Apps-Script-Projekt eingerichtet.', 'green');
    say('Es folgt nur noch der Einrichtungsassistent (Einstellungen ändern).');
  } else if (hasConnection && !hasScript) {
    say();
    say('Vorhandene Einrichtung ohne Verknüpfung zum Apps-Script-Projekt gefunden.', 'yellow');
    say('Mit Verknüpfung aktualisieren Updates auch den Apps-Script-Code automatisch.');
    const a = await ask('Jetzt verknüpfen? (j/n) [j]');
    verkn = a === '' || /^[jJ]/.test(a);
  }

  if (!(hasConnection && hasScript) || verkn) {
    step('1) Werkzeuge (clasp)');
    try { installTools(); } catch (e) { return stop(`Werkzeuge konnten nicht installiert werden: ${e.message}`); }
    say('Werkzeuge bereit.', 'green');
    step('2) Google-Anmeldung');
    say('Einmalig nötig: Im Browser "Google Apps Script API" auf AN stellen.');
    say(`Seite: ${API_SETTINGS_URL}`);
    openUrl(API_SETTINGS_URL);
    await ask('Schalter steht auf AN? Dann Enter');
    if (!fs.existsSync(CLASP_AUTH)) {
      say('Gleich öffnet sich die Google-Anmeldung. Mit dem Firmenkonto anmelden und alle Zugriffe erlauben.');
      const r = clasp(['login'], { interactive: true });
      if (r.code !== 0 || !fs.existsSync(CLASP_AUTH)) return stop('Anmeldung nicht abgeschlossen. Setup erneut starten.');
    } else say('Bereits bei Google angemeldet (clasp).');
  }

  if (verkn) {
    step('3) Bestehendes Apps-Script-Projekt verknüpfen');
    say('Script-ID: im Apps-Script-Editor unter Projekteinstellungen (Zahnrad) → IDs → Script-ID.');
    let sid = '';
    while (!/^[\w-]{20,}$/.test(sid)) sid = await ask('Script-ID');
    writeClaspProject(sid);
    const m = (cfg.WebAppUrl || '').match(/\/macros\/s\/([\w-]+)\/exec/);
    if (!m) return stop('Die Web-App-URL in der config.json hat nicht das erwartete Format.');
    cfg.DeploymentId = m[1];
    say('Lade aktuellen Code hoch und aktualisiere die bestehende Bereitstellung (URL bleibt gleich) …');
    const p = publishGas(root, cfg.DeploymentId, `AutoTiming ${version}`);
    if (!p.ok) return stop(apiDisabled(p.text) ? `Apps Script API ist noch aus: ${API_SETTINGS_URL}` : `Hochladen fehlgeschlagen: ${p.text}`);
    cfg.ScriptId = sid;
    savePartial(cfg);
    say('Verknüpft. Künftige Updates aktualisieren auch den Apps-Script-Code.', 'green');
  } else if (!hasConnection) {
    step('3) Eigenes Apps-Script-Projekt anlegen');
    let sid = cfg.ScriptId;
    if (!sid) {
      for (;;) {
        const n = newGasProject('AutoTimeLog');
        if (n.scriptId) { sid = n.scriptId; break; }
        if (apiDisabled(n.text)) {
          say('Die Google Apps Script API ist noch aus.', 'yellow');
          openUrl(API_SETTINGS_URL);
          await ask('Schalter auf AN stellen, 1 Minute warten, dann Enter');
          continue;
        }
        return stop(`Projekt konnte nicht angelegt werden: ${n.text}`);
      }
      cfg.ScriptId = sid;
      savePartial(cfg);
    }
    say(`Projekt angelegt: https://script.google.com/d/${sid}/edit`, 'green');
    say('Lade Code hoch und stelle die Web-App bereit …');
    const p = publishGas(root, cfg.DeploymentId, `AutoTiming ${version}`);
    if (!p.ok) return stop(`Bereitstellung fehlgeschlagen: ${p.text}`);
    cfg.DeploymentId = p.deploymentId;
    cfg.WebAppUrl = `https://script.google.com/macros/s/${p.deploymentId}/exec`;
    savePartial(cfg);
    say('Web-App bereitgestellt.', 'green');

    step('4) Kalenderzugriff erlauben (einziger Schritt im Browser)');
    say('Im Apps-Script-Editor, der sich gleich öffnet:');
    say('  1. Oben in der Funktionsauswahl (rechts neben "Debuggen") muss "einrichten" stehen.');
    say('     Ist sie vorausgewählt, nichts ändern. Steht dort etwas anderes, "einrichten" auswählen.');
    say('  2. "Ausführen" klicken → "Berechtigungen prüfen" → eigenes Konto wählen');
    say('  3. Bei "Google hat diese App nicht überprüft": "Erweitert" → "Zu AutoTimeLog wechseln" → "Zulassen"');
    say('     Achtung: "Zulassen" steht unten rechts und ist sehr klein, ggf. nach unten scrollen.', 'yellow');
    say('  4. Im Ausführungsprotokoll müssen Konto, Kalender und TOKEN stehen.');
    say('     Stehen dort nur "Ausführung begonnen/abgeschlossen", war nicht "einrichten" ausgewählt.');
    say('  (Das ist das eigene Skript im eigenen Konto, kein fremder Zugriff.)');
    openUrl(`https://script.google.com/d/${sid}/edit`);
    for (;;) {
      await ask('Wenn das Ausführungsprotokoll "TOKEN" zeigt: Enter');
      let res = null;
      try { res = await postJson(cfg.WebAppUrl, { action: 'claim' }); }
      catch (e) { say(`  Web-App nicht erreichbar: ${e.message}`, 'yellow'); }
      if (res && res.ok && res.token) { cfg.Token = res.token; savePartial(cfg); say(`Token übernommen, verbunden mit ${res.account}.`, 'green'); break; }
      if (res && res.error === 'claim_closed') {
        say('  Token wurde bereits abgeholt oder ist älter als 60 Minuten.', 'yellow');
        const t = await ask('  Token aus dem Ausführungsprotokoll hier einfügen');
        if (t) { cfg.Token = t; savePartial(cfg); break; }
        continue;
      }
      say('  Noch keine Berechtigung erkannt. In der Funktionsauswahl "einrichten" wählen, ausführen und Zugriff erlauben ("Zulassen" unten rechts), dann erneut Enter.', 'yellow');
    }
  }

  step('Arbeitszeitmodell und Start-Aufgabe');
  if (await cmdInstall({ webapp: cfg.WebAppUrl, token: cfg.Token, 'kein-pause': true }) !== 0) {
    return stop('Einrichtungsassistent abgebrochen. Setup erneut starten, bisherige Schritte werden übersprungen.');
  }
  step('Künftige Tagestermine');
  say('Legt (nach Vorschau und Bestätigung) eine Serie für alle künftigen Arbeitstage an und rechnet die nächsten Wochen durch.');
  try { await cmdPlan({ 'kein-pause': true }); } catch (e) { say(`Planung fehlgeschlagen: ${e.message}`, 'yellow'); }

  if (!fs.existsSync(plistPath(LABEL_UPDATE))) {
    say();
    const a = await ask('Kalender zusätzlich zu festen Uhrzeiten täglich neu berechnen (z. B. 09:00, 13:00, 17:00)? (j/n) [j]');
    if (a === '' || /^[jJ]/.test(a)) await cmdAktualisierung({ 'kein-pause': true });
  }
  say();
  say('Fertig. AutoTiming läuft ab sofort: Die erste Aktivität jedes Tages am Mac setzt die Startzeit.', 'green');
  say(`Test sofort: "${path.join(DATA_DIR, 'run.sh')}" start --trigger Test --force`);
  await waitEnter();
  return 0;
}

/* ---------- upgrade ---------- */

async function cmdUpgrade(o) {
  const geplant = Boolean(o.geplant);
  const checkFile = path.join(DATA_DIR, 'update-check.txt');
  const upd = (msg, color) => { log('Update', msg); if (!geplant) say(msg, color); };
  const close = async code => { if (!geplant) await waitEnter(); return code; };

  const cfg = readConfig();
  if (!cfg) { upd(`Keine config.json in ${DATA_DIR}. Zuerst die Einrichtung ausführen.`, 'red'); return close(1); }
  if (geplant) {
    if (cfg.AutoUpdate === false) return 0;
    try { if (Date.now() - fs.statSync(checkFile).mtimeMs < 20 * 3600 * 1000) return 0; } catch { }
  }
  writeText(checkFile, isoLocal());

  const repo = cfg.UpdateRepo || DEFAULT_REPO;
  const headers = { 'User-Agent': 'AutoTiming-Updater', Accept: 'application/vnd.github+json' };
  if (cfg.GitHubToken) headers.Authorization = `Bearer ${cfg.GitHubToken}`;
  let rel;
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}${r.status === 404 ? ' (Repo privat? Dann "GitHubToken" mit Leserecht in die config.json eintragen.)' : ''}`);
    rel = await r.json();
  } catch (e) { upd(`Release-Abfrage fehlgeschlagen: ${e.message}`, 'red'); return close(1); }

  const current = getVersion(DATA_DIR);
  const m = String(rel.tag_name || '').replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) { upd(`Unbekanntes Versionsformat: ${rel.tag_name}`, 'red'); return close(1); }
  const latest = m.slice(1).map(Number);
  if (cmpVersion(latest, current) <= 0 && !o.force) { upd(`Aktuell (installiert ${fmtVersion(current)}, neueste ${fmtVersion(latest)}).`, 'green'); return close(0); }
  upd(`Update ${fmtVersion(current)} → ${fmtVersion(latest)} wird installiert …`, 'cyan');

  const work = path.join(os.tmpdir(), `AutoTiming-update-${fmtVersion(latest)}`);
  fs.rmSync(work, { recursive: true, force: true });
  mkdirp(path.join(work, 'x'));
  const zip = path.join(work, 'paket.zip');
  try {
    const asset = (rel.assets || []).find(a => /\.zip$/i.test(a.name));
    const r = asset
      ? await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' } })
      : await fetch(rel.zipball_url, { headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    const u = spawnSync('/usr/bin/ditto', ['-x', '-k', zip, path.join(work, 'x')], { encoding: 'utf8' });
    if (u.status !== 0) throw new Error(`Entpacken: ${u.stderr}`);
  } catch (e) { upd(`Download fehlgeschlagen: ${e.message}`, 'red'); return close(1); }

  const found = findFile(path.join(work, 'x'), 'autotiming.mjs');
  const pkgRoot = found ? path.resolve(path.dirname(found), '..') : null;
  if (!pkgRoot || !fs.existsSync(path.join(pkgRoot, 'apps-script', 'Code.gs'))) { upd('Paket unvollständig (mac/autotiming.mjs oder apps-script/Code.gs fehlt).', 'red'); return close(1); }

  if (gasHash(pkgRoot) !== deployedGasHash()) {
    const linked = cfg.ScriptId && cfg.DeploymentId && fs.existsSync(path.join(GAS_DIR, '.clasp.json'));
    if (!linked) {
      const msg = 'Apps-Script-Code hat sich geändert, das Projekt ist aber nicht verknüpft. "AutoTiming-Setup.command" mit Verknüpfen ausführen oder Code.gs von Hand übernehmen.';
      if (geplant) { upd(`${msg} Update ausgesetzt.`); return 1; }
      upd(msg, 'yellow');
      if (!/^[jJ]/.test(await ask('Trotzdem nur den Mac-Teil aktualisieren? (j/n) [n]'))) return close(1);
    } else {
      if (!claspReady()) { try { installTools(); } catch (e) { upd(`clasp nicht verfügbar: ${e.message}`, 'red'); return close(1); } }
      const p = publishGas(pkgRoot, cfg.DeploymentId, `AutoTiming ${fmtVersion(latest)}`);
      if (!p.ok) {
        const hint = /invalid_grant|login|credentials/.test(p.text) ? ' Google-Anmeldung abgelaufen: Setup mit Verknüpfen erneut ausführen.' : '';
        upd(`Apps-Script-Update fehlgeschlagen, Mac-Teil bleibt auf ${fmtVersion(current)}.${hint} ${p.text}`, 'red');
        return close(1);
      }
      upd(`Apps-Script-Code aktualisiert, Bereitstellung ${cfg.DeploymentId} zeigt auf die neue Version.`, 'green');
    }
  }

  const backup = path.join(DATA_DIR, 'backup', fmtVersion(current));
  mkdirp(backup);
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (/\.(mjs|sh|command)$/.test(f) || f === 'VERSION') fs.copyFileSync(path.join(DATA_DIR, f), path.join(backup, f));
  }
  const r = spawnSync(process.execPath, [found, 'install', '--unattended', '--kein-pause'], { encoding: 'utf8', cwd: DATA_DIR });
  if (r.status !== 0) {
    const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-5).join(' | ');
    upd(`Installation fehlgeschlagen, alte Skripte bleiben aktiv: ${tail}`, 'red');
    return close(1);
  }
  fs.rmSync(work, { recursive: true, force: true });
  upd(`AutoTiming ${fmtVersion(latest)} installiert. Einstellungen und Aufgaben unverändert übernommen. Sicherung: ${backup}`, 'green');
  return close(0);
}

function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
  }
  return null;
}

/* ---------- selftest ---------- */

function cmdSelftest() {
  const fails = [];
  const check = (name, ok) => { say(`${ok ? 'OK  ' : 'FAIL'} ${name}`); if (!ok) fails.push(name); };
  check('isoLocal-Format', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(isoLocal(new Date(2026, 10, 26, 7, 23, 10))));
  check('toTimes sortiert und eindeutig', JSON.stringify(toTimes('17:00, 9:00;09:00')) === '["09:00","17:00"]');
  check('toTimes lehnt Unsinn ab', toTimes('25:00') === null);
  check('Versionsvergleich', cmpVersion([1, 10, 0], [1, 9, 9]) > 0 && cmpVersion([1, 0, 0], [1, 0, 0]) === 0);
  const root = packageRoot();
  check('Paketordner gefunden', fs.existsSync(path.join(root, 'apps-script', 'Code.gs')));
  check('Apps-Script-Prüfsumme', /^[0-9A-F]{64}$/.test(gasHash(root)));
  const p = plist('x.test', ['/bin/zsh', '/a b/run.sh', 'tick'], '  <key>RunAtLoad</key><true/>');
  check('plist enthält Argumente', p.includes('<string>/a b/run.sh</string>'));
  say(fails.length ? `${fails.length} Prüfung(en) fehlgeschlagen.` : 'Alle Prüfungen bestanden.');
  return fails.length ? 1 : 0;
}

/* ---------- Einstieg ---------- */

const commands = {
  setup: cmdSetup, install: cmdInstall, start: cmdStart, update: cmdUpdate, plan: cmdPlan,
  abgleich: cmdAbgleich, aktualisierung: cmdAktualisierung, upgrade: cmdUpgrade, selftest: cmdSelftest,
};
const o = parseArgs(process.argv.slice(2));
const name = o._[0];
if (!commands[name]) {
  say(`Aufruf: autotiming.mjs <${Object.keys(commands).join('|')}> [Optionen]`);
  process.exit(name ? 1 : 0);
}
let code = 1;
try { code = await commands[name](o); }
catch (e) {
  if (name === 'start' || (name === 'update' && o.geplant) || (name === 'upgrade' && o.geplant)) log(name, `Abbruch: ${e.message}`);
  say(`Fehler: ${e.message}`, 'red');
  if (process.stdin.isTTY && !['start', 'selftest'].includes(name)) await waitEnter().catch(() => { });
}
closeInput();
process.exit(code ?? 0);
