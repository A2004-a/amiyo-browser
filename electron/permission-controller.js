const { dialog, BrowserWindow, shell, systemPreferences } = require('electron');
const storageManager = require('./storage-manager');

// Harmless, or already limited by Chromium to a click by the user
const ALWAYS_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock', 'mediaKeySystem',
  'screen-wake-lock', 'background-sync', 'storage-access', 'top-level-storage-access', 'speaker-selection', 'fileSystem']);

// permission -> [question, setting that holds the default]
const ASK = {
  camera: ['use your camera', 'permMedia'],
  microphone: ['use your microphone', 'permMedia'],
  geolocation: ['know your location', 'permGeo'],
  notifications: ['show notifications', 'permNotif'],
  'clipboard-read': ['read what you have copied', null],
  'display-capture': ['record your screen', null],
  midiSysex: ['control your MIDI devices', null],
  'idle-detection': ['know when you are away', null],
  'window-management': ['manage windows on your displays', null]
};

const originOf = url => { try { return new URL(url).origin; } catch (e) { return ''; } };

class PermissionController {
  constructor() {
    this.temporary = new Map(); // session -> { "origin|permission": boolean }, for private windows and "just this time"
    this.pending = new Map();
  }

  names(permission, details = {}) {
    if (permission !== 'media') return [permission];
    const types = details.mediaTypes || (details.mediaType ? [details.mediaType] : []);
    const names = types.map(t => (t === 'video' ? 'camera' : 'microphone'));
    return names.length ? names : ['camera', 'microphone'];
  }

  /** true, false, or undefined when the user has not decided yet */
  lookup(ses, origin, name) {
    const temp = (this.temporary.get(ses) || {})[`${origin}|${name}`];
    if (temp !== undefined) return temp;
    if (!ses.isPrivateWindow) {
      const saved = (storageManager.getPermissions()[origin] || {})[name];
      if (typeof saved === 'boolean') return saved;
    }
    const setting = ASK[name] && ASK[name][1] && storageManager.getSettings()[ASK[name][1]];
    return setting === 'block' ? false : undefined;
  }

  remember(ses, origin, name, allowed, permanent) {
    if (permanent && !ses.isPrivateWindow) {
      storageManager.setPermission(origin, name, allowed);
    } else {
      this.temporary.set(ses, { ...this.temporary.get(ses), [`${origin}|${name}`]: allowed });
    }
  }

  setupSession(ses, isPrivate = false) {
    ses.isPrivateWindow = isPrivate;

    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      this.decide(ses, webContents, permission, details || {}).then(callback, () => callback(false));
    });

    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      if (ALWAYS_ALLOW.has(permission)) return true;
      const origin = originOf(requestingOrigin);
      return this.names(permission, details).every(name => this.lookup(ses, origin, name) === true);
    });
  }

  async decide(ses, webContents, permission, details) {
    if (ALWAYS_ALLOW.has(permission)) return true;
    const origin = originOf(details.securityOrigin || details.requestingUrl || webContents.getURL());
    if (!origin || origin === 'null') return false;

    if (permission === 'openExternal') return this.openExternal(webContents, origin, details.externalURL);

    const names = this.names(permission, details);
    if (names.some(n => !ASK[n])) return false; // unknown or risky: no
    const known = names.map(n => this.lookup(ses, origin, n));
    if (known.includes(false)) return false;
    if (!known.every(k => k === true)) {
      const allowed = await this.ask(ses, webContents, origin, names);
      if (!allowed) return false;
    }
    return this.askSystem(names);
  }

  // The same question asked twice at once shows one dialog
  ask(ses, webContents, origin, names) {
    const key = `${origin}|${names.join()}`;
    if (!this.pending.has(key)) {
      this.pending.set(key, this.showDialog(ses, webContents, origin, names).finally(() => this.pending.delete(key)));
    }
    return this.pending.get(key);
  }

  async showDialog(ses, webContents, origin, names) {
    const { response, checkboxChecked } = await dialog.showMessageBox(this.windowFor(webContents), {
      type: 'question',
      buttons: ['Allow', 'Block'],
      defaultId: 1,
      cancelId: 1,
      message: `${origin.replace(/^https:\/\//, '')} wants to ${names.map(n => ASK[n][0]).join(' and ')}`,
      detail: 'You can change this later in Settings, under Permissions.',
      ...(ses.isPrivateWindow ? {} : { checkboxLabel: 'Remember for this site', checkboxChecked: true })
    });
    const allowed = response === 0;
    for (const name of names) this.remember(ses, origin, name, allowed, checkboxChecked);
    return allowed;
  }

  // macOS has its own camera and microphone switch on top of the site's
  async askSystem(names) {
    if (process.platform !== 'darwin') return true;
    for (const name of names) {
      if ((name === 'camera' || name === 'microphone') && !(await systemPreferences.askForMediaAccess(name))) return false;
    }
    return true;
  }

  async openExternal(webContents, origin, url) {
    if (!url || !/^[a-z][a-z0-9+.-]*:/i.test(url) || /^(file|javascript|data|smb|afp|ftp|vbscript|ms-msdt|search-ms):/i.test(url)) return false;
    const scheme = url.split(':')[0];
    const { response } = await dialog.showMessageBox(this.windowFor(webContents), {
      type: 'question', buttons: ['Open', 'Cancel'], defaultId: 0, cancelId: 1,
      message: `Open this "${scheme}" link in another app?`, detail: `${origin} wants to open:\n${url.slice(0, 200)}`
    });
    if (response === 0) shell.openExternal(url).catch(() => {});
    return false; // already handled above
  }

  windowFor(webContents) {
    return (webContents && BrowserWindow.fromWebContents(webContents)) || BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  }

  getPermissions() {
    return storageManager.getPermissions();
  }

  setPermission(origin, permission, allowed) {
    return storageManager.setPermission(origin, permission, allowed);
  }

  reset(origin = null) {
    this.temporary.clear();
    return storageManager.removePermissions(origin);
  }
}

module.exports = new PermissionController();
