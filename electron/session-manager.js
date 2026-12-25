const path = require('path');
const { session } = require('electron');
const downloadController = require('./download-controller');
const permissionController = require('./permission-controller');
const shieldsController = require('./shields-controller');
const proxyController = require('./proxy-controller');

class SessionManager {
  constructor() {
    this.privateSessions = new Map();
    this.defaultReady = false;
  }

  setup(ses, isPrivate) {
    // Sites should see an ordinary Chromium browser: Google and others refuse to sign in to "Electron"
    ses.setUserAgent(ses.getUserAgent().replace(/\s(AETHER ?Browser(?: ?Dev)?|amiyo-browser|Electron)\/\S+/gi, ''));
    permissionController.setupSession(ses, isPrivate);
    shieldsController.attachToSession(ses);
    proxyController.applyTo(ses).catch(e => console.error('Proxy setup failed:', e.message));
    ses.on('will-download', (event, item, webContents) => downloadController.handleDownloadItem(event, item, webContents, isPrivate));
    ses.setSpellCheckerEnabled(true);
  }

  initDefaultSession() {
    if (!this.defaultReady) {
      this.defaultReady = true; // once, however many windows are opened
      this.setup(session.defaultSession, false);
      session.defaultSession.registerPreloadScript({ type: 'frame', id: 'aether-logins', filePath: path.join(__dirname, 'page-preload.js') });
    }
    return session.defaultSession;
  }

  // Tabs opened by AI tools: own cookies, kept in memory only, never the user's logins
  aiSession() {
    if (!this._ai) {
      this._ai = session.fromPartition('ai-tabs');
      this.setup(this._ai, true);
    }
    return this._ai;
  }

  createPrivateSession(windowId) {
    // No "persist:" prefix: everything stays in memory
    const privSession = session.fromPartition(`private-session-${windowId}-${Date.now()}`, { cache: false });
    this.setup(privSession, true);
    this.privateSessions.set(windowId, privSession);
    return privSession;
  }

  destroyPrivateSession(windowId) {
    const privSession = this.privateSessions.get(windowId);
    if (privSession) {
      shieldsController.detachFromSession?.(privSession);
      proxyController.forget(privSession);
      permissionController.temporary?.delete(privSession);
      privSession.clearStorageData();
      this.privateSessions.delete(windowId);
    }
  }
}

module.exports = new SessionManager();
