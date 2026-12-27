# Changelog

All notable changes to AETHER Browser will be documented in this file.

## 2.2.1 (27 December 2026)

### Android
- Fixed a crash when Android rebuilds the screen while AETHER opens, for example after a change of text size.

## 2.2.0 (27 December 2026)

### All systems
- Windows, Linux and Android get a new version for the first time since 1.3.0 or earlier, and all systems now share one version number.
- Download links always lead to the newest release.
- Each system's app is started and checked before a release is published.

### Mac, Windows and Linux
- **Fixed: QR codes could not be scanned.** They now can, also for long addresses.
- The download page in Settings pointed to version 0.1.0.
- **Fixed on Linux: passwords could be saved as plain text** on computers without a password store such as GNOME Keyring. AETHER now refuses and explains why. If this applies to you, delete those passwords and change them on their sites.

### Sites on your own computer
- **Opens by itself.** If nothing is running at a localhost address, AETHER waits and opens the page once your server starts.
- **Self-made certificates.** You can open a local `https://` site after a clear warning. This never applies to sites on the internet.
- `:3000`, `::1`, `myserver:8080` and `myserver/` open the address. They used to be sent to your search engine.
- Shields leaves your own localhost pages unchanged. There is a switch for this in Settings.
- Typing `http://` for a local site that needs `https://`, or the reverse, now offers the right one.
- **New local server:** `npm run serve -- folder` shows a folder and reloads the page when a file changes. It also accepts one HTML file.

### Code Tester
- **Try HTML, CSS and JavaScript in AETHER.** Open `aether://code`, the View menu or the apps menu on the new tab page. Write code or open files, and the page runs beside it as you type.
- **Several files.** A project can hold pages, styles, scripts, data and images. Open files or a whole folder of up to 5 MB, and save everything as one HTML file.
- **Projects** are kept on your computer. Start from an empty page or one of three templates.
- **An editor made for code:** colours, automatic indents, closing brackets and tags, comments with one shortcut, and find and replace.
- A console shows messages and errors. Click an error to go to its line. You can also type JavaScript there.
- Preview at tablet or phone width, open the page in its own tab, and drag the panels to the size you like.
- Your code runs apart from the browser. An endless loop does not freeze AETHER and can be stopped.

### Android
- **Removed: the VPN.** It only showed "Connected" and never protected any traffic. If you relied on it, use a real VPN app.
- **Removed: the AI assistant and the saved password list.** Both showed made-up content.
- **Now real:** Reader Mode, the QR code, the connection test, the blocked ads counter, bookmarks, history and the update check.
- **Security:** websites can no longer use the app's internal functions, and must ask before using your location, camera or microphone.
- Generated passwords now use a secure random source. **Replace passwords you made with an older version.**
- "Clear Browsing Data" now also clears cookies and cached files.

### iPhone and iPad
- **A real app file.** Earlier `.ipa` files held only source code and could not be installed.
- Shields now block 35 ad and tracker companies and can be turned off.
- Fixed the empty screen at start, links that open a new window, and pages that fail to load without a message.

## 2.1.0 (26 December 2026)

### Added
- **Tabs survive a crash.** With "Restore tabs" on they come back by themselves; otherwise a "Restore tabs" button appears. Groups and the open tab are restored too.
- **Pause, resume and try again** on the Downloads page.
- **Full page screenshots.**
- Tab groups show their name.

### Fixed
- Pausing a download did nothing.
- A tab kept showing "Loading..." after a link turned out to be a file.
- The History page missed pages visited since the window opened.
- The address bar could keep an old address after a click into the page.
- "Copy to Clipboard" for screenshots copied nothing but said it had.
- Imported bookmark names showed codes such as `&amp;`.
- A page stopped by the system stayed blank. It now reloads once.
- Task manager offered to end the browser itself, where the button did nothing.
- Site icons that fail to load show a globe, so a pinned tab is never blank.
- "Ask AETHER" was hard to read in the light theme, and the bookmark buttons were cramped.

## 2.0.0 (25 December 2026)

### Added
- **AI Connections (MCP).** Claude Code, Codex, OpenCode and other MCP tools can use the browser through 19 tools. Off by default, this computer only, protected by a token. AI tabs have separate storage; your own tabs are reachable only if you share them.
- **Community filter lists.** About 165,000 rules from EasyList, EasyPrivacy and uBlock Origin replace the small built-in list, and update by themselves. A list that would break ordinary sites fails a self-test and is not used.
- **Dangerous site warning** from phishing and malware lists, checked on this computer.
- **Saved logins.** AETHER offers to save a password after you sign in, and fills it in when you ask, only on the site it was saved for.
- **Extensions** from an unpacked folder.
- **Update notice** when a newer release is on GitHub.

### Fixed
- The copy run from source has its own Keychain entry, so it no longer asks for the login password to open the installed app's entry.

### Known limits
- Without an Apple certificate, macOS may ask for the login password once after each new version that uses saved passwords.
- Extensions that need Chrome's own toolbar, tabs or account features may not work, and the Chrome Web Store cannot install.
- No sync between devices, and updates are installed by hand: both need a server or a signing certificate.

## [1.4.0] - 2026-12-25

- Added 16 search engines and 11 site shortcuts (`!w`, `!yt`, `!gh`).
- Replaced the simulated VPN with real proxy support (Tor, SOCKS, HTTP).
- Encrypted saved passwords and the AI key; turned the sandbox back on.
- Fixed popups, permissions, back/forward, dialogs, crash recovery and history clearing.
- Mac: native menus and shortcuts, new icon, DMGs for Apple Silicon and Intel.
- Full list: [docs/BROWSER_AUDIT.md](docs/BROWSER_AUDIT.md).

## [1.1.0] - 2026-11-15

### Added & Enhanced
- **Official Brand Artwork**: Transparent 3D illuminated **A** emblem across Desktop, Android, iOS, macOS, and Linux platforms.
- **AETHER Nexus Homepage**: Google Chrome-style New Tab page with customizable themes, search engine selector, shortcuts, and 3D visual mark.
- **Enhanced Incognito Mode**: Ephemeral non-persistent session partitions, strict history suppression, omnibox privacy filters, and private landing page.
- **Robust Shell Lifecycle**: Fixed debugger `NODE_OPTIONS` interception and `DOMContentLoaded` race conditions for instant startup.
- **Shields & Privacy Engine**: Ad and tracker blocker with Brave-style cosmetical filtering and cosmetic scriptlet injection.
- **Mobile Edition (Android)**: Full Android build with isolated Incognito mode, custom WebView client, and branding sync.

## [1.0.0] - 2026-11-11

### Initial Release
- **Architecture**: Multi-process Electron desktop browser powered by Chromium `WebContentsView`.
- **Tab Management**: Full tab lifecycle (create, close, reorder, duplicate, pin, audio mute, and restore).
- **Omnibox**: Intelligent search, URL detection, HTTPS auto-upgrade, and search engine integration (Google, Bing, DuckDuckGo, custom).
- **Navigation Controls**: Back, Forward, Reload, Stop, Home, and live loading progress track.
- **Bookmarks**: Bookmark bar and dedicated manager (`aether://bookmarks`) with JSON import/export.
- **History**: Grouped browsing history with search and granular time-range clearing.
- **Downloads**: Progress tracker with pause, resume, cancel, and reveal in folder.
- **Private Browsing**: Ephemeral in-memory partition (`Ctrl + Shift + N`).
- **Settings**: Comprehensive preferences for themes, search engines, startup behavior, and downloads.
- **Productivity**: Find in Page (`Ctrl + F`), Zoom controls, and custom context menu.

