#!/bin/zsh
# Einzeiler-Start für neue Macs ohne Installer (umgeht die Gatekeeper-Warnung des nicht signierten .pkg):
#   zsh -c "$(curl -fsSL https://raw.githubusercontent.com/therealkarle/AutoTimeLog/main/mac/get.sh)"
# Lädt das neueste Release-Paket nach ~/Applications/AutoTiming und startet das Setup.
set -eu
repo="therealkarle/AutoTimeLog"
target="$HOME/Applications/AutoTiming"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
url=$(curl -fsSL -H 'User-Agent: AutoTiming-Setup' "https://api.github.com/repos/$repo/releases/latest" \
  | /usr/bin/grep -o '"browser_download_url": *"[^"]*\.zip"' | head -n 1 | sed 's/.*"\(https[^"]*\)"/\1/')
[[ -n "$url" ]] || { print -u2 "Kein Release-Paket gefunden."; exit 1; }
print "Lade $url …"
curl -fL --progress-bar -o "$tmp/paket.zip" "$url"
/usr/bin/ditto -x -k "$tmp/paket.zip" "$tmp/x"
pkg="$tmp/x/AutoTiming"
mkdir -p "$target/apps-script"
cp "$pkg/mac/"* "$target/"
cp "$pkg/apps-script/Code.gs" "$pkg/apps-script/appsscript.json" "$target/apps-script/"
for f in VERSION LICENSE README.md FORMULAR.md config.example.json; do [[ -f "$pkg/$f" ]] && cp "$pkg/$f" "$target/"; done
chmod 755 "$target/"*.command "$target/run.sh" "$target/autotiming.mjs"
exec "$target/run.sh" setup
