#!/usr/bin/env bash
# Tests for retry-no-runner.sh with a stand-in for `gh` (no network). Run: bash scripts/ci/retry-no-runner.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail=0

# Answers with the files of the case, through the real --jq filters.
cat > "$tmp/gh" <<'G'
#!/usr/bin/env bash
filter=.; path=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --jq) filter="$2"; shift ;;
    repos/*) path="$1" ;;
  esac
  shift
done
case "$path" in
  */rerun-failed-jobs) echo yes > "$CASE/restarted"; exit 0 ;;
  */annotations) id="${path%/annotations}"; file="notes-${id##*/}.json" ;;
  */jobs\?*) file=jobs.json ;;
  */workflows/*) file=newest.json ;;
  *) file=run.json ;;
esac
jq -r "$filter" "$CASE/$file"
G
chmod +x "$tmp/gh"

none='[{"message":"The job was not acquired by Runner of type hosted even after multiple attempts"}]'
broke='[{"message":"Process completed with exit code 101."}]'

# case <name> <expected word> <restarted yes|no> <attempt> <newest run> <jobs> <annotations of job 1> [flag]
case_() {
  export CASE="$tmp/case"; rm -rf "$CASE"; mkdir "$CASE"
  echo "{\"run_attempt\":$4,\"workflow_id\":5,\"head_branch\":\"main\"}" > "$CASE/run.json"
  echo "{\"workflow_runs\":[{\"id\":$5}]}" > "$CASE/newest.json"
  echo "{\"jobs\":$6}" > "$CASE/jobs.json"
  echo "$7" > "$CASE/notes-1.json"
  echo "$broke" > "$CASE/notes-2.json"
  out=$(PATH="$tmp:$PATH" GITHUB_REPOSITORY=o/r bash "$here/retry-no-runner.sh" 9 ${8:+"$8"} 2>&1)
  restarted=no; [ -f "$CASE/restarted" ] && restarted=yes
  if [ "${out%%:*}" = "$2" ] && [ "$restarted" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: $out (restarted: $restarted)"; fail=1; fi
}
waiting='{"id":1,"conclusion":"cancelled","steps":[]}'
case_ "no machine: started again" retry yes 1 9 "[$waiting]" "$none"
case_ "jobs after it were skipped" retry yes 3 9 "[$waiting,{\"id\":3,\"conclusion\":\"skipped\",\"steps\":[]},{\"id\":4,\"conclusion\":\"success\",\"steps\":[{}]}]" "$none"
case_ "a dry run starts nothing" retry no 1 9 "[$waiting]" "$none" --dry-run
case_ "a real failure is kept" keep no 1 9 '[{"id":1,"conclusion":"failure","steps":[{},{}]}]' "$broke"
case_ "one real failure is enough" keep no 1 9 "[$waiting,{\"id\":2,\"conclusion\":\"failure\",\"steps\":[{}]}]" "$none"
case_ "cancelled by a person is kept" keep no 1 9 "[$waiting]" '[{"message":"The run was canceled by @someone."}]'
case_ "the limit" keep no 4 9 "[$waiting]" "$none"
case_ "a newer run took its place" keep no 1 10 "[$waiting]" "$none"
case_ "a green run" keep no 1 9 '[{"id":1,"conclusion":"success","steps":[{}]}]' "$none"
exit "$fail"
