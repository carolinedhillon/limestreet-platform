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
npm run build
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
mkdir -p "$staging/apps/hub/dist" "$staging/apps/control-api" "$staging/deploy"
cp package.json package-lock.json "$staging/"
cp apps/hub/package.json "$staging/apps/hub/"
cp -R apps/hub/dist/browser "$staging/apps/hub/dist/"
cp -R apps/control-api/package.json apps/control-api/dist apps/control-api/migrations "$staging/apps/control-api/"
cp deploy/start.cjs "$staging/deploy/"
(
  cd "$staging"
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  if [ -n "$(find node_modules -name '*.node' -print -quit)" ]; then
    echo 'Native dependencies require packaging on the target operating system and architecture' >&2
    exit 1
  fi
  zip -qr "$archive" . -x 'node_modules/@limestreet/*'
)
