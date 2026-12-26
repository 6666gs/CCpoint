#!/bin/sh
# Builds the control window as an app: app/.build/CCpoint 总控.app
# With --install it also puts it in ~/Applications.
set -eu
cd "$(dirname "$0")/.."

fail() { echo "$1" >&2; exit 1; }

case "${1:-}" in
  '' | --install) ;;
  *) echo '用法 / Usage: scripts/build-app.sh [--install]' >&2; exit 2 ;;
esac

[ "$(uname -s)" = Darwin ] || fail '总控窗口只能在 macOS 上构建和运行 / The control window builds and runs on macOS only'
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] || fail '需要 macOS 14 或更新的系统 / macOS 14 or later is needed'
xcode-select -p >/dev/null 2>&1 || fail '缺少苹果的命令行工具，先运行 / Command Line Tools are missing, first run: xcode-select --install'
swift_major=$(swift --version 2>/dev/null | sed -n 's/.*Swift version \([0-9]*\).*/\1/p' | head -n 1)
[ "${swift_major:-0}" -ge 6 ] || fail '需要 Swift 6：请把 Xcode 或命令行工具更新到 16 或更新的版本 / Swift 6 is needed: update Xcode or the Command Line Tools to 16 or later'

name='CCpoint 总控.app'
bundle="app/.build/$name"
installed="$HOME/Applications/$name"
if [ "${1:-}" = --install ] && pgrep -f "$installed/Contents/MacOS/CCpointControl" >/dev/null; then
  fail '总控正在运行：请先右键点菜单栏图标，选“退出总控”，再运行一次 / The control window is running: right-click its menu bar icon, choose Quit Control, then run this again'
fi

swift build --package-path app --configuration release --product CCpointControl
bin=$(swift build --package-path app --configuration release --show-bin-path)
# One version for the plugin and the window.
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' plugin/.claude-plugin/plugin.json)

rm -rf "$bundle"
mkdir -p "$bundle/Contents/MacOS"
cp "$bin/CCpointControl" "$bundle/Contents/MacOS/CCpointControl"
cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>local.ccpoint.control</string>
  <key>CFBundleName</key><string>CCpoint 总控</string>
  <key>CFBundleExecutable</key><string>CCpointControl</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>CFBundleDevelopmentRegion</key><string>zh-Hans</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
plutil -lint -s "$bundle/Contents/Info.plist"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"

if [ "${1:-}" = --install ]; then
  mkdir -p "$HOME/Applications"
  ditto "$bundle" "$installed"
  echo "已装到 / Installed: $installed"
else
  echo "$bundle"
fi
