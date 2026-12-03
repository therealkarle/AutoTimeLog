#!/bin/zsh
# Laufende Woche sofort neu berechnen, optional --week yyyy-mm-dd
exec "${0:A:h}/run.sh" update "$@"
