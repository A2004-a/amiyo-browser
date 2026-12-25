/**
 * Adds AETHER to the settings of Claude Code, Codex and OpenCode. Runs only when
 * the user clicks Connect next to the file's name. The old file is kept as a backup.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const NAME = 'aether';
const home = (...parts) => path.join(os.homedir(), ...parts);
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let target = file;
  let mode = 0o600;
  try {
    target = fs.realpathSync(file); // keep symlinked dotfiles as links
    mode = fs.statSync(target).mode & 0o777;
    fs.copyFileSync(target, `${target}.before-aether`);
    fs.chmodSync(`${target}.before-aether`, 0o600);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode });
  fs.renameSync(temp, target);
}

function editJson(file, change) {
  const old = read(file);
  let data;
  try { data = old && old.trim() ? JSON.parse(old) : {}; } catch (e) {
    throw new Error(`${file} contains comments or cannot be read. Add the text below to it yourself.`);
  }
  change(data);
  write(file, `${JSON.stringify(data, null, 2)}\n`);
}

// OpenCode 2 moved servers to mcp.servers. Follow the existing file, else the installed version.
function openCodeIsV2(data) {
  if (data.mcp && data.mcp.servers) return true;
  if (data.mcp && Object.keys(data.mcp).length) return false;
  try {
    const v = execFileSync('/usr/bin/defaults', ['read', '/Applications/OpenCode.app/Contents/Info.plist', 'CFBundleShortVersionString'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
    return parseInt(v, 10) >= 2;
  } catch (e) { return false; }
}

const withoutToml = toml => (toml || '').replace(/^\[mcp_servers\.aether(?:\.[^\]\n]*)?\][^\n]*\n(?:(?!\s*\[)[^\n]*(?:\n|$))*/gm, '');

const CLIENTS = {
  claude: {
    label: 'Claude Code', file: () => home('.claude.json'),
    entry: (url, token) => ({ type: 'http', url, headers: { Authorization: `Bearer ${token}` } }),
    manual: (url, token) => `claude mcp add --scope user --transport http ${NAME} ${url} --header "Authorization: Bearer ${token}"`,
    add(file, url, token) { editJson(file, d => { d.mcpServers = { ...d.mcpServers, [NAME]: this.entry(url, token) }; }); },
    remove(file) { editJson(file, d => { if (d.mcpServers) delete d.mcpServers[NAME]; }); },
    has: file => { try { return !!JSON.parse(read(file)).mcpServers[NAME]; } catch (e) { return false; } }
  },
  codex: {
    label: 'Codex', file: () => path.join(process.env.CODEX_HOME || home('.codex'), 'config.toml'),
    manual: (url, token) => `[mcp_servers.${NAME}]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${token}" }\n`,
    add(file, url, token) {
      const old = read(file) || '';
      if (/^\s*mcp_servers\s*=/m.test(old)) throw new Error(`${file} lists its servers in one line. Add the text below to it yourself.`);
      const rest = withoutToml(old).trimEnd();
      write(file, `${rest}${rest ? '\n\n' : ''}${this.manual(url, token)}`);
    },
    remove(file) { const old = read(file); if (old) write(file, withoutToml(old)); },
    has: file => /^\[mcp_servers\.aether\]/m.test(read(file) || '')
  },
  opencode: {
    label: 'OpenCode',
    file: () => { const dir = path.join(process.env.XDG_CONFIG_HOME || home('.config'), 'opencode'); return ['opencode.jsonc', 'opencode.json'].map(f => path.join(dir, f)).find(f => fs.existsSync(f)) || path.join(dir, 'opencode.json'); },
    entry: (url, token) => ({ type: 'remote', url, oauth: false, headers: { Authorization: `Bearer ${token}` } }),
    manual(url, token) {
      let data = {};
      try { data = JSON.parse(read(this.file())) || {}; } catch (e) {}
      const servers = { [NAME]: this.entry(url, token) };
      return JSON.stringify({ mcp: openCodeIsV2(data) ? { servers } : servers }, null, 2);
    },
    add(file, url, token) {
      editJson(file, d => {
        const v2 = openCodeIsV2(d);
        d.mcp = d.mcp || {};
        if (v2) d.mcp.servers = { ...d.mcp.servers, [NAME]: this.entry(url, token) };
        else d.mcp[NAME] = this.entry(url, token);
      });
    },
    remove(file) { editJson(file, d => { if (d.mcp) { delete d.mcp[NAME]; if (d.mcp.servers) delete d.mcp.servers[NAME]; } }); },
    has: file => { try { const m = JSON.parse(read(file)).mcp; return !!(m[NAME] || m.servers?.[NAME]); } catch (e) { return false; } }
  }
};

const list = (url, token) => Object.entries(CLIENTS).map(([id, c]) => ({ id, label: c.label, file: c.file().replace(os.homedir(), '~'), connected: c.has(c.file()), manual: c.manual(url, token) }));
const connect = (id, url, token) => { const c = CLIENTS[id]; c.add(c.file(), url, token); };
const disconnect = id => { const c = CLIENTS[id]; if (c.has(c.file())) c.remove(c.file()); };

module.exports = { list, connect, disconnect, CLIENTS };
