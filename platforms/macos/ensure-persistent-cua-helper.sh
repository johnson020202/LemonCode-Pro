#!/usr/bin/env bash
# Idempotently installs and signs an immutable, dedicated Computer Use Helper
# (`~/.lemoncode-pro/computer-use/LCode Computer Use.app`) with the persistent
# Keychain certificate (`LemonDesk Local Signing`) and a stable Designated Requirement
# so macOS TCC (Accessibility + Screen Recording) stays permanently valid across upgrades.
#
# CRITICAL: LCode Computer Use.app is a Node SEA whose embedded `bootstrap.cjs` hashes
# `Contents/Info.plist` and `Contents/Resources/runtime/*` against `runtime-manifest.json`,
# and ONLY allows signature mutations on `signedMutablePaths` (the 4 Mach-O binaries).
# Therefore we keep `Info.plist` (`dev.lcode.cua-helper`) and `runtime/*` 100% unmodified,
# and ONLY sign those 4 Mach-O files + the outer `.app` bundle with the persistent cert.
set -euo pipefail

HELPER_ROOT="${HOME}/.lemoncode-pro/computer-use"
TARGET_APP="${HELPER_ROOT}/LCode Computer Use.app"
STALE_RENAMED_APP="${HELPER_ROOT}/LemonCode Computer Use.app"
HELPER_BUNDLE_ID="dev.lcode.cua-helper"

resolve_codesign_identity() {
  if [[ -n "${LEMONCODE_CODESIGN_IDENTITY:-}" ]]; then
    echo "${LEMONCODE_CODESIGN_IDENTITY}"
    return
  fi
  local identities
  identities="$(security find-identity -v -p codesigning 2>/dev/null || true)"
  if echo "${identities}" | grep -q '"LemonDesk Local Signing"'; then
    echo "LemonDesk Local Signing"
    return
  fi
  local first_cert
  first_cert="$(echo "${identities}" | sed -nE 's/.*"(Developer ID Application:[^"]+|Apple Development:[^"]+|LemonCode[^"]*)".*/\1/p' | head -n 1 || true)"
  if [[ -n "${first_cert}" ]]; then
    echo "${first_cert}"
    return
  fi
  echo ""
}

SIGN_ID="$(resolve_codesign_identity)"
if [[ -z "${SIGN_ID}" ]]; then
  echo "[cua-helper] No persistent Keychain signing identity found; skipping persistent helper signing."
  exit 0
fi

# Clean up any legacy renamed helper bundle from earlier draft builds.
if [[ -d "${STALE_RENAMED_APP}" ]]; then
  rm -rf "${STALE_RENAMED_APP}"
fi

# Idempotency check: if already installed, matching bundle ID, and validly signed with SIGN_ID
# under the stable Designated Requirement, NEVER overwrite or re-sign so macOS TCC grants
# remain permanently anchored across every restart and upgrade!
if [[ -d "${TARGET_APP}" ]]; then
  if codesign --verify --deep --strict "${TARGET_APP}" >/dev/null 2>&1; then
    DETAILS="$(codesign -dv --verbose=4 "${TARGET_APP}" 2>&1 || true)"
    REQ="$(codesign -d -r - "${TARGET_APP}" 2>&1 || true)"
    if echo "${DETAILS}" | grep -q "Identifier=${HELPER_BUNDLE_ID}" &&
       echo "${DETAILS}" | grep -q "Authority=${SIGN_ID}" &&
       echo "${REQ}" | grep -q "certificate leaf\[subject.CN\] = \"${SIGN_ID}\""; then
      echo "[cua-helper] Persistent cert-signed helper already installed and verified: ${TARGET_APP}"
      exit 0
    fi
  fi
fi

SOURCE_APP=""
for candidate in \
  "/Applications/LCode.app/Contents/Resources/cua-helper/LCode Computer Use.app" \
  "${HOME}/.lcode/computer-use/LCode Computer Use.app"; do
  if [[ -d "${candidate}" ]]; then
    SOURCE_APP="${candidate}"
    break
  fi
done

if [[ -z "${SOURCE_APP}" ]]; then
  echo "[cua-helper] Base LCode Computer Use.app not found; skipping."
  exit 0
fi

mkdir -p "${HELPER_ROOT}"
chmod 700 "${HELPER_ROOT}"
STAGING_APP="${HELPER_ROOT}/.staging-helper-$$.app"
rm -rf "${STAGING_APP}"
ditto --rsrc --extattr "${SOURCE_APP}" "${STAGING_APP}"

# Sign ONLY the `signedMutablePaths` Mach-O binaries inside-out, then outer `.app` bundle
# with an explicit stable Designated Requirement (no volatile ad-hoc CDHash!).
REQ_STR="=designated => identifier \"${HELPER_BUNDLE_ID}\" and certificate leaf[subject.CN] = \"${SIGN_ID}\""

while IFS= read -r -d '' bin; do
  codesign --force --sign "${SIGN_ID}" "${bin}"
done < <(find "${STAGING_APP}/Contents/Resources" -type f \( -name "*.node" -o -name "*.dylib" -o -name "*.so" \) -print0)

if [[ -f "${STAGING_APP}/Contents/MacOS/LCode Computer Use PiP" ]]; then
  codesign --force --sign "${SIGN_ID}" \
    --identifier "${HELPER_BUNDLE_ID}.pip" \
    --requirements "=designated => identifier \"${HELPER_BUNDLE_ID}.pip\" and certificate leaf[subject.CN] = \"${SIGN_ID}\"" \
    "${STAGING_APP}/Contents/MacOS/LCode Computer Use PiP"
fi

codesign --force --sign "${SIGN_ID}" \
  --identifier "${HELPER_BUNDLE_ID}" \
  --requirements "${REQ_STR}" \
  "${STAGING_APP}/Contents/MacOS/LCode Computer Use"

codesign --force --sign "${SIGN_ID}" \
  --identifier "${HELPER_BUNDLE_ID}" \
  --requirements "${REQ_STR}" \
  "${STAGING_APP}"

codesign --verify --deep --strict --verbose=2 "${STAGING_APP}"

# Verify SEA runtime-manifest integrity via a live --permission-preflight dry run.
PREFLIGHT_LOG="/tmp/cua-preflight-verify-$$.jsonl"
rm -f "${PREFLIGHT_LOG}"
"${STAGING_APP}/Contents/MacOS/LCode Computer Use" \
  --socket "/tmp/cua-preflight-verify-$$.sock" \
  --exit-log "${PREFLIGHT_LOG}" \
  --permission-preflight screen_recording >/dev/null 2>&1 || true
PREFLIGHT_OUT="$(cat "${PREFLIGHT_LOG}" 2>/dev/null || true)"
rm -f "${PREFLIGHT_LOG}" "/tmp/cua-preflight-verify-$$.sock"
if ! echo "${PREFLIGHT_OUT}" | grep -q '"event":"permission_preflight"'; then
  echo "[cua-helper] ERROR: SEA integrity preflight check failed: ${PREFLIGHT_OUT}" >&2
  rm -rf "${STAGING_APP}"
  exit 1
fi

rm -rf "${TARGET_APP}"
mv "${STAGING_APP}" "${TARGET_APP}"
echo "[cua-helper] Installed immutable persistent cert-signed helper -> ${TARGET_APP}"
echo "[cua-helper] Preflight check: ${PREFLIGHT_OUT}"
codesign -d -r - "${TARGET_APP}" 2>&1
