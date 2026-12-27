#!/bin/sh
# Builds the iPhone app without a signature and packs it as dist/AETHER-Browser-ios-unsigned.ipa
set -eu
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
xcodebuild -project ios/AetherBrowser.xcodeproj -target AetherBrowser -configuration Release -sdk iphoneos \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$version" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  SYMROOT="$build/out" OBJROOT="$build/obj" -quiet build
app="$build/out/Release-iphoneos/AetherBrowser.app"
test -x "$app/AetherBrowser" # a real program, not only source files
mkdir -p "$build/Payload" dist
cp -R "$app" "$build/Payload/"
out="$PWD/dist/AETHER-Browser-ios-unsigned.ipa"
rm -f "$out"
(cd "$build" && zip -qry "$out" Payload)
echo "Built $out"
