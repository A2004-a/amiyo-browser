const { contextBridge, ipcRenderer } = require('electron');

const validChannels = [
  'tabs-updated',
  'tab-updated',
  'tab-switched',
  'window-maximized-changed',
  'download-started',
  'download-progress',
  'download-completed',
  'download-failed',
  'found-in-page-result',
  'trigger-find-in-page',
  'trigger-bookmark-current'
];

// Subscribe to a message from the main process; returns a function that unsubscribes
const on = (channel) => (callback) => {
  const listener = (event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

const api = {
  platform: process.platform,
  // --- Window ---
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    snap: (layout) => ipcRenderer.invoke('window:snap', layout),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    createNew: () => ipcRenderer.invoke('window:create-new'),
    createPrivate: () => ipcRenderer.invoke('window:create-private'),
    isPrivate: () => ipcRenderer.invoke('window:is-private'),
    toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
    setTopOffset: (offset) => ipcRenderer.invoke('window:set-top-offset', offset),
    setLeftOffset: (offset) => ipcRenderer.invoke('window:set-left-offset', offset),
    setSideOffset: (offset) => ipcRenderer.invoke('window:set-side-offset', offset),
    print: (tabId) => ipcRenderer.invoke('window:print', tabId),
    printToPdf: (tabId) => ipcRenderer.invoke('window:print-to-pdf', tabId),
    onMaximizedChanged: (callback) => {
      const listener = (event, val) => callback(val);
      ipcRenderer.on('window-maximized-changed', listener);
      return () => ipcRenderer.removeListener('window-maximized-changed', listener);
    }
  },

  // --- Tabs ---
  tabs: {
    create: (url, options) => ipcRenderer.invoke('tab:create', url, options),
    switch: (tabId) => ipcRenderer.invoke('tab:switch', tabId),
    close: (tabId) => ipcRenderer.invoke('tab:close', tabId),
    duplicate: (tabId) => ipcRenderer.invoke('tab:duplicate', tabId),
    pin: (tabId, isPinned) => ipcRenderer.invoke('tab:pin', tabId, isPinned),
    mute: (tabId, isMuted) => ipcRenderer.invoke('tab:mute', tabId, isMuted),
    reorder: (fromIndex, toIndex) => ipcRenderer.invoke('tab:reorder', fromIndex, toIndex),
    restore: () => ipcRenderer.invoke('tab:restore'),
    navigate: (tabId, url) => ipcRenderer.invoke('tab:navigate', tabId, url),
    list: () => ipcRenderer.invoke('tab:list'),
    suspend: (tabId) => ipcRenderer.invoke('tabs:suspend', tabId),
    resume: (tabId) => ipcRenderer.invoke('tabs:resume', tabId),
    createGroup: (data) => ipcRenderer.invoke('tabs:create-group', data),
    createTabGroup: (data) => ipcRenderer.invoke('tabs:create-group', data),
    updateGroup: (groupId, updates) => ipcRenderer.invoke('tabs:update-group', groupId, updates),
    deleteGroup: (groupId) => ipcRenderer.invoke('tabs:delete-group', groupId),
    setGroup: (tabId, groupId) => ipcRenderer.invoke('tabs:set-group', tabId, groupId),
    getGroups: () => ipcRenderer.invoke('tabs:get-groups'),
    setSplit: (tabId) => ipcRenderer.invoke('tabs:set-split', tabId),
    closeSplit: () => ipcRenderer.invoke('tabs:close-split'),
    getSplit: () => ipcRenderer.invoke('tabs:get-split'),
    setSplitRatio: (ratio) => ipcRenderer.invoke('tabs:set-split-ratio', ratio),
    swapSplit: () => ipcRenderer.invoke('tabs:swap-split'),
    focusSplit: (tabId) => ipcRenderer.invoke('tabs:focus-split', tabId),
    closeOther: (tabId) => ipcRenderer.invoke('tabs:close-other', tabId),
    closeRight: (tabId) => ipcRenderer.invoke('tabs:close-right', tabId),
    closeMultiple: (tabIds) => ipcRenderer.invoke('tabs:close-multiple', tabIds),
    muteMultiple: (tabIds, isMuted) => ipcRenderer.invoke('tabs:mute-multiple', tabIds, isMuted),
    setViewVisible: (visible) => ipcRenderer.invoke('tabs:set-view-visible', visible),
    toggleMobileMode: (tabId) => ipcRenderer.invoke('tab:toggle-mobile-mode', tabId),
    setMobileMode: (tabId, enabled) => ipcRenderer.invoke('tab:set-mobile-mode', tabId, enabled),
    onGroupsUpdated: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('tab-groups-updated', listener);
      return () => ipcRenderer.removeListener('tab-groups-updated', listener);
    },
    onSplitViewChanged: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('split-view-changed', listener);
      return () => ipcRenderer.removeListener('split-view-changed', listener);
    },
    onUpdated: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('tab-updated', listener);
      return () => ipcRenderer.removeListener('tab-updated', listener);
    },
    onSwitched: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('tab-switched', listener);
      return () => ipcRenderer.removeListener('tab-switched', listener);
    },
    onListUpdated: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('tabs-updated', listener);
      return () => ipcRenderer.removeListener('tabs-updated', listener);
    }
  },

  // --- Navigation ---
  navigation: {
    back: (tabId) => ipcRenderer.invoke('nav:back', tabId),
    forward: (tabId) => ipcRenderer.invoke('nav:forward', tabId),
    reload: (tabId, ignoreCache) => ipcRenderer.invoke('nav:reload', tabId, ignoreCache),
    stop: (tabId) => ipcRenderer.invoke('nav:stop', tabId),
    getSuggestions: (query) => ipcRenderer.invoke('nav:suggestions', query),
    getSecurityStatus: (url) => ipcRenderer.invoke('nav:security-status', url),
    getSource: (url) => ipcRenderer.invoke('nav:get-source', url),
    getCleanUrl: (rawUrl) => ipcRenderer.invoke('nav:get-clean-url', rawUrl)
  },

  // --- Code Tester ---
  code: {
    run: (files, previous) => ipcRenderer.invoke('code:run', files, previous),
    types: () => ipcRenderer.invoke('code:types'),
    onDialog: (callback) => ipcRenderer.on('code-dialog', (_event, question) => callback(question)),
    reply: (id, value) => ipcRenderer.invoke('code:reply', id, value),
    stop: () => ipcRenderer.invoke('code:stop')
  },

  // --- Bookmarks ---
  bookmarks: {
    get: () => ipcRenderer.invoke('bookmarks:get'),
    add: (item) => ipcRenderer.invoke('bookmarks:add', item),
    remove: (id) => ipcRenderer.invoke('bookmarks:remove', id),
    update: (id, updates) => ipcRenderer.invoke('bookmarks:update', id, updates),
    export: () => ipcRenderer.invoke('bookmarks:export'),
    import: (jsonString) => ipcRenderer.invoke('bookmarks:import', jsonString),
    exportHtml: () => ipcRenderer.invoke('bookmarks:export-html'),
    importHtml: (htmlString) => ipcRenderer.invoke('bookmarks:import-html', htmlString)
  },

  // --- History ---
  history: {
    get: () => ipcRenderer.invoke('history:get'),
    delete: (id) => ipcRenderer.invoke('history:delete', id),
    clear: (range) => ipcRenderer.invoke('history:clear', range),
    clearData: (options) => ipcRenderer.invoke('session:clear-data', options)
  },

  // --- Downloads ---
  downloads: {
    get: () => ipcRenderer.invoke('downloads:get'),
    pause: (id) => ipcRenderer.invoke('downloads:pause', id),
    resume: (id) => ipcRenderer.invoke('downloads:resume', id),
    cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
    openFile: (savePath) => ipcRenderer.invoke('downloads:open-file', savePath),
    showInFolder: (savePath) => ipcRenderer.invoke('downloads:show-in-folder', savePath),
    clear: () => ipcRenderer.invoke('downloads:clear'),
    openDir: () => ipcRenderer.invoke('downloads:open-dir'),
    onStarted: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('download-started', listener);
      return () => ipcRenderer.removeListener('download-started', listener);
    },
    onProgress: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('download-progress', listener);
      return () => ipcRenderer.removeListener('download-progress', listener);
    },
    onCompleted: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('download-completed', listener);
      return () => ipcRenderer.removeListener('download-completed', listener);
    }
  },

  // --- Settings ---
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (updates) => ipcRenderer.invoke('settings:save', updates),
    selectDownloadDir: () => ipcRenderer.invoke('settings:select-download-dir'),
    onUpdated: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('settings-updated', listener);
      return () => ipcRenderer.removeListener('settings-updated', listener);
    }
  },

  // --- Permissions ---
  permissions: {
    get: () => ipcRenderer.invoke('permissions:get'),
    set: (origin, permission, allowed) => ipcRenderer.invoke('permissions:set', origin, permission, allowed),
    reset: (origin) => ipcRenderer.invoke('permissions:reset', origin)
  },

  // --- Find in Page ---
  find: {
    start: (tabId, text, options) => ipcRenderer.invoke('find:start', tabId, text, options),
    stop: (tabId, action) => ipcRenderer.invoke('find:stop', tabId, action),
    onResult: (callback) => {
      const listener = (event, data) => callback(data);
      ipcRenderer.on('found-in-page-result', listener);
      return () => ipcRenderer.removeListener('found-in-page-result', listener);
    }
  },

  // --- Zoom ---
  zoom: {
    set: (tabId, factor) => ipcRenderer.invoke('zoom:set', tabId, factor),
    getHost: (host) => ipcRenderer.invoke('zoom:get-host', host),
    setHost: (host, pct) => ipcRenderer.invoke('zoom:set-host', host, pct)
  },

  // --- Context Menu & App Menu ---
  contextMenu: {
    show: (params) => ipcRenderer.invoke('context-menu:show', params),
    showAppMenu: (coords) => ipcRenderer.invoke('menu:show-app-menu', coords)
  },

  // --- AI Assistant ---
  ai: {
    chat: (data) => ipcRenderer.invoke('ai:chat', data),
    summarize: (tabId) => ipcRenderer.invoke('ai:summarize', tabId),
    getPageContent: (tabId) => ipcRenderer.invoke('ai:get-page-content', tabId),
    setSideOffset: (offset) => ipcRenderer.invoke('window:set-side-offset', offset),
    onAskSelection: (callback) => {
      const listener = (event, text) => callback(text);
      ipcRenderer.on('ai:ask-selection', listener);
      return () => ipcRenderer.removeListener('ai:ask-selection', listener);
    },
    onTriggerSummarize: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('ai:trigger-summarize', listener);
      return () => ipcRenderer.removeListener('ai:trigger-summarize', listener);
    }
  },

  // --- AMIYO Shields ---
  shields: {
    getStatus: () => ipcRenderer.invoke('shields:get-status'),
    toggle: (enabled) => ipcRenderer.invoke('shields:toggle', enabled),
    getTabStats: (tabId) => ipcRenderer.invoke('shields:get-tab-stats', tabId),
    toggleWhitelist: (domain, allow) => ipcRenderer.invoke('shields:toggle-whitelist', domain, allow),
    setMode: (mode) => ipcRenderer.invoke('shields:set-mode', mode),
    getCustomRules: () => ipcRenderer.invoke('shields:get-custom-rules'),
    addCustomRule: (pattern, action) => ipcRenderer.invoke('shields:add-custom-rule', pattern, action),
    deleteCustomRule: (id) => ipcRenderer.invoke('shields:delete-custom-rule', id),
    toggleSocial: (enable) => ipcRenderer.invoke('shields:toggle-social', enable),
    toggleMiners: (enable) => ipcRenderer.invoke('shields:toggle-miners', enable)
  },

  // --- Session Crash Recovery ---
  sessionRecovery: {
    getBackup: () => ipcRenderer.invoke('session:get-backup'),
    restoreBackup: () => ipcRenderer.invoke('session:restore-backup')
  },

  // --- Global Media Control ---
  media: {
    getActive: () => ipcRenderer.invoke('media:get-active'),
    toggleAllAudio: (mute) => ipcRenderer.invoke('media:toggle-all-audio', mute)
  },

  // --- Reader Mode ---
  reader: {
    extract: (tabId) => ipcRenderer.invoke('reader:extract', tabId)
  },

  // --- Web Capture / Screenshot ---
  capture: {
    viewport: (tabId) => ipcRenderer.invoke('capture:viewport', tabId),
    shot: (tabId, full) => ipcRenderer.invoke('capture:shot', tabId, full),
    clipboard: (tabId) => ipcRenderer.invoke('capture:clipboard', tabId),
    save: (tabId, defaultName) => ipcRenderer.invoke('capture:save', tabId, defaultName)
  },

  // --- Task Manager ---
  system: {
    getTasks: () => ipcRenderer.invoke('system:get-tasks'),
    killProcess: (pid, tabId) => ipcRenderer.invoke('system:kill-process', pid, tabId)
  },

  // --- Picture-in-Picture (PiP) ---
  pip: {
    toggle: (tabId) => ipcRenderer.invoke('pip:toggle', tabId)
  },

  // --- Reading List (Read Later Queue) ---
  readingList: {
    get: () => ipcRenderer.invoke('reading-list:get'),
    add: (item) => ipcRenderer.invoke('reading-list:add', item),
    toggleRead: (id) => ipcRenderer.invoke('reading-list:toggle-read', id),
    remove: (id) => ipcRenderer.invoke('reading-list:remove', id)
  },

  // --- Passwords Vault ---
  passwords: {
    get: () => ipcRenderer.invoke('passwords:get'),
    save: (entry) => ipcRenderer.invoke('passwords:save', entry),
    delete: (id) => ipcRenderer.invoke('passwords:delete', id)
  },

  // --- Custom Search Engines ---
  customEngines: {
    get: () => ipcRenderer.invoke('custom-engines:get'),
    add: (engine) => ipcRenderer.invoke('custom-engines:add', engine),
    delete: (keyword) => ipcRenderer.invoke('custom-engines:delete', keyword)
  },

  // --- Network Diagnostics ---
  diagnostics: {
    ping: () => ipcRenderer.invoke('diagnostics:ping')
  },

  // --- Proxy ---
  proxy: {
    getStatus: () => ipcRenderer.invoke('proxy:get-status'),
    save: (values) => ipcRenderer.invoke('proxy:save', values),
    check: () => ipcRenderer.invoke('proxy:check')
  },

  // --- AI Connections, logins, filter lists, extensions ---
  mcp: {
    status: () => ipcRenderer.invoke('mcp:status'),
    set: (values) => ipcRenderer.invoke('mcp:set', values),
    connect: (id) => ipcRenderer.invoke('mcp:connect', id),
    disconnect: (id) => ipcRenderer.invoke('mcp:disconnect', id),
    newToken: () => ipcRenderer.invoke('mcp:new-token')
  },
  logins: {
    fill: (tabId) => ipcRenderer.invoke('logins:fill', tabId),
    answer: (id, answer) => ipcRenderer.invoke('logins:answer', id, answer)
  },
  filters: {
    status: () => ipcRenderer.invoke('filters:status'),
    update: () => ipcRenderer.invoke('filters:update')
  },
  extensions: {
    list: () => ipcRenderer.invoke('extensions:list'),
    add: () => ipcRenderer.invoke('extensions:add'),
    toggle: (dir, on) => ipcRenderer.invoke('extensions:toggle', dir, on),
    remove: (dir) => ipcRenderer.invoke('extensions:remove', dir),
    open: (dir, page) => ipcRenderer.invoke('extensions:open', dir, page)
  },

  // --- App ---
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    setDefaultBrowser: () => ipcRenderer.invoke('app:set-default-browser'),
    checkUpdates: () => ipcRenderer.invoke('app:check-updates'),
    relaunch: () => ipcRenderer.invoke('app:relaunch')
  },

  // --- Triggers ---
  triggers: {
    onFindInPage: on('trigger-find-in-page'),
    onBookmarkCurrent: on('trigger-bookmark-current'),
    onTabSearch: on('trigger-tab-search'),
    onWebCapture: on('trigger-web-capture'),
    onFocusOmnibox: on('trigger-focus-omnibox'),
    onCreateTabGroup: on('trigger-create-tab-group'),
    onAiPanel: on('trigger-ai-panel'),
    onSplitScreen: on('trigger-split-screen'),
    onTaskManager: on('trigger-task-manager'),
    onShareSheet: on('trigger-share-sheet'),
    onQuickNotes: on('trigger-quick-notes'),
    onClearBrowsingData: on('trigger-clear-browsing-data'),
    onReadingMode: on('trigger-reading-mode'),
    onCommandPalette: on('trigger-command-palette'),
    onPopupBlocked: on('popup-blocked'),
    onProxyChanged: on('proxy-changed'),
    onMcpChanged: on('mcp-changed'),
    onLoginOffer: on('login-offer'),
    onUpdateAvailable: on('update-available'),
    onFullscreenChanged: on('window-fullscreen-changed')
  }
};

contextBridge.exposeInMainWorld('aetherAPI', api);
contextBridge.exposeInMainWorld('aetherApi', api);
contextBridge.exposeInMainWorld('amiyoAPI', api);
contextBridge.exposeInMainWorld('amiyoApi', api);


