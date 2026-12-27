#!/bin/sh
# Builds the app for the iPhone simulator, starts it and checks that it keeps running
set -eu
cd "$(dirname "$0")/.."
build=$(mktemp -d)
version=$(node -p "require('./package.json').version")
xcodebuild -project ios/AetherBrowser.xcodeproj -target AetherBrowser -configuration Debug -sdk iphonesimulator \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$version" CODE_SIGNING_ALLOWED=NO \
  SYMROOT="$build/out" OBJROOT="$build/obj" -quiet build
phone=$(xcrun simctl list devices available -j | node -e '
  const all = Object.values(JSON.parse(require("fs").readFileSync(0)).devices).flat().filter(d => d.name.startsWith("iPhone"));
  if (!all.length) throw new Error("No iPhone simulator");
  console.log(all[all.length - 1].udid)')
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" "$build/out/Debug-iphonesimulator/AetherBrowser.app"
pid=$(xcrun simctl launch "$phone" com.aether.browser.ios | awk '{print $2}')
sleep 20
mkdir -p dist
xcrun simctl io "$phone" screenshot dist/ios-home.png
kill -0 "$pid" || { echo "The app stopped by itself"; exit 1; }
xcrun simctl shutdown "$phone"
echo "The iPhone app started and kept running"
