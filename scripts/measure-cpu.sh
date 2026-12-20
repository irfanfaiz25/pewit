#!/usr/bin/env bash
# Measures the CPU and memory of one Pewit run over a time window (docs/PERFORMANCE.md): Pewit and the WebKit helpers
# that appeared with it. CPU is the change in each process's CPU time over the window, so it shows the work done in
# that window, not an average over the whole life of the process (what `ps %cpu` gives).
#
# Usage: scripts/measure-cpu.sh <path to Pewit.app> <data dir> <window seconds> [print every N seconds]
#
# Use a debug bundle with the production page (`pnpm --filter desktop tauri build --debug --bundles app`): only debug
# builds read PEWIT_DATA_DIR, so a measurement never touches the real data. The run starts 25 s before the window, so
# the start-up work is left out. Set FAKE_HOME to run with another home folder: Pewit then reads the agent logs under
# it (`$FAKE_HOME/.claude/projects`, `$FAKE_HOME/.codex/sessions`), which is how a working agent is simulated without
# touching your own logs. Keep other WebKit apps from opening pages while it runs; helpers are found by comparing the
# list before and after the start. The run is ended at the end.
set -euo pipefail

app="${1:?path to Pewit.app}"
data="${2:?data dir}"
window="${3:?window in seconds}"
every="${4:-0}"
binary="$app/Contents/MacOS/pewit"
[[ -x "$binary" ]] || { echo "no binary at $binary" >&2; exit 1; }

helpers() { pgrep -f 'com.apple.WebKit\.' | sort -n || true; }
# "0:01.23" or "1:02:03.45" to seconds
secs() { awk -F'[:.]' '{ if (NF == 3) print $1*60 + $2 + $3/100; else print $1*3600 + $2*60 + $3 + $4/100 }'; }
cpu_of() { ps -o cputime= -p "$1" 2>/dev/null | tr -d ' ' | secs; }
footprint_mb() {
  footprint -p "$1" 2>/dev/null | awk '/Footprint:/ {
    for (i = 1; i <= NF; i++) if ($i == "Footprint:") { value = $(i + 1); unit = $(i + 2) }
    if (unit == "KB") value = value / 1024
    if (unit == "GB") value = value * 1024
    printf "%.1f", value; exit
  }'
}
sum_cpu() { local total=0; for each in "$@"; do total="$(awk -v a="$total" -v b="$(cpu_of "$each" || echo 0)" 'BEGIN { print a + b }')"; done; echo "$total"; }
sum_mb() { local total=0; for each in "$@"; do total="$(awk -v a="$total" -v b="$(footprint_mb "$each" || echo 0)" 'BEGIN { print a + b }')"; done; echo "$total"; }

before="$(helpers)"
mkdir -p "$data"
HOME="${FAKE_HOME:-$HOME}" PEWIT_DATA_DIR="$data" "$binary" >/dev/null 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 25
kill -0 "$pid" 2>/dev/null || { echo "Pewit exited early" >&2; exit 1; }
pids="$pid $(comm -13 <(echo "$before") <(helpers))"

starts="$(mktemp)"
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f "$starts"' EXIT
for each in $pids; do echo "$each $(cpu_of "$each")" >> "$starts"; done
began="$(date +%s)"; first="$(sum_cpu $pids)"; last="$first"
if [[ "$every" -gt 0 ]]; then
  while (( $(date +%s) - began + every <= window )); do
    sleep "$every"
    now="$(sum_cpu $pids)"
    printf '  t+%3ss  cpu %5.1f%%  footprint %s MB\n' "$(( $(date +%s) - began ))" \
      "$(awk -v a="$now" -v b="$last" -v e="$every" 'BEGIN { print (a - b) / e * 100 }')" "$(sum_mb $pids)"
    last="$now"
  done
else
  sleep "$window"
fi
elapsed=$(( $(date +%s) - began ))
printf '%-30s %8s\n' process cpu%
for each in $pids; do
  name="$(basename "$(ps -o comm= -p "$each")")"
  begin="$(awk -v p="$each" '$1 == p { print $2 }' "$starts")"
  printf '%-30s %7.2f%%\n' "$name" "$(awk -v a="$(cpu_of "$each")" -v b="$begin" -v e="$elapsed" 'BEGIN { print (a - b) / e * 100 }')"
done
printf 'TOTAL  cpu %.2f%% over %ss, footprint %s MB, %s processes\n' \
  "$(awk -v a="$(sum_cpu $pids)" -v b="$first" -v e="$elapsed" 'BEGIN { print (a - b) / e * 100 }')" \
  "$elapsed" "$(sum_mb $pids)" "$(echo $pids | wc -w | tr -d ' ')"
