/**
 * Offers to save logins, and fills a saved one when the user asks for it.
 * Passwords only ever go to the exact site they were saved for.
 */
const { ipcMain, Menu } = require('electron');
const storageManager = require('./storage-manager');
const windowManager = require('./window-manager');
const { isLocalHost } = require('../src/js/search-engines');

const hostOf = value => {
  try { return new URL(/^[a-z]+:\/\//i.test(value) ? value : `https://${value}`).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; }
};

class LoginController {
  constructor() { this.offers = new Map(); }

  /** Saved logins for a page, without decrypting anything. */
  saved(url) {
    let parsed;
    try { parsed = new URL(url); } catch (e) { return []; }
    if (parsed.protocol !== 'https:' && !isLocalHost(parsed.hostname)) return []; // never send a password unencrypted
    const host = hostOf(url);
    return (storageManager.cache.passwords || []).filter(p => hostOf(p.url || p.site || '') === host);
  }

  find(webContents) {
    for (const info of windowManager.windows.values()) {
      const tab = info.tabController.tabs.find(t => t.view && t.view.webContents === webContents);
      if (tab) return { tab, tabs: info.tabController, isPrivate: info.isPrivate };
    }
    return null;
  }

  register(handle) {
    const fromPage = (channel, fn) => ipcMain.on(channel, (event, data) => {
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return;
      const found = this.find(event.sender);
      if (found && !found.isPrivate && !found.tab.ai) fn(found, event.senderFrame.url, data);
    });
    fromPage('page-login:found', ({ tab, tabs }, url) => {
      tab.savedLogins = this.saved(url).length;
      if (tab.savedLogins) tabs.notifyTabUpdated(tab);
    });
    fromPage('page-login:used', ({ tab, tabs }, url, data) => {
      if (typeof data?.password === 'string' && data.password.length <= 1000) this.consider(tab, tabs, url, String(data.username || '').slice(0, 300), data.password);
    });
    handle('logins:fill', (event, tabId) => this.fill(windowManager.getFocusedWindowInfo()?.window.webContents === event.sender
      ? windowManager.getFocusedWindowInfo() : [...windowManager.windows.values()].find(w => w.window.webContents === event.sender), tabId));
    handle('logins:answer', (event, id, answer) => this.answer(id, answer));
  }

  async consider(tab, tabs, url, username, password) {
    const settings = storageManager.getSettings();
    const host = hostOf(url);
    if (settings.offerPasswords === false || (settings.neverSavePasswords || []).includes(host)) return;
    const known = this.saved(url).find(p => p.username === username);
    if (!username) return;
    if (process.platform === 'linux' && storageManager.cannotKeepSecrets()) return; // nowhere safe to keep it
    // A login that leaves the password field on screen most likely failed
    const attempt = tab.loginAttempt = {};
    let gone = false;
    for (const wait of [1500, 2000, 4000]) {
      await new Promise(r => setTimeout(r, wait));
      if (tab.loginAttempt !== attempt || !tab.view) return;
      if (tab.isLoading) continue;
      const fields = await tab.view.webContents.executeJavaScriptInIsolatedWorld(1078, [{
        code: '[...document.querySelectorAll("input[type=password]")].filter(e => e.getBoundingClientRect().width > 0).length'
      }]).catch(() => 1);
      if (fields === 0) { gone = true; break; }
    }
    if (!gone) return;
    if (known && storageManager.getPasswords().find(p => p.id === known.id)?.password === password) return;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.offers.clear(); // one offer at a time
    this.offers.set(id, { host, entry: { ...(known ? { id: known.id, site: known.site || known.url } : { site: new URL(url).origin }), username, password } });
    setTimeout(() => this.offers.delete(id), 120000).unref();
    tabs.send('login-offer', { id, host, username, update: !!known });
  }

  answer(id, answer) {
    const offer = this.offers.get(id);
    this.offers.delete(id);
    if (!offer) return false;
    if (answer === 'save') { const saved = storageManager.savePassword(offer.entry); return !!saved && !saved.error; }
    if (answer === 'never') storageManager.saveSettings({ neverSavePasswords: [...new Set([...(storageManager.getSettings().neverSavePasswords || []), offer.host])] });
    return true;
  }

  fill(info, tabId) {
    const tab = info && !info.isPrivate && info.tabController.getTab(tabId);
    if (!tab || !tab.view || tab.ai) return false;
    const wc = tab.view.webContents;
    const page = wc.getURL();
    const put = id => {
      if (!tab.view || hostOf(wc.getURL()) !== hostOf(page) || !this.saved(wc.getURL()).some(p => p.id === id)) return;
      const login = storageManager.getPasswords().find(p => p.id === id);
      if (!login) return;
      wc.mainFrame.send('page-login:fill', { username: login.username, password: login.password });
      wc.focus();
    };
    const logins = this.saved(page);
    if (logins.length === 1) put(logins[0].id);
    else if (logins.length) Menu.buildFromTemplate(logins.map(p => ({ label: p.username, click: () => put(p.id) }))).popup({ window: info.window });
    return logins.length > 0;
  }
}

module.exports = new LoginController();
