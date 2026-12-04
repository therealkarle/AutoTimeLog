#!/bin/zsh
# Doppelklick: AutoTiming vollstaendig von diesem Mac entfernen (fragt vorher nach).
# Kommt ohne Node.js aus, funktioniert also auch bei halb kaputter Installation.
# --ja: ohne Rueckfragen (clasp-Anmeldung wird mit geloescht), --clasp-behalten: ~/.clasprc.json bleibt.
emulate -L zsh
set -u
cd "$HOME" || exit 1

DATA_DIR="${AUTOTIMING_DATA:-$HOME/Library/Application Support/AutoTiming}"
APP_DIRS=("$HOME/Applications/AutoTiming" "/Applications/AutoTiming")
LAUNCH_DIR="$HOME/Library/LaunchAgents"
LINK="$HOME/Desktop/AutoTiming - Kalender aktualisieren.command"
CLASP_AUTH="$HOME/.clasprc.json"
PKG_ID="io.github.therealkarle.autotiming"
ja=0; clasp_behalten=0; fehler=0
for a in "$@"; do
  case "$a" in --ja) ja=1 ;; --clasp-behalten) clasp_behalten=1 ;; esac
done

c() { print -P "%F{$1}$2%f"; }
frage() {  # frage "Text" j|n  -> Rueckgabe 0 = ja
  (( ja )) && return 0
  local v
  while true; do
    read "v?$1 (j/n) [$2] "
    [[ -z "$v" ]] && v="$2"
    case "$v" in [jJ]*) return 0 ;; [nN]*) return 1 ;; esac
  done
}
ende() {
  (( ja )) || read "?Enter zum Schliessen "
  exit "$1"
}

print ''
c cyan 'AutoTiming deinstallieren'
print 'Entfernt werden die automatischen Aufgaben, die Schreibtisch-Verknüpfung und die Ordner'
print "  $DATA_DIR"
for d in "${APP_DIRS[@]}"; do [[ -d "$d" ]] && print "  $d"; done
print 'mit Einstellungen, Token und Log. Kalendertermine im Google Kalender bleiben erhalten.'
print ''
if ! frage 'AutoTiming jetzt deinstallieren?' n; then
  print 'Abgebrochen, nichts geändert.'
  ende 0
fi
clasp_loeschen=0
if [[ -f "$CLASP_AUTH" ]] && (( ! clasp_behalten )); then
  frage 'Auch die Google-Anmeldung von clasp (.clasprc.json) löschen? Nur "n", wenn clasp für andere Projekte genutzt wird.' j && clasp_loeschen=1
fi

# Script-ID merken, bevor der Ordner verschwindet (für den Link zum Apps-Script-Projekt)
script_id=''
if [[ -f "$DATA_DIR/gas/.clasp.json" ]]; then
  script_id=$(/usr/bin/sed -n 's/.*"scriptId"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$DATA_DIR/gas/.clasp.json" | head -n 1)
fi

# ---------- 1) launchd-Agenten ----------
setopt local_options null_glob
agents=("$LAUNCH_DIR"/io.github.therealkarle.autotiming.*.plist)
(( ${#agents} )) || print 'Keine automatischen Aufgaben vorhanden.'
for p in "${agents[@]}"; do
  /bin/launchctl bootout "gui/$(id -u)" "$p" 2>/dev/null
  if rm -f "$p"; then c green "Aufgabe ${${p:t}%.plist} entfernt."; else c yellow "Aufgabe $p nicht entfernt."; (( fehler++ )); fi
done

# ---------- 2) Schreibtisch-Verknüpfung ----------
if [[ -L "$LINK" || -e "$LINK" ]]; then
  if rm -f "$LINK"; then c green 'Schreibtisch-Verknüpfung entfernt.'; else c yellow 'Schreibtisch-Verknüpfung nicht entfernt.'; (( fehler++ )); fi
fi

# ---------- 3) clasp-Anmeldung ----------
if (( clasp_loeschen )); then
  if rm -f "$CLASP_AUTH"; then c green 'clasp-Anmeldung (.clasprc.json) gelöscht.'; else c yellow '.clasprc.json nicht gelöscht.'; (( fehler++ )); fi
fi

# ---------- 4) Ordner ----------
for d in "$DATA_DIR" "${APP_DIRS[@]}"; do
  [[ -d "$d" ]] || continue
  if rm -rf "$d" 2>/dev/null && [[ ! -d "$d" ]]; then c green "Ordner $d gelöscht."
  else c yellow "Ordner $d nicht vollständig gelöscht (Rechte prüfen)."; (( fehler++ )); fi
done
# Paketbeleg des Installers vergessen, damit macOS keine Installation mehr meldet
/usr/sbin/pkgutil --volume "$HOME" --forget "$PKG_ID" >/dev/null 2>&1

# ---------- 5) Google-Konto ----------
if [[ -n "$script_id" ]]; then projekt_url="https://script.google.com/home/projects/$script_id"; else projekt_url='https://script.google.com/home'; fi
print ''
c cyan 'Im Google-Konto bleibt noch (von Hand zu entfernen):'
print "  - Apps-Script-Projekt AutoTimeLog: $projekt_url"
print '    Bereitstellen -> Bereitstellungen verwalten -> Web-App archivieren, danach Projekt in den Papierkorb.'
print '  - Kalenderzugriff widerrufen: https://myaccount.google.com/connections'
print '  - Tagestermine bleiben als Nachweis im Kalender; nicht mehr benötigte Serien dort löschen.'
if (( ! ja )) && frage 'Beide Seiten jetzt im Browser öffnen?' j; then
  /usr/bin/open "$projekt_url" 'https://myaccount.google.com/connections'
fi

print ''
if (( fehler )); then c yellow "Deinstallation mit $fehler Warnung(en) beendet, siehe oben."; ende 1; fi
c green 'AutoTiming ist deinstalliert.'
ende 0
