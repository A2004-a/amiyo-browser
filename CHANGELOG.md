# Changelog

All notable changes to AETHER Browser will be documented in this file.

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

