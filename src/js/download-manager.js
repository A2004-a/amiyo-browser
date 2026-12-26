const DownloadManager = {
  toolBtnEl: null,
  badgeEl: null,

  init() {
    this.toolBtnEl = document.getElementById('downloads-tool-btn');
    if (this.toolBtnEl) {
      this.badgeEl = this.toolBtnEl.querySelector('#dl-badge');
      if (!this.badgeEl) {
        this.toolBtnEl.innerHTML = `${Utils.icons.download}<span class="badge-counter hidden" id="dl-badge">0</span>`;
        this.badgeEl = this.toolBtnEl.querySelector('#dl-badge');
      }

      this.toolBtnEl.addEventListener('click', () => {
        IpcClient.createTab('aether://downloads');
      });
    }

    // Listen to download events from electron
    window.amiyoAPI.downloads.onStarted((item) => {
      this.handleDownloadUpdate(item);
    });

    window.amiyoAPI.downloads.onProgress((item) => {
      this.handleDownloadUpdate(item);
    });

    window.amiyoAPI.downloads.onCompleted((item) => {
      this.handleDownloadUpdate(item);
    });
  },

  handleDownloadUpdate(item) {
    const idx = State.downloads.findIndex(d => d.id === item.id);
    if (idx !== -1) {
      State.downloads[idx] = { ...State.downloads[idx], ...item };
    } else {
      State.downloads.unshift(item);
    }

    this.updateBadge();

    // If active tab is on downloads page, re-render
    const activeTab = State.getActiveTab();
    if (activeTab?.url === 'aether://downloads' || activeTab?.url === 'amiyo://downloads') {
      const container = document.getElementById('internal-page-container');
      // Redraw only when the buttons change, so a click never lands on a replaced button
      if (container && !this.updateRow(container, item)) this.render(container);
    }
  },

  progressText(dl) {
    const size = dl.totalBytes > 0 ? `${Utils.formatBytes(dl.receivedBytes)} of ${Utils.formatBytes(dl.totalBytes)}` : Utils.formatBytes(dl.receivedBytes);
    return size + (dl.state === 'progressing' && !dl.isPaused && dl.speed > 0 ? ` • ${Utils.formatBytes(dl.speed)}/s` : '');
  },

  statusText(dl) {
    if (dl.state === 'progressing') return dl.isPaused ? 'Paused' : dl.totalBytes > 0 ? `${dl.percent || 0}%` : 'Downloading';
    return { completed: 'Completed', cancelled: 'Cancelled', interrupted: 'Not finished' }[dl.state] || dl.state;
  },

  rowKey(dl) { return `${dl.state} ${!!dl.isPaused}`; },

  updateRow(container, dl) {
    const row = [...container.querySelectorAll('.download-item')].find(el => el.dataset.id === dl.id);
    if (!row || row.dataset.key !== this.rowKey(dl)) return false;
    row.querySelector('.download-size').textContent = this.progressText(dl);
    row.querySelector('.download-status').textContent = this.statusText(dl);
    const bar = row.querySelector('.download-progress-bar');
    if (bar) bar.style.width = `${dl.percent || 0}%`;
    return true;
  },

  updateBadge() {
    if (!this.badgeEl) return;
    const activeCount = State.downloads.filter(d => d.state === 'progressing').length;
    if (activeCount > 0) {
      this.badgeEl.textContent = activeCount;
      this.badgeEl.classList.remove('hidden');
    } else {
      this.badgeEl.classList.add('hidden');
    }
  },

  render(container) {
    container.innerHTML = `
      <div class="manager-page">
        <div class="manager-header">
          <div class="manager-title-row">
            <h2 class="manager-title">Downloads</h2>
          </div>
          <div class="manager-actions">
            <button class="btn-secondary" id="clear-dl-btn">Clear All</button>
          </div>
        </div>
        <div id="dl-list"></div>
      </div>
    `;

    const listEl = container.querySelector('#dl-list');

    if (State.downloads.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted);">No downloads yet.</div>`;
    } else {
      State.downloads.forEach(dl => {
        const itemEl = document.createElement('div');
        itemEl.className = 'download-item';
        itemEl.dataset.id = dl.id;
        itemEl.dataset.key = this.rowKey(dl);

        const isProgressing = dl.state === 'progressing';
        const isCompleted = dl.state === 'completed';

        itemEl.innerHTML = `
          <div class="download-main-row">
            <div class="download-icon">${Utils.icons.download}</div>
            <div class="download-details">
              <span class="download-name" title="Open file">${Utils.escapeHtml(dl.filename)}</span>
              <div class="download-meta">
                <span class="download-size">${this.progressText(dl)}</span>
                <span>•</span>
                <span class="download-status" style="color:${isCompleted ? 'var(--success)' : 'var(--text-muted)'};">${Utils.escapeHtml(this.statusText(dl))}</span>
              </div>
            </div>
            <div class="download-actions">
              ${isProgressing ? `
                <button class="btn-secondary btn-sm pause-btn">${dl.isPaused ? 'Resume' : 'Pause'}</button>
                <button class="btn-secondary btn-sm cancel-btn">Cancel</button>
              ` : ''}
              ${isCompleted ? `
                <button class="btn-secondary btn-sm show-folder-btn">Show in folder</button>
              ` : ''}
              ${!isProgressing && !isCompleted && /^https?:/i.test(dl.url || '') ? `
                <button class="btn-secondary btn-sm retry-btn">Try again</button>
              ` : ''}
            </div>
          </div>
          ${isProgressing ? `
            <div class="download-progress-track">
              <div class="download-progress-bar" style="width: ${dl.percent || 0}%"></div>
            </div>
          ` : ''}
        `;

        itemEl.querySelector('.download-name')?.addEventListener('click', () => {
          if (dl.savePath) {
            IpcClient.openDownloadFile(dl.savePath);
          }
        });

        itemEl.querySelector('.pause-btn')?.addEventListener('click', () => {
          if (dl.isPaused) IpcClient.resumeDownload(dl.id);
          else IpcClient.pauseDownload(dl.id);
        });

        itemEl.querySelector('.retry-btn')?.addEventListener('click', () => IpcClient.navigateTab(State.activeTabId, dl.url));

        itemEl.querySelector('.cancel-btn')?.addEventListener('click', () => {
          IpcClient.cancelDownload(dl.id);
        });

        itemEl.querySelector('.show-folder-btn')?.addEventListener('click', () => {
          if (dl.savePath) {
            IpcClient.showDownloadInFolder(dl.savePath);
          }
        });

        listEl.appendChild(itemEl);
      });
    }

    container.querySelector('#clear-dl-btn')?.addEventListener('click', async () => {
      await IpcClient.clearDownloads();
      State.downloads = [];
      this.updateBadge();
      this.render(container);
    });
  }
};

