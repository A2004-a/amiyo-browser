const TabManager = {
  stripEl: null,
  draggedIndex: null,
  hoverTimer: null,
  hoveredTabId: null,
  selectedTabIds: new Set(),

  hideHoverCard() {
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    if (this._autoHideTimer) {
      clearTimeout(this._autoHideTimer);
      this._autoHideTimer = null;
    }
    this.hoveredTabId = null;
    const card = document.getElementById('tab-hover-card');
    card?.classList.add('hidden');
  },

  syncVerticalTabsLayout(isVertical) {
    const app = document.getElementById('app');
    const verticalBtn = document.getElementById('toggle-vertical-tabs-btn');
    const tabBarContainer = document.getElementById('tab-bar-container');
    const newTabBtn = document.getElementById('new-tab-btn');
    const verticalContainer = document.getElementById('vertical-tabs-container');
    const verticalSidebar = document.getElementById('vertical-tabs-sidebar');
    const tabsStrip = document.getElementById('tabs-strip');

    if (!tabsStrip) return;

    if (isVertical) {
      app?.classList.add('vertical-tabs-mode');
      verticalBtn?.classList.add('active');
      verticalSidebar?.classList.remove('hidden');
      if (verticalContainer && tabsStrip.parentElement !== verticalContainer) {
        verticalContainer.appendChild(tabsStrip);
      }
      IpcClient.setLeftOffset?.(220);
    } else {
      app?.classList.remove('vertical-tabs-mode');
      verticalBtn?.classList.remove('active');
      verticalSidebar?.classList.add('hidden');
      if (tabBarContainer && newTabBtn && tabsStrip.parentElement !== tabBarContainer) {
        tabBarContainer.insertBefore(tabsStrip, newTabBtn);
      }
      IpcClient.setLeftOffset?.(0);
    }
  },

  init() {
    this.stripEl = document.getElementById('tabs-strip');
    const newTabBtn = document.getElementById('new-tab-btn');

    // Global dismiss for tab hover preview card to prevent any overlapping/sticking
    this.stripEl?.addEventListener('mouseleave', () => this.hideHoverCard());
    document.getElementById('browser-header')?.addEventListener('mouseleave', () => this.hideHoverCard());
    document.getElementById('titlebar')?.addEventListener('mouseleave', () => this.hideHoverCard());
    document.getElementById('toolbar')?.addEventListener('mouseenter', () => this.hideHoverCard());
    document.getElementById('toolbar')?.addEventListener('mousemove', () => this.hideHoverCard());
    document.getElementById('view-container')?.addEventListener('mouseenter', () => this.hideHoverCard());
    document.getElementById('url-input')?.addEventListener('focus', () => this.hideHoverCard());
    document.addEventListener('mousedown', () => this.hideHoverCard());
    document.addEventListener('click', () => this.hideHoverCard());
    window.addEventListener('blur', () => this.hideHoverCard());
    window.addEventListener('resize', () => this.hideHoverCard());

    if (newTabBtn) {
      newTabBtn.innerHTML = Utils.icons.plus;
      newTabBtn.addEventListener('click', () => {
        IpcClient.createTab('aether://newtab');
      });
    }

    // Tab strip drag over
    this.stripEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });

    this.stripEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const targetTab = e.target.closest('.browser-tab');
      if (targetTab && this.draggedIndex !== null) {
        const targetIndex = parseInt(targetTab.dataset.index, 10);
        if (targetIndex !== this.draggedIndex) {
          IpcClient.reorderTabs(this.draggedIndex, targetIndex);
        }
      }
      this.draggedIndex = null;
    });

    // Listen for tab updates from main process
    const tabsBridge = window.aetherAPI?.tabs || window.amiyoAPI?.tabs;
    if (tabsBridge?.onListUpdated) {
      tabsBridge.onListUpdated(({ tabs, activeTabId, groups, splitTabId }) => {
        State.setTabs(tabs, activeTabId);
        State.tabGroups = groups || [];
        State.splitTabId = splitTabId || null;
        this.render();
        Navigation.updateToolbar();
        Omnibox.update();
        App.handleInternalPage(State.getActiveTab());
      });
    }

    if (tabsBridge?.onGroupsUpdated) {
      tabsBridge.onGroupsUpdated((data) => {
        State.tabGroups = (data && data.groups) || [];
        this.render();
      });
    }

    // Toggle Vertical Tabs button
    const verticalBtn = document.getElementById('toggle-vertical-tabs-btn');
    const isVertical = (localStorage.getItem('aether_vertical_tabs') || localStorage.getItem('amiyo_vertical_tabs')) === 'true';
    this.syncVerticalTabsLayout(isVertical);

    if (verticalBtn) {
      verticalBtn.addEventListener('click', () => {
        const willBeVertical = !document.getElementById('app')?.classList.contains('vertical-tabs-mode');
        localStorage.setItem('aether_vertical_tabs', willBeVertical ? 'true' : 'false');
        localStorage.setItem('amiyo_vertical_tabs', willBeVertical ? 'true' : 'false');
        this.syncVerticalTabsLayout(willBeVertical);
      });
    }

    document.getElementById('vertical-new-tab-btn')?.addEventListener('click', () => {
      IpcClient.createTab('aether://newtab');
    });

    // Tab Search button
    const tabSearchBtn = document.getElementById('tab-search-btn');
    if (tabSearchBtn) {
      tabSearchBtn.addEventListener('click', () => {
        if (typeof App !== 'undefined' && App.openTabSearch) {
          App.openTabSearch();
        }
      });
    }

    if (tabsBridge?.onUpdated) {
      tabsBridge.onUpdated((tabData) => {
        State.updateTab(tabData);
        this.updateSingleTabElement(tabData);
        if (State.activeTabId === tabData.id) {
          Navigation.updateToolbar();
          Omnibox.update();
          App.handleInternalPage(tabData);
          if (typeof AiPanel !== 'undefined' && AiPanel.updateActivePageContext) {
            AiPanel.updateActivePageContext();
          }
        }
      });
    }

    if (tabsBridge?.onSwitched) {
      tabsBridge.onSwitched(({ activeTabId, tab }) => {
        State.activeTabId = activeTabId;
        State.updateTab(tab);
        this.markActive();
        Navigation.updateToolbar();
        Omnibox.update();
        App.handleInternalPage(tab);
        if (typeof App !== 'undefined' && App.updateDeviceModeUI) {
          App.updateDeviceModeUI(!!tab.isMobileMode);
        }
        if (typeof AiPanel !== 'undefined' && AiPanel.updateActivePageContext) {
          AiPanel.updateActivePageContext();
        }
      });
    }
  },

  // Everything that decides how a tab looks. Unchanged tabs keep their element,
  // so animations, hover and dragging are not interrupted.
  signature(tab, index) {
    const group = (State.tabGroups || []).find(g => g.id === tab.groupId);
    return JSON.stringify([index, tab.title, tab.favicon, tab.isLoading, tab.isMuted, tab.isPlayingAudio, tab.isPinned, tab.isSuspended, tab.id === State.splitTabId, tab.aiAccess, group && [group.color, group.title], this.startsGroup(tab, index)]);
  },

  // The first unpinned tab of a run carries the group's name
  startsGroup(tab, index) {
    const before = State.tabs[index - 1];
    return !!tab.groupId && !tab.isPinned && !(before && before.groupId === tab.groupId && !before.isPinned);
  },

  markActive() {
    this.stripEl?.querySelectorAll('.browser-tab').forEach(el => {
      const active = el.dataset.tabId === State.activeTabId;
      el.classList.toggle('active', active);
      el.setAttribute('aria-selected', active);
      if (active) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    const tab = State.getActiveTab();
    if (tab) document.title = `${tab.title || 'New Tab'} - AETHER Browser`;
  },

  render() {
    if (!this.stripEl) return;
    this.stripEl.setAttribute('role', 'tablist');
    const existing = new Map([...this.stripEl.children].map(el => [el.dataset.tabId, el]));
    const open = new Set(State.tabs.map(t => t.id));
    existing.forEach((el, id) => { if (!open.has(id)) el.remove(); });

    State.tabs.forEach((tab, index) => {
      const signature = this.signature(tab, index);
      const old = existing.get(tab.id);
      if (old && old.dataset.signature === signature) {
        if (this.stripEl.children[index] !== old) this.stripEl.insertBefore(old, this.stripEl.children[index] || null);
        return;
      }
      const tabEl = this.buildTab(tab, index);
      tabEl.dataset.signature = signature;
      if (old) old.replaceWith(tabEl);
      if (this.stripEl.children[index] !== tabEl) this.stripEl.insertBefore(tabEl, this.stripEl.children[index] || null);
    });
    this.markActive();
    this.updateMultiSelectionClasses();
  },

  buildTab(tab, index) {
    const isSplit = tab.id === State.splitTabId;
    const tabEl = document.createElement('div');
    tabEl.className = `browser-tab ${tab.id === State.activeTabId ? 'active' : ''} ${isSplit ? 'split-active' : ''} ${tab.isPinned ? 'pinned' : ''} ${tab.isSuspended ? 'suspended' : ''}`;
    tabEl.dataset.tabId = tab.id;
    tabEl.dataset.index = index;
    tabEl.draggable = true;
    tabEl.setAttribute('role', 'tab');
    tabEl.tabIndex = 0;
    tabEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); IpcClient.switchTab(tab.id); } });

    // Group styling
    if (tab.groupId && State.tabGroups) {
      const grp = State.tabGroups.find(g => g.id === tab.groupId);
      if (grp) {
        tabEl.dataset.groupColor = grp.color;
        tabEl.style.setProperty('--tab-group-color', grp.color);
      }
    }

    const group = this.startsGroup(tab, index) && (State.tabGroups || []).find(g => g.id === tab.groupId);
    const groupHtml = group ? `<span class="tab-group-name" title="Group: ${Utils.escapeHtml(group.title)}">${Utils.escapeHtml(group.title)}</span>` : '';

    // Favicon or Spinner
    let iconHtml = '';
    if (tab.isLoading) {
      iconHtml = `<div class="tab-spinner"></div>`;
    } else if (tab.favicon) {
      iconHtml = `<div class="tab-favicon"><img src="${Utils.escapeHtml(tab.favicon)}" data-site-icon /></div>`;
    } else {
      iconHtml = `<div class="tab-favicon">${Utils.icons.globe}</div>`;
    }

    // Audio indicator
    let audioHtml = '';
    if (tab.isMuted) {
      audioHtml = `<button class="tab-audio-btn muted" title="Unmute tab">${Utils.icons.audioMuted}</button>`;
    } else if (tab.isPlayingAudio) {
      audioHtml = `<button class="tab-audio-btn playing" title="Mute tab">${Utils.icons.audio}</button>`;
    }

    const sleepBadge = tab.isSuspended ? `<span class="tab-sleep-badge" title="Sleeping tab (Memory Saved)">💤</span>` : '';
    const splitBadge = isSplit ? `<span class="tab-split-badge" title="Split Screen Active">◫</span>` : '';

    tabEl.innerHTML = `
      ${groupHtml}
      ${iconHtml}
      <span class="tab-title">${Utils.escapeHtml(tab.title || 'New Tab')}</span>
      ${tab.aiAccess ? `<span class="tab-ai-badge" title="${tab.aiAccess === 'own' ? 'Opened by an AI tool. Not signed in to your accounts.' : 'Shared with AI tools while it stays on this site'}">AI</span>` : ''}
      ${splitBadge}
      ${sleepBadge}
      ${audioHtml}
      <button class="tab-close-btn" title="Close tab">${Utils.icons.close}</button>
    `;

    // Event handlers
    tabEl.addEventListener('click', (e) => {
      this.hideHoverCard();
      if (e.target.closest('.tab-close-btn') || e.target.closest('.tab-audio-btn')) return;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        this.toggleTabSelection(tab.id);
        return;
      }

      this.clearTabSelection();
      IpcClient.switchTab(tab.id);
    });

    // Middle click to close
    tabEl.addEventListener('auxclick', (e) => {
      if (e.button === 1) { // Middle click
        e.preventDefault();
        this.hideHoverCard();
        IpcClient.closeTab(tab.id);
      }
    });

    // Close button
    const closeBtn = tabEl.querySelector('.tab-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.hideHoverCard();
        IpcClient.closeTab(tab.id);
      });
    }

    // Audio button
    const audioBtn = tabEl.querySelector('.tab-audio-btn');
    if (audioBtn) {
      audioBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        IpcClient.muteTab(tab.id, !tab.isMuted);
      });
    }

    // Chrome Tab Hover Preview Card (Only for inactive background tabs, never overlaps active tab)
    tabEl.addEventListener('mouseenter', () => {
      if (this.hoverTimer) clearTimeout(this.hoverTimer);
      // Do NOT show hover preview card for the currently active tab or if omnibox has focus
      if (tab.id === State.activeTabId) {
        this.hideHoverCard();
        return;
      }
      const omniboxInput = document.getElementById('url-input');
      if (omniboxInput && document.activeElement === omniboxInput) {
        this.hideHoverCard();
        return;
      }

      this.hoveredTabId = tab.id;
      this.hoverTimer = setTimeout(() => {
        if (this.hoveredTabId !== tab.id || tab.id === State.activeTabId) return;
        const omnibox = document.getElementById('url-input');
        if (omnibox && document.activeElement === omnibox) return;

        const card = document.getElementById('tab-hover-card');
        if (!card) return;
        const titleEl = document.getElementById('tab-hover-title');
        const domainEl = document.getElementById('tab-hover-domain');
        const badgeEl = document.getElementById('tab-hover-badge');
        const favEl = document.getElementById('tab-hover-favicon');

        let domain = 'AETHER System Page';
        if (tab.url && tab.url.startsWith('http')) {
          try { domain = new URL(tab.url).hostname; } catch (e) { domain = tab.url; }
        } else if (tab.url) {
          domain = tab.url;
        }

        if (titleEl) titleEl.textContent = tab.title || 'New Tab';
        if (domainEl) domainEl.textContent = domain;
        if (badgeEl) {
          if (tab.isSuspended) {
            badgeEl.textContent = 'Sleeping';
            badgeEl.className = 'tab-hover-badge sleeping';
          } else {
            badgeEl.textContent = 'Background Tab';
            badgeEl.className = 'tab-hover-badge background';
          }
        }
        if (favEl) {
          favEl.innerHTML = tab.favicon
            ? `<img src="${Utils.escapeHtml(tab.favicon)}" style="width:14px;height:14px;" data-site-icon />`
            : Utils.icons.globe;
        }

        const rect = tabEl.getBoundingClientRect();
        card.style.left = `${Math.max(12, Math.min(window.innerWidth - 270, rect.left))}px`;
        card.style.top = `${rect.bottom + 6}px`;
        card.classList.remove('hidden');

        // Auto-hide after 3 seconds to ensure card never gets stuck
        if (this._autoHideTimer) clearTimeout(this._autoHideTimer);
        this._autoHideTimer = setTimeout(() => this.hideHoverCard(), 3000);
      }, 500);
    });

    tabEl.addEventListener('mouseleave', () => {
      if (this.hoveredTabId === tab.id) {
        this.hideHoverCard();
      }
    });

    // Context menu for tab (duplicate, pin, mute, close)
    tabEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      IpcClient.showContextMenu({
        tabId: tab.id,
        x: e.clientX,
        y: e.clientY
      });
    });

    // Drag & Drop
    tabEl.addEventListener('dragstart', (e) => {
      this.draggedIndex = index;
      e.dataTransfer.effectAllowed = 'move';
      tabEl.style.opacity = '0.4';
    });

    tabEl.addEventListener('dragend', () => {
      tabEl.style.opacity = '1';
      this.draggedIndex = null;
    });

    return tabEl;
  },

  updateSingleTabElement(tab) {
    const index = State.tabs.findIndex(t => t.id === tab.id);
    const old = this.stripEl?.querySelector(`[data-tab-id="${tab.id}"]`);
    if (!old || index === -1) return;
    const current = State.tabs[index];
    const signature = this.signature(current, index);
    if (old.dataset.signature !== signature) {
      const el = this.buildTab(current, index);
      el.dataset.signature = signature;
      old.replaceWith(el);
    }
    this.markActive();
  },

  toggleTabSelection(tabId) {
    if (this.selectedTabIds.has(tabId)) {
      this.selectedTabIds.delete(tabId);
    } else {
      this.selectedTabIds.add(tabId);
    }
    this.updateMultiSelectionClasses();
  },

  clearTabSelection() {
    this.selectedTabIds.clear();
    this.updateMultiSelectionClasses();
  },

  getSelectedTabIds() {
    return this.selectedTabIds.size > 0 ? Array.from(this.selectedTabIds) : [State.activeTabId];
  },

  updateMultiSelectionClasses() {
    if (!this.stripEl) return;
    this.stripEl.querySelectorAll('.browser-tab').forEach(el => {
      const tid = el.dataset.tabId;
      el.classList.toggle('multi-selected', this.selectedTabIds.has(tid));
    });
  }
};

