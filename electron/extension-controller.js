/**
 * Unpacked Chrome extensions. Chromium inside Electron supports content scripts,
 * storage and some background features, not every chrome.* function.
 */
const fs = require('fs');
const path = require('path');
const { session, dialog, BrowserWindow } = require('electron');
const storageManager = require('./storage-manager');

const list = () => storageManager.getSettings().extensions || [];
const save = extensions => storageManager.saveSettings({ extensions });

function readManifest(dir) {
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new Error('That folder has no readable manifest.json.'); }
  let { name = 'Extension' } = m;
  const key = /^__MSG_(.+)__$/.exec(name);
  if (key) {
    try {
      const messages = JSON.parse(fs.readFileSync(path.join(dir, '_locales', m.default_locale || 'en', 'messages.json'), 'utf8'));
      name = Object.entries(messages).find(([k]) => k.toLowerCase() === key[1].toLowerCase())[1].message;
    } catch (e) { name = path.basename(dir); }
  }
  const access = [...new Set([...(m.host_permissions || []), ...(m.permissions || []), ...(m.content_scripts || []).flatMap(c => c.matches || [])])];
  return { name, version: m.version || '', popup: m.action?.default_popup || m.browser_action?.default_popup || '', options: m.options_ui?.page || m.options_page || '', access };
}

class ExtensionController {
  constructor() { this.loaded = new Map(); this.errors = new Map(); }

  async start() { await Promise.all(list().filter(e => e.enabled).map(e => this.load(e.path))); }

  async load(dir) {
    this.errors.delete(dir);
    try {
      const ext = await session.defaultSession.extensions.loadExtension(dir, { allowFileAccess: false });
      this.loaded.set(dir, ext.id);
    } catch (e) { this.errors.set(dir, e.message.split('\n')[0]); }
  }

  unload(dir) {
    const id = this.loaded.get(dir);
    if (id) session.defaultSession.extensions.removeExtension(id);
    this.loaded.delete(dir);
  }

  status() {
    return list().map(({ path: dir, enabled }) => {
      let info = { name: path.basename(dir), version: '', popup: '', options: '', access: [] };
      let error = this.errors.get(dir) || null;
      try { info = readManifest(dir); } catch (e) { error = e.message; }
      return { path: dir, enabled, running: this.loaded.has(dir), error, name: info.name, version: info.version, hasPopup: !!info.popup, hasOptions: !!info.options };
    });
  }

  async add(window) {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, { title: 'Choose the extension\'s folder', properties: ['openDirectory'] });
    if (canceled) return { ok: false };
    const dir = filePaths[0];
    let info;
    try { info = readManifest(dir); } catch (e) { return { ok: false, error: e.message }; }
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', buttons: ['Add', 'Cancel'], defaultId: 1, cancelId: 1,
      message: `Add "${info.name}"?`,
      detail: `${info.access.length ? `It asks for: ${info.access.slice(0, 20).join(', ')}\n\n` : ''}Extensions can read and change the pages you visit. Only add ones you trust.`
    });
    if (response !== 0) return { ok: false };
    return this.install(dir);
  }

  async install(dir) {
    if (!list().some(e => e.path === dir)) save([...list(), { path: dir, enabled: true }]);
    await this.load(dir);
    return { ok: !this.errors.has(dir), error: this.errors.get(dir) };
  }

  async toggle(dir, enabled) {
    if (!list().some(e => e.path === dir)) return;
    save(list().map(e => (e.path === dir ? { ...e, enabled: !!enabled } : e)));
    if (enabled) await this.load(dir); else this.unload(dir);
  }

  remove(dir) { this.unload(dir); this.errors.delete(dir); save(list().filter(e => e.path !== dir)); }

  open(dir, page, parent) {
    const id = this.loaded.get(dir);
    if (!id) return false;
    const info = readManifest(dir);
    const file = page === 'options' ? info.options : info.popup;
    if (!file) return false;
    const win = new BrowserWindow({ parent, width: page === 'options' ? 900 : 420, height: page === 'options' ? 700 : 600, title: info.name, autoHideMenuBar: true,
      webPreferences: { session: session.defaultSession, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) require('./window-manager').openUrl(url);
      return { action: 'deny' };
    });
    win.loadURL(`chrome-extension://${id}/${file.replace(/^\//, '')}`);
    return true;
  }
}

module.exports = new ExtensionController();
