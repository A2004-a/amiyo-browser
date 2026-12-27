const electron = require('electron');

// "node main.js" (for example the Run button in VS Code): start Electron instead
if (typeof electron === 'string') {
  const env = { ...process.env };
  for (const name of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'VSCODE_INSPECTOR_OPTIONS']) delete env[name];
  require('child_process')
    .spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env, cwd: __dirname })
    .on('exit', code => process.exit(code || 0));
} else {
  start(electron);
}

function start({ app, BrowserWindow, nativeTheme }) {
  const fs = require('fs');
  const path = require('path');
  const { pathToFileURL } = require('url');

  // macOS ties a Keychain entry, which is named after the app, to one build. Run from source
  // this is another program than the installed app, so it needs an entry of its own.
  app.setName(app.isPackaged ? 'AETHER Browser' : 'AETHER Browser Dev');
  if (!app.isPackaged && process.platform === 'darwin' && !app.commandLine.hasSwitch('user-data-dir') && app.getPath('userData') === path.join(app.getPath('appData'), 'Electron')) {
    app.setPath('userData', path.join(app.getPath('appData'), 'AETHER Browser')); // same profile folder as before
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    app.setPath('userData', path.join(process.env.APPDATA, 'AETHER Browser'));
  }

  const storageManager = require('./electron/storage-manager');
  const settings = storageManager.getSettings();
  const testMode = process.argv.includes('--test-mode');

  // Chromium's own defaults are tuned per device, so only switch what we have a reason to
  if (settings.hardwareAcceleration === false || process.env.AETHER_DISABLE_GPU === '1') app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-features', 'InterestCohort');

  const urlsFrom = argv => argv.slice(1)
    .filter(a => !a.startsWith('-') && a !== '.')
    .map(a => (/^https?:\/\//i.test(a) ? a : (/\.(html?|pdf|svg|txt)$/i.test(a) && fs.existsSync(a) ? pathToFileURL(path.resolve(a)).href : null)))
    .filter(Boolean);

  // One browser per profile: two at once would overwrite each other's data
  if (!testMode && !app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  const windowManager = require('./electron/window-manager');
  const menuManager = require('./electron/menu-manager');
  const shieldsController = require('./electron/shields-controller');
  const proxyController = require('./electron/proxy-controller');
  const { registerIpcHandlers } = require('./electron/ipc-handlers');
  const filterLists = require('./electron/filter-lists');
  const extensionController = require('./electron/extension-controller');
  const mcpServer = require('./electron/mcp-server');
  const updates = require('./electron/update-check');

  const waiting = urlsFrom(process.argv); // links that arrive before the first window
  const open = url => (app.isReady() && windowManager.windows.size ? windowManager.openUrl(url) : waiting.push(url));
  app.on('open-url', (event, url) => { event.preventDefault(); open(url); });
  app.on('open-file', (event, file) => { event.preventDefault(); open(pathToFileURL(file).href); });
  app.on('second-instance', (event, argv) => {
    const urls = urlsFrom(argv);
    if (urls.length) urls.forEach(open);
    else if (!windowManager.windows.size) windowManager.createWindow(false);
    else {
      const { window } = [...windowManager.windows.values()].pop();
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  // Self-made certificates are common on local sites. Only one the user accepted is let through.
app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
  if (!require('./electron/local-sites').acceptCertificate(url, certificate)) return callback(false);
  event.preventDefault();
  callback(true);
});

app.whenReady().then(() => {
    nativeTheme.themeSource = ['light', 'system'].includes(settings.theme) ? settings.theme : 'dark';
    storageManager.migrateSecrets();
    shieldsController.init(settings);
    registerIpcHandlers();
    menuManager.setupAppMenu(windowManager);
    proxyController.start().catch(e => console.error('Proxy setup failed:', e.message));

    const win = windowManager.createWindow(false, { urls: waiting.splice(0) });

    mcpServer.onChange = status => windowManager.broadcast('mcp-changed', status);
    if (!testMode) {
      const report = name => e => console.error(`${name}:`, e.message);
      filterLists.start().catch(report('Filter lists'));
      extensionController.start().catch(report('Extensions'));
      mcpServer.apply().catch(report('AI Connections'));
      if (app.isPackaged && settings.updateNotice !== false) {
        setTimeout(() => updates.check().then(r => { if (r.newer) windowManager.broadcast('update-available', { latest: r.latest, url: r.url }); }), 20000).unref();
      }
    }

    if (testMode) {
      const finish = () => {
        console.log('✔ [TEST MODE] Browser window and shell loaded successfully!');
        setTimeout(() => app.quit(), 500);
      };
      if (win.webContents.isLoading()) win.webContents.once('did-finish-load', finish);
      else finish();
    }

    app.on('activate', () => {
      if (!windowManager.windows.size) windowManager.createWindow(false);
    });
  });

  app.on('before-quit', () => windowManager.prepareToQuit());
  app.on('will-quit', () => storageManager.flush());
  // On a Mac the app stays open without windows
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
    else windowManager.isQuitting = false;
  });

  process.on('unhandledRejection', reason => console.error('Unhandled rejection:', reason));
}
