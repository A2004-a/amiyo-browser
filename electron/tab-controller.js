const { WebContentsView, dialog } = require('electron');
const navigationController = require('./navigation-controller');
const storageManager = require('./storage-manager');
const menuManager = require('./menu-manager');
const shieldsController = require('./shields-controller');
const filterLists = require('./filter-lists');
const { errorPageScript, dangerPageScript } = require('./error-page');
const localSites = require('./local-sites');
const codeTester = require('./code-tester');
const { isLocalHost } = require('../src/js/search-engines');

const hostOf = url => { try { return new URL(url).hostname; } catch (e) { return ''; } };

const isMac = process.platform === 'darwin';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const PRIVILEGED_SCHEME = /^(aether|amiyo|file|javascript|chrome|devtools):/i;

const PAGE_FEATURES = `(() => {
  const classes = new Set(), ids = new Set(), hrefs = new Set();
  for (const el of [...document.querySelectorAll('[id],[class],a[href]')].slice(0, 20000)) {
    if (el.id) ids.add(el.id);
    for (const c of el.classList) classes.add(c);
    if (el.tagName === 'A' && typeof el.href === 'string' && el.host !== location.host) hrefs.add(el.href);
  }
  return { classes: [...classes], ids: [...ids], hrefs: [...hrefs].slice(0, 2000) };
})()`;

class TabController {
  constructor(windowManager, browserWindow, sessionInstance, isPrivate = false) {
    this.windowManager = windowManager;
    this.browserWindow = browserWindow;
    this.session = sessionInstance;
    this.isPrivate = isPrivate;

    this.tabs = [];
    this.activeTabId = null;
    this.recentlyClosed = [];
    this.topOffset = 84; // Header height
    this.leftOffset = 0; // Vertical tabs sidebar offset
    this.sideOffset = 0; // AI sidebar offset
    this.isViewVisible = true; // false while a popover covers the page
    this.isPageFullscreen = false; // a page (video) asked for full screen
    this.splitTabId = null;
    this.splitRatio = 0.5;
    this.groups = new Map(); // groupId -> { id, title, color, isCollapsed }
    this._isSessionDirty = true;
    this._updateBoundsTimer = null;
    this._tabsListQueued = false;

    this._memorySaverInterval = setInterval(() => this.checkAndSuspendInactiveTabs(), 60000);
    this._sessionBackupInterval = setInterval(() => this.backupSessionState(), 5000);
  }

  // Only this window's UI: other windows (private ones above all) must not see these tabs
  send(channel, data) {
    const win = this.browserWindow;
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, data);
    }
  }

  requestUpdateActiveViewBounds(immediate = false) {
    if (immediate) {
      clearTimeout(this._updateBoundsTimer);
      this._updateBoundsTimer = null;
      this.updateActiveViewBounds();
      return;
    }
    if (this._updateBoundsTimer) return;
    this._updateBoundsTimer = setTimeout(() => {
      this._updateBoundsTimer = null;
      this.updateActiveViewBounds();
    }, 8);
  }

  backupSessionState() {
    if (this.isPrivate || !this._isSessionDirty) return;
    this._isSessionDirty = false;
    this.onBackup?.(); // the window manager saves the tabs of all windows together
  }

  sessionItems() {
    return storageManager.sessionItems(this.tabs.filter(t => !codeTester.owns(t.url)), { groups: this.groups, activeTabId: this.activeTabId });
  }

  // Tabs are listed at once but load only when opened, so startup stays fast
  restoreTabs(items) {
    const active = Math.max(0, items.findIndex(t => t.active));
    const start = this.tabs.length;
    const add = i => {
      const t = items[i];
      this.createTab(t.url, { isPinned: t.isPinned, title: t.title, favicon: t.favicon, groupId: t.group && t.group.id, active: i === active, lazy: i !== active, index: start + (i === active ? 0 : i) });
    };
    for (const { group } of items) if (group && group.id && !this.groups.has(group.id)) this.groups.set(group.id, { ...group });
    add(active); // first, because the first tab of a window is always loaded
    items.forEach((t, i) => { if (i !== active) add(i); });
    this.notifyGroupsUpdated();
  }

  checkAndSuspendInactiveTabs() {
    const settings = storageManager.getSettings();
    if (settings.memorySaver === false) return;
    const minutes = Number(settings.sleepTimeout) || 30;
    const cutoff = Date.now() - minutes * 60 * 1000;
    for (const tab of this.tabs) {
      if (tab.view && (tab.lastAccessed || 0) < cutoff) this.suspendTab(tab.id);
    }
  }

  setTopOffset(offset) {
    if (this.topOffset === offset) return;
    this.topOffset = offset;
    this.requestUpdateActiveViewBounds();
  }

  setLeftOffset(offset) {
    this.leftOffset = typeof offset === 'number' && offset >= 0 ? offset : 0;
    this.requestUpdateActiveViewBounds();
  }

  setSideOffset(offset) {
    this.sideOffset = typeof offset === 'number' && offset >= 0 ? offset : 0;
    this.requestUpdateActiveViewBounds();
  }

  setActiveViewVisible(visible) {
    if (this.isViewVisible === !!visible) return;
    this.isViewVisible = !!visible;
    this.updateActiveViewBounds();
  }

  cycleTab(direction = 1) {
    if (this.tabs.length <= 1) return;
    const index = this.tabs.findIndex(t => t.id === this.activeTabId);
    this.switchTab(this.tabs[(index + direction + this.tabs.length) % this.tabs.length].id);
  }

  summarize(t) {
    return {
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isLoading: t.isLoading,
      canGoBack: t.canGoBack,
      canGoForward: t.canGoForward,
      isPinned: t.isPinned,
      isMuted: t.isMuted,
      isPlayingAudio: !!t.isPlayingAudio,
      isInternal: t.isInternal,
      isError: !!t.isError,
      zoomFactor: t.zoomFactor,
      groupId: t.groupId || null,
      isSuspended: !!t.isSuspended,
      isMobileMode: !!t.isMobileMode,
      aiAccess: t.ai ? 'own' : (t.aiSite ? 'shared' : null),
      savedLogins: t.savedLogins || 0,
      lastAccessed: t.lastAccessed || Date.now()
    };
  }

  getTabsSummary() {
    return this.tabs.map(t => this.summarize(t));
  }

  getAllTabs() {
    return this.tabs;
  }

  getTab(id) {
    return this.tabs.find(t => t.id === id);
  }

  getActiveTab() {
    return this.getTab(this.activeTabId);
  }

  /**
   * options: active, index, isPinned, groupId, title, favicon, isMobileMode,
   *   lazy: list the tab but load it only when it is opened (session restore)
   *   ai: opened by an AI tool, kept apart from the user's logins and history
   *   webContents: adopt contents Chromium already made for window.open()
   */
  createTab(inputUrl = 'aether://newtab', options = {}) {
    const url = navigationController.resolveUrl(inputUrl);
    const isInternal = navigationController.isInternalUrl(url);
    const lazy = !!options.lazy && !isInternal && options.active === false;

    const tab = {
      id: `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      view: null, // created on first web page: internal pages do not need a process
      url,
      title: options.title || (isInternal ? this.getInternalTitle(url) : 'Loading...'),
      favicon: options.favicon || '',
      isLoading: !isInternal && !lazy,
      canGoBack: false,
      canGoForward: false,
      isPinned: !!options.isPinned,
      isMuted: false,
      isPlayingAudio: false,
      isInternal,
      zoomFactor: 1.0,
      groupId: this.groups.has(options.groupId) ? options.groupId : null,
      isSuspended: lazy,
      isMobileMode: !!options.isMobileMode,
      ai: !!options.ai && !this.isPrivate,
      lastAccessed: Date.now(),
      trail: isInternal ? [{ internal: url }] : [], // back/forward list, see recordVisit
      trailPos: isInternal ? 0 : -1
    };

    const index = Number.isInteger(options.index) && options.index >= 0 ? options.index : this.tabs.length;
    this.tabs.splice(index, 0, tab);
    this._isSessionDirty = true;

    if (options.webContents) {
      this.createView(tab, options.webContents);
    } else if (!isInternal && !lazy) {
      this.createView(tab);
      this.load(tab, url, options.referrer);
    }

    if (options.active !== false || this.tabs.length === 1) {
      this.isViewVisible = true;
      this.switchTab(tab.id);
    } else {
      this.notifyTabsList();
    }
    return tab;
  }

  sessionOf(tab) {
    return tab.ai ? require('./session-manager').aiSession() : this.session;
  }

  createView(tab, webContents = null) {
    if (tab.view) return tab.view;
    const view = new WebContentsView(webContents ? { webContents } : {
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        session: this.sessionOf(tab)
      }
    });
    tab.view = view;
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    this.browserWindow.contentView.addChildView(view);
    this.setupTabListeners(tab, view.webContents);

    const settings = storageManager.getSettings();
    if ((settings.proxyMode || 'off') !== 'off') view.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    else if (settings.blockWebRtcLeak !== false) view.webContents.setWebRTCIPHandlingPolicy('default_public_interface_only');
    if (tab.isMuted) view.webContents.setAudioMuted(true);
    if (tab.isMobileMode) this.applyMobileMode(tab);
    return view;
  }

  load(tab, url, httpReferrer) {
    const wc = tab.view.webContents;
    wc.loadURL(url, httpReferrer ? { httpReferrer } : {}).catch(() => {}); // failures are shown by did-fail-load
  }

  destroyView(tab) {
    const view = tab.view;
    if (!view) return;
    tab.view = null;
    try { this.browserWindow.contentView.removeChildView(view); } catch (e) {}
    const wc = view.webContents;
    if (wc && !wc.isDestroyed()) {
      shieldsController.clearTabStats(`wc_${wc.id}`);
      wc.close();
    }
  }

  /**
   * One back/forward list per tab covering both web pages and built-in pages.
   * Web entries remember Chromium's own history index, so going back restores
   * scroll position and form contents.
   */
  recordVisit(tab, entry) {
    const current = tab.trail[tab.trailPos];
    if (current && entry.internal === current.internal && entry.web === current.web) {
      current.url = entry.url;
    } else {
      const known = entry.web === undefined ? -1 : tab.trail.findIndex(e => e.web === entry.web && e.url === entry.url);
      if (known !== -1) {
        tab.trailPos = known;
      } else {
        tab.trail = tab.trail.slice(0, tab.trailPos + 1).filter(e => entry.web === undefined || e.web === undefined || e.web < entry.web);
        tab.trail.push(entry);
        tab.trailPos = tab.trail.length - 1;
      }
    }
    this.updateHistoryButtons(tab);
  }

  recordWebVisit(tab, url) {
    const wc = tab.view && tab.view.webContents;
    if (wc) this.recordVisit(tab, { web: wc.navigationHistory.getActiveIndex(), url });
  }

  updateHistoryButtons(tab) {
    tab.canGoBack = tab.trailPos > 0;
    tab.canGoForward = tab.trailPos < tab.trail.length - 1;
  }

  goToTrail(tab, pos) {
    const entry = tab.trail[pos];
    if (!entry) return;
    tab.trailPos = pos;
    if (entry.internal) {
      this.showInternal(tab, entry.internal);
      return;
    }
    const wc = this.createView(tab).webContents;
    tab.isInternal = false;
    tab.url = entry.url;
    this.updateHistoryButtons(tab);
    if (wc.navigationHistory.getActiveIndex() !== entry.web) {
      wc.navigationHistory.goToIndex(entry.web);
    } else {
      tab.title = wc.getTitle() || entry.url;
      tab.favicon = entry.favicon || tab.favicon;
    }
    this.updateActiveViewBounds();
    this.notifyTabUpdated(tab);
  }

  showInternal(tab, url) {
    if (tab.view && tab.isLoading) tab.view.webContents.stop();
    Object.assign(tab, { url, isInternal: true, isLoading: false, isError: false, title: this.getInternalTitle(url), favicon: '' });
    this.updateHistoryButtons(tab);
    this.updateActiveViewBounds();
    this.notifyTabUpdated(tab);
  }

  setupTabListeners(tab, wc) {
    const alive = () => tab.view && tab.view.webContents === wc;

    if (process.env.AETHER_DEBUG === '1' || process.env.AETHER_DEBUG === 'true') {
      wc.on('console-message', (event) => console.log(`[Tab ${tab.id}] ${event.message} (${event.sourceId}:${event.lineNumber})`));
    }

    wc.on('console-message', event => { if (tab.ai || tab.aiSite) require('./ai-browser').logConsole(tab, event); });

    // A crashed page reloads once by itself. If it crashes again, leave it for the user.
    wc.on('render-process-gone', (event, details) => {
      // 'killed' is the system taking the memory back: the page is gone just the same
      if (!alive() || details.reason === 'clean-exit') return;
      console.error(`[Tab ${tab.id}] page process ended: ${details.reason}`);
      const again = tab.lastCrash && Date.now() - tab.lastCrash < 60000;
      tab.lastCrash = Date.now();
      tab.isLoading = false;
      tab.isPlayingAudio = false;
      if (again) {
        tab.title = 'Page crashed. Reload to try again';
        this.notifyTabUpdated(tab);
      } else {
        setTimeout(() => alive() && wc.reload(), 300);
      }
    });

    wc.on('did-start-loading', () => {
      if (!alive() || tab.isInternal) return;
      tab.isLoading = true;
      this.notifyTabUpdated(tab);
    });

    wc.on('did-stop-loading', () => {
      if (!alive() || tab.isInternal) return;
      tab.isLoading = false;
      this.notifyTabUpdated(tab);
    });

    wc.on('audio-state-changed', (event) => {
      tab.isPlayingAudio = !!event.audible;
      this.notifyTabUpdated(tab);
    });

    // Commit of a new page
    wc.on('did-navigate', (event, url) => {
      if (!alive()) return;
      const wasInternal = tab.isInternal;
      Object.assign(tab, { url, isInternal: false, isError: false, title: wc.getTitle() || url, favicon: '', lastAccessed: Date.now() });
      if (tab.aiSite && shieldsController.baseDomain(hostOf(url)) !== tab.aiSite) tab.aiSite = null; // shared for one site only
      tab.savedLogins = 0;
      this._isSessionDirty = true;
      this.recordWebVisit(tab, url);
      this.applyZoom(tab);
      this.injectShields(tab, wc);
      if (!this.isPrivate && !tab.ai && /^https?:/i.test(url) && !codeTester.owns(url)) {
        tab.historyId = storageManager.addHistory({ title: tab.title, url, favicon: '' })?.id;
      }
      if (wasInternal) this.updateActiveViewBounds();
      this.notifyTabUpdated(tab);
    });

    wc.on('did-navigate-in-page', (event, url, isMainFrame) => {
      if (!alive() || !isMainFrame) return; // frames must never change the address bar
      tab.url = url;
      this._isSessionDirty = true;
      this.recordWebVisit(tab, url);
      this.notifyTabUpdated(tab);
    });

    wc.on('page-title-updated', (event, title) => {
      if (!alive() || tab.isInternal || tab.isError) return;
      tab.title = title || tab.url;
      this._isSessionDirty = true;
      if (tab.historyId) storageManager.updateHistoryItem(tab.historyId, { title: tab.title });
      this.notifyTabUpdated(tab);
    });

    wc.on('page-favicon-updated', (event, favicons) => {
      if (!alive() || tab.isInternal || !favicons || !favicons.length) return;
      tab.favicon = favicons.find(f => /\.svg($|\?)/i.test(f)) || favicons[0];
      const entry = tab.trail[tab.trailPos];
      if (entry) entry.favicon = tab.favicon;
      if (tab.historyId && !tab.favicon.startsWith('data:')) storageManager.updateHistoryItem(tab.historyId, { favicon: tab.favicon });
      this.notifyTabUpdated(tab);
    });

    wc.on('did-fail-load', (event, code, description, url, isMainFrame) => {
      if (!alive() || !isMainFrame || code === -3 || code === 0 || !url) return;
      if (shieldsController.retryWithHttp && shieldsController.retryWithHttp(url, code)) {
        this.load(tab, url.replace(/^https:/i, 'http:'));
        return;
      }
      Object.assign(tab, { url, isLoading: false, isInternal: false, isError: true, title: 'Page could not load', favicon: '' });
      this.recordWebVisit(tab, url);
      this.notifyTabUpdated(tab);
      // Chromium has already committed a blank error page for this address, so
      // Reload and Back keep working. Draw our message on it.
      const danger = code === -20 && filterLists.dangerHost(url);
      if (danger) tab.title = 'Dangerous site blocked';
      const local = isLocalHost(hostOf(url));
      const badCertificate = local && !tab.ai && code <= -200 && code > -300;
      const other = localSites.otherProtocol(url, code);
      const waiting = code === -102 && localSites.isOnThisComputer(url);
      if (waiting) {
        const wanted = () => alive() && tab.isError && tab.url === url && tab.waitId === waitId;
        const waitId = tab.waitId = (tab.waitId || 0) + 1;
        localSites.waitUntilRunning(url, wanted, () => wc.reload());
      }
      // The page's script answers when the user has chosen
      const draw = () => alive() && tab.isError && wc.mainFrame.executeJavaScript(danger ? dangerPageScript(danger) : errorPageScript({ url, code, description, local, waiting, badCertificate, other })).then(choice => {
        if (!alive() || tab.url !== url || !choice) return;
        if (choice === 'trust' && badCertificate && localSites.trust(url)) this.navigateTab(tab.id, url);
        if (choice === 'other' && other) this.navigateTab(tab.id, other);
        if (!danger) return;
        if (choice === 'open' && !tab.ai) {
          filterLists.allowed.add(danger);
          this.navigateTab(tab.id, url);
        } else if (choice === 'back') {
          if (tab.trailPos > 0) this.goBack(tab.id); else this.navigateTab(tab.id, 'aether://newtab');
        }
      }).catch(() => {});
      setTimeout(draw, 30);
      wc.once('did-stop-loading', draw);
    });

    const guard = (event, legacyUrl) => {
      const target = event.url || legacyUrl || '';
      if (PRIVILEGED_SCHEME.test(target)) event.preventDefault();
    };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('will-frame-navigate', guard);

    // Popup blocker: a page may open windows only just after a click or key press
    wc.on('input-event', (event, input) => {
      if (input.type === 'mouseDown' || input.type === 'mouseUp' || input.type === 'keyDown' || input.type === 'rawKeyDown') tab.lastInput = Date.now();
    });

    wc.setWindowOpenHandler(({ url, disposition, referrer }) => {
      if (url && url !== 'about:blank' && !/^(https?|blob|data):/i.test(url)) return { action: 'deny' };
      const clicked = tab.lastInput && Date.now() - tab.lastInput < 5000;
      if (!clicked && storageManager.getSettings().blockPopups !== false) {
        this.send('popup-blocked', { tabId: tab.id, url });
        return { action: 'deny' };
      }
      if (disposition === 'new-window') {
        // Sign-in and payment popups need a real window that can talk to its opener
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.isPageFullscreen ? undefined : this.browserWindow,
            autoHideMenuBar: true,
            backgroundColor: '#ffffff',
            webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, session: this.sessionOf(tab), preload: undefined }
          }
        };
      }
      const index = this.tabs.indexOf(tab) + 1;
      if (/^https?:/i.test(url)) {
        // A tab opened by an AI's click stays behind and belongs to the AI
        const byAi = tab.aiActed && Date.now() - tab.aiActed < 5000;
        const opened = this.createTab(url, { active: !byAi && disposition !== 'background-tab', index, groupId: tab.groupId, referrer, ai: tab.ai });
        if (byAi) tab.aiOpened = tab.ai ? opened.id : 'it belongs to the user, who can share it with you';
      }
      return { action: 'deny' };
    });

    wc.on('did-create-window', (popup) => {
      popup.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) this.createTab(url, { active: true, ai: tab.ai });
        return { action: 'deny' };
      });
      popup.webContents.on('will-navigate', guard);
      popup.webContents.on('page-title-updated', (event) => {
        // Always show which site is asking: a popup has no address bar
        event.preventDefault();
        let host = '';
        try { host = new URL(popup.webContents.getURL()).host; } catch (e) {}
        popup.setTitle([host, popup.webContents.getTitle()].filter(Boolean).join(' | '));
      });
    });

    wc.on('enter-html-full-screen', () => {
      this.isPageFullscreen = true;
      this.updateActiveViewBounds();
    });
    wc.on('leave-html-full-screen', () => {
      this.isPageFullscreen = false;
      this.updateActiveViewBounds();
    });

    wc.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(this.browserWindow, {
        type: 'question', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1,
        message: 'Leave this page?', detail: 'Changes you made may not be saved.'
      });
      if (choice === 0) event.preventDefault();
    });

    wc.on('found-in-page', (event, result) => {
      this.send('found-in-page-result', { tabId: tab.id, activeMatchOrdinal: result.activeMatchOrdinal, matches: result.matches, finalUpdate: result.finalUpdate });
    });

    wc.on('context-menu', (event, params) => menuManager.showContextMenu(this.browserWindow, this, params));

    this.windowManager.attachShortcuts(wc, this.browserWindow);
  }

  injectShields(tab, wc) {
    if (!shieldsController.enabled || shieldsController.isSiteWhitelisted(tab.url) || shieldsController.isOwnSite(tab.url) || !/^https?:/i.test(tab.url)) return;
    const page = tab.url;
    const domain = shieldsController.baseDomain(hostOf(page));
    const css = text => text && wc.insertCSS(text, { cssOrigin: 'user' }).catch(() => {});
    css(shieldsController.getCosmeticCss());
    const lists = filterLists.cosmetics(page, domain);
    if (lists) {
      css(lists.styles);
      for (const script of lists.scripts) wc.mainFrame.executeJavaScript(`try{${script}\n}catch(e){};0`).catch(() => {});
      // Most hiding rules are chosen by the class names a page really uses
      const scan = () => alive(page) && wc.executeJavaScriptInIsolatedWorld(1078, [{ code: PAGE_FEATURES }])
        .then(dom => { if (dom && alive(page)) css(filterLists.cosmetics(page, domain, dom)?.styles); }).catch(() => {});
      const alive = at => tab.view && tab.view.webContents === wc && !tab.isInternal && !tab.isError && tab.url === at;
      wc.once('dom-ready', scan);
      wc.once('did-stop-loading', () => setTimeout(scan, 500));
    }
    // mainFrame runs at once; webContents.executeJavaScript would wait for the page to finish loading
    wc.mainFrame.executeJavaScript(`${shieldsController.getInPageScriptlet()};0`).catch(() => {});
  }

  getInternalTitle(url) {
    const page = String(url).replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0];
    return { newtab: 'New Tab', history: 'History', bookmarks: 'Bookmarks', downloads: 'Downloads', settings: 'Settings', code: 'Code Tester', source: 'Page Source' }[page] || 'AETHER Browser';
  }

  switchTab(tabId) {
    const tab = this.getTab(tabId);
    if (!tab) return;
    const previous = this.getActiveTab();
    if (previous) previous.lastAccessed = Date.now();
    tab.lastAccessed = Date.now();

    if (this.splitTabId === tabId && previous && previous.id !== tabId) {
      this.splitTabId = previous.id; // focusing the other pane swaps them
      this.activeTabId = tabId;
      this.notifySplit();
    }
    this.activeTabId = tabId;
    this.isViewVisible = true;
    this._isSessionDirty = true;
    if (tab.isSuspended) this.resumeTab(tabId);
    this.updateActiveViewBounds();
    if (tab.view && !tab.isInternal) tab.view.webContents.focus();

    this.send('tab-switched', { activeTabId: tabId, tab: this.summarize(tab) });
    this.notifyTabsList();
  }

  suspendTab(tabId) {
    const tab = this.getTab(tabId);
    if (!tab || !tab.view || tab.isInternal || tab.isPinned || tab.isPlayingAudio || tab.isLoading) return false;
    if (tab.id === this.activeTabId || tab.id === this.splitTabId) return false;
    if (tab.view.webContents.isBeingCaptured() || tab.view.webContents.isDevToolsOpened()) return false;

    const history = tab.view.webContents.navigationHistory;
    tab.savedHistory = { entries: history.getAllEntries(), index: history.getActiveIndex() };
    this.destroyView(tab);
    tab.isSuspended = true;
    this.notifyTabsList();
    return true;
  }

  resumeTab(tabId) {
    const tab = this.getTab(tabId);
    if (!tab || !tab.isSuspended) return;
    tab.isSuspended = false;
    tab.isLoading = !tab.isInternal;
    tab.lastAccessed = Date.now();

    if (!tab.isInternal) {
      const wc = this.createView(tab).webContents;
      const saved = tab.savedHistory;
      tab.savedHistory = null;
      if (saved && saved.entries.length) {
        wc.navigationHistory.restore(saved).catch(() => this.load(tab, tab.url)); // keeps Back, scroll and form text
      } else {
        this.load(tab, tab.url);
      }
    }
    this.updateActiveViewBounds();
    this.notifyTabsList();
  }

  // --- Tab Groups ---
  createGroup({ id, title, name, color, tabIds } = {}) {
    const groupId = id || `group_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const group = {
      id: groupId,
      title: title || name || 'New Group',
      color: color || '#6366f1',
      isCollapsed: false
    };
    this.groups.set(groupId, group);

    if (Array.isArray(tabIds)) {
      for (const tid of tabIds) {
        const tab = this.getTab(tid);
        if (tab) tab.groupId = groupId;
      }
      this.notifyTabsList();
    }

    this.notifyGroupsUpdated();
    return group;
  }

  updateGroup(groupId, updates = {}) {
    const group = this.groups.get(groupId);
    if (!group) return null;
    if (updates.title !== undefined) group.title = updates.title;
    if (updates.color !== undefined) group.color = updates.color;
    if (updates.isCollapsed !== undefined) group.isCollapsed = !!updates.isCollapsed;
    this.notifyGroupsUpdated();
    return group;
  }

  deleteGroup(groupId) {
    this.groups.delete(groupId);
    for (const t of this.tabs) {
      if (t.groupId === groupId) {
        t.groupId = null;
      }
    }
    this.notifyGroupsUpdated();
    this.notifyTabsList();
    return true;
  }

  setTabGroup(tabId, groupId) {
    const tab = this.getTab(tabId);
    if (!tab) return false;
    tab.groupId = groupId || null;
    this.notifyTabUpdated(tab);
    this.notifyTabsList();
    return true;
  }

  getGroups() {
    return Array.from(this.groups.values());
  }

  notifyGroupsUpdated() {
    this._isSessionDirty = true;
    this.send('tab-groups-updated', { groups: this.getGroups() });
  }

  // --- Split Screen Dual View ---
  notifySplit() {
    this.send('split-view-changed', { splitTabId: this.splitTabId, ratio: this.splitRatio, activeTabId: this.activeTabId });
  }

  setSplitTab(tabId) {
    if (!tabId || tabId === this.activeTabId) {
      this.closeSplitTab();
      return;
    }
    const tab = this.getTab(tabId);
    if (!tab) return;
    if (tab.isSuspended) this.resumeTab(tabId);
    this.splitTabId = tabId;
    this.updateActiveViewBounds();
    this.notifySplit();
  }

  setSplitRatio(ratio) {
    if (typeof ratio !== 'number' || isNaN(ratio)) return;
    this.splitRatio = Math.max(0.2, Math.min(0.8, ratio));
    this.requestUpdateActiveViewBounds();
    this.notifySplit();
  }

  swapSplitTabs() {
    if (this.splitTabId) this.switchTab(this.splitTabId);
  }

  focusSplitTab(tabId) {
    if (this.splitTabId && tabId === this.splitTabId) this.swapSplitTabs();
  }

  closeSplitTab() {
    if (!this.splitTabId) return;
    this.splitTabId = null;
    this.updateActiveViewBounds();
    this.notifySplit();
  }

  getSplitTabId() {
    return this.splitTabId;
  }

  closeTab(tabId) {
    const index = this.tabs.findIndex(t => t.id === tabId);
    if (index === -1) return;
    const tab = this.tabs[index];
    const isBlank = tab.isInternal && tab.trail.length <= 1 && this.getInternalTitle(tab.url) === 'New Tab';

    // Closing the only, empty tab closes the window, as in every other browser
    if (this.tabs.length === 1 && isBlank) {
      this.browserWindow.close();
      return;
    }

    this.tabs.splice(index, 1);
    this._isSessionDirty = true;
    if (!isBlank) {
      this.recentlyClosed.push({ url: tab.url, title: tab.title, favicon: tab.favicon, isPinned: tab.isPinned, groupId: tab.groupId, ai: tab.ai, index });
      if (this.recentlyClosed.length > 25) this.recentlyClosed.shift();
    }

    if (this.splitTabId === tabId) {
      this.splitTabId = null;
      this.notifySplit();
    }
    this.destroyView(tab);

    if (this.tabs.length === 0) {
      this.createTab('aether://newtab');
    } else if (this.activeTabId === tabId) {
      if (this.splitTabId) {
        const next = this.splitTabId;
        this.splitTabId = null;
        this.notifySplit();
        this.switchTab(next);
      } else {
        this.switchTab(this.tabs[Math.min(index, this.tabs.length - 1)].id);
      }
    } else {
      this.notifyTabsList();
    }
  }

  restoreClosedTab() {
    const last = this.recentlyClosed.pop();
    return last ? this.createTab(last.url, { ...last, active: true, index: Math.min(last.index, this.tabs.length) }) : null;
  }

  duplicateTab(tabId) {
    const tab = this.getTab(tabId);
    if (!tab) return null;
    return this.createTab(tab.url, { index: this.tabs.indexOf(tab) + 1, active: true, groupId: tab.groupId, ai: tab.ai });
  }

  reorderTabs(fromIndex, toIndex) {
    if (!this.tabs[fromIndex] || !this.tabs[toIndex]) return;
    const [moved] = this.tabs.splice(fromIndex, 1);
    this.tabs.splice(toIndex, 0, moved);
    this._isSessionDirty = true;
    this.notifyTabsList();
  }

  pinTab(tabId, isPinned) {
    const tab = this.getTab(tabId);
    if (!tab) return;
    tab.isPinned = isPinned !== undefined ? !!isPinned : !tab.isPinned;
    // Pinned tabs always sit together at the start
    this.tabs = [...this.tabs.filter(t => t.isPinned), ...this.tabs.filter(t => !t.isPinned)];
    this._isSessionDirty = true;
    this.notifyTabsList();
  }

  muteTab(tabId, isMuted) {
    const tab = this.getTab(tabId);
    if (!tab) return;
    tab.isMuted = isMuted !== undefined ? !!isMuted : !tab.isMuted;
    if (tab.view) tab.view.webContents.setAudioMuted(tab.isMuted);
    this.notifyTabUpdated(tab);
  }

  navigateTab(tabId, inputUrl) {
    const tab = this.getTab(tabId);
    if (!tab) return;
    const url = navigationController.resolveUrl(inputUrl);
    tab.isSuspended = false;
    tab.savedHistory = null;

    if (navigationController.isInternalUrl(url)) {
      this.recordVisit(tab, { internal: url });
      this.showInternal(tab, url);
      return;
    }
    Object.assign(tab, { url, isInternal: false, isError: false, isLoading: true, title: 'Loading...', favicon: '' });
    this.createView(tab);
    this.isViewVisible = true;
    this.updateActiveViewBounds();
    this.notifyTabUpdated(tab);
    this.load(tab, url);
    if (tab.id === this.activeTabId) tab.view.webContents.focus();
  }

  // The address turned out to be a file. Show the previous page again, or close a tab opened only for it.
  afterDownloadStarted(tab) {
    if (!this.getTab(tab.id) || !tab.view) return;
    const entry = tab.trail[tab.trailPos];
    if (entry) {
      if (entry.internal) {
        if (!tab.isInternal) this.showInternal(tab, entry.internal);
        return;
      }
      const wc = tab.view.webContents;
      Object.assign(tab, { url: entry.url, title: wc.getTitle() || entry.url, favicon: entry.favicon || tab.favicon, isLoading: false, isInternal: false });
      this.notifyTabUpdated(tab);
    } else if (tab.ai) {
      Object.assign(tab, { isLoading: false, title: 'Download' });
      this.notifyTabUpdated(tab);
    } else if (this.tabs.length > 1) {
      this.closeTab(tab.id);
    } else {
      this.navigateTab(tab.id, 'aether://newtab');
    }
  }

  goBack(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (tab && tab.trailPos > 0) this.goToTrail(tab, tab.trailPos - 1);
  }

  goForward(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (tab && tab.trailPos < tab.trail.length - 1) this.goToTrail(tab, tab.trailPos + 1);
  }

  reload(tabId, ignoreCache = false) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return;
    if (tab.isError) this.load(tab, tab.url);
    else if (ignoreCache) tab.view.webContents.reloadIgnoringCache();
    else tab.view.webContents.reload();
  }

  stop(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return;
    tab.view.webContents.stop();
    tab.isLoading = false;
    this.notifyTabUpdated(tab);
  }

  // Zoom for this site if one was saved, otherwise the default from Settings
  applyZoom(tab) {
    let host = '';
    try { host = new URL(tab.url).hostname; } catch (e) {}
    const saved = storageManager.getHostZoom(host);
    const percent = saved && saved !== 100 ? saved : Number(storageManager.getSettings().defaultZoom) || 100;
    tab.zoomFactor = percent > 5 ? percent / 100 : percent;
    if (tab.view) tab.view.webContents.setZoomFactor(tab.zoomFactor);
  }

  setZoom(tabId, zoomFactor) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return;
    tab.zoomFactor = Math.max(0.25, Math.min(5.0, Math.round(zoomFactor * 100) / 100));
    tab.view.webContents.setZoomFactor(tab.zoomFactor);
    try { storageManager.setHostZoom(new URL(tab.url).hostname, Math.round(tab.zoomFactor * 100)); } catch (e) {}
    this.notifyTabUpdated(tab);
  }

  print(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return false;
    tab.view.webContents.print({}, () => {});
    return true;
  }

  toggleDevTools(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (tab && tab.view && !tab.isInternal) tab.view.webContents.toggleDevTools();
  }

  async printToPdf(tabId, customPath) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return { success: false, error: 'No printable tab' };
    try {
      const data = await tab.view.webContents.printToPDF({
        printBackground: true,
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
      });
      let targetPath = customPath;
      if (!targetPath) {
        const { dialog } = require('electron');
        const defaultName = `${(tab.title || 'webpage').replace(/[/\\?%*:|"<>]/g, '_')}.pdf`;
        const res = await dialog.showSaveDialog(this.browserWindow, {
          title: 'Save Webpage as PDF',
          defaultPath: defaultName,
          filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
        });
        if (res.canceled || !res.filePath) return { success: false, canceled: true };
        targetPath = res.filePath;
      }
      const fs = require('fs');
      fs.writeFileSync(targetPath, data);
      return { success: true, filePath: targetPath };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  closeOtherTabs(tabId) {
    const targetId = tabId || this.activeTabId;
    const toClose = this.tabs.filter(t => t.id !== targetId && !t.isPinned);
    toClose.forEach(t => this.closeTab(t.id));
  }

  closeOthers(tabId) {
    return this.closeOtherTabs(tabId);
  }

  closeTabsToRight(tabId) {
    const targetId = tabId || this.activeTabId;
    const idx = this.tabs.findIndex(t => t.id === targetId);
    if (idx !== -1) {
      const toClose = this.tabs.slice(idx + 1).filter(t => !t.isPinned);
      toClose.forEach(t => this.closeTab(t.id));
    }
  }

  closeMultipleTabs(tabIds) {
    if (!Array.isArray(tabIds)) return;
    tabIds.forEach(id => this.closeTab(id));
  }

  muteMultipleTabs(tabIds, isMuted = true) {
    if (!Array.isArray(tabIds)) return;
    tabIds.forEach(id => this.muteTab(id, isMuted));
  }

  findInPage(tabId, text, options = {}) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (tab && tab.view && !tab.isInternal && text) return tab.view.webContents.findInPage(text, options);
  }

  stopFindInPage(tabId, action = 'clearSelection') {
    const tab = this.getTab(tabId || this.activeTabId);
    if (tab && tab.view && !tab.isInternal) tab.view.webContents.stopFindInPage(action);
  }

  toggleMobileMode(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    return tab ? this.setMobileMode(tab.id, !tab.isMobileMode) : false;
  }

  setMobileMode(tabId, enabled) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab) return false;
    tab.isMobileMode = !!enabled;
    if (tab.view) {
      this.applyMobileMode(tab);
      if (!tab.isInternal) tab.view.webContents.reload();
    }
    this.updateActiveViewBounds();
    this.notifyTabsList();
    return tab.isMobileMode;
  }

  applyMobileMode(tab) {
    const wc = tab.view.webContents;
    wc.setUserAgent(tab.isMobileMode ? MOBILE_UA : this.session.getUserAgent());
    if (tab.isMobileMode) {
      wc.enableDeviceEmulation({ screenPosition: 'mobile', screenSize: { width: 412, height: 915 }, viewSize: { width: 412, height: 915 }, deviceScaleFactor: 0, scale: 1 });
    } else {
      wc.disableDeviceEmulation();
    }
  }

  isMobileMode(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    return tab ? !!tab.isMobileMode : false;
  }

  async getActiveTabContent(tabId) {
    const tab = this.getTab(tabId || this.activeTabId);
    if (!tab || !tab.view) {
      return { title: '', url: '', text: '' };
    }
    if (tab.isInternal) {
      return {
        title: tab.title || 'AETHER Browser Internal Page',
        url: tab.url,
        text: 'AETHER Browser internal management page.'
      };
    }
    try {
      const data = await tab.view.webContents.executeJavaScript(`
        (() => {
          try {
            const title = document.title || '';
            const clone = document.body ? document.body.cloneNode(true) : null;
            if (!clone) return { title, url: window.location.href, text: '' };
            const removeTags = ['script', 'style', 'noscript', 'iframe', 'svg', 'canvas'];
            removeTags.forEach(tag => {
              clone.querySelectorAll(tag).forEach(el => el.remove());
            });
            const text = (clone.innerText || clone.textContent || '').replace(/\\s+/g, ' ').trim();
            return {
              title,
              url: window.location.href,
              text: text.slice(0, 15000)
            };
          } catch (e) {
            return { title: document.title || '', url: window.location.href, text: '' };
          }
        })()
      `);
      return data || { title: tab.title || '', url: tab.url, text: '' };
    } catch (err) {
      console.warn('Could not extract tab content:', err.message);
      return { title: tab.title || '', url: tab.url, text: '' };
    }
  }

  /** The rectangle for web content, split into one or two panes. */
  computePanes() {
    const [width, height] = this.browserWindow.getContentSize();
    if (this.isPageFullscreen) return { left: { x: 0, y: 0, width, height }, right: null };

    const top = (this.topOffset > 0 ? this.topOffset : 84) + (this.splitTabId ? 38 : 0);
    let side = this.sideOffset;
    if (width < 500) side = 0; // the drawer overlays the page on very narrow windows
    else if (width < 768) side = Math.max(0, Math.min(side, width - 320));

    const full = { x: this.leftOffset, y: top, width: Math.max(0, width - side - this.leftOffset), height: Math.max(0, height - top) };
    if (!this.splitTabId) return { left: full, right: null };
    const leftWidth = Math.floor(full.width * this.splitRatio);
    return {
      left: { ...full, width: leftWidth },
      right: { ...full, x: full.x + leftWidth, width: full.width - leftWidth }
    };
  }

  updateActiveViewBounds() {
    const win = this.browserWindow;
    if (!win || win.isDestroyed()) return;
    const minimized = win.isMinimized();
    if (minimized && !this.tabs.some(t => t.aiBusy)) return;
    const { left, right } = this.computePanes();

    for (const tab of this.tabs) {
      if (!tab.view) continue;
      let rect = tab.id === this.activeTabId ? left : (tab.id === this.splitTabId ? right : null);
      if (tab.aiBusy && !tab.isInternal && (!rect || !this.isViewVisible)) {
        // An AI works in this tab behind the scenes. Pages are painted only if they touch the
        // window, so all but one pixel lies outside its bottom right corner.
        const [w, h] = this.browserWindow.getContentSize();
        const width = tab.isMobileMode ? 412 : Math.max(left.width, 1000);
        tab.view.setBounds({ x: w - 1, y: h - 1, width, height: Math.max(left.height, 700) });
        tab.view.setVisible(true);
        continue;
      }
      if (minimized) continue;
      if (!rect || tab.isInternal || !this.isViewVisible) {
        if (tab.view.getVisible()) tab.view.setVisible(false);
        continue;
      }
      if (tab.isMobileMode && !this.isPageFullscreen) {
        const width = Math.min(412, rect.width);
        rect = { ...rect, x: rect.x + Math.floor((rect.width - width) / 2), width };
      }
      const now = tab.view.getBounds();
      if (now.x !== rect.x || now.y !== rect.y || now.width !== rect.width || now.height !== rect.height) tab.view.setBounds(rect);
      if (!tab.view.getVisible()) tab.view.setVisible(true);
    }
  }

  // Several changes in a row become one message
  notifyTabsList() {
    if (this._tabsListQueued) return;
    this._tabsListQueued = true;
    setImmediate(() => {
      this._tabsListQueued = false;
      this.send('tabs-updated', { tabs: this.getTabsSummary(), activeTabId: this.activeTabId, groups: this.getGroups(), splitTabId: this.splitTabId });
    });
  }

  notifyTabUpdated(tab) {
    if (this.getTab(tab.id)) this.send('tab-updated', this.summarize(tab));
  }

  destroyAll() {
    clearInterval(this._memorySaverInterval);
    clearInterval(this._sessionBackupInterval);
    clearTimeout(this._updateBoundsTimer);
    for (const tab of this.tabs) {
      const wc = tab.view && tab.view.webContents;
      tab.view = null;
      if (wc && !wc.isDestroyed()) wc.close();
    }
    this.tabs = [];
  }
}

module.exports = TabController;
