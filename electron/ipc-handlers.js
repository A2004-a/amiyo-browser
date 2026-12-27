const { ipcMain, dialog, BrowserWindow, app, session, shell, nativeTheme } = require('electron');
const windowManager = require('./window-manager');
const storageManager = require('./storage-manager');
const codeTester = require('./code-tester');
const navigationController = require('./navigation-controller');
const downloadController = require('./download-controller');
const permissionController = require('./permission-controller');
const menuManager = require('./menu-manager');
const aiController = require('./ai-controller');
const shieldsController = require('./shields-controller');
const readerController = require('./reader-controller');
const captureController = require('./capture-controller');
const pipController = require('./pip-controller');
const proxyController = require('./proxy-controller');
const filterLists = require('./filter-lists');
const loginController = require('./login-controller');
const extensionController = require('./extension-controller');
const mcpServer = require('./mcp-server');
const aiClients = require('./ai-clients');
const updates = require('./update-check');
const SearchEngines = require('../src/js/search-engines');

function getTabControllerForSender(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return null;
  // Security guard: verify that the caller is the trusted browser UI window
  if (win.webContents !== event.sender) {
    console.warn('[IPC Security Alert] Rejected privileged call from untrusted view/frame');
    return null;
  }
  const winInfo = windowManager.getWindowInfo(win);
  return winInfo ? winInfo.tabController : null;
}

// Every channel answers only the browser's own UI, never a web page or popup
function isTrusted(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  return !!win && win.webContents === event.sender && !!windowManager.getWindowInfo(win) &&
    !!event.senderFrame && event.senderFrame === event.sender.mainFrame && event.senderFrame.url.startsWith('file://');
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) throw new Error('Not allowed');
    return fn(event, ...args);
  });
}

const sessionFor = event => (getTabControllerForSender(event) || {}).session || session.defaultSession;

function registerIpcHandlers() {
  // --- Window Controls ---
  handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.minimize();
  });

  handle('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      if (win.isMaximized()) {
        win.unmaximize();
      } else {
        win.maximize();
      }
    }
  });

  handle('window:snap', (event, layout) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      return windowManager.snapWindow(win, layout);
    }
    return null;
  });

  handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.close();
  });

  handle('window:is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? win.isMaximized() : false;
  });

  handle('window:create-new', () => {
    windowManager.createWindow(false);
  });

  handle('window:create-private', () => {
    windowManager.createWindow(true);
  });

  handle('window:is-private', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    const winInfo = windowManager.getWindowInfo(win);
    return winInfo ? !!winInfo.isPrivate : false;
  });

  handle('window:toggle-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      win.setFullScreen(!win.isFullScreen());
    }
  });

  handle('window:set-top-offset', (event, offset) => {
    if (typeof offset !== 'number' || offset < 0) return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.setTopOffset(offset);
    }
  });

  handle('window:set-left-offset', (event, offset) => {
    if (typeof offset !== 'number' || offset < 0) return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.setLeftOffset(offset);
    }
  });

  handle('window:print', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.print(tabId) : false;
  });

  handle('tabs:set-view-visible', (event, visible) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.setActiveViewVisible(visible);
    }
  });

  // --- Tab Management ---
  handle('tab:create', (event, url, options = {}) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return null;
    const safeUrl = typeof url === 'string' ? url : 'aether://newtab';
    const tab = tabCtrl.createTab(safeUrl, options);
    return {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      isInternal: tab.isInternal,
      isLoading: tab.isLoading
    };
  });

  handle('tab:switch', (event, tabId) => {
    if (typeof tabId !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.switchTab(tabId);
  });

  handle('tab:close', (event, tabId) => {
    if (typeof tabId !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.closeTab(tabId);
  });

  handle('tab:duplicate', (event, tabId) => {
    if (typeof tabId !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.duplicateTab(tabId);
  });

  handle('tab:pin', (event, tabId, isPinned) => {
    if (typeof tabId !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.pinTab(tabId, isPinned);
  });

  handle('tab:mute', (event, tabId, isMuted) => {
    if (typeof tabId !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.muteTab(tabId, isMuted);
  });

  handle('tab:reorder', (event, fromIndex, toIndex) => {
    if (typeof fromIndex !== 'number' || typeof toIndex !== 'number') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.reorderTabs(fromIndex, toIndex);
  });

  handle('tab:restore', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.restoreClosedTab();
  });

  handle('tab:navigate', (event, tabId, url) => {
    if (typeof url !== 'string') return;
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return;
    const targetId = (typeof tabId === 'string' && tabId) ? tabId : tabCtrl.activeTabId;
    if (targetId) {
      tabCtrl.navigateTab(targetId, url);
    } else {
      tabCtrl.createTab(url, { active: true });
    }
  });

  handle('tab:list', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.getTabsSummary() : [];
  });

  handle('tab:toggle-mobile-mode', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.toggleMobileMode(tabId) : false;
  });

  handle('tab:set-mobile-mode', (event, tabId, enabled) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.setMobileMode(tabId, enabled) : false;
  });

  // --- Navigation Controls ---
  handle('nav:back', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.goBack(tabId || tabCtrl.activeTabId);
  });

  handle('nav:forward', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.goForward(tabId || tabCtrl.activeTabId);
  });

  handle('nav:reload', (event, tabId, ignoreCache = false) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.reload(tabId || tabCtrl.activeTabId, ignoreCache);
  });

  handle('nav:stop', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.stop(tabId || tabCtrl.activeTabId);
  });

  handle('nav:suggestions', async (event, query) => {
    if (typeof query !== 'string') return [];
    const tabCtrl = getTabControllerForSender(event);
    const isPrivate = tabCtrl ? !!tabCtrl.isPrivate : false;
    return navigationController.getSuggestionsAsync(query, isPrivate, tabCtrl ? tabCtrl.session.fetch.bind(tabCtrl.session) : null);
  });

  handle('nav:security-status', (event, url) => {
    return navigationController.getSecurityStatus(url);
  });

  // --- Code Tester ---
  handle('code:run', (event, files, previous) => codeTester.run(files, previous, event.sender));
  handle('code:reply', (event, id, value) => codeTester.reply(id, typeof value === 'string' ? value.slice(0, 10000) : value === null ? null : value === true));
  handle('code:types', () => codeTester.TYPES);
  handle('code:stop', event => codeTester.stop(event.sender));

  // --- Bookmarks ---
  handle('bookmarks:get', () => {
    return storageManager.getBookmarks();
  });

  handle('bookmarks:add', (event, item) => {
    if (!item || typeof item.url !== 'string') return null;
    return storageManager.addBookmark(item);
  });

  handle('bookmarks:remove', (event, id) => {
    if (typeof id !== 'string') return false;
    return storageManager.removeBookmark(id);
  });

  handle('bookmarks:update', (event, id, updates) => {
    if (typeof id !== 'string' || typeof updates !== 'object') return null;
    return storageManager.updateBookmark(id, updates);
  });

  handle('bookmarks:export', () => {
    return JSON.stringify(storageManager.getBookmarks(), null, 2);
  });

  handle('bookmarks:import', (event, jsonString) => {
    try {
      const items = JSON.parse(jsonString);
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item.url) storageManager.addBookmark(item);
        }
        return true;
      }
    } catch (e) {
      console.error('Failed to import bookmarks:', e);
    }
    return false;
  });

  // --- History ---
  handle('history:get', () => {
    return storageManager.getHistory();
  });

  handle('history:delete', (event, id) => {
    if (typeof id !== 'string') return false;
    return storageManager.deleteHistoryItem(id);
  });

  handle('history:clear', (event, range) => {
    return storageManager.clearHistory(range || 'all');
  });

  handle('session:clear-data', async (event, options = {}) => {
    try {
      const ses = sessionFor(event);
      const storages = [];
      if (options.cookies) storages.push('cookies');
      if (options.storage) storages.push('localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem');
      if (storages.length) {
        const origin = typeof options.origin === 'string' && /^https?:/.test(options.origin) ? options.origin : undefined;
        await ses.clearStorageData({ storages, ...(origin ? { origin } : {}) });
      }
      if (options.cache) {
        await ses.clearCache();
        await ses.clearCodeCaches({});
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // --- Downloads ---
  handle('downloads:get', () => {
    return downloadController.list();
  });

  handle('downloads:pause', (event, id) => {
    return downloadController.pauseDownload(id);
  });

  handle('downloads:resume', (event, id) => {
    return downloadController.resumeDownload(id);
  });

  handle('downloads:cancel', (event, id) => {
    return downloadController.cancelDownload(id);
  });

  handle('downloads:open-file', async (event, savePath) => {
    if (typeof savePath !== 'string') return false;
    return await downloadController.openFile(savePath);
  });

  handle('downloads:show-in-folder', (event, savePath) => {
    if (typeof savePath !== 'string' || !downloadController.isKnownFile(savePath)) return false;
    return downloadController.showInFolder(savePath);
  });

  handle('downloads:open-dir', async () => (await shell.openPath(storageManager.getSettings().downloadPath || app.getPath('downloads'))) === '');

  handle('downloads:clear', () => {
    return storageManager.clearDownloads();
  });

  // --- Settings ---
  handle('settings:get', () => {
    return storageManager.getSettings();
  });

  handle('settings:save', (event, updates) => {
    if (!updates || typeof updates !== 'object') return null;
    const newSettings = storageManager.saveSettings(updates);
    if (updates.theme && nativeTheme) {
      nativeTheme.themeSource = updates.theme === 'light' ? 'light' : (updates.theme === 'system' ? 'system' : 'dark');
    }
    if (shieldsController && typeof shieldsController.updateSettings === 'function') {
      shieldsController.updateSettings(updates);
    }
    try {
      BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) {
          win.webContents.send('settings-updated', newSettings);
        }
      });
    } catch (e) {}
    return newSettings;
  });

  handle('settings:select-download-dir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory']
    });
    if (!res.canceled && res.filePaths.length > 0) {
      return res.filePaths[0];
    }
    return null;
  });

  // --- Permissions ---
  handle('permissions:get', () => {
    return permissionController.getPermissions();
  });

  handle('permissions:set', (event, origin, permission, allowed) => {
    if (typeof origin !== 'string' || !/^https?:/.test(origin)) return permissionController.getPermissions();
    return permissionController.setPermission(origin, permission, !!allowed);
  });

  handle('permissions:reset', (event, origin) => permissionController.reset(typeof origin === 'string' ? origin : null));

  // --- Find in Page ---
  handle('find:start', (event, tabId, text, options) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl && typeof text === 'string') {
      return tabCtrl.findInPage(tabId, text, options);
    }
  });

  handle('find:stop', (event, tabId, action) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.stopFindInPage(tabId, action);
    }
  });

  // --- Zoom ---
  handle('zoom:set', (event, tabId, factor) => {
    if (typeof factor !== 'number') return;
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.setZoom(tabId, factor);
    }
  });

  // --- Context Menu ---
  handle('context-menu:show', (event, params) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const tabCtrl = getTabControllerForSender(event);
    if (win && tabCtrl) {
      menuManager.showContextMenu(win, tabCtrl, params);
    }
  });

  // --- App / Nexus Menu ---
  handle('menu:show-app-menu', (event, coords) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const tabCtrl = getTabControllerForSender(event);
    if (win && tabCtrl) {
      menuManager.showAppMenu(win, tabCtrl, coords);
      return true;
    }
    return false;
  });

  // --- Window Side Offset for AI Panel ---
  handle('window:set-side-offset', (event, offset) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      tabCtrl.setSideOffset(offset);
    }
  });

  // --- AI Assistant ---
  handle('ai:chat', async (event, data) => {
    return await aiController.chat(data);
  });

  handle('ai:summarize', async (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return { summary: 'Tab controller not available', takeaways: [] };
    const pageContent = await tabCtrl.getActiveTabContent(tabId);
    return await aiController.summarizePage(pageContent);
  });

  handle('ai:get-page-content', async (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return { title: '', url: '', text: '' };
    return await tabCtrl.getActiveTabContent(tabId);
  });

  // --- AMIYO Shields ---
  handle('shields:get-status', () => {
    return shieldsController.getStats();
  });

  handle('shields:toggle', (event, enabled) => {
    return shieldsController.toggle(enabled);
  });

  handle('shields:get-tab-stats', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) {
      const tab = tabCtrl.getTab(tabId || tabCtrl.activeTabId);
      if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
        const wcStats = shieldsController.getTabStats(`wc_${tab.view.webContents.id}`);
        if (wcStats && (wcStats.total > 0 || wcStats.blockedCount > 0)) {
          return wcStats;
        }
      }
    }
    return shieldsController.getTabStats(tabId);
  });

  handle('shields:toggle-whitelist', (event, domain, allow) => {
    return shieldsController.toggleSiteWhitelist(domain, allow);
  });

  handle('shields:set-mode', (event, mode) => {
    return shieldsController.setMode(mode);
  });

  handle('shields:get-custom-rules', () => {
    return shieldsController.getCustomRules();
  });

  handle('shields:add-custom-rule', (event, pattern, action) => {
    return shieldsController.addCustomRule(pattern, action);
  });

  handle('shields:delete-custom-rule', (event, id) => {
    return shieldsController.removeCustomRule(id);
  });

  handle('shields:toggle-social', (event, enable) => {
    return shieldsController.toggleSocialTrackers(enable);
  });

  handle('shields:toggle-miners', (event, enable) => {
    return shieldsController.toggleCryptoMiners(enable);
  });

  // --- Tab Suspension / Memory Saver ---
  handle('tabs:suspend', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.suspendTab(tabId) : false;
  });

  handle('tabs:resume', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.resumeTab(tabId);
    return true;
  });

  // --- Tab Groups ---
  handle('tabs:create-group', (event, data) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.createGroup(data) : null;
  });

  handle('tabs:update-group', (event, groupId, updates) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.updateGroup(groupId, updates) : null;
  });

  handle('tabs:delete-group', (event, groupId) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.deleteGroup(groupId) : false;
  });

  handle('tabs:set-group', (event, tabId, groupId) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.setTabGroup(tabId, groupId) : false;
  });

  handle('tabs:get-groups', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.getGroups() : [];
  });

  // --- Split Screen Dual View ---
  handle('tabs:set-split', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.setSplitTab(tabId);
    return true;
  });

  handle('tabs:close-split', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.closeSplitTab();
    return true;
  });

  handle('tabs:get-split', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    return tabCtrl ? tabCtrl.getSplitTabId() : null;
  });

  handle('tabs:set-split-ratio', (event, ratio) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl && typeof tabCtrl.setSplitRatio === 'function') {
      tabCtrl.setSplitRatio(ratio);
    }
    return true;
  });

  handle('tabs:swap-split', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl && typeof tabCtrl.swapSplitTabs === 'function') {
      tabCtrl.swapSplitTabs();
    }
    return true;
  });

  handle('tabs:focus-split', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl && typeof tabCtrl.focusSplitTab === 'function') {
      tabCtrl.focusSplitTab(tabId);
    }
    return true;
  });

  // --- Reading Mode ---
  handle('reader:extract', async (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return { success: false, error: 'Tab controller not found' };
    const tab = tabCtrl.getTab(tabId || tabCtrl.activeTabId);
    if (!tab || !tab.view) return { success: false, error: 'Tab not found' };
    return await readerController.extractArticle(tab.view.webContents);
  });

  // --- Web Capture / Screenshot ---
  handle('capture:viewport', async (event, tabId) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl && !win) return { success: false, error: 'Tab controller not found' };
    const tab = tabCtrl ? tabCtrl.getTab(tabId || tabCtrl.activeTabId) : null;
    const targetContents = (tab && tab.view && !tab.isInternal) ? tab.view.webContents : (win ? win.webContents : null);
    if (!targetContents) return { success: false, error: 'Target contents not found' };
    return await captureController.captureViewport(targetContents);
  });

  const captureTarget = (event, tabId) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const tabCtrl = getTabControllerForSender(event);
    const tab = tabCtrl ? tabCtrl.getTab(tabId || tabCtrl.activeTabId) : null;
    return { win, target: tab && tab.view && !tab.isInternal ? tab.view.webContents : win ? win.webContents : null };
  };

  // Takes the picture that Copy and Save then use. The page is hidden behind the dialog by that time.
  handle('capture:shot', (event, tabId, full) => captureController.takeShot(captureTarget(event, tabId).target, full === true));

  handle('capture:clipboard', (event, tabId) => captureController.copyToClipboard(captureTarget(event, tabId).target));

  handle('capture:save', (event, tabId, defaultName) => {
    const { win, target } = captureTarget(event, tabId);
    return win ? captureController.saveToFile(win, target, defaultName) : false;
  });

  // --- Browser Task Manager ---
  handle('system:get-tasks', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    const metrics = app.getAppMetrics ? app.getAppMetrics() : [];
    const tabs = tabCtrl ? tabCtrl.tabs : [];

    return metrics.map(m => {
      let name = m.type;
      let tabId = null;

      if (m.type === 'Tab' || m.type === 'Renderer') {
        const matchingTab = tabs.find(t => t.view && !t.view.webContents.isDestroyed() && t.view.webContents.getOSProcessId() === m.pid);
        if (matchingTab) {
          name = `Tab: ${matchingTab.title || matchingTab.url}`;
          tabId = matchingTab.id;
        } else {
          name = 'Renderer (Browser Shell)';
        }
      } else if (m.type === 'Browser') {
        name = 'AETHER Browser (Main Process)';
      } else if (m.type === 'GPU') {
        name = 'GPU Process';
      }

      return {
        pid: m.pid,
        type: m.type,
        name,
        tabId,
        cpu: (m.cpu && m.cpu.percentCPUUsage) ? m.cpu.percentCPUUsage.toFixed(1) : '0.0',
        memoryMB: m.memory ? (m.memory.workingSetSize / 1024).toFixed(1) : '0.0'
      };
    });
  });

  handle('system:kill-process', (event, pid, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabId && tabCtrl) {
      tabCtrl.closeTab(tabId);
      return true;
    }
    // Only AETHER's own page processes, never anything else on the computer
    if (app.getAppMetrics().some(m => m.pid === pid && m.type === 'Tab')) {
      try {
        process.kill(pid);
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  });

  // --- Picture-in-Picture (PiP) ---
  handle('pip:toggle', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return { active: false };
    return pipController.togglePip(tabCtrl, tabId);
  });

  // --- Print to PDF ---
  handle('window:print-to-pdf', async (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return { success: false, error: 'Tab controller not available' };
    return await tabCtrl.printToPdf(tabId);
  });

  // --- Reading List (Read Later Queue) ---
  handle('reading-list:get', () => {
    return storageManager.getReadingList();
  });

  handle('reading-list:add', (event, item) => {
    return storageManager.addReadingListItem(item);
  });

  handle('reading-list:toggle-read', (event, id) => {
    return storageManager.toggleReadingListItem(id);
  });

  handle('reading-list:remove', (event, id) => {
    return storageManager.removeReadingListItem(id);
  });

  // --- Passwords Vault ---
  handle('passwords:get', () => {
    return storageManager.getPasswords();
  });

  handle('passwords:save', (event, entry) => {
    return storageManager.savePassword(entry);
  });

  handle('passwords:delete', (event, id) => {
    return storageManager.deletePassword(id);
  });

  // --- Custom Search Engines ---
  handle('custom-engines:get', () => {
    return storageManager.getCustomSearchEngines();
  });

  handle('custom-engines:add', (event, engine) => {
    return storageManager.addCustomSearchEngine(engine);
  });

  handle('custom-engines:delete', (event, keyword) => {
    return storageManager.deleteCustomSearchEngine(keyword);
  });

  // --- Netscape HTML Bookmarks ---
  handle('bookmarks:export-html', () => {
    return storageManager.exportBookmarksToNetscapeHtml();
  });

  handle('bookmarks:import-html', (event, htmlString) => {
    return storageManager.importBookmarksFromNetscapeHtml(htmlString);
  });

  // --- Multi-Tab Bulk Actions ---
  handle('tabs:close-other', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.closeOtherTabs(tabId);
    return true;
  });

  handle('tabs:close-right', (event, tabId) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.closeTabsToRight(tabId);
    return true;
  });

  handle('tabs:close-multiple', (event, tabIds) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.closeMultipleTabs(tabIds);
    return true;
  });

  handle('tabs:mute-multiple', (event, tabIds, isMuted) => {
    const tabCtrl = getTabControllerForSender(event);
    if (tabCtrl) tabCtrl.muteMultipleTabs(tabIds, isMuted);
    return true;
  });

  // --- Zoom Host Info ---
  handle('zoom:get-host', (event, host) => {
    return storageManager.getHostZoom(host);
  });

  handle('zoom:set-host', (event, host, zoomPercent) => {
    return storageManager.setHostZoom(host, zoomPercent);
  });

  // Page source, fetched with the same cookies the page itself would use
  handle('nav:get-source', async (event, url) => {
    if (typeof url !== 'string' || !/^https?:/i.test(url)) return '';
    try {
      const res = await sessionFor(event).fetch(url, { signal: AbortSignal.timeout(15000) });
      return (await res.text()).slice(0, 5000000);
    } catch (e) {
      return '';
    }
  });

  // --- Clean URL Stripper ---
  handle('nav:get-clean-url', (event, rawUrl) => {
    return navigationController.getCleanUrl(rawUrl);
  });

  // --- Network Diagnostics / Latency Ping ---
  handle('diagnostics:ping', async () => {
    const https = require('https');
    const start = Date.now();
    return new Promise((resolve) => {
      const req = https.get('https://1.1.1.1/cdn-cgi/trace', { timeout: 4000 }, (res) => {
        const latency = Date.now() - start;
        resolve({ online: true, latencyMs: latency, status: res.statusCode });
      });
      req.on('error', (err) => {
        resolve({ online: false, error: err.message, latencyMs: -1 });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({ online: false, error: 'Timed out', latencyMs: -1 });
      });
    });
  });
  // --- Session Crash Recovery ---
  // How many tabs were open when the browser last crashed
  handle('session:get-backup', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    return { count: tabCtrl && !tabCtrl.isPrivate && storageManager.crashedTabs ? storageManager.crashedTabs.length : 0 };
  });

  handle('session:restore-backup', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl || tabCtrl.isPrivate) return false;
    const tabs = storageManager.takeCrashedTabs();
    if (tabs.length) tabCtrl.restoreTabs(tabs);
    return tabs.length > 0;
  });

  // --- Global Media Control ---
  handle('media:get-active', (event) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return [];
    return tabCtrl.tabs
      .filter(t => t.isPlayingAudio)
      .map(t => ({ id: t.id, title: t.title, isMuted: t.isMuted }));
  });

  handle('media:toggle-all-audio', (event, mute) => {
    const tabCtrl = getTabControllerForSender(event);
    if (!tabCtrl) return false;
    const playingTabs = tabCtrl.tabs.filter(t => t.isPlayingAudio);
    playingTabs.forEach(t => tabCtrl.muteTab(t.id, mute));
    return true;
  });

  // --- Proxy ---
  handle('proxy:get-status', () => proxyController.getStatus());
  handle('proxy:save', async (event, input) => {
    const result = await proxyController.save(input && typeof input === 'object' ? input : {});
    if (result.ok) {
      // WebRTC could otherwise reveal the real address around the proxy
      const policy = proxyController.isActive() ? 'disable_non_proxied_udp' : 'default_public_interface_only';
      for (const { tabController } of windowManager.windows.values()) {
        for (const tab of tabController.tabs) if (tab.view) tab.view.webContents.setWebRTCIPHandlingPolicy(policy);
      }
      windowManager.broadcast('proxy-changed', result.status);
    }
    return result;
  });
  handle('proxy:check', event => proxyController.check(sessionFor(event)));

  // --- AI Connections (MCP) ---
  handle('mcp:status', () => ({ ...mcpServer.status(), token: mcpServer.token, clients: aiClients.list(mcpServer.url, mcpServer.token) }));
  handle('mcp:set', (event, input) => {
    const change = {};
    if (['off', 'read', 'control'].includes(input?.mode)) change.mcpMode = input.mode;
    if (typeof input?.scripts === 'boolean') change.mcpScripts = input.scripts;
    storageManager.saveSettings(change);
    return mcpServer.apply();
  });
  const changeClient = fn => (event, id) => {
    if (!Object.hasOwn(aiClients.CLIENTS, id)) return { ok: false, error: 'Unknown tool' };
    try { fn(id); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  };
  handle('mcp:connect', changeClient(id => aiClients.connect(id, mcpServer.url, mcpServer.token)));
  handle('mcp:disconnect', changeClient(id => aiClients.disconnect(id)));
  handle('mcp:new-token', () => {
    const connected = aiClients.list(mcpServer.url, mcpServer.token).filter(c => c.connected);
    mcpServer.newToken();
    for (const c of connected) changeClient(id => aiClients.connect(id, mcpServer.url, mcpServer.token))(null, c.id);
    return true;
  });

  // --- Saved logins, filter lists, extensions ---
  loginController.register(handle);
  handle('filters:status', () => filterLists.status());
  handle('filters:update', () => filterLists.update(true));
  handle('extensions:list', () => extensionController.status());
  handle('extensions:add', event => extensionController.add(BrowserWindow.fromWebContents(event.sender)));
  handle('extensions:toggle', (event, dir, on) => extensionController.toggle(dir, on));
  handle('extensions:remove', (event, dir) => extensionController.remove(dir));
  handle('extensions:open', (event, dir, page) => extensionController.open(dir, page, BrowserWindow.fromWebContents(event.sender)));

  // --- App information and system integration ---
  handle('app:info', () => ({
    version: app.getVersion(), chromium: process.versions.chrome, electron: process.versions.electron,
    platform: process.platform, arch: process.arch,
    isDefaultBrowser: app.isDefaultProtocolClient('https')
  }));
  handle('app:set-default-browser', () => {
    if (!app.isPackaged) return { ok: false, error: 'Only the installed app can be the default browser.' };
    const ok = app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https');
    return ok ? { ok, isDefault: app.isDefaultProtocolClient('https') } : { ok, error: 'The system refused the change. Set it in System Settings instead.' };
  });
  handle('app:check-updates', () => updates.check());
  handle('app:relaunch', () => { app.relaunch(); app.quit(); });
}

module.exports = { registerIpcHandlers };

