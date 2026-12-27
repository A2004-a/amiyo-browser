const { BrowserWindow, app, screen } = require('electron');
const path = require('path');
const sessionManager = require('./session-manager');
const downloadController = require('./download-controller');
const storageManager = require('./storage-manager');
const TabController = require('./tab-controller');
const { matchShortcut } = require('./shortcuts');

class WindowManager {
  constructor() {
    this.windows = new Map(); // windowId -> { window, tabController, isPrivate }
    this.nextWindowId = 1;
    this.isQuitting = false;
    downloadController.setWindowManager(this);
  }

  // Same place and size as last time, if that spot is still on a screen
  startBounds() {
    const saved = storageManager.getSettings().windowBounds;
    const last = [...this.windows.values()].pop();
    if (last && !last.window.isDestroyed()) {
      const b = last.window.getNormalBounds();
      return { ...b, x: b.x + 24, y: b.y + 24 };
    }
    if (saved && saved.width >= 600 && saved.height >= 400) {
      const visible = screen.getAllDisplays().some(({ workArea: a }) => saved.x < a.x + a.width - 100 && saved.x + saved.width > a.x + 100 && saved.y >= a.y - 10 && saved.y < a.y + a.height - 100);
      if (visible) return saved;
    }
    return { width: 1280, height: 840 };
  }

  createWindow(isPrivate = false, { urls = [] } = {}) {
    const winId = this.nextWindowId++;
    const sessionInstance = isPrivate
      ? sessionManager.createPrivateSession(winId)
      : sessionManager.initDefaultSession();

    const win = new BrowserWindow({
      ...this.startBounds(),
      minWidth: 600,
      minHeight: 400,
      frame: false, // Custom sleek modern window chrome
      titleBarStyle: 'hidden',
      trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
      title: isPrivate ? 'AETHER Browser (Private)' : 'AETHER Browser',
      backgroundColor: '#0B0F14',
      icon: path.join(__dirname, '..', 'assets', 'branding', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        preload: path.join(__dirname, '..', 'preload.js'),
        spellcheck: false,
        session: sessionInstance
      },
      show: false
    });

    const tabController = new TabController(this, win, sessionInstance, isPrivate);
    
    this.windows.set(winId, {
      id: winId,
      window: win,
      tabController,
      isPrivate
    });

    if (!isPrivate) tabController.onBackup = () => this.backupTabs();
    const settings = storageManager.getSettings();
    const saved = !isPrivate && this.windows.size === 1 && !urls.length && settings.restoreTabsOnStartup ? this.savedTabs() : [];
    if (saved.length) {
      tabController.restoreTabs(saved);
    } else if (urls.length) {
      urls.forEach((url, i) => tabController.createTab(url, { active: i === 0 }));
    } else {
      tabController.createTab('aether://newtab');
    }


    // Window events
    if (process.env.AETHER_DEBUG === '1' || process.env.AETHER_DEBUG === 'true') {
      win.webContents.on('console-message', (event) => {
        const msg = event?.message || '';
        const lvl = event?.level || 0;
        const src = event?.sourceId || '';
        const line = event?.lineNumber || 0;
        console.log(`[Renderer] [${lvl}] ${msg} (${src}:${line})`);
      });
    }

    win.webContents.on('render-process-gone', (event, details) => {
      console.error(`[Renderer Crash] Reason: ${details.reason}, exitCode: ${details.exitCode}`);
    });

    // The browser UI itself may never navigate away or open windows
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) tabController.createTab(url, { active: true });
      return { action: 'deny' };
    });

    const relayout = () => tabController.requestUpdateActiveViewBounds(true);
    win.on('resize', relayout);
    win.on('restore', relayout);
    win.on('show', relayout);
    win.on('maximize', () => { relayout(); tabController.send('window-maximized-changed', true); });
    win.on('unmaximize', () => { relayout(); tabController.send('window-maximized-changed', false); });
    win.on('enter-full-screen', () => { relayout(); tabController.send('window-fullscreen-changed', true); });
    win.on('leave-full-screen', () => { relayout(); tabController.send('window-fullscreen-changed', false); });
    win.on('swipe', (event, direction) => {
      if (direction === 'left') tabController.goBack();
      if (direction === 'right') tabController.goForward();
    });
    win.on('app-command', (event, command) => {
      if (command === 'browser-backward') tabController.goBack();
      if (command === 'browser-forward') tabController.goForward();
    });

    win.on('close', () => {
      if (isPrivate) return;
      storageManager.saveSettings({ windowBounds: win.getNormalBounds() });
      if (this.isQuitting) return;
      storageManager.saveSessionItems(tabController.sessionItems());
      if (this.normalWindows().length < 2) storageManager.saveSessionBackup({ running: false, tabs: [] });
    });

    win.on('closed', () => {
      tabController.destroyAll();
      if (isPrivate) {
        sessionManager.destroyPrivateSession(winId);
      }
      this.windows.delete(winId);
    });

    // Load shell HTML (with query param for immediate private mode detection)
    this.attachShortcuts(win.webContents, win);
    win.loadFile(path.join(__dirname, '..', 'src', 'index.html'), {
      query: isPrivate ? { private: '1' } : {}
    });

    const showWindow = () => {
      if (!win.isDestroyed() && !win.isVisible()) {
        win.show();
        tabController.updateActiveViewBounds();
      }
    };

    win.once('ready-to-show', showWindow);
    // Instant fallback guarantee: never leave window hidden
    setTimeout(showWindow, 1500);

    return win;
  }

  // Quitting closes windows one by one; save every window's tabs first
  prepareToQuit() {
    if (this.isQuitting) return;
    this.isQuitting = true;
    if (this.normalWindows().length) storageManager.saveSessionItems(this.openTabs());
    storageManager.saveSessionBackup({ running: false, tabs: [] });
  }

  normalWindows() { return [...this.windows.values()].filter(w => !w.isPrivate); }

  openTabs() { return this.normalWindows().flatMap(w => w.tabController.sessionItems()); }

  // Kept up to date while running, so a crash or power cut does not lose the tabs
  backupTabs() {
    if (!this.isQuitting) storageManager.saveSessionBackup({ running: true, timestamp: Date.now(), tabs: this.openTabs() });
  }

  savedTabs() {
    const crashed = storageManager.takeCrashedTabs();
    return crashed.length ? crashed : storageManager.getSession() || [];
  }

  // Links from other apps open in the front window
  openUrl(url) {
    if (!/^(https?|file):/i.test(url)) return;
    const info = [...this.windows.values()].filter(w => !w.isPrivate).pop();
    if (!info) {
      this.createWindow(false, { urls: [url] });
      return;
    }
    if (info.window.isMinimized()) info.window.restore();
    info.window.focus();
    info.tabController.createTab(url, { active: true });
  }

  getWindowInfo(win) {
    for (const [id, info] of this.windows.entries()) {
      if (info.window === win) return info;
    }
    return null;
  }

  getWindowInfoById(id) {
    return this.windows.get(id);
  }

  getFocusedWindowInfo() {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused) {
      return this.getWindowInfo(focused);
    }
    // Return first window if none focused
    if (this.windows.size > 0) {
      return this.windows.values().next().value;
    }
    return null;
  }

  broadcast(channel, data) {
    for (const { window } of this.windows.values()) {
      if (window && !window.isDestroyed()) {
        window.webContents.send(channel, data);
      }
    }
  }

  // The same shortcuts work whether a page or the browser's own UI has focus
  attachShortcuts(contents, win) {
    contents.on('before-input-event', (event, input) => {
      const action = input.type === 'keyDown' && matchShortcut(input, process.platform === 'darwin');
      if (action) {
        event.preventDefault();
        this.handleAction(action.name, action.payload, win);
      }
    });
  }

  handleAction(action, payload = {}, win = null) {
    const info = (win && this.getWindowInfo(win)) || this.getFocusedWindowInfo();
    if (!info) {
      if (action === 'new-tab' || action === 'new-window') this.createWindow(false);
      return;
    }
    const { window, tabController: tabs } = info;
    const active = tabs.getActiveTab();
    // A page keeps keyboard focus until the UI takes it
    const tell = (channel, data) => { window.webContents.focus(); window.webContents.send(channel, data); };

    const openOnce = url => {
      const open = tabs.tabs.find(t => t.url === url);
      if (open) tabs.switchTab(open.id);
      else tabs.createTab(url);
    };

    const actions = {
      'new-tab': () => { tabs.createTab(payload.url || 'aether://newtab'); window.webContents.focus(); },
      'new-window': () => this.createWindow(false),
      'new-private-window': () => this.createWindow(true),
      'close-tab': () => tabs.closeTab(payload.tabId || tabs.activeTabId),
      'close-window': () => window.close(),
      'restore-closed-tab': () => tabs.restoreClosedTab(),
      'cycle-tab': () => tabs.cycleTab(payload.direction),
      'select-tab': () => tabs.tabs[payload.index] && tabs.switchTab(tabs.tabs[payload.index].id),
      'select-last-tab': () => tabs.switchTab(tabs.tabs[tabs.tabs.length - 1].id),
      reload: () => tabs.reload(payload.tabId, false),
      'force-reload': () => tabs.reload(payload.tabId, true),
      stop: () => tabs.stop(),
      'go-back': () => tabs.goBack(),
      'go-forward': () => tabs.goForward(),
      'zoom-in': () => active && tabs.setZoom(active.id, (active.zoomFactor || 1) + 0.1),
      'zoom-out': () => active && tabs.setZoom(active.id, (active.zoomFactor || 1) - 0.1),
      'zoom-reset': () => active && tabs.setZoom(active.id, 1),
      'toggle-fullscreen': () => window.setFullScreen(!window.isFullScreen()),
      'toggle-devtools': () => tabs.toggleDevTools(),
      'toggle-mobile': () => tabs.toggleMobileMode(),
      print: () => tabs.print(),
      'print-pdf': () => tabs.printToPdf(),
      'view-source': () => active && /^https?:/i.test(active.url) && tabs.createTab(`view-source:${active.url}`),
      'open-history': () => tabs.createTab('aether://history'),
      'open-bookmarks': () => tabs.createTab('aether://bookmarks'),
      'open-downloads': () => tabs.createTab('aether://downloads'),
      'open-settings': () => openOnce('aether://settings'),
      'open-code-tester': () => openOnce('aether://code'),
      'open-find-in-page': () => tell('trigger-find-in-page'),
      'focus-omnibox': () => tell('trigger-focus-omnibox'),
      'bookmark-current-tab': () => window.webContents.send('trigger-bookmark-current'),
      'toggle-bookmarks-bar': () => {
        const settings = storageManager.saveSettings({ showBookmarksBar: storageManager.getSettings().showBookmarksBar === false });
        this.broadcast('settings-updated', settings);
      },
      'tab-search': () => tell('trigger-tab-search'),
      'web-capture': () => tell('trigger-web-capture'),
      'command-palette': () => tell('trigger-command-palette'),
      'reader-mode': () => tell('trigger-reading-mode'),
      'quick-notes': () => tell('trigger-quick-notes'),
      'clear-browsing-data': () => tell('trigger-clear-browsing-data')
    };
    if (actions[action]) actions[action]();
  }

  snapWindow(win, layout, workAreaOverride = null) {
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return null;
    let screenModule = null;
    try {
      screenModule = require('electron').screen;
    } catch (e) {}

    let workArea = workAreaOverride || { x: 0, y: 0, width: 1920, height: 1040 };
    if (!workAreaOverride && screenModule && typeof screenModule.getDisplayMatching === 'function') {
      try {
        const currentBounds = win.getBounds ? win.getBounds() : { x: 0, y: 0, width: 1200, height: 800 };
        const display = screenModule.getDisplayMatching(currentBounds);
        if (display && display.workArea) {
          workArea = display.workArea;
        }
      } catch (e) {}
    }

    if (win.isMaximized && win.isMaximized()) {
      try { win.unmaximize(); } catch (e) {}
    }

    const { x, y, width, height } = workArea;
    const halfW = Math.round(width / 2);
    const halfH = Math.round(height / 2);
    const thirdW = Math.round(width / 3);
    const twoThirdsW = Math.round(width * 2 / 3);

    let targetBounds = null;
    switch (layout) {
      case 'left-half':
        targetBounds = { x, y, width: halfW, height };
        break;
      case 'right-half':
        targetBounds = { x: x + halfW, y, width: width - halfW, height };
        break;
      case 'left-two-thirds':
        targetBounds = { x, y, width: twoThirdsW, height };
        break;
      case 'right-one-third':
        targetBounds = { x: x + twoThirdsW, y, width: width - twoThirdsW, height };
        break;
      case 'left-third':
        targetBounds = { x, y, width: thirdW, height };
        break;
      case 'center-third':
        targetBounds = { x: x + thirdW, y, width: thirdW, height };
        break;
      case 'right-third':
        targetBounds = { x: x + 2 * thirdW, y, width: width - 2 * thirdW, height };
        break;
      case 'top-left':
        targetBounds = { x, y, width: halfW, height: halfH };
        break;
      case 'top-right':
        targetBounds = { x: x + halfW, y, width: width - halfW, height: halfH };
        break;
      case 'bottom-left':
        targetBounds = { x, y: y + halfH, width: halfW, height: height - halfH };
        break;
      case 'bottom-right':
        targetBounds = { x: x + halfW, y: y + halfH, width: width - halfW, height: height - halfH };
        break;
      case 'right-top-quarter':
        targetBounds = { x: x + halfW, y, width: width - halfW, height: halfH };
        break;
      case 'right-bottom-quarter':
        targetBounds = { x: x + halfW, y: y + halfH, width: width - halfW, height: height - halfH };
        break;
      case 'top-half':
        targetBounds = { x, y, width, height: halfH };
        break;
      case 'bottom-half':
        targetBounds = { x, y: y + halfH, width, height: height - halfH };
        break;
      case 'maximize':
        if (typeof win.maximize === 'function') win.maximize();
        return { layout, maximized: true };
      default:
        return null;
    }

    if (targetBounds && typeof win.setBounds === 'function') {
      win.setBounds(targetBounds, true);
      const info = this.getWindowInfo(win);
      if (info && info.tabController) {
        info.tabController.updateActiveViewBounds();
      }
    }
    return { layout, bounds: targetBounds };
  }
}

module.exports = new WindowManager();

