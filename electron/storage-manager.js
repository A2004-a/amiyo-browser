const fs = require('fs');
const path = require('path');
const os = require('os');
const { app, safeStorage } = require('electron');
const SearchEngines = require('../src/js/search-engines');

const SECRET_SETTING = 'aiApiKey';


const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// One pass, so "&amp;lt;" becomes "&lt;" and not "<"
const decodeEntities = text => String(text).replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

class StorageManager {
  constructor() {
    this.dataDir = this.resolveDataDir();
    this.ensureDataDir();

    let defaultDownloadDir = '';
    try {
      if (app && typeof app.isReady === 'function' && app.isReady()) {
        defaultDownloadDir = app.getPath('downloads');
      } else {
        defaultDownloadDir = path.join(os.homedir(), 'Downloads');
      }
    } catch (e) {
      try {
        defaultDownloadDir = path.join(os.homedir(), 'Downloads');
      } catch (err) {
        defaultDownloadDir = '';
      }
    }

    this.defaultSettings = {
      theme: 'dark',
      searchEngine: 'google', // 'google' | 'bing' | 'duckduckgo' | 'custom'
      customSearchUrl: 'https://duckduckgo.com/?q=%s',
      homepage: 'aether://newtab',
      showBookmarksBar: true,
      restoreTabsOnStartup: false,
      searchSuggestions: true,
      defaultZoom: 100,
      downloadPath: defaultDownloadDir,
      askDownloadPath: false,
      hardwareAcceleration: true,
      blockPopups: true,
      doNotTrack: true,
      memorySaver: true,
      sleepTimeout: '30',
      shieldsEnabled: true,
      shieldsMode: 'standard',
      httpsUpgrades: true,
      httpsOnly: false,
      shieldsOnLocalSites: false,
      blockWebRtcLeak: true,
      permMedia: 'ask',
      permGeo: 'ask',
      permNotif: 'ask',
      filterLists: true,
      dangerousSites: true,
      offerPasswords: true,
      neverSavePasswords: [],
      extensions: [],
      updateNotice: true,
      mcpMode: 'off', // 'off' | 'read' | 'control'
      mcpScripts: false,
      proxyMode: 'off', // 'off' | 'tor' | 'custom'
      proxyScheme: 'socks5',
      proxyHost: '',
      proxyPort: '',
      proxyBypass: []
    };

    this.defaultBookmarks = [
      {
        id: 'bm_1',
        title: 'Google',
        url: 'https://www.google.com',
        favicon: 'https://www.google.com/favicon.ico',
        dateAdded: Date.now(),
        parentId: 'toolbar'
      },
      {
        id: 'bm_2',
        title: 'GitHub',
        url: 'https://github.com',
        favicon: 'https://github.githubassets.com/favicons/favicon.png',
        dateAdded: Date.now(),
        parentId: 'toolbar'
      },
      {
        id: 'bm_3',
        title: 'Wikipedia',
        url: 'https://www.wikipedia.org',
        favicon: 'https://www.wikipedia.org/static/favicon/wikipedia.ico',
        dateAdded: Date.now(),
        parentId: 'toolbar'
      },
      {
        id: 'bm_4',
        title: 'YouTube',
        url: 'https://www.youtube.com',
        favicon: 'https://www.youtube.com/s/desktop/f719b161/img/favicon.ico',
        dateAdded: Date.now(),
        parentId: 'toolbar'
      }
    ];

    this.cache = {};
    this.pendingWrites = new Map(); // file -> { timer, getData }
    this.init();
    // Nothing queued may be lost, however the process ends
    process.on('exit', () => this.flush());
  }

  get files() {
    return {
      settings: path.join(this.dataDir, 'settings.json'),
      bookmarks: path.join(this.dataDir, 'bookmarks.json'),
      history: path.join(this.dataDir, 'history.json'),
      downloads: path.join(this.dataDir, 'downloads.json'),
      permissions: path.join(this.dataDir, 'permissions.json'),
      session: path.join(this.dataDir, 'session.json'),
      readingList: path.join(this.dataDir, 'reading-list.json'),
      passwords: path.join(this.dataDir, 'passwords.json'),
      customEngines: path.join(this.dataDir, 'custom-engines.json'),
      hostZoom: path.join(this.dataDir, 'host-zoom.json'),
      customShieldRules: path.join(this.dataDir, 'custom-rules.json'),
      sessionBackup: path.join(this.dataDir, 'session-backup.json'),
      shieldsStats: path.join(this.dataDir, 'shields-stats.json')
    };
  }

  resolveDataDir() {
    // 1. Explicit environment override
    if (process.env.AETHER_DATA_DIR) {
      return process.env.AETHER_DATA_DIR;
    }
    if (process.env.AMIYO_DATA_DIR) {
      return process.env.AMIYO_DATA_DIR;
    }

    const isPackaged = (app && app.isPackaged) || __dirname.includes('app.asar');

    // 2. Packaged app or running inside asar: store in user data
    if (isPackaged) {
      try {
        if (app && typeof app.getPath === 'function') {
          const userData = app.getPath('userData');
          if (userData && typeof userData === 'string' && !userData.includes('app.asar')) {
            return path.join(userData, 'data');
          }
        }
      } catch (e) {}

      const baseDir = (process.platform === 'win32' && process.env.APPDATA)
        ? path.join(process.env.APPDATA, 'AETHER Browser')
        : path.join(os.homedir(), '.aether-browser');
      return path.join(baseDir, 'data');
    }

    // 3. In development outside asar, use project local data directory
    const devDataDir = path.join(__dirname, '..', 'data');
    return devDataDir;
  }

  ensureDataDir() {
    try {
      // Guard: Never attempt to write inside an asar archive
      if (!this.dataDir || this.dataDir.includes('app.asar')) {
        this.dataDir = (process.platform === 'win32' && process.env.APPDATA)
          ? path.join(process.env.APPDATA, 'AETHER Browser', 'data')
          : path.join(os.homedir(), '.aether-browser', 'data');
      }

      if (fs.existsSync(this.dataDir)) {
        try {
          const stat = fs.statSync(this.dataDir);
          if (!stat.isDirectory()) {
            fs.unlinkSync(this.dataDir);
            fs.mkdirSync(this.dataDir, { recursive: true });
          }
        } catch (stErr) {}
      } else {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }

      // Seamless migration from legacy AMIYO Browser data if it exists
      if (process.platform === 'win32' && process.env.APPDATA) {
        const legacyDir = path.join(process.env.APPDATA, 'AMIYO Browser', 'data');
        if (fs.existsSync(legacyDir) && this.dataDir !== legacyDir) {
          try {
            const files = ['settings.json', 'bookmarks.json', 'history.json', 'permissions.json'];
            for (const f of files) {
              const src = path.join(legacyDir, f);
              const dest = path.join(this.dataDir, f);
              if (fs.existsSync(src) && !fs.existsSync(dest)) {
                fs.copyFileSync(src, dest);
              }
            }
          } catch (migErr) {}
        }
      }
    } catch (err) {
      console.error(`Failed to ensure data directory (${this.dataDir}):`, err);
      // Emergency safe fallback to temp directory so app NEVER crashes
      try {
        const fallbackDir = path.join(os.tmpdir(), 'aether-browser-data');
        if (!fs.existsSync(fallbackDir)) {
          fs.mkdirSync(fallbackDir, { recursive: true });
        }
        this.dataDir = fallbackDir;
      } catch (fallbackErr) {
        console.error('Emergency fallback data directory failed:', fallbackErr);
      }
    }
  }

  init() {
    this.cache.settings = this.readJson(this.files.settings, this.defaultSettings);
    // ensure any missing default fields are merged
    this.cache.settings = { ...this.defaultSettings, ...this.cache.settings };

    this.cache.bookmarks = this.readJson(this.files.bookmarks, this.defaultBookmarks);
    this.cache.history = this.readJson(this.files.history, []);
    // Nothing is running yet, so anything unfinished was cut off when the browser closed
    this.cache.downloads = this.readJson(this.files.downloads, []).map(d => (d.state === 'progressing' ? { ...d, state: 'interrupted', isPaused: false, speed: 0 } : d));
    this.cache.permissions = this.readJson(this.files.permissions, {});
    this.cache.readingList = this.readJson(this.files.readingList, []);
    this.cache.passwords = this.readJson(this.files.passwords, []);
    this.cache.customEngines = this.readJson(this.files.customEngines, [
      { name: 'DuckDuckGo', keyword: 'ddg', searchUrl: 'https://duckduckgo.com/?q=%s' },
      { name: 'YouTube', keyword: 'yt', searchUrl: 'https://www.youtube.com/results?search_query=%s' },
      { name: 'GitHub', keyword: 'gh', searchUrl: 'https://github.com/search?q=%s' },
      { name: 'Wikipedia', keyword: 'wiki', searchUrl: 'https://en.wikipedia.org/wiki/Special:Search?search=%s' },
      { name: 'Reddit', keyword: 'r', searchUrl: 'https://www.reddit.com/search/?q=%s' }
    ]);
    this.cache.hostZoom = this.readJson(this.files.hostZoom, {});
    this.cache.customShieldRules = this.readJson(this.files.customShieldRules, []);
    this.cache.sessionBackup = this.readJson(this.files.sessionBackup, null);
    // Still marked as running: the browser did not get to close properly last time
    const last = this.cache.sessionBackup;
    this.crashedTabs = last && last.running === true && Array.isArray(last.tabs) && last.tabs.length ? last.tabs : null;
    this.cache.shieldsStats = this.readJson(this.files.shieldsStats, {
      totalBlocked: 0,
      adsBlocked: 0,
      trackersBlocked: 0,
      bandwidthSavedKB: 0,
      timeSavedSec: 0,
      co2SavedGrams: 0
    });

    if (!fs.existsSync(this.files.settings)) this.saveSettings({});
    if (!fs.existsSync(this.files.bookmarks)) this.saveBookmarks(this.cache.bookmarks);
  }

  readJson(filePath, defaultValue) {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`Error reading ${filePath}:`, err.message);
      return defaultValue;
    }
    try {
      const data = JSON.parse(raw);
      return data === null && defaultValue !== null ? defaultValue : data;
    } catch (err) {
      // Keep the damaged file: it may be recoverable, and overwriting it would not be
      const backup = `${filePath}.corrupt-${Date.now()}`;
      try { fs.renameSync(filePath, backup); } catch (e) {}
      console.error(`${path.basename(filePath)} was damaged. Kept a copy at ${backup}`);
      return defaultValue;
    }
  }

  // Write to a temporary file, then rename, so a crash never leaves half a file.
  writeJson(filePath, data) {
    const tmp = `${filePath}.tmp`;
    try {
      this.ensureDataDir();
      fs.writeFileSync(tmp, JSON.stringify(data), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, filePath);
      return true;
    } catch (err) {
      console.error(`Error writing ${filePath}:`, err.message);
      try { fs.unlinkSync(tmp); } catch (e) {}
      return false;
    }
  }

  // For data that changes constantly (history, downloads): group bursts of changes.
  writeSoon(filePath, getData, delay = 1500) {
    if (this.pendingWrites.has(filePath)) return;
    const timer = setTimeout(() => {
      this.pendingWrites.delete(filePath);
      this.writeJson(filePath, getData());
    }, delay);
    if (timer.unref) timer.unref();
    this.pendingWrites.set(filePath, { timer, getData });
  }

  flush() {
    for (const [filePath, { timer, getData }] of this.pendingWrites) {
      clearTimeout(timer);
      this.writeJson(filePath, getData());
    }
    this.pendingWrites.clear();
  }

  // --- Secrets: encrypted with the operating system keychain ---
  // macOS can answer this with a Keychain dialog that blocks the app until the user
  // responds, so call it only when there is a secret to read or write, never at startup.
  canEncrypt() {
    try {
      return !!(safeStorage && app && app.isReady() && safeStorage.isEncryptionAvailable());
    } catch (e) {
      return false;
    }
  }

  // Some Linux systems have no password store. Secrets are then never written, rather than saved as plain text.
  cannotKeepSecrets() {
    return !!safeStorage && !this.canEncrypt();
  }

  encrypt(text) {
    return safeStorage.encryptString(String(text)).toString('base64');
  }

  decrypt(encoded) {
    try {
      return this.canEncrypt() ? safeStorage.decryptString(Buffer.from(encoded, 'base64')) : '';
    } catch (e) {
      return '';
    }
  }

  // Encrypts anything an older version left on disk as plain text.
  migrateSecrets() {
    const plain = this.cache.settings[SECRET_SETTING] || (this.cache.passwords || []).some(p => p.password);
    if (!plain || !this.canEncrypt()) return;
    if (this.cache.settings[SECRET_SETTING]) this.saveSettings({});
    if ((this.cache.passwords || []).some(p => p.password)) {
      this.cache.passwords = this.cache.passwords.map(p => this.sealPassword(p));
      this.writeJson(this.files.passwords, this.cache.passwords);
    }
  }

  sealPassword(entry) {
    if (!entry.password || !this.canEncrypt()) return entry;
    const { password, ...rest } = entry;
    return { ...rest, passwordEnc: this.encrypt(password) };
  }

  // --- Settings ---
  getSettings() {
    const { aiApiKeyEnc, ...settings } = this.cache.settings;
    settings.aiApiKeySaved = !!(settings.aiApiKey || aiApiKeyEnc || this._apiKey);
    settings.aiApiKeyTemporary = !!this._apiKey && !settings.aiApiKey && !aiApiKeyEnc; // until AETHER closes
    if (!settings.downloadPath) {
      try {
        if (app && typeof app.getPath === 'function') {
          settings.downloadPath = app.getPath('downloads');
        }
      } catch (e) {}
    }
    if (settings.homepage === 'amiyo://newtab' || !settings.homepage) {
      settings.homepage = 'aether://newtab';
    }
    return settings;
  }

  getApiKey() {
    const { aiApiKey, aiApiKeyEnc } = this.cache.settings;
    if (aiApiKey) return aiApiKey;
    if (!this._apiKey && aiApiKeyEnc) this._apiKey = this.decrypt(aiApiKeyEnc);
    return this._apiKey || '';
  }

  saveSettings(newSettings) {
    if (newSettings && newSettings.homepage === 'amiyo://newtab') {
      newSettings.homepage = 'aether://newtab';
    }
    const merged = { ...this.cache.settings, ...newSettings };
    delete merged.aiApiKeySaved;
    delete merged.aiApiKeyTemporary;
    if (newSettings && newSettings[SECRET_SETTING] !== undefined) {
      delete merged.aiApiKeyEnc;
      this._apiKey = undefined;
      if (newSettings[SECRET_SETTING] && this.cannotKeepSecrets()) {
        this._apiKey = newSettings[SECRET_SETTING];
        delete merged[SECRET_SETTING];
      }
    }
    if (merged[SECRET_SETTING] && this.canEncrypt()) {
      this._apiKey = merged[SECRET_SETTING];
      merged.aiApiKeyEnc = this.encrypt(merged[SECRET_SETTING]);
      delete merged[SECRET_SETTING];
    }
    this.cache.settings = merged;
    this.writeJson(this.files.settings, merged);
    return this.getSettings();
  }

  // --- Bookmarks ---
  getBookmarks() {
    return [...this.cache.bookmarks];
  }

  saveBookmarks(bookmarks) {
    this.cache.bookmarks = bookmarks;
    this.writeJson(this.files.bookmarks, this.cache.bookmarks);
    return this.cache.bookmarks;
  }

  addBookmark(item) {
    const bookmark = {
      id: item.id || `bm_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      title: item.title || 'Untitled',
      url: item.url,
      favicon: item.favicon || '',
      dateAdded: Date.now(),
      parentId: item.parentId || 'toolbar'
    };
    // Check if duplicate url
    const existingIndex = this.cache.bookmarks.findIndex(b => b.url === item.url);
    if (existingIndex >= 0) {
      this.cache.bookmarks[existingIndex] = { ...this.cache.bookmarks[existingIndex], ...bookmark };
    } else {
      this.cache.bookmarks.unshift(bookmark);
    }
    this.saveBookmarks(this.cache.bookmarks);
    return bookmark;
  }

  removeBookmark(id) {
    this.cache.bookmarks = this.cache.bookmarks.filter(b => b.id !== id);
    this.saveBookmarks(this.cache.bookmarks);
    return true;
  }

  updateBookmark(id, updates) {
    const idx = this.cache.bookmarks.findIndex(b => b.id === id);
    if (idx !== -1) {
      this.cache.bookmarks[idx] = { ...this.cache.bookmarks[idx], ...updates };
      this.saveBookmarks(this.cache.bookmarks);
      return this.cache.bookmarks[idx];
    }
    return null;
  }

  // --- History ---
  getHistory() {
    return [...this.cache.history];
  }

  addHistory(entry) {
    if (!entry.url || entry.url.startsWith('amiyo://') || entry.url.startsWith('aether://') || entry.isPrivate) {
      return null;
    }
    // Reloading or revisiting the page you were just on is one entry, not several
    const last = this.cache.history[0];
    if (last && last.url === entry.url && Date.now() - last.timestamp < 1800000) {
      if (entry.title && entry.title !== entry.url) last.title = entry.title;
      if (entry.favicon) last.favicon = entry.favicon;
      last.timestamp = Date.now();
      this.saveHistorySoon();
      return last;
    }
    const item = {
      id: `hist_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      title: entry.title || entry.url,
      url: entry.url,
      favicon: entry.favicon || '',
      timestamp: Date.now()
    };
    // Add to top of history, limit to 20,000 items
    this.cache.history.unshift(item);
    if (this.cache.history.length > 20000) {
      this.cache.history.pop();
    }
    this.saveHistorySoon();
    return item;
  }

  saveHistorySoon() {
    this.writeSoon(this.files.history, () => this.cache.history, 2000);
  }

  // The title and icon arrive after the page starts loading
  updateHistoryItem(id, updates) {
    const item = this.cache.history.slice(0, 200).find(h => h.id === id);
    if (!item) return;
    Object.assign(item, updates);
    this.saveHistorySoon();
  }

  deleteHistoryItem(id) {
    this.cache.history = this.cache.history.filter(h => h.id !== id);
    this.writeJson(this.files.history, this.cache.history);
    return true;
  }

  clearHistory(range = 'all') {
    const hours = { hour: 1, today: 24, week: 24 * 7, month: 24 * 28 }[range];
    if (!hours && range !== 'all') return false; // unknown range: never guess "everything"
    const cutoff = hours ? Date.now() - hours * 3600 * 1000 : 0;
    this.cache.history = hours ? this.cache.history.filter(h => h.timestamp < cutoff) : [];
    this.writeJson(this.files.history, this.cache.history);
    return true;
  }

  // --- Downloads ---
  getDownloads() {
    return [...this.cache.downloads];
  }

  saveDownload(item) {
    const idx = this.cache.downloads.findIndex(d => d.id === item.id);
    if (idx !== -1) {
      this.cache.downloads[idx] = { ...this.cache.downloads[idx], ...item };
    } else {
      this.cache.downloads.unshift(item);
      this.cache.downloads.length = Math.min(this.cache.downloads.length, 500);
    }
    this.writeSoon(this.files.downloads, () => this.cache.downloads);
    return item;
  }

  clearDownloads() {
    this.cache.downloads = [];
    this.writeJson(this.files.downloads, this.cache.downloads);
    return true;
  }

  // --- Permissions ---
  getPermissions() {
    return { ...this.cache.permissions };
  }

  setPermission(origin, permission, state) {
    if (!this.cache.permissions[origin]) {
      this.cache.permissions[origin] = {};
    }
    this.cache.permissions[origin][permission] = state;
    this.writeJson(this.files.permissions, this.cache.permissions);
    return this.cache.permissions;
  }

  removePermissions(origin = null) {
    if (origin) delete this.cache.permissions[origin];
    else this.cache.permissions = {};
    this.writeJson(this.files.permissions, this.cache.permissions);
    return this.getPermissions();
  }

  // --- Session Restore ---
  sessionItems(tabs, { groups, activeTabId } = {}) {
    return tabs
      .filter(t => !t.ai && t.url && t.url !== 'amiyo://newtab' && t.url !== 'aether://newtab')
      .map(t => ({
        url: t.url,
        title: t.title || 'Tab',
        favicon: t.favicon || '',
        isPinned: !!t.isPinned,
        ...(groups && groups.get(t.groupId) ? { group: { ...groups.get(t.groupId) } } : {}),
        ...(activeTabId && t.id === activeTabId ? { active: true } : {})
      }));
  }

  saveSession(tabs, info) {
    if (!Array.isArray(tabs)) return false;
    return this.saveSessionItems(this.sessionItems(tabs, info));
  }

  saveSessionItems(items) {
    this.writeJson(this.files.session, items);
    return true;
  }

  getSession() {
    return this.readJson(this.files.session, []);
  }

  // --- Reading List (Read Later Queue) ---
  getReadingList() {
    return [...(this.cache.readingList || [])];
  }

  addReadingListItem(item) {
    if (!item || !item.url) return null;
    const existing = (this.cache.readingList || []).find(r => r.url === item.url);
    if (existing) {
      existing.isRead = false;
      existing.timestamp = Date.now();
      this.writeJson(this.files.readingList, this.cache.readingList);
      return existing;
    }
    const entry = {
      id: `rl_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      title: item.title || item.url,
      url: item.url,
      favicon: item.favicon || '',
      isRead: false,
      timestamp: Date.now()
    };
    if (!this.cache.readingList) this.cache.readingList = [];
    this.cache.readingList.unshift(entry);
    this.writeJson(this.files.readingList, this.cache.readingList);
    return entry;
  }

  toggleReadingListItem(id) {
    const list = this.cache.readingList || [];
    const item = list.find(r => r.id === id);
    if (item) {
      item.isRead = !item.isRead;
      this.writeJson(this.files.readingList, list);
      return item;
    }
    return null;
  }

  removeReadingListItem(id) {
    const list = this.cache.readingList || [];
    this.cache.readingList = list.filter(r => r.id !== id);
    this.writeJson(this.files.readingList, this.cache.readingList);
    return true;
  }

  // --- Host Zoom Memory ---
  getHostZoom(host) {
    if (!host) return 100;
    const cleanHost = host.toLowerCase().replace(/:\d+$/, '');
    return (this.cache.hostZoom && typeof this.cache.hostZoom[cleanHost] === 'number')
      ? this.cache.hostZoom[cleanHost]
      : 100;
  }

  setHostZoom(host, zoomPercent) {
    if (!host) return;
    const cleanHost = host.toLowerCase().replace(/:\d+$/, '');
    if (!this.cache.hostZoom) this.cache.hostZoom = {};
    if (zoomPercent === 100) {
      delete this.cache.hostZoom[cleanHost];
    } else {
      this.cache.hostZoom[cleanHost] = Math.round(zoomPercent);
    }
    this.writeJson(this.files.hostZoom, this.cache.hostZoom);
    return this.cache.hostZoom;
  }

  // --- Passwords / Credentials Vault ---
  getPasswords() {
    return (this.cache.passwords || []).map(({ passwordEnc, ...p }) => (passwordEnc ? { ...p, password: this.decrypt(passwordEnc) } : p));
  }

  savePassword(entry) {
    const site = entry?.site || entry?.url;
    if (!entry || !site || !entry.username) return null;
    if (entry.password && this.cannotKeepSecrets()) return { error: 'This computer has no password store, so AETHER cannot keep passwords safely. Install and unlock GNOME Keyring or KWallet, then restart AETHER.' };
    const passwords = this.cache.passwords || [];
    const existingIdx = passwords.findIndex(p => (p.site === site || p.url === site) && p.username === entry.username);
    const item = {
      id: entry.id || `pwd_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      site: site,
      url: site,
      username: entry.username,
      password: entry.password || '',
      updatedAt: Date.now()
    };
    if (existingIdx !== -1) {
      passwords[existingIdx] = this.sealPassword(item);
    } else {
      passwords.unshift(this.sealPassword(item));
    }
    this.cache.passwords = passwords;
    this.writeJson(this.files.passwords, passwords);
    return item;
  }

  deletePassword(id) {
    const passwords = this.cache.passwords || [];
    this.cache.passwords = passwords.filter(p => p.id !== id);
    this.writeJson(this.files.passwords, this.cache.passwords);
    return true;
  }

  // --- Custom Search Engines ---
  getCustomSearchEngines() {
    return [...(this.cache.customEngines || [])];
  }

  addCustomSearchEngine(engine) {
    if (!engine || !engine.name || !engine.keyword || !SearchEngines.isValidTemplate(engine.searchUrl)) return null;
    const engines = this.cache.customEngines || [];
    const idx = engines.findIndex(e => e.keyword.toLowerCase() === engine.keyword.toLowerCase());
    const item = {
      name: engine.name,
      keyword: engine.keyword.toLowerCase(),
      searchUrl: engine.searchUrl
    };
    if (idx !== -1) {
      engines[idx] = item;
    } else {
      engines.push(item);
    }
    this.cache.customEngines = engines;
    this.writeJson(this.files.customEngines, engines);
    return item;
  }

  deleteCustomSearchEngine(keyword) {
    const engines = this.cache.customEngines || [];
    this.cache.customEngines = engines.filter(e => e.keyword.toLowerCase() !== keyword.toLowerCase());
    this.writeJson(this.files.customEngines, this.cache.customEngines);
    return true;
  }

  // --- Netscape HTML Bookmarks Export / Import ---
  exportBookmarksToNetscapeHtml(customBookmarks = null) {
    const bookmarks = customBookmarks || this.getBookmarks();
    let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="${Math.floor(Date.now() / 1000)}" LAST_MODIFIED="${Math.floor(Date.now() / 1000)}" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks Bar</H3>
    <DL><p>
`;
    for (const b of bookmarks) {
      const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const title = esc(b.title || b.url || 'Bookmark');
      const icon = b.favicon ? ` ICON="${esc(b.favicon)}"` : '';
      const addDate = Math.floor((b.dateAdded || Date.now()) / 1000);
      html += `        <DT><A HREF="${esc(b.url)}" ADD_DATE="${addDate}"${icon}>${title}</A>\n`;
    }
    html += `    </DL><p>\n</DL><p>\n`;
    return html;
  }

  importBookmarksFromNetscapeHtml(htmlString) {
    if (!htmlString || typeof htmlString !== 'string') return 0;
    const regex = /<A\s+[^>]*HREF=["']([^"']+)["'][^>]*>(.*?)<\/A>/gi;
    let match;
    let count = 0;
    while ((match = regex.exec(htmlString)) !== null) {
      const url = decodeEntities(match[1]).trim();
      const rawTitle = match[2];
      const title = decodeEntities((rawTitle || '').replace(/<[^>]+>/g, '')).trim() || url;
      if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
        this.addBookmark({ title, url });
        count++;
      }
    }
    return {
      success: true,
      importedCount: count,
      count
    };
  }

  // --- Custom Shield Rules ---
  getCustomShieldRules() {
    return [...(this.cache.customShieldRules || [])];
  }

  saveCustomShieldRules(rules) {
    this.cache.customShieldRules = Array.isArray(rules) ? rules : [];
    this.writeJson(this.files.customShieldRules, this.cache.customShieldRules);
    return this.cache.customShieldRules;
  }

  addCustomShieldRule(rule) {
    if (!rule || !rule.pattern) return null;
    const rules = this.cache.customShieldRules || [];
    const item = {
      id: rule.id || `rule_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      pattern: rule.pattern.trim(),
      action: rule.action || 'block',
      enabled: rule.enabled !== false,
      createdAt: Date.now()
    };
    rules.push(item);
    this.saveCustomShieldRules(rules);
    return item;
  }

  deleteCustomShieldRule(idOrPattern) {
    const rules = this.cache.customShieldRules || [];
    const filtered = rules.filter(r => r.id !== idOrPattern && r.pattern !== idOrPattern);
    this.saveCustomShieldRules(filtered);
    return true;
  }

  // --- Session Crash Backup ---
  getSessionBackup() {
    return this.cache.sessionBackup;
  }

  // The tabs that were open when the browser last crashed. They are handed out once.
  takeCrashedTabs() {
    const tabs = this.crashedTabs;
    this.crashedTabs = null;
    return tabs || [];
  }

  saveSessionBackup(data) {
    this.cache.sessionBackup = data;
    this.writeSoon(this.files.sessionBackup, () => this.cache.sessionBackup, 500);
    return true;
  }

  // --- Shields Cumulative Statistics ---
  getShieldsCumulativeStats() {
    return { ...(this.cache.shieldsStats || {}) };
  }

  saveShieldsCumulativeStats(stats) {
    this.cache.shieldsStats = { ...(this.cache.shieldsStats || {}), ...stats };
    this.writeSoon(this.files.shieldsStats, () => this.cache.shieldsStats, 10000);
    return this.cache.shieldsStats;
  }
}

module.exports = new StorageManager();

