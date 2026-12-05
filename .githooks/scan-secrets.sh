#!/usr/bin/env bash
# Secret scan for the public repo. Usage: scan-secrets.sh staged | scan-secrets.sh tree <rev>
# Blocks: tokens, API keys, private keys, credential assignments, 32-hex IDs, phone numbers, forbidden files.
# Also blocks BMA GIS data files (licence unknown, user condition 2026-12-06). Emails are allowed (user decision 2026-12-05). Files under .githooks/ are exempt (they hold the patterns).
mode="${1:-staged}"; rev="${2:-HEAD}"; fail=0
TOK='gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(ant-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abpr]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[0-9a-f]{32}\b|\+[0-9]{1,3}[ -]?[0-9]{4,5}[ -]?[0-9]{5,6}\b'
KV='(api[_-]?key|secret|token|passw(or)?d|access[_-]?key|client[_-]?secret|auth)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{8,}["'"'"']'
BADFILE='(^|/)(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_[a-z0-9]+|\.git-credentials|\.npmrc|AGENTS\.md|CLAUDE\.md|\.claude/.*|\.local/.*|transcripts/.*|decisions/.*|evidences/.*|test/fixtures/.*|.*bma-[^/]*\.json)$'
if [ "$mode" = staged ]; then
  files=$(git diff --cached --name-only --diff-filter=ACMR)
  hits=$(git diff --cached -U0 -- . ':!.githooks' | grep -E '^\+' | grep -nE "$TOK" ; git diff --cached -U0 -- . ':!.githooks' | grep -E '^\+' | grep -niE "$KV")
else
  files=$(git ls-tree -r --name-only "$rev")
  hits=$(git grep -nIE "$TOK" "$rev" -- . ':!.githooks'; git grep -nIiE "$KV" "$rev" -- . ':!.githooks')
fi
bad=$(grep -E "$BADFILE" <<<"$files")
md=$(grep -E '\.md$' <<<"$files" | grep -v '^README\.md$')
[ -n "$bad" ] && { echo "BLOCKED forbidden files:"; echo "$bad"; fail=1; }
[ -n "$md" ] && { echo "BLOCKED .md files (README.md only, with approval):"; echo "$md"; fail=1; }
[ -n "$hits" ] && { echo "BLOCKED possible secret/ID/phone (values hidden):"; cut -d: -f1-2 <<<"$hits" | sort -u; fail=1; }
[ $fail = 0 ] && echo "secret scan: clean ($mode)"
exit $fail
