#!/usr/bin/env bash
# Measures the memory footprint of one Pewit run (docs/PERFORMANCE.md, D-015): Pewit itself plus
# the WebKit helper processes that appeared with it, summed. CPU of the same processes after the
# wait is printed too.
#
# Usage: scripts/measure-memory.sh <path to Pewit.app> <data dir> [seconds to wait, default 12]
#
# The data dir is passed as PEWIT_DATA_DIR, which only debug builds read (`tauri build --debug`
# keeps the production frontend), so a measurement never touches the real data. WebKit helpers
# are found by comparing the list before and after the start, so keep other WebKit apps from
# opening new pages while it runs. The run is ended at the end.
set -euo pipefail

app="${1:?path to Pewit.app}"
data="${2:?data dir}"
wait_seconds="${3:-12}"
binary="$app/Contents/MacOS/pewit"
[[ -x "$binary" ]] || { echo "no binary at $binary" >&2; exit 1; }

helpers() { pgrep -f 'com.apple.WebKit\.' | sort -n || true; }

# Footprint of one process in MB (footprint prints KB or MB).
footprint_mb() {
  footprint -p "$1" 2>/dev/null | awk '/Footprint:/ {
    for (i = 1; i <= NF; i++) if ($i == "Footprint:") { value = $(i + 1); unit = $(i + 2) }
    if (unit == "KB") value = value / 1024
    if (unit == "GB") value = value * 1024
    printf "%.1f", value; exit
  }'
}

before="$(helpers)"
mkdir -p "$data"
PEWIT_DATA_DIR="$data" "$binary" >/dev/null 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep "$wait_seconds"
kill -0 "$pid" 2>/dev/null || { echo "Pewit exited early" >&2; exit 1; }

new_helpers="$(comm -13 <(echo "$before") <(helpers))"
total=0
printf '%-28s %8s %6s\n' process MB cpu%
for each in "$pid" $new_helpers; do
  name="$(ps -o comm= -p "$each" | xargs basename)"
  mb="$(footprint_mb "$each")"
  cpu="$(ps -o %cpu= -p "$each" | tr -d ' ')"
  printf '%-28s %8s %6s\n' "$name" "${mb:-?}" "${cpu:-?}"
  total="$(awk -v a="$total" -v b="${mb:-0}" 'BEGIN { printf "%.1f", a + b }')"
done
printf '%-28s %8s\n' TOTAL "$total"
