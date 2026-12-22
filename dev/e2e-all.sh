#!/bin/sh
# Runs every browser test one after the other (headless Chrome, python3 for the harness) and prints the exit code of each. Exit 0 only when all are 0.
#   sh dev/e2e-all.sh [log-folder]      with a folder, each run's output is written to <folder>/<script>.log
cd "$(dirname "$0")/.." || exit 2
log="${1:-}"
[ -n "$log" ] && mkdir -p "$log"
bad=0
for t in e2e-modeler e2e-m4 e2e-keys e2e-export e2e-gewand e2e-measure e2e-lite e2e-accent e2e-selection e2e-assembly e2e-precise; do
  [ -f "dev/$t.mjs" ] || continue
  if [ -n "$log" ]; then node "dev/$t.mjs" > "$log/$t.log" 2>&1; else node "dev/$t.mjs" > /dev/null 2>&1; fi
  code=$?
  skipped=""; [ -n "$log" ] && grep -q '^skipped' "$log/$t.log" && skipped=" - skipped, not for this edition"
  echo "$t: exit $code$([ -n "$log" ] && echo " ($(grep -c '^ok' "$log/$t.log") ok, $(grep -c '^FAIL' "$log/$t.log") FAIL)")$skipped"
  [ "$code" = 0 ] || bad=1
done
exit $bad
