#!/bin/bash
# Baut AutoTiming-macOS.pkg (nur auf macOS: pkgbuild und productbuild gehören zu den Xcode Command Line Tools).
# Inhalt: Git-Stand (git archive, ohne export-ignore) flach in ~/Applications/AutoTiming.
# Installiert wird nur für den angemeldeten Benutzer, ohne Administratorrechte. Danach öffnet sich das Setup im Terminal.
# Aufruf: build/Build-MacPkg.sh [Zielordner]   (Standard: build/out)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/build/out}"
mkdir -p "$out"; out="$(cd "$out" && pwd)"
v="$(tr -d '[:space:]' < "$root/VERSION")"
id="io.github.therealkarle.autotiming"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/src" "$work/root/AutoTiming/apps-script" "$work/scripts"
git -C "$root" archive --format=tar HEAD | tar -x -C "$work/src"
stage="$work/root/AutoTiming"
cp "$work/src/mac/"* "$stage/"
cp "$work/src/apps-script/Code.gs" "$work/src/apps-script/appsscript.json" "$stage/apps-script/"
for f in VERSION LICENSE README.md FORMULAR.md config.example.json; do cp "$work/src/$f" "$stage/"; done
chmod 755 "$stage/"*.command "$stage/run.sh" "$stage/autotiming.mjs"
cp "$root/build/macos/postinstall" "$work/scripts/postinstall"
chmod 755 "$work/scripts/postinstall"

pkgbuild --root "$work/root" --install-location /Applications --identifier "$id" --version "$v" \
  --ownership recommended --scripts "$work/scripts" "$work/AutoTiming-component.pkg"
sed "s/@VERSION@/$v/g" "$root/build/macos/distribution.xml" > "$work/distribution.xml"
productbuild --distribution "$work/distribution.xml" --resources "$root/build/macos/resources" \
  --package-path "$work" "$out/AutoTiming-macOS.pkg"
ls -l "$out/AutoTiming-macOS.pkg"
