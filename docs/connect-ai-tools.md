# Connect Claude Code, Codex and OpenCode

These tools can open pages in AETHER, read them, take screenshots, click and type. They connect with MCP (Model Context Protocol). It works only on this computer, and only while AETHER is open.

## Set it up

1. In AETHER, open **Settings > AI Connections**.
2. Set **Access for AI tools** to **Read only** or **Read, click and type**.
3. Click **Connect** next to your tool. AETHER adds itself to that tool's settings file and keeps a copy of the old file, ending in `.before-aether`.
4. Restart the tool, then ask for something: *"Open localhost:3000 in AETHER, fill in the sign-up form and tell me about any console errors."*

To do it by hand, click **Copy setup** instead:

| Tool | Where the text goes |
| --- | --- |
| Claude Code | Run it in Terminal |
| Codex | End of `~/.codex/config.toml` |
| OpenCode | `~/.config/opencode/opencode.json` |

## What they can reach

- **Tabs they open.** These carry an `AI` mark and have separate storage, so they are not signed in to your accounts.
- **Tabs you share.** Right-click a tab and choose **Share with AI**. Sharing ends when the tab goes to another site.
- **Never** your other tabs, private windows, history, bookmarks or saved passwords.

Password, card and one-time code fields are refused, except on `localhost`.

## Good to know

- Web pages can contain hidden text meant to trick an AI. AETHER marks page text as untrusted, but no browser can fully prevent this. Share signed-in tabs only when you need to, and stop sharing afterwards.
- In a shared tab with **Read, click and type**, the AI acts as you on that site.
- **Allow scripts** lets the AI run JavaScript, only in tabs it opened.
- **New token** cuts off every tool that has the old one. Tools added with **Connect** are updated for you.

## Tools

| Always | With "Read, click and type" |
| --- | --- |
| `list_tabs` `open_tab` `close_tab` `show_tab` `navigate` `web_search` `read_page` `snapshot` `screenshot` `scroll` `wait_for` `console_messages` `network_requests` `set_device` | `click` `type_text` `select_option` `press_key` `run_javascript` (if allowed) |

## If it does not connect

- AETHER must be open, with access not set to **Off**.
- "Port 9339 is used by another program": close that program, then set access to Off and on again.
- "Missing or wrong token": click **Connect** again.
