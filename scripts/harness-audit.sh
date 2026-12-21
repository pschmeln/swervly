#!/usr/bin/env bash
# Harness audit: a read-only monthly look at the agent setup. Changes nothing.
# Usage: scripts/harness-audit.sh [days]   (default 30)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
days="${1:-30}"
since="$(date -d "$days days ago" +%Y-%m-%d 2>/dev/null || date -v-"$days"d +%Y-%m-%d)"
git fetch -q origin main 2>/dev/null || true

echo "== Agent-facing text on origin/main =="
for f in AGENTS.md docs/AGENT_SAFETY.md docs/FEATURES.md CONTRIBUTING.md .cursor/rules/swervly-rules.mdc .claude/skills/*/SKILL.md .github/pull_request_template.md; do
  [ -f "$f" ] && printf '%5s lines  %s\n' "$(wc -l < "$f")" "$f"
done

echo
echo "== Pull requests merged since $since =="
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh pr list --state merged --search "merged:>=$since" --limit 100 --json number,title,body,files \
    --jq '.[] | "#\(.number) \(.title) | files \(.files|length) | evidence: \(if (.body//"")|test("## How I checked") then "yes" else "NO" end) | preflight: \(if (.body//"")|test("preflight";"i") then "yes" else "NO" end)"'
else
  echo "gh is not installed or not logged in; listing merged commits instead"
  git log origin/main --since="$since" --oneline
fi

echo
echo "== Fixes that followed another merge (possible escaped bugs) =="
git log origin/main --since="$since" --format='%h %s' | grep -iE 'fix|revert|hotfix' || echo "none found"

echo
echo "== Feature map paths that no longer exist =="
grep -oE '(src|tests)/[][A-Za-z0-9_./-]+' docs/FEATURES.md | sed 's/[.,]$//' | sort -u | while read -r p; do
  [ -e "$p" ] || echo "missing: $p"
done
echo "(done)"
