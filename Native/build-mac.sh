#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p build
stage=$(mktemp -d)
app="$stage/原味.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -module-cache-path "${TMPDIR:-/tmp}/ywSwiftCache" -target "$(uname -m)-apple-macosx27.0" Gallery/*.swift -o "$app/Contents/MacOS/YW"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>YW</string>
<key>CFBundleIdentifier</key><string>com.laszzl.ywgallery</string>
<key>CFBundleName</key><string>原味</string>
<key>CFBundleDevelopmentRegion</key><string>zh-Hans</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>27.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
codesign --force --sign - "$app"
codesign --verify --strict "$app"
ditto -c -k --keepParent "$app" build/YW-Mac.zip
ditto "$app" build/原味.app
codesign --verify build/原味.app
