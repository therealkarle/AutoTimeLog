#!/bin/zsh
# Startet autotiming.mjs mit passendem Node.js. Ohne Node.js (ab Version 20) lädt "setup" eine portable
# Version von nodejs.org (Prüfsumme geprüft) nach ~/Library/Application Support/AutoTiming/tools/node.
# "tick" ist der Minutentakt der Start-Aufgabe (launchd): beendet sich sofort, wenn heute schon gemeldet
# wurde oder niemand am Mac ist, und startet Node.js nur für die erste Aktivität des Tages.
emulate -L zsh
set -u
SCRIPT_DIR="${0:A:h}"
DATA_DIR="${AUTOTIMING_DATA:-$HOME/Library/Application Support/AutoTiming}"
TOOLS="$DATA_DIR/tools"

if [[ "${1:-}" == tick ]]; then
  [[ -f "$DATA_DIR/last.txt" && "$(<"$DATA_DIR/last.txt")" == "$(date +%F)"* ]] && exit 0
  [[ -f "$DATA_DIR/config.json" ]] || exit 0
  idle=$(/usr/sbin/ioreg -c IOHIDSystem 2>/dev/null | /usr/bin/awk '/HIDIdleTime/ { print int($NF / 1000000000); exit }')
  [[ -n "$idle" && "$idle" -gt 120 ]] && exit 0
  set -- start --trigger PC-Start
fi

find_node() {
  local c v
  for c in "$TOOLS/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node $(command -v node 2>/dev/null); do
    [[ -x "$c" ]] || continue
    v=$("$c" -p 'process.versions.node.split(".")[0]' 2>/dev/null) || continue
    if [[ "$v" -ge 20 ]]; then print -r -- "$c"; return 0; fi
  done
  return 1
}

install_node() {
  local arch base sums line file hash tmp
  case "$(uname -m)" in arm64) arch=darwin-arm64 ;; *) arch=darwin-x64 ;; esac
  base="https://nodejs.org/dist/latest-v22.x"
  print "Lade Node.js (portabel, ca. 50 MB) …"
  sums=$(/usr/bin/curl -fsSL "$base/SHASUMS256.txt") || { print -u2 "SHASUMS256.txt nicht erreichbar."; return 1; }
  line=$(print -r -- "$sums" | /usr/bin/grep -E "node-v[0-9.]+-$arch\.tar\.gz$" | head -n 1)
  [[ -n "$line" ]] || { print -u2 "Node.js-Paket für $arch nicht gefunden."; return 1; }
  hash=${line%% *}; file=${line##* }
  tmp=$(/usr/bin/mktemp -d)
  /usr/bin/curl -fL --progress-bar -o "$tmp/$file" "$base/$file" || { rm -rf "$tmp"; return 1; }
  if [[ "$(/usr/bin/shasum -a 256 "$tmp/$file" | cut -d' ' -f1)" != "$hash" ]]; then
    print -u2 "Prüfsumme von Node.js stimmt nicht."; rm -rf "$tmp"; return 1
  fi
  /usr/bin/tar -xzf "$tmp/$file" -C "$tmp" || { rm -rf "$tmp"; return 1; }
  mkdir -p "$TOOLS"; rm -rf "$TOOLS/node"
  mv "$tmp/${file%.tar.gz}" "$TOOLS/node"
  rm -rf "$tmp"
}

NODE=$(find_node)
if [[ -z "$NODE" ]]; then
  if [[ "${1:-}" == setup ]]; then
    install_node && NODE=$(find_node)
  fi
  if [[ -z "${NODE:-}" ]]; then
    print -u2 "Node.js ab Version 20 fehlt. \"AutoTiming-Setup.command\" ausführen."
    exit 1
  fi
fi
exec "$NODE" "$SCRIPT_DIR/autotiming.mjs" "$@"
