const { app, Menu, MenuItem, clipboard } = require('electron');
const storageManager = require('./storage-manager');

const navigationController = require('./navigation-controller');

const isMac = process.platform === 'darwin';

class MenuManager {
  setupAppMenu(windowManager) {
    this.windowManager = windowManager;
    const act = (label, action, accelerator, extra = {}) => ({ label, accelerator, click: (item, win) => windowManager.handleAction(action, extra.payload || {}, win), ...extra });
    const sep = { type: 'separator' };

    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(isMac ? [{
        label: 'AETHER Browser',
        submenu: [
          { role: 'about' }, sep,
          act('Settings…', 'open-settings', 'Cmd+,'),
          act('Clear Browsing Data…', 'clear-browsing-data', 'Cmd+Shift+Backspace'), sep,
          { role: 'services' }, sep,
          { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, sep,
          { role: 'quit' }
        ]
      }] : []),
      {
        label: 'File',
        submenu: [
          act('New Tab', 'new-tab', 'CmdOrCtrl+T'),
          act('New Window', 'new-window', 'CmdOrCtrl+N'),
          act('New Private Window', 'new-private-window', 'CmdOrCtrl+Shift+N'),
          act('Reopen Closed Tab', 'restore-closed-tab', 'CmdOrCtrl+Shift+T'),
          act('Open Location…', 'focus-omnibox', 'CmdOrCtrl+L'), sep,
          act('Close Tab', 'close-tab', 'CmdOrCtrl+W'),
          { label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W', click: (item, win) => win && win.close() }, sep,
          act('Save Page as PDF…', 'print-pdf', 'CmdOrCtrl+Shift+P'),
          act('Print…', 'print', 'CmdOrCtrl+P'),
          ...(isMac ? [] : [sep, act('Settings', 'open-settings', 'Ctrl+,'), { role: 'quit' }])
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' }, { role: 'redo' }, sep,
          { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }, sep,
          act('Find…', 'open-find-in-page', 'CmdOrCtrl+F'),
          ...(isMac ? [sep, { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }] : [])
        ]
      },
      {
        label: 'View',
        submenu: [
          act('Reload', 'reload', 'CmdOrCtrl+R'),
          act('Reload Without Cache', 'force-reload', 'CmdOrCtrl+Shift+R'),
          act('Stop', 'stop'), sep,
          act('Show or Hide Bookmarks Bar', 'toggle-bookmarks-bar', 'CmdOrCtrl+Shift+B'),
          act('Reader Mode', 'reader-mode', 'CmdOrCtrl+Alt+R'),
          act('Command Palette', 'command-palette', 'CmdOrCtrl+K'), sep,
          act('Zoom In', 'zoom-in', 'CmdOrCtrl+Plus'),
          act('Zoom Out', 'zoom-out', 'CmdOrCtrl+-'),
          act('Actual Size', 'zoom-reset', 'CmdOrCtrl+0'), sep,
          { role: 'togglefullscreen' }, sep,
          act('Code Tester', 'open-code-tester'),
          act('View Source', 'view-source', 'CmdOrCtrl+U'),
          act('Developer Tools', 'toggle-devtools', isMac ? 'Cmd+Alt+I' : 'Ctrl+Shift+I')
        ]
      },
      {
        label: 'History',
        submenu: [
          act('Back', 'go-back', isMac ? 'Cmd+[' : 'Alt+Left'),
          act('Forward', 'go-forward', isMac ? 'Cmd+]' : 'Alt+Right'), sep,
          act('Show Full History', 'open-history', isMac ? 'Cmd+Y' : 'Ctrl+H'),
          act('Downloads', 'open-downloads', isMac ? 'Cmd+Alt+L' : 'Ctrl+J')
        ]
      },
      {
        label: 'Bookmarks',
        submenu: [
          act('Bookmark This Tab', 'bookmark-current-tab', 'CmdOrCtrl+D'),
          act('Show All Bookmarks', 'open-bookmarks', 'CmdOrCtrl+Shift+O')
        ]
      },
      {
        label: 'Tab',
        submenu: [
          act('Next Tab', 'cycle-tab', 'Ctrl+Tab', { payload: { direction: 1 } }),
          act('Previous Tab', 'cycle-tab', 'Ctrl+Shift+Tab', { payload: { direction: -1 } }),
          act('Search Tabs…', 'tab-search', 'CmdOrCtrl+Shift+A')
        ]
      },
      ...(isMac ? [{ role: 'windowMenu' }] : [])
    ]));

    if (isMac && app.dock) {
      app.dock.setMenu(Menu.buildFromTemplate([
        { label: 'New Window', click: () => windowManager.createWindow(false) },
        { label: 'New Private Window', click: () => windowManager.createWindow(true) }
      ]));
    }
  }

  showContextMenu(browserWindow, tabController, params) {
    const menu = new Menu();

    // Tab context menu (Chrome style)
    if (params.tabId) {
      const tab = tabController.getTab(params.tabId);
      const isPinned = tab?.isPinned;
      const isMuted = tab?.isMuted;

      menu.append(new MenuItem({
        label: 'New Tab to the Right',
        click: () => {
          const idx = tabController.tabs.findIndex(t => t.id === params.tabId);
          tabController.createTab('aether://newtab', { index: idx !== -1 ? idx + 1 : undefined, active: true });
        }
      }));
      menu.append(new MenuItem({
        label: 'Reload',
        accelerator: 'CmdOrCtrl+R',
        click: () => tabController.reload(params.tabId)
      }));
      menu.append(new MenuItem({
        label: 'Duplicate',
        click: () => tabController.duplicateTab(params.tabId)
      }));
      menu.append(new MenuItem({
        label: isPinned ? 'Unpin Tab' : 'Pin Tab',
        click: () => tabController.pinTab(params.tabId, !isPinned)
      }));
      menu.append(new MenuItem({
        label: isMuted ? 'Unmute Site' : 'Mute Site',
        click: () => tabController.muteTab(params.tabId, !isMuted)
      }));
      menu.append(new MenuItem({
        label: tabController.splitTabId === params.tabId ? 'Exit Split Screen' : 'View in Split Screen',
        click: () => {
          if (tabController.splitTabId === params.tabId) {
            tabController.closeSplitTab();
          } else {
            tabController.setSplitTab(params.tabId);
          }
        }
      }));

      const mcpOn = (storageManager.getSettings().mcpMode || 'off') !== 'off';
      if (mcpOn && tab && !tab.ai && !tabController.isPrivate && /^https?:/i.test(tab.url)) {
        menu.append(new MenuItem({
          label: tab.aiSite ? 'Stop Sharing with AI' : 'Share with AI',
          click: () => {
            require('./ai-browser').share(tab, !tab.aiSite);
            tabController.notifyTabUpdated(tab);
          }
        }));
      }

      // Sleeping Tab / Tab Suspension
      if (tab && !tab.isInternal && tab.id !== tabController.activeTabId) {
        menu.append(new MenuItem({
          label: tab.isSuspended ? 'Wake Up Tab' : 'Put Tab to Sleep (Free Memory)',
          click: () => {
            if (tab.isSuspended) {
              tabController.resumeTab(params.tabId);
            } else {
              tabController.suspendTab(params.tabId);
            }
          }
        }));
      }

      // Tab Groups
      const groupsSubmenu = new Menu();
      groupsSubmenu.append(new MenuItem({
        label: 'New Group...',
        click: () => {
          browserWindow.webContents.send('trigger-create-tab-group', params.tabId);
        }
      }));

      const existingGroups = tabController.getGroups();
      if (existingGroups.length > 0) {
        groupsSubmenu.append(new MenuItem({ type: 'separator' }));
        existingGroups.forEach(grp => {
          groupsSubmenu.append(new MenuItem({
            label: grp.title,
            click: () => tabController.setTabGroup(params.tabId, grp.id)
          }));
        });
      }

      if (tab?.groupId) {
        groupsSubmenu.append(new MenuItem({ type: 'separator' }));
        groupsSubmenu.append(new MenuItem({
          label: 'Remove from Group',
          click: () => tabController.setTabGroup(params.tabId, null)
        }));
      }

      menu.append(new MenuItem({
        label: 'Tab Groups',
        submenu: groupsSubmenu
      }));

      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({
        label: 'Close Tab',
        accelerator: 'CmdOrCtrl+W',
        click: () => tabController.closeTab(params.tabId)
      }));
      menu.append(new MenuItem({
        label: 'Close Other Tabs',
        click: () => tabController.closeOtherTabs(params.tabId)
      }));
      menu.append(new MenuItem({
        label: 'Close Tabs to the Right',
        click: () => tabController.closeTabsToRight(params.tabId)
      }));

      menu.popup({ window: browserWindow });
      return;
    }

    const contents = tabController.getActiveTab()?.view?.webContents;
    if (params.misspelledWord && contents) {
      for (const word of (params.dictionarySuggestions || []).slice(0, 5)) {
        menu.append(new MenuItem({ label: word, click: () => contents.replaceMisspelling(word) }));
      }
      menu.append(new MenuItem({ label: 'Add to Dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.linkURL) {
      menu.append(new MenuItem({
        label: 'Open Link in New Tab',
        click: () => tabController.createTab(params.linkURL, { active: false, ai: tabController.getActiveTab()?.ai, index: tabController.tabs.findIndex(t => t.id === tabController.activeTabId) + 1 })
      }));
      menu.append(new MenuItem({
        label: 'Open Link in Private Window',
        click: () => this.windowManager.createWindow(true, { urls: [params.linkURL] })
      }));
      menu.append(new MenuItem({
        label: 'Download Linked File',
        click: () => contents && contents.downloadURL(params.linkURL)
      }));
      menu.append(new MenuItem({
        label: 'Copy Link Address',
        click: () => clipboard.writeText(params.linkURL)
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.srcURL && params.mediaType === 'image') {
      menu.append(new MenuItem({
        label: 'Open Image in New Tab',
        click: () => tabController.createTab(params.srcURL, { active: true })
      }));
      menu.append(new MenuItem({ label: 'Save Image As…', click: () => contents && contents.downloadURL(params.srcURL) }));
      menu.append(new MenuItem({ label: 'Copy Image', click: () => contents && contents.copyImageAt(params.x, params.y) }));
      menu.append(new MenuItem({
        label: 'Copy Image Address',
        click: () => clipboard.writeText(params.srcURL)
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.selectionText) {
      menu.append(new MenuItem({
        label: 'Ask AETHER Intelligence about this',
        click: () => {
          browserWindow.webContents.send('ai:ask-selection', params.selectionText);
        }
      }));
      menu.append(new MenuItem({
        label: 'Copy',
        role: 'copy'
      }));
      menu.append(new MenuItem({
        label: `Search for "${params.selectionText.trim().slice(0, 30)}"`,
        click: () => tabController.createTab(navigationController.buildSearchUrl(params.selectionText.trim().slice(0, 500)), { active: true })
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.isEditable) {
      menu.append(new MenuItem({ role: 'undo' }));
      menu.append(new MenuItem({ role: 'redo' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'cut' }));
      menu.append(new MenuItem({ role: 'copy' }));
      menu.append(new MenuItem({ role: 'paste' }));
      menu.append(new MenuItem({ role: 'selectAll' }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    // AI Page Summary
    menu.append(new MenuItem({
      label: 'Summarize Page with AETHER Intelligence',
      click: () => {
        browserWindow.webContents.send('ai:trigger-summarize');
      }
    }));
    menu.append(new MenuItem({
      label: 'Open in Reader Mode',
      click: () => {
        browserWindow.webContents.send('trigger-reading-mode');
      }
    }));
    menu.append(new MenuItem({
      label: 'Capture Page (Screenshot)',
      accelerator: 'CmdOrCtrl+Shift+S',
      click: () => {
        browserWindow.webContents.send('trigger-web-capture');
      }
    }));
    menu.append(new MenuItem({
      label: 'Picture-in-Picture (PiP)',
      click: () => {
        const activeTab = tabController.getActiveTab();
        if (activeTab) {
          const pipCtrl = require('./pip-controller');
          pipCtrl.togglePip(tabController, activeTab.id);
        }
      }
    }));
    menu.append(new MenuItem({
      label: 'Save as PDF...',
      click: () => {
        const activeTab = tabController.getActiveTab();
        if (activeTab) {
          tabController.printToPdf(activeTab.id);
        }
      }
    }));
    menu.append(new MenuItem({
      label: 'View Page Source',
      accelerator: 'CmdOrCtrl+U',
      click: () => {
        const activeTab = tabController.getActiveTab();
        if (activeTab && activeTab.url) {
          tabController.createTab(`view-source:${activeTab.url}`, { active: true });
        }
      }
    }));
    menu.append(new MenuItem({ type: 'separator' }));

    // Navigation items
    menu.append(new MenuItem({
      label: 'Back',
      click: () => tabController.goBack(),
      enabled: tabController.getActiveTab()?.canGoBack || false
    }));
    menu.append(new MenuItem({
      label: 'Forward',
      click: () => tabController.goForward(),
      enabled: tabController.getActiveTab()?.canGoForward || false
    }));
    menu.append(new MenuItem({
      label: 'Reload',
      click: () => tabController.reload()
    }));

    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({
      label: 'Inspect Element',
      click: () => {
        const activeTab = tabController.getActiveTab();
        if (activeTab && activeTab.view) {
          activeTab.view.webContents.inspectElement(params.x, params.y);
        }
      }
    }));

    menu.popup({ window: browserWindow });
  }

  showAppMenu(browserWindow, tabController, coords) {
    const isPrivate = tabController?.isPrivate;
    const activeTab = tabController?.getActiveTab();
    const zoomFactor = activeTab?.zoomFactor || 1.0;
    const zoomPct = Math.round(zoomFactor * 100);

    const menu = new Menu();

    menu.append(new MenuItem({
      label: 'AETHER Intelligence',
      click: () => browserWindow.webContents.send('trigger-ai-panel')
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    menu.append(new MenuItem({
      label: 'New Tab',
      accelerator: 'CmdOrCtrl+T',
      click: () => tabController?.createTab('aether://newtab')
    }));

    menu.append(new MenuItem({
      label: 'New Window',
      accelerator: 'CmdOrCtrl+N',
      click: () => this.windowManager?.createWindow(false)
    }));

    menu.append(new MenuItem({
      label: 'New Private Window',
      accelerator: 'CmdOrCtrl+Shift+N',
      click: () => this.windowManager?.createWindow(true)
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    // Zoom submenu
    const zoomSubmenu = new Menu();
    zoomSubmenu.append(new MenuItem({
      label: `Zoom Level: ${zoomPct}%`,
      enabled: false
    }));
    zoomSubmenu.append(new MenuItem({
      label: 'Zoom In (+)',
      accelerator: 'CmdOrCtrl+Plus',
      click: () => tabController && activeTab && tabController.setZoom(activeTab.id, Math.min(3.0, zoomFactor + 0.1))
    }));
    zoomSubmenu.append(new MenuItem({
      label: 'Zoom Out (-)',
      accelerator: 'CmdOrCtrl+-',
      click: () => tabController && activeTab && tabController.setZoom(activeTab.id, Math.max(0.25, zoomFactor - 0.1))
    }));
    zoomSubmenu.append(new MenuItem({
      label: 'Reset Zoom (100%)',
      accelerator: 'CmdOrCtrl+0',
      click: () => tabController && activeTab && tabController.setZoom(activeTab.id, 1.0)
    }));
    zoomSubmenu.append(new MenuItem({
      label: 'Toggle Full Screen',
      accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11',
      click: () => browserWindow.setFullScreen(!browserWindow.isFullScreen())
    }));

    menu.append(new MenuItem({
      label: `Zoom (${zoomPct}%)`,
      submenu: zoomSubmenu
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    menu.append(new MenuItem({
      label: 'Bookmarks',
      accelerator: 'CmdOrCtrl+Shift+O',
      click: () => tabController?.createTab('aether://bookmarks')
    }));

    menu.append(new MenuItem({
      label: 'History',
      accelerator: isMac ? 'Cmd+Y' : 'Ctrl+H',
      click: () => tabController?.createTab('aether://history')
    }));

    menu.append(new MenuItem({
      label: 'Downloads',
      accelerator: isMac ? 'Cmd+Alt+L' : 'Ctrl+J',
      click: () => tabController?.createTab('aether://downloads')
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    menu.append(new MenuItem({
      label: 'Find in Page...',
      accelerator: 'CmdOrCtrl+F',
      click: () => browserWindow.webContents.send('trigger-find-in-page')
    }));

    menu.append(new MenuItem({
      label: 'Print...',
      accelerator: 'CmdOrCtrl+P',
      click: () => tabController && activeTab && tabController.print(activeTab.id)
    }));

    menu.append(new MenuItem({
      label: 'Take Screenshot',
      accelerator: 'CmdOrCtrl+Shift+S',
      click: () => browserWindow.webContents.send('trigger-web-capture')
    }));

    menu.append(new MenuItem({
      label: tabController?.splitTabId ? 'Close Split Screen' : 'Split Screen',
      click: () => browserWindow.webContents.send('trigger-split-screen')
    }));

    menu.append(new MenuItem({
      label: 'Task Manager',
      accelerator: 'Shift+Esc',
      click: () => browserWindow.webContents.send('trigger-task-manager')
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    menu.append(new MenuItem({
      label: 'Share and QR Code',
      click: () => browserWindow.webContents.send('trigger-share-sheet')
    }));

    menu.append(new MenuItem({
      label: 'Notes',
      accelerator: 'CmdOrCtrl+Alt+N',
      click: () => browserWindow.webContents.send('trigger-quick-notes')
    }));

    menu.append(new MenuItem({
      label: 'Clear Browsing Data...',
      accelerator: 'CmdOrCtrl+Shift+Delete',
      click: () => browserWindow.webContents.send('trigger-clear-browsing-data')
    }));

    menu.append(new MenuItem({ type: 'separator' }));

    menu.append(new MenuItem({
      label: 'Settings',
      accelerator: 'CmdOrCtrl+,',
      click: () => tabController?.createTab('aether://settings')
    }));

    menu.append(new MenuItem({
      label: 'Quit AETHER',
      click: () => {
        const { app } = require('electron');
        app.quit();
      }
    }));

    const popupOptions = { window: browserWindow };
    if (coords && typeof coords.x === 'number' && typeof coords.y === 'number') {
      popupOptions.x = Math.round(coords.x);
      popupOptions.y = Math.round(coords.y);
    }

    menu.popup(popupOptions);
  }
}

module.exports = new MenuManager();

