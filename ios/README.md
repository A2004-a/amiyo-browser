# AETHER Browser for iPhone and iPad

A small browser built on Apple's WebKit, for iOS 15 or later. It has one tab, a search and address bar, and Shields, which blocks known ad and tracker companies.

It is not in the App Store. Apple only lets an app run if it is signed, so you sign it with your own Apple account. With a free account it works for 7 days, then you install it again.

## Install the ready-made file

1. Download [AETHER-Browser-ios-unsigned.ipa](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-ios-unsigned.ipa).
2. Install it with a tool that signs apps with your account, such as [AltStore](https://altstore.io/) or [Sideloadly](https://sideloadly.io/). These are made by other people, not by AETHER.

## Build it yourself

You need a Mac with Xcode 16 or later.

1. Open `ios/AetherBrowser.xcodeproj`.
2. Under **Signing & Capabilities**, choose your team and change the bundle identifier to one of your own.
3. Choose your iPhone and press **Cmd+R**.

To make the unsigned `.ipa`, run `npm run dist:ios` in the main folder.
