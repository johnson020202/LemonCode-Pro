#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist/macos"
APP_BUNDLE="${DIST_DIR}/LemonCode.app"
CONTENTS_DIR="${APP_BUNDLE}/Contents"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
RES_DIR="${CONTENTS_DIR}/Resources"
DMG_STAGING="${DIST_DIR}/dmg-root"
DMG_OUT="${DIST_DIR}/LemonCode-Pro-v6.0.0-macos-arm64.dmg"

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
  <string>6.0.0</string>
  <key>CFBundleVersion</key>
  <string>6000000</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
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

echo "[4/5] Ad-hoc signing LemonCode.app..."
codesign --force --deep --sign - "${APP_BUNDLE}"

echo "[5/5] Creating compressed macOS arm64 DMG..."
mkdir -p "${DMG_STAGING}"
cp -R "${APP_BUNDLE}" "${DMG_STAGING}/LemonCode.app"
ln -s /Applications "${DMG_STAGING}/Applications"
hdiutil create -volname "LemonCode Pro 6.0" -srcfolder "${DMG_STAGING}" -ov -format UDZO "${DMG_OUT}"
rm -rf "${DMG_STAGING}"

ls -lh "${DMG_OUT}"
echo "[macos] Done -> ${DMG_OUT}"
