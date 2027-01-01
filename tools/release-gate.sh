#!/bin/sh
# Blueprint §9 and Amendment 1 §5. The automated half runs here, against one
# clean commit. The rest is printed, because a pass is not a release approval.
set -e
[ -n "$TEST_DATABASE_URL" ] || { echo 'release-gate: set TEST_DATABASE_URL; database tests would be skipped' >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo 'release-gate: commit first; evidence must name one commit' >&2; exit 1; }

npm run lint
npm run typecheck
npm test
npm run build
npm run secret-scan

echo "release-gate: automated checks passed at $(git rev-parse HEAD)"
cat <<'OPEN'
Still needed, by a person:
- Catalog links checked. No link checker exists, and seed records have no reviewer.
- Bot and impersonation exclusion shown on the deployed admission flow.
- Counsel items in blueprint section 3.2 answered or accepted.
- Independent security review, and deployment evidence for this commit.
OPEN
