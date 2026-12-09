#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist/macos"
APP_BUNDLE="${DIST_DIR}/LemonCode.app"
CONTENTS_DIR="${APP_BUNDLE}/Contents"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
RES_DIR="${CONTENTS_DIR}/Resources"
DMG_STAGING="${DIST_DIR}/dmg-root"
DMG_OUT="${DIST_DIR}/LemonCode-Pro-v6.5.1-macos-arm64.dmg"
BUNDLE_ID="com.lemoncode.pro.desktop"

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
  echo "-"
}

echo "[1/5] Preparing macOS app bundle skeleton..."
rm -rf "${APP_BUNDLE}" "${DMG_STAGING}" "${DMG_OUT}"
mkdir -p "${MACOS_DIR}" "${RES_DIR}"

echo "[2/5] Compiling Swift AppKit + WKWebView native shell..."
swiftc -O \
  -framework Cocoa \
  -framework WebKit \
  "${ROOT_DIR}/platforms/macos/main.swift" \
  -o "${MACOS_DIR}/LemonCode"

echo "[3/5] Embedding lemoncode-turbo engine & standalone runtime..."
cp "${ROOT_DIR}/turbo-engine/target/release/lemoncode-turbo" "${MACOS_DIR}/lemoncode-turbo"
chmod +x "${MACOS_DIR}/LemonCode" "${MACOS_DIR}/lemoncode-turbo"
cp "${ROOT_DIR}/public/logo/icons/icon.icns" "${RES_DIR}/AppIcon.icns"
node "${ROOT_DIR}/scripts/stage-desktop-runtime.mjs" "${RES_DIR}/runtime"

cat > "${CONTENTS_DIR}/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>LemonCode</string>
  <key>CFBundleExecutable</key>
  <string>LemonCode</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.lemoncode.pro.desktop</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>LemonCode</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>6.5.1</string>
  <key>CFBundleVersion</key>
  <string>6050100</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSScreenCaptureUsageDescription</key>
  <string>LemonCode Pro 需要屏幕录制权限以支持 Computer Use 屏幕感知与自动化操作。</string>
  <key>NSAccessibilityUsageDescription</key>
  <string>LemonCode Pro 需要辅助功能权限以支持 Computer Use 窗口控制与键鼠操作。</string>
  <key>NSAppleEventsUsageDescription</key>
  <string>LemonCode Pro 需要自动化权限以协同控制桌面应用。</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
    <key>NSAllowsArbitraryLoads</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

SIGN_ID="$(resolve_codesign_identity)"
if [[ "${SIGN_ID}" != "-" ]]; then
  echo "[4/5] Signing LemonCode.app with persistent certificate (${SIGN_ID}) for permanent macOS TCC..."
  codesign --force --sign "${SIGN_ID}" \
    --identifier "${BUNDLE_ID}.turbo" \
    --requirements "=designated => identifier \"${BUNDLE_ID}.turbo\" and certificate leaf[subject.CN] = \"${SIGN_ID}\"" \
    "${MACOS_DIR}/lemoncode-turbo"
  codesign --force --sign "${SIGN_ID}" \
    --identifier "${BUNDLE_ID}" \
    --requirements "=designated => identifier \"${BUNDLE_ID}\" and certificate leaf[subject.CN] = \"${SIGN_ID}\"" \
    "${APP_BUNDLE}"
  codesign --verify --deep --strict --verbose=2 "${APP_BUNDLE}"
else
  echo "[4/5] Ad-hoc signing LemonCode.app (no persistent Keychain identity found)..."
  codesign --force --deep --sign - "${APP_BUNDLE}"
fi

echo "[5/5] Creating compressed macOS arm64 DMG..."
mkdir -p "${DMG_STAGING}"
cp -R "${APP_BUNDLE}" "${DMG_STAGING}/LemonCode.app"
ln -s /Applications "${DMG_STAGING}/Applications"
hdiutil create -volname "LemonCode Pro 6.5.1" -srcfolder "${DMG_STAGING}" -ov -format UDZO "${DMG_OUT}"
rm -rf "${DMG_STAGING}"

ls -lh "${DMG_OUT}"
echo "[macos] Done -> ${DMG_OUT}"
