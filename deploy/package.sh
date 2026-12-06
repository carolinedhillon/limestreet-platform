#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ] || [[ "$1" != /*.zip ]]; then
  echo 'Usage: bash deploy/package.sh /absolute/path/to/limestreet.zip' >&2
  exit 2
fi
archive=$1
if [ -e "$archive" ]; then
  echo 'Choose a new archive path' >&2
  exit 2
fi

cd "$(dirname "$0")/.."
source_commit=$(git rev-parse HEAD 2>/dev/null || true)
source_state=unknown
if checkout_status=$(git status --porcelain 2>/dev/null); then
  source_state=clean
  if [ -n "$checkout_status" ]; then source_state=dirty; fi
fi
npm run build
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
mkdir -p "$staging/apps/hub/dist" "$staging/apps/control-api" "$staging/deploy"
cp package.json package-lock.json "$staging/"
cp apps/hub/package.json "$staging/apps/hub/"
cp -R apps/hub/dist/browser "$staging/apps/hub/dist/"
cp -R apps/control-api/package.json apps/control-api/dist apps/control-api/migrations apps/control-api/content "$staging/apps/control-api/"
cp deploy/start.cjs "$staging/deploy/"
node -e '
  const [commit, state] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({
    commit: /^[0-9a-f]{40}$/.test(commit) ? commit : null,
    dirty: state === "unknown" ? null : state === "dirty",
    builtAt: new Date().toISOString(),
  }));
' "$source_commit" "$source_state" > "$staging/deploy/release.json"
(
  cd "$staging"
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  # The release runs on linux-x64 glibc (deploy/Dockerfile), so native modules are only valid when packaged there.
  if [ -n "$(find node_modules -name '*.node' -print -quit)" ] &&
     [ "$(node -p 'process.platform + "-" + process.arch + "-" + (process.report.getReport().header.glibcVersionRuntime ? "glibc" : "other")')" != linux-x64-glibc ]; then
    echo 'Native dependencies require packaging on linux-x64 (glibc) to match the release target' >&2
    exit 1
  fi
  zip -qr "$archive" . -x 'node_modules/@limestreet/*'
)
