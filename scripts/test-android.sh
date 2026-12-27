#!/bin/sh
# Installs the built app on a running emulator, opens the home page and a website, and looks for crashes
set -eu
app=com.amiyo.browser
adb install -r dist/AETHER-Browser-android.apk
adb logcat -c
adb shell am start -W -n $app/.MainActivity
sleep 12
adb exec-out screencap -p > dist/android-home.png
adb shell am start -W -a android.intent.action.VIEW -d https://example.com $app
sleep 12
adb exec-out screencap -p > dist/android-page.png
# A new text size makes Android rebuild the screen. Doing it quickly catches work that outlives the old screen.
for size in 1.1 1.0 1.15 1.0 1.2 1.0 1.1 1.0 1.15 1.0; do adb shell settings put system font_scale $size; sleep 0.4; done
sleep 8
adb shell pidof $app
adb logcat -d > dist/logcat.txt
if grep -E "FATAL EXCEPTION|ANR in $app" dist/logcat.txt; then grep -A 30 "FATAL EXCEPTION" dist/logcat.txt; exit 1; fi
adb shell uiautomator dump /sdcard/ui.xml >/dev/null
adb shell cat /sdcard/ui.xml | grep -q "example.com" || { echo "The website did not open"; exit 1; }
echo "The Android app installed, started and opened a website"
