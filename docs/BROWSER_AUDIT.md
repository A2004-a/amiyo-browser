# AETHER Browser audit, version 1.4.0 (updated for 2.0.0)

What was weak in 1.3.0, what changed, and how the result compares with other browsers.

## Weak areas found

| Area | Problem in 1.3.0 | Now |
|---|---|---|
| VPN | Entirely simulated: invented IP addresses and speed tests, while traffic went out directly | Removed. Real proxy support instead: Tor, SOCKS4/5, HTTP, HTTPS. Pages fail rather than leak if the proxy stops |
| Shields figures | Data, time and CO2 "saved" were guesses | Only counted blocked requests are shown |
| Sandbox | Started with `--no-sandbox`; code could be run from command-line flags | Sandbox on, flags removed, packaged app hardened |
| Passwords and AI key | Stored as plain text; no way to add a password | Encrypted with the system keychain; add form works |
| Private windows | Tab details were sent to normal windows too | Each window receives only its own tabs |
| Permissions | Camera, location and so on were silently refused | Allow/Block question, remembered per site, can be reset |
| Popups and sign-in | Popups broke, which stopped many sign-in windows | Real popup windows; unasked popups are blocked with a notice |
| Back and forward | Lost when passing through Settings or History | One history for web and built-in pages |
| Crashes and errors | Blank page | Automatic reload once; readable error page with Try again |
| Clearing history | "Last 4 weeks" deleted everything | Each range clears only that range |
| Data files | A crash while saving could destroy bookmarks | Written safely; damaged files are kept aside |
| Search | 6 engines; typing was sent to Google whichever engine was chosen | 16 engines plus 11 site shortcuts; typing goes only to the chosen engine, and never from private windows |
| Dialogs | Opened over a web page, their buttons often did nothing | Fixed |
| Settings | "Set as default", "Check for updates" and "Reset permissions" did nothing | They work |
| Reader mode | Page code could reach the browser window | Text is rebuilt from safe tags only |
| Mac | Cmd+H opened History, "Ctrl" labels, blurry icon, no Settings menu item | Standard Mac menus, shortcuts, labels and icon |
| Tabs | The whole strip was rebuilt on every change | Only changed tabs are redrawn; restored tabs load when opened |
| Packages | 12 known vulnerabilities in build tools, 2 critical | Electron 45.8.2, electron-builder 26. 8 remain (1 high), all in build tools, none in the app |

## Compared with other browsers

From general knowledge of these browsers, not side-by-side measurements.

| | AETHER 1.4 | Chrome | Safari | Firefox | Brave |
|---|---|---|---|---|---|
| Built-in ad and tracker blocking | Yes, small list | Limited | Trackers | Trackers | Yes, large lists |
| Search engines built in | 16 | Few | Few | Several | Several |
| Vertical tabs and split view | Yes | Partly | Partly | Partly | Yes |
| Command palette | Yes | No | No | No | No |
| Proxy settings inside the browser | Yes | No | No | Yes | Tor windows |
| Extensions | **No** | Yes | Yes | Yes | Yes |
| Sync between devices | **No** | Yes | Yes | Yes | Yes |
| Password autofill | **No** | Yes | Yes | Yes | Yes |
| Automatic updates | **No** | Yes | Yes | Yes | Yes |
| Dangerous-site warnings | **No** | Yes | Yes | Yes | Yes |
| Netflix and similar (DRM) | **No** | Yes | Yes | Yes | Yes |

## Still to improve, most important first

1. Sign and notarise with an Apple Developer ID. Automatic updates depend on it.
2. Automatic updates. Until then, security fixes need a new download.
3. Sync between devices. It needs a server.
4. Fuller Chrome extension support, which Electron does not offer today.

Done in 2.0.0: dangerous-site warnings, saved logins, full filter lists, unpacked extensions, and AI Connections (MCP).

## Known limits

- AI assistant requests do not go through the proxy.
- Fingerprint protection is basic; do not rely on it for anonymity, including with Tor.
- Qwant and Baidu did not answer from the network used for testing. Mojeek, Kagi and Ecosia showed bot checks to the automated test.
- The Android and iOS code was not reviewed or changed.

## How it was checked

`npm test`, `npm run test:e2e`, `npm run test:live` and `npm run test:integration`, plus the Apple Silicon app installed from the DMG. The Intel build was not run on an Intel Mac.
