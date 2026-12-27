/* Opens the Android app's home page in Chromium with a stand-in for the phone side. Run with: npm run test:android */
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, session } = require('electron');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-android-'));
app.setPath('userData', dir);
app.commandLine.appendSwitch('use-mock-keychain');
const page = path.join(__dirname, '../android/app/src/main/assets/www/index.html');
let fail = 0, pass = 0;
const ok = (name, good, extra = '') => { good ? pass++ : fail++; console.log((good ? 'ok   ' : 'FAIL ') + name, good ? '' : JSON.stringify(extra)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const evil = `"><img src=x onerror="window.pwned=1">'`;
fs.writeFileSync(path.join(dir, 'bridge.js'), `
  const lists = { history: [{ title: ${JSON.stringify(evil)}, url: 'https://example.com/?a=' + ${JSON.stringify(evil)}, time: 1 }, { title: 'Two', url: 'https://example.org/', time: 1 }], bookmarks: [] };
  window.calls = [];
  const log = name => (...a) => { window.calls.push([name, ...a]); };
  window.AetherAndroid = {
    getList: n => JSON.stringify(lists[n]), setList: (n, j) => { lists[n] = JSON.parse(j); },
    getBlockedCount: () => 1234, isShieldsEnabled: () => window.shields !== false, setShieldsEnabled: v => { window.shields = v; },
    getLastPage: () => JSON.stringify({ title: 'Solar', url: 'https://example.com/solar' }),
    getReaderArticle: () => JSON.stringify({ title: 'Solar <b>report</b>', url: 'https://example.com/solar', parts: [{ tag: 'p', text: 'First ' + ${JSON.stringify(evil)} }, { tag: 'li', text: 'Point' }] }),
    getVersionName: () => '1.0.0', getVersionCode: () => 1, showToast: log('toast'), copyToClipboard: log('copy'),
    sharePage: log('share'), setSearchEngine: log('engine'), clearBrowsingData: log('clear'), openDownloads: log('downloads')
  };
  window.confirm = () => window.sayYes === true;`);
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) && !/api\.github\.com|gstatic\.com/.test(d.url) }));
  const w = new BrowserWindow({ show: false, width: 400, height: 860, webPreferences: { preload: path.join(dir, 'bridge.js'), contextIsolation: false, sandbox: true } });
  const errors = [];
  w.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  const js = c => w.webContents.executeJavaScript(c, true);
  const go = async hash => { await js(`navigateTo('#${hash}')`); await sleep(80); return js(`document.querySelector('.view-section.active').id`); };
  const shot = async name => { if (process.env.SHOTS_DIR) { fs.writeFileSync(path.join(process.env.SHOTS_DIR, `android-${name}.png`), (await w.webContents.capturePage()).toPNG()); } };
  try {
    await w.loadFile(page);
    ok('blocked count comes from the app', await js(`document.getElementById('stats-trackers-val').textContent`) === '1,234');
    await shot('home');
    for (const v of ['notes', 'passwords', 'share', 'diagnostics', 'history', 'bookmarks', 'settings', 'downloads', 'reader']) ok(`${v} page opens`, await go(v) === `view-${v}`);
    ok('no VPN or AI page is left', await js(`!/VPN|AETHER Intelligence|Kyber/i.test([...document.querySelectorAll('section, .cp-modal-card, #customize-modal')].map(e => e.textContent).join())`));

    await go('reader');
    ok('reader shows the article', await js(`document.getElementById('reader-article-title').textContent === 'Solar <b>report</b>' && document.getElementById('reader-article-body').children.length === 2`));
    await shot('reader');
    await go('history');
    ok('history lists both pages', await js(`document.querySelectorAll('#history-list .list-item').length`) === 2);
    ok('page titles cannot run code', await js(`!window.pwned && !document.querySelector('#history-list img')`));
    await js('deleteHistoryItem(0)'); ok('a history entry can be deleted', await js(`JSON.parse(AetherAndroid.getList('history')).length`) === 1);
    await js('window.sayYes = true; clearAllHistory()');
    ok('clearing also asks the app to clear cookies', await js(`calls.some(c => c[0] === 'clear') && JSON.parse(AetherAndroid.getList('history')).length === 0`));
    await js('window.sayYes = false');

    await go('bookmarks'); ok('bookmarks start empty', await js(`document.getElementById('bookmarks-list').textContent.includes('No bookmarks yet')`));
    await js(`localStorage.setItem('aether_bookmarks', JSON.stringify([{title:'Old',url:'https://old.example/'}])); loadBookmarksView()`);
    ok('bookmarks from version 1.3 are kept', await js(`JSON.parse(AetherAndroid.getList('bookmarks'))[0].title === 'Old' && !localStorage.getItem('aether_bookmarks')`));

    await go('share');
    ok('QR code is for the last page', await js(`document.getElementById('share-qr-input').value`) === 'https://example.com/solar');
    ok('QR code is drawn', await js(`(() => { const c = document.getElementById('qr-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n / (d.length / 4); })()`) > 0.2);
    await shot('qr');
    await go('passwords');
    const seen = new Set(); for (let i = 0; i < 20; i++) { await js('generatePasswordAction()'); seen.add(await js(`document.getElementById('pwd-generated-text').textContent`)); }
    ok('passwords are 16 characters and never repeat', seen.size === 20 && [...seen].every(p => p.length === 16));
    await shot('password');

    await go('settings');
    await js(`document.getElementById('shields-toggle-checkbox').closest('.list-item').click()`);
    ok('shields switch turns off', await js(`window.shields === false && !document.getElementById('shields-toggle-checkbox').checked`));
    await js('toggleShieldsSetting()'); ok('and on again', await js(`window.shields === true && document.getElementById('shields-toggle-checkbox').checked`));
    ok('version comes from the app', (await js(`document.getElementById('app-version-label').textContent`)).includes('1.0.0'));
    await js('checkForUpdates()'); const upd = await js(`document.getElementById('app-update-status').textContent`);
    ok('update check answers', /is available|Could not check/.test(upd), upd); console.log('     update check said:', upd);
    await shot('settings');
    await go('diagnostics'); await js('runDiagnostics()'); const ping = await js(`document.getElementById('diag-ping-val').textContent`);
    ok('connection test gives a real answer', /^\d+ ms$|No connection/.test(ping), ping); console.log('     response time:', ping);
    await go('newtab'); await js('openCommandPaletteModal()'); ok('command palette lists commands', await js(`document.querySelectorAll('#cp-modal-results .cp-item').length`) >= 14);
    await js('closeCommandPaletteModal(); clipCurrentPageToNotes()'); ok('clip saves the last page', await js(`getStoredNotes()[0].body.includes('example.com/solar')`));
    const real = errors.filter(e => !/ERR_BLOCKED_BY_CLIENT|ERR_INTERNET|ERR_NAME|status of 403/.test(e)); ok('no script errors', real.length === 0, real);
  } catch (e) { ok('ran to the end', false, String(e)); }
  console.log(`\n${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
});
app.on('quit', () => fs.rmSync(dir, { recursive: true, force: true }));
