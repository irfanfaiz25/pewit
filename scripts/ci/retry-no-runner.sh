#!/usr/bin/env bash
# Starts a workflow run again when it failed only because GitHub had no machine for it (KI-020, D-145).
#
#   retry-no-runner.sh <run id> [--dry-run]
#
# Prints "retry" or "keep" with the reason. Every job that did not succeed must carry GitHub's own words for it, so a
# job that ran and failed, or that a person cancelled, is never started again. Needs `gh` and GITHUB_REPOSITORY.
set -euo pipefail

run="${1:?usage: retry-no-runner.sh <run id> [--dry-run]}"
dry="${2:-}"
repo="repos/${GITHUB_REPOSITORY:?}"
max_attempts=3
reason="was not acquired by Runner"
keep() { echo "keep: $1"; exit 0; }

IFS=$'\t' read -r attempt workflow branch < <(
  gh api "$repo/actions/runs/$run" --jq '[.run_attempt, .workflow_id, .head_branch] | @tsv')
[ "$attempt" -le "$max_attempts" ] || keep "started again $max_attempts times already"

# A newer run of the same branch takes its place, and starting this one would cancel it (`concurrency`).
newest=$(gh api --method GET "$repo/actions/workflows/$workflow/runs" -f branch="$branch" -F per_page=1 \
  --jq '.workflow_runs[0].id')
[ "$newest" = "$run" ] || keep "a newer run took its place"

# Jobs that wait for the failed one are skipped, and start again with it.
jobs=$(gh api "$repo/actions/runs/$run/jobs?filter=latest&per_page=100" \
  --jq '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped") | [.id, (.steps | length)] | @tsv')
[ -n "$jobs" ] || keep "no job failed"

while IFS=$'\t' read -r job steps; do
  [ "$steps" -eq 0 ] || keep "job $job ran and did not succeed"
  gh api "$repo/check-runs/$job/annotations" --jq '.[].message' | grep -q "$reason" \
    || keep "job $job stopped for another reason"
done <<< "$jobs"

echo "retry: no machine for run $run (attempt $attempt)"
[ "$dry" = "--dry-run" ] || gh api --method POST "$repo/actions/runs/$run/rerun-failed-jobs" --silent
