#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
: "${NODE_OPTIONS:=--max-old-space-size=6144}"
export NODE_OPTIONS
node scripts/android/build-standalone.mjs
(cd apps/android && ./gradlew --no-daemon testDebugUnitTest lintDebug assembleDebug)
node scripts/android/verify-apk.mjs
