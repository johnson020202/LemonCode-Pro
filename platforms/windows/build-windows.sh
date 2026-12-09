#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist/windows"
PKG_NAME="LemonCode-Pro-v6.2.0-windows-x64"
STAGE_DIR="${DIST_DIR}/${PKG_NAME}"
ZIP_OUT="${DIST_DIR}/${PKG_NAME}.zip"

echo "[1/4] Cross-compiling native Win32 launcher (LemonCode.exe)..."
(
  cd "${ROOT_DIR}/platforms/windows"
  CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
    cargo build --release --target x86_64-pc-windows-gnu
)

echo "[2/4] Staging Windows x64 package..."
rm -rf "${STAGE_DIR}" "${ZIP_OUT}"
mkdir -p "${STAGE_DIR}"
cp "${ROOT_DIR}/platforms/windows/target/x86_64-pc-windows-gnu/release/LemonCode.exe" "${STAGE_DIR}/LemonCode.exe"
cp "${ROOT_DIR}/turbo-engine/target/x86_64-pc-windows-gnu/release/lemoncode-turbo.exe" "${STAGE_DIR}/lemoncode-turbo.exe"
cp "${ROOT_DIR}/public/logo/icons/icon.ico" "${STAGE_DIR}/LemonCode.ico"

echo "[3/4] Staging standalone Desktop runtime..."
node "${ROOT_DIR}/scripts/stage-desktop-runtime.mjs" "${STAGE_DIR}/runtime"

cat > "${STAGE_DIR}/README-Windows.txt" <<'EOF'
LemonCode Pro v6.2.0 (Windows x64 Native Edition)
=================================================
1. 零 Electron 膨胀：原生 Win32 启动器 + Rust Turbo 极速引擎 + WebView2/Edge 独立窗口。
2. 环境要求：Windows 10 / 11 x64（系统自带 Microsoft Edge / WebView2）以及 Node.js 22+（或将 node.exe 放入本目录同级）。
3. 启动方式：直接双击 LemonCode.exe。
4. 手机极速扫码同步：打开左侧边栏或「设置 -> 远程控制」，点击启动配对显示二维码，使用 LemonCode Pro 安卓端「扫一扫」即可毫秒级局域网/USB/中继直连同步开发！
EOF

echo "[4/4] Creating Windows x64 release ZIP..."
(
  cd "${DIST_DIR}"
  COPYFILE_DISABLE=1 zip -qry "${ZIP_OUT}" "${PKG_NAME}"
)

ls -lh "${ZIP_OUT}"
echo "[windows] Done -> ${ZIP_OUT}"
