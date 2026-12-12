#!/usr/bin/env bash
# Offline test: run the collector on test/fixtures in a scratch copy, then build.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
cp -r "$here/config" "$here/data" "$here/scripts" "$here/template" "$here/test" "$tmp/"
mkdir -p "$tmp/docs"
cd "$tmp"
node scripts/collect.mjs --fixtures
node scripts/build.mjs
node scripts/pages.mjs
node scripts/health.mjs
node scripts/drafts.mjs --date 2026-12-20
node test/check.mjs
echo "scratch: $tmp"
