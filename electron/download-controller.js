const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const storageManager = require('./storage-manager');

class DownloadController {
  constructor() {
    this.activeDownloads = new Map(); // downloadId -> DownloadItem
    this.windowManager = null;
    this.reserved = new Set(); // paths being written
    this.live = new Map(); // downloadId -> { record, changed } while it runs
  }

  setWindowManager(winManager) {
    this.windowManager = winManager;
  }

  // "report.pdf" -> "report (1).pdf" when the name is taken
  uniquePath(dir, filename) {
    const { name, ext } = path.parse(filename);
    let candidate = path.join(dir, filename);
    for (let i = 1; fs.existsSync(candidate) || this.reserved.has(candidate); i++) candidate = path.join(dir, `${name} (${i})${ext}`);
    return candidate;
  }

  handleDownloadItem(event, item, webContents, isPrivate = false) {
    const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const filename = path.basename(item.getFilename()) || 'download';
    const settings = storageManager.getSettings();
    const dir = settings.downloadPath && fs.existsSync(settings.downloadPath) ? settings.downloadPath : app.getPath('downloads');

    const target = this.uniquePath(dir, filename);
    if (settings.askDownloadPath) {
      item.setSaveDialogOptions({ defaultPath: target });
    } else {
      item.setSavePath(target);
      this.reserved.add(target);
    }

    const record = {
      id, filename, savePath: item.getSavePath(), totalBytes: item.getTotalBytes(), receivedBytes: 0,
      state: 'progressing', url: item.getURL(), startTime: Date.now(), speed: 0, percent: 0, isPaused: false
    };
    this.activeDownloads.set(id, item);
    // Files saved from a private window are kept, but never listed in the history of downloads
    const save = () => { if (!isPrivate) storageManager.saveDownload({ ...record }); };
    const notify = channel => this.notifyRenderer(channel, { ...record }, isPrivate ? webContents : null);
    this.live.set(id, { record, changed: () => { record.isPaused = item.isPaused(); if (record.isPaused) record.speed = 0; notify('download-progress'); } });
    save();
    notify('download-started');
    this.releaseTab(webContents);

    let lastBytes = 0;
    let lastTime = Date.now();
    item.on('updated', (evt, state) => {
      const now = Date.now();
      const elapsed = (now - lastTime) / 1000;
      const paused = item.isPaused();
      if (elapsed < 0.25 && paused === record.isPaused && state === record.state) return;
      const received = item.getReceivedBytes();
      const total = item.getTotalBytes();
      Object.assign(record, {
        receivedBytes: received, totalBytes: total, state, isPaused: paused, savePath: item.getSavePath(),
        speed: paused ? 0 : Math.max(0, (received - lastBytes) / Math.max(elapsed, 0.05)),
        percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
      });
      lastBytes = received;
      lastTime = now;
      notify('download-progress');
      this.showDockProgress();
    });

    item.once('done', (evt, state) => {
      this.activeDownloads.delete(id);
      this.live.delete(id);
      this.reserved.delete(target);
      const received = item.getReceivedBytes();
      Object.assign(record, {
        state, isPaused: false, speed: 0, receivedBytes: received, savePath: item.getSavePath(), completedTime: Date.now(),
        filename: path.basename(item.getSavePath() || filename),
        percent: state === 'completed' ? 100 : record.percent
      });
      save();
      notify('download-completed');
      this.showDockProgress();
      if (state === 'completed' && process.platform === 'darwin' && app.dock) app.dock.downloadFinished(record.savePath);
    });
  }

  showDockProgress() {
    const items = [...this.activeDownloads.values()];
    const total = items.reduce((n, i) => n + i.getTotalBytes(), 0);
    const got = items.reduce((n, i) => n + i.getReceivedBytes(), 0);
    const win = this.windowManager && [...this.windowManager.windows.values()][0]?.window;
    if (win && !win.isDestroyed()) win.setProgressBar(items.length ? (total > 0 ? got / total : 2) : -1);
  }

  // A download is not a page: put the tab back to what it showed before
  releaseTab(webContents) {
    if (!webContents || !this.windowManager) return;
    for (const { tabController } of this.windowManager.windows.values()) {
      const tab = tabController.tabs.find(t => t.view && t.view.webContents === webContents);
      if (tab) setImmediate(() => tabController.afterDownloadStarted(tab));
    }
  }

  // Saved list, with the latest progress of downloads still running
  list() {
    return storageManager.getDownloads().map(d => (this.live.has(d.id) ? { ...d, ...this.live.get(d.id).record } : d));
  }

  // The page can only open files this browser downloaded
  isKnownFile(filePath) {
    return storageManager.getDownloads().some(d => d.savePath === filePath);
  }

  pauseDownload(id) {
    const item = this.activeDownloads.get(id);
    // canResume() is false for a running download, so it must not be asked here
    if (item && !item.isPaused()) {
      item.pause();
      this.live.get(id)?.changed();
      return true;
    }
    return false;
  }

  resumeDownload(id) {
    const item = this.activeDownloads.get(id);
    if (item && (item.isPaused() || item.canResume())) {
      item.resume();
      this.live.get(id)?.changed();
      return true;
    }
    return false;
  }

  cancelDownload(id) {
    const item = this.activeDownloads.get(id);
    if (item) {
      item.cancel();
      return true;
    }
    return false;
  }

  async openFile(filePath) {
    if (!filePath || !this.isKnownFile(filePath)) return false;
    try {
      const res = await shell.openPath(filePath);
      return res === '';
    } catch (e) {
      console.error('Failed to open file:', e);
      return false;
    }
  }

  showInFolder(filePath) {
    if (!filePath || !this.isKnownFile(filePath) || !fs.existsSync(filePath)) return false;
    try {
      shell.showItemInFolder(filePath);
      return true;
    } catch (e) {
      console.error('Failed to show in folder:', e);
      return false;
    }
  }

  notifyRenderer(channel, data, onlyFor = null) {
    if (!this.windowManager) return;
    if (!onlyFor) return this.windowManager.broadcast(channel, data);
    for (const { window, tabController } of this.windowManager.windows.values()) {
      if (tabController.tabs.some(t => t.view && t.view.webContents === onlyFor)) tabController.send(channel, data);
    }
  }
}

module.exports = new DownloadController();
