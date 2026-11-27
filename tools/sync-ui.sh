***REMOVED***!/usr/bin/env bash
***REMOVED*** Sync the canonical Admin UI to another SupaCore portal repo (or refresh
***REMOVED*** this repo's own pin).
***REMOVED***
***REMOVED*** Canonical source (ProdGrade spec §2, Option B — v1 decision): THIS repo,
***REMOVED*** SupaCore/admin-console, owns `tokens.css`, `components/ui/` and `cn.ts`.
***REMOVED*** The other portals (issuer-portal, compliance-console, developer-portal)
***REMOVED*** mirror FROM Admin. A UI change in Admin must be synced out — never edit a
***REMOVED*** mirrored file by hand in another repo; the drift gate in CI fails it.
***REMOVED***
***REMOVED*** Usage:
***REMOVED***   bash tools/sync-ui.sh --self                  ***REMOVED*** refresh UI_VERSION.json here
***REMOVED***   bash tools/sync-ui.sh /path/to/issuer-portal  ***REMOVED*** copy files + write pin there
***REMOVED***
***REMOVED*** The pin records the source commit the files were synced from. When run
***REMOVED*** inside a git checkout it uses `git rev-parse HEAD`; otherwise set
***REMOVED*** SOURCE_COMMIT explicitly (e.g. the base commit the sync was verified
***REMOVED*** against). The hash covers exactly the canonical file list below — the
***REMOVED*** same pipeline `tools/check-ui-drift.sh` uses, so the two cannot drift
***REMOVED*** apart silently.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE_REPO="SupaCore/admin-console"

***REMOVED*** Canonical files (relative to repo root). UI_VERSION.json is the pin, not
***REMOVED*** part of its own hash.
CANONICAL_FILES=(
  src/components/ui/LoadingPage.tsx
  src/components/ui/PageHeader.tsx
  src/components/ui/ThemeToggle.tsx
  src/components/ui/index.ts
  src/lib/cn.ts
  src/styles/tokens.css
)

canonical_hash() {
  (cd "$REPO_ROOT" && printf '%s\n' "${CANONICAL_FILES[@]}" | sort | xargs sha256sum | sha256sum | cut -d' ' -f1)
}

source_commit() {
  if [ -n "${SOURCE_COMMIT:-}" ]; then
    printf '%s' "$SOURCE_COMMIT"
  elif git -C "$REPO_ROOT" rev-parse HEAD >/dev/null 2>&1; then
    git -C "$REPO_ROOT" rev-parse HEAD
  else
    echo "sync-ui.sh: cannot determine source commit (no git checkout and SOURCE_COMMIT unset)" >&2
    exit 1
  fi
}

write_pin() {
  local target_dir="$1"
  local hash="$2"
  local commit="$3"
  local files_json
  files_json=$(printf '"%s",' "${CANONICAL_FILES[@]}" | sed 's/,$//')
  cat > "$target_dir/src/components/ui/UI_VERSION.json" <<EOF
{
  "sourceRepo": "$SOURCE_REPO",
  "sourceCommit": "$commit",
  "filesHash": "$hash",
  "files": [$files_json],
  "note": "Admin Console is the canonical source for the mirrored UI (ProdGrade spec §2, Option B). Do not edit these files by hand in this repo — change them in SupaCore/admin-console and run tools/sync-ui.sh. The drift gate (tools/check-ui-drift.sh, CI) fails the build when filesHash does not match the files."
}
EOF
}

usage() {
  echo "Usage: bash tools/sync-ui.sh --self | <target-repo-path>" >&2
  exit 1
}

[ $***REMOVED*** -eq 1 ] || usage
HASH="$(canonical_hash)"
COMMIT="$(source_commit)"

if [ "$1" = "--self" ]; then
  write_pin "$REPO_ROOT" "$HASH" "$COMMIT"
  echo "UI pin refreshed: filesHash=$HASH sourceCommit=$COMMIT"
  exit 0
fi

TARGET="$(cd "$1" && pwd)"
for f in "${CANONICAL_FILES[@]}"; do
  mkdir -p "$TARGET/$(dirname "$f")"
  cp "$REPO_ROOT/$f" "$TARGET/$f"
done
mkdir -p "$TARGET/src/components/ui"
write_pin "$TARGET" "$HASH" "$COMMIT"
echo "Synced ${***REMOVED***CANONICAL_FILES[@]} canonical UI files to $TARGET"
echo "  filesHash=$HASH sourceCommit=$COMMIT"
echo "Open a PR in the target repo with these files + the updated UI_VERSION.json."
