<div align="center">

<img src="assets/branding/aether-official-logo.jpg" alt="AETHER Browser logo" width="420" />

# AETHER Browser

**A Chromium desktop browser with a built-in ad blocker, 16 search engines, and a direct connection to AI coding tools.**

[![CI](https://github.com/A2004-a/amiyo-browser/actions/workflows/ci.yml/badge.svg)](https://github.com/A2004-a/amiyo-browser/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-35D8F2.svg)](LICENSE)

[Download](#download) • [Features](#features) • [AI tools](#connect-ai-tools) • [Shortcuts](#keyboard-shortcuts) • [Build](#build-from-source) • [Privacy](#privacy-and-security)

<img src="docs/images/new-tab.png" alt="AETHER Browser showing the new tab page with its search box and shortcuts" width="800" />

</div>

## Download

| System | File |
| --- | --- |
| **Mac, Apple chip** (M1 or later) | [Download .dmg](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-mac-arm64.dmg) |
| **Mac, Intel** | [Download .dmg](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-mac-x64.dmg) |
| **Windows** 10 or 11 (64-bit) | [Installer](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-windows-x64-setup.exe) or [.zip](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-windows-x64.zip) |
| **Linux** (64-bit) | [.deb](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-linux-x64.deb), [AppImage](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-linux-x64.AppImage) or [.tar.gz](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-linux-x64.tar.gz) |
| **Android** 7 or later | [Download .apk](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-android.apk) |
| **iPhone and iPad** (iOS 15 or later) | [Unsigned .ipa](https://github.com/A2004-a/amiyo-browser/releases/latest/download/AETHER-Browser-ios-unsigned.ipa), see the [setup guide](ios/README.md) |

These links always give you the [newest release](https://github.com/A2004-a/amiyo-browser/releases/latest). The features below are for Mac, Windows and Linux. The phone apps are simpler.

### Install on a Mac

Needs macOS 13 or later.

1. Open the `.dmg` and drag AETHER Browser to Applications.
2. Open it. macOS blocks it the first time, because the app is not signed with an Apple certificate.
3. Go to **System Settings > Privacy & Security** and click **Open Anyway**.

### Install on other systems

- **Windows:** the app is not signed, so SmartScreen may warn you. Click **More info**, then **Run anyway**.
- **Linux:** on Ubuntu and Debian use the `.deb`. Newer Ubuntu versions can stop the AppImage from starting.
- **Android:** allow your browser to install apps when Android asks. If you have an older version, remove it first, because each version is signed with a different key. This deletes its notes, so copy the ones you want to keep first.

## Features

**Privacy**
- **AETHER Shields** blocks ads and trackers with EasyList, EasyPrivacy and uBlock Origin lists, which update by themselves.
- **Dangerous site warnings** for known phishing and malware sites, checked on your computer.
- **Private windows** that erase their cookies and storage when closed.
- **Tor or your own proxy** (SOCKS or HTTP). Tor must already be running on your computer.

**Search**
- **16 search engines:** Google, Bing, Yahoo, DuckDuckGo, Brave Search, Startpage, Qwant, Mojeek, Swisscows, Kagi, Ecosia, Perplexity, Yandex, Baidu, Naver and Wikipedia. You can add your own too.
- **Shortcuts in the address bar:** `!w` for Wikipedia, `!yt` for YouTube, `!gh` for GitHub, and more.

**Tabs**
- Tab groups, vertical tabs, tab search and split screen.
- Sleeping tabs free up memory after a time you choose.

**Tools**
- Reader mode, full-page screenshots, picture-in-picture, quick notes and a phone-size view.
- **Saved logins**, encrypted on your computer and filled in only when you ask.
- **Chrome extensions** loaded from an unpacked folder. Not every extension works, and the Chrome Web Store cannot install.
- **AI side panel** to summarise a page or ask about it. It has a simple built-in mode, or you can use Gemini, OpenAI or a local Ollama model.

## Connect AI tools

Claude Code, Codex and OpenCode can open pages in AETHER, read them, take screenshots, click and type. This is useful for testing a site while you build it.

<div align="center">
<img src="docs/images/ai-connections.png" alt="The AI Connections settings page, with a Connect button for Claude Code, Codex and OpenCode" width="720" />
</div>

1. Open **Settings > AI Connections**.
2. Choose **Read only** or **Read, click and type**.
3. Click **Connect** next to your tool, then restart that tool.

Then ask it something like:

> Open localhost:3000 in AETHER, fill in the sign-up form and tell me about any console errors.

This is off by default and works only on your computer. AI tools get their own tabs with separate storage, and can't see your other tabs unless you share one. Read the [full guide](docs/connect-ai-tools.md) before you share a tab you are signed in to.

## Test your code

Type `aether://code` in the address bar to open the **Code Tester**. Write HTML, CSS and JavaScript on the left, or open files or a folder, and see the page run on the right. Click an error in the console to go to its line.

Your projects are kept in AETHER on this computer. Opening files makes a copy, so use **Save** to download your changes. A project can hold 200 files and 5 MB. For a larger site, show its folder as described next.

## Work on a local site

Type `:3000` in the address bar to open `localhost:3000`. If your server is not running yet, the page opens by itself when it starts.

To show a folder of web files, run this in the AETHER source folder:

```bash
npm run serve -- path/to/folder
```

Pages reload when you save a file. If port 3000 is in use, the next free one is chosen. Only your computer can open the site, unless you add `--lan`.

## Keyboard shortcuts

| Action | Mac | Windows and Linux |
| --- | --- | --- |
| New tab / close tab | `Cmd+T` / `Cmd+W` | `Ctrl+T` / `Ctrl+W` |
| Reopen closed tab | `Cmd+Shift+T` | `Ctrl+Shift+T` |
| Search open tabs | `Cmd+Shift+A` | `Ctrl+Shift+A` |
| Next / previous tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| Address bar | `Cmd+L` | `Ctrl+L` |
| Back / forward | `Cmd+[` / `Cmd+]` | `Alt+Left` / `Alt+Right` |
| Find in page | `Cmd+F` | `Ctrl+F` |
| Command palette | `Cmd+K` | `Ctrl+K` |
| Private window | `Cmd+Shift+N` | `Ctrl+Shift+N` |
| Bookmark page | `Cmd+D` | `Ctrl+D` |
| History | `Cmd+Y` | `Ctrl+H` |
| Downloads | `Cmd+Option+L` | `Ctrl+J` |
| Reader mode | `Cmd+Option+R` | `Ctrl+Alt+R` |
| Screenshot | `Cmd+Shift+S` | `Ctrl+Shift+S` |
| Settings | `Cmd+,` | `Ctrl+,` |

Press `Cmd+/` or `Ctrl+/` in the browser to see the shortcut list.

## Build from source

You need [Node.js](https://nodejs.org/) 22.12 or later.

```bash
git clone https://github.com/A2004-a/amiyo-browser.git
cd amiyo-browser
npm install
npm start
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run test:e2e` | Tests the whole browser window |
| `npm run test:live` | Tests browsing in the real app |
| `npm run test:connect` | Tests the AI connection |
| `npm run test:features` | Tests downloads, tabs, permissions and other features |
| `npm run test:restore` | Crashes the app and checks that tabs come back |
| `npm run test:code` | Tests the Code Tester in the real app |
| `npm run test:local` | Tests sites running on your own computer |
| `npm run test:android` | Tests the Android home page |
| `npm run dist:mac` | Builds the Mac installers into `dist/` |
| `npm run dist:win` | Builds for Windows |
| `npm run dist:linux` | Builds for Linux |
| `npm run dist:ios` | Builds the unsigned iPhone app (needs a Mac with Xcode 16 or later) |

### How the code is organised

| Folder | Contents |
| --- | --- |
| `main.js`, `electron/` | Windows, tabs, blocking, storage and the AI connection |
| `preload.js` | The limited bridge between the interface and the app |
| `src/` | The browser interface, in plain HTML, CSS and JavaScript |
| `tests/` | All tests |
| `android/`, `ios/` | The mobile versions |
| `docs/` | The [AI guide](docs/connect-ai-tools.md) and [browser audit](docs/BROWSER_AUDIT.md) |

## Privacy and security

- History, bookmarks and settings stay on your computer. AETHER has no account and no sync.
- AETHER contacts other servers to download its blocking lists and check GitHub for a new version. Your search engine receives what you search for, and may receive what you type in the address bar so it can suggest searches.
- If you choose Gemini or OpenAI for the side panel, your question and the page text are sent to that company.
- Each website runs in its own sandboxed view, without access to your files or to Node.js.

To report a security problem, see [SECURITY.md](SECURITY.md).

## Known limits

- Updates are installed by hand. AETHER tells you when there is a new version.
- On Linux, saving passwords needs a password store such as GNOME Keyring or KWallet. Without one, AETHER does not save them.
- On a Mac, macOS may ask for your login password once after an update, when AETHER opens your saved logins.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/A2004-a/amiyo-browser/issues). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md). Changes in each version are in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE). The blocking lists are downloaded separately and keep their own licences.
