#!/bin/zsh
# Neueste Version aus den GitHub-Releases installieren, --force = erneut installieren
exec "${0:A:h}/run.sh" upgrade "$@"
