#!/bin/sh
# Builds the control window as an app: app/.build/CCpoint 总控.app
# It installs nothing; see README for that.
set -eu
cd "$(dirname "$0")/.."

swift build --package-path app --configuration release --product CCpointControl
bin=$(swift build --package-path app --configuration release --show-bin-path)
bundle='app/.build/CCpoint 总控.app'

rm -rf "$bundle"
mkdir -p "$bundle/Contents/MacOS"
cp "$bin/CCpointControl" "$bundle/Contents/MacOS/CCpointControl"
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>local.ccpoint.control</string>
  <key>CFBundleName</key><string>CCpoint 总控</string>
  <key>CFBundleExecutable</key><string>CCpointControl</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleDevelopmentRegion</key><string>zh-Hans</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
plutil -lint -s "$bundle/Contents/Info.plist"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
echo "$bundle"
