***REMOVED***!/usr/bin/env bash
***REMOVED*** UI drift gate (ProdGrade spec §2, Option B).
***REMOVED***
***REMOVED*** Fails the build when the canonical UI files in this repo do not match the
***REMOVED*** hash recorded in `src/components/ui/UI_VERSION.json` — i.e. someone edited
***REMOVED*** a mirrored file by hand instead of changing it in Admin (the canonical
***REMOVED*** source) and syncing with `tools/sync-ui.sh`. Also fails when the pin's
***REMOVED*** `sourceCommit` is not a commit in this repo's history.
***REMOVED***
***REMOVED*** Run in CI on every PR. Run locally with: bash tools/check-ui-drift.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIN="$REPO_ROOT/src/components/ui/UI_VERSION.json"

CANONICAL_FILES=(
  src/components/ui/LoadingPage.tsx
  src/components/ui/PageHeader.tsx
  src/components/ui/ThemeToggle.tsx
  src/components/ui/index.ts
  src/lib/cn.ts
  src/styles/tokens.css
)

[ -f "$PIN" ] || { echo "UI drift gate: $PIN is missing — run bash tools/sync-ui.sh --self" >&2; exit 1; }

ACTUAL="$(cd "$REPO_ROOT" && printf '%s\n' "${CANONICAL_FILES[@]}" | sort | xargs sha256sum | sha256sum | cut -d' ' -f1)"
PINNED="$(python3 -c "import json; print(json.load(open('$PIN'))['filesHash'])")"
COMMIT="$(python3 -c "import json; print(json.load(open('$PIN'))['sourceCommit'])")"

if [ "$ACTUAL" != "$PINNED" ]; then
  echo "UI drift gate FAILED: canonical UI files do not match UI_VERSION.json" >&2
  echo "  filesHash in pin: $PINNED" >&2
  echo "  actual files hash: $ACTUAL" >&2
  echo "  Fix: change the UI in SupaCore/admin-console (the canonical source), then run bash tools/sync-ui.sh --self" >&2
  exit 1
fi

if ! git -C "$REPO_ROOT" cat-file -e "${COMMIT}^{commit}" 2>/dev/null; then
  echo "UI drift gate FAILED: sourceCommit $COMMIT is not a commit in this repo's history" >&2
  exit 1
fi

echo "UI drift gate OK: filesHash=$ACTUAL sourceCommit=$COMMIT"
