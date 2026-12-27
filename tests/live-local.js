/* Opens sites running on this computer in the real app. Run with: npm run test:local */
const path = require('path'), fs = require('fs'), http = require('http'), https = require('https'), os = require('os');
const dir = process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-local-'));
const { app } = require('electron');
app.commandLine.appendSwitch('use-mock-keychain'); // never touch the real Keychain from a test
app.setPath('userData', path.join(dir, 'ud'));
const root = path.join(__dirname, '..');
const wm = require(path.join(root, 'electron/window-manager.js'));
const { createServer, listen } = require(path.join(root, 'scripts/serve.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { try { const v = await f(); if (v) return v; } catch (e) { /* not yet */ } } return false; };
let pass = 0, fail = 0;
const ok = (name, good, extra = '') => { good ? pass++ : fail++; console.log((good ? 'ok   ' : 'FAIL ') + name, good ? '' : JSON.stringify(extra)); };
// A certificate made for this run only (needs openssl)
require('child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' });
const KEY = fs.readFileSync(path.join(dir, 'k.pem')), CERT = fs.readFileSync(path.join(dir, 'c.pem'));
const page = '<title>Dev</title><script src="/ads.js"></script><div class="ad-banner" id="b" style="height:50px">mine</div>';
const answer = (q, r) => { const js = q.url.endsWith('.js'); r.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html' }); r.end(js ? 'window.ad=1' : page); };
require(path.join(root, 'main.js'));
setTimeout(() => { console.log('FAIL took too long'); app.exit(1); }, 60000);
app.whenReady().then(async () => {
  try {
    const { window: w, tabController: tc } = await until(() => [...wm.windows.values()][0]);
    const js = c => w.webContents.executeJavaScript(c, true);
    await until(() => js('State.tabs.length > 0')); await sleep(600);
    const T = () => tc.getActiveTab(), P = c => T().view.webContents.executeJavaScript(c, true);
    const text = () => P('document.body.innerText'), press = label => P(`[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(label)}).click()`).catch(() => {});
    const open = u => js(`Omnibox.navigateToUrl(${JSON.stringify(u)})`);
    const shot = async name => { if (process.env.SHOTS_DIR) fs.writeFileSync(path.join(process.env.SHOTS_DIR, `local-${name}.png`), (await T().view.webContents.capturePage()).toPNG()); };
    const a = http.createServer(answer), port = await listen(a, 0, '127.0.0.1');

    await open(`:${port}/?utm_source=x&id=1`);
    ok('":port" opens localhost', await until(() => T().title === 'Dev' && T().url === `http://localhost:${port}/?utm_source=x&id=1`), T().url);
    await sleep(700); ok('your own page is not changed by Shields', await P('window.ad === 1 && document.getElementById("b").offsetHeight === 50'));
    await js('IpcClient.saveSettings({ shieldsOnLocalSites: true })'); await open(`localhost:${port}/?utm_source=x&id=2`);
    ok('unless you turn Shields on for it', await until(async () => T().url === `http://localhost:${port}/?id=2` && await P('document.getElementById("b").offsetHeight === 0')), T().url);
    await js('IpcClient.saveSettings({ shieldsOnLocalSites: false })');
    ok('shown as a site on this computer', await js(`IpcClient.getSecurityStatus('http://localhost:${port}/').then(s => s.type)`) === 'local');

    const later = createServer({}), free = await listen(http.createServer().on('listening', function () { setTimeout(() => this.close(), 50); }), 0, '127.0.0.1'); await sleep(200);
    await open(`localhost:${free}`);
    ok('says that nothing is running', await until(async () => (await text()).includes(`Nothing is running at localhost:${free}`))); await shot('waiting');
    await listen(later, free, '127.0.0.1', 0);
    ok('opens by itself when the server starts', await until(() => !T().isError && T().title === 'Your local server works', 6000), T().title);

    const s = https.createServer({ key: KEY, cert: CERT }, answer), sp = await listen(s, 0, '127.0.0.1');
    await open(`https://localhost:${sp}`);
    ok('a self-made certificate is explained', await until(async () => (await text()).includes('This certificate is not trusted'))); await shot('certificate');
    await press('Open anyway'); ok('and can be accepted', await until(async () => !T().isError && T().title === 'Dev' && await P('window.ad === 1')), T().title);
    ok('but is not shown as secure', await js(`IpcClient.getSecurityStatus('https://localhost:${sp}/').then(s => s.type)`) === 'untrusted');
    await open(`http://localhost:${sp}`);
    ok('http to an https site offers https', await until(async () => (await text()).includes('may need https://')));
    await press('Open with https://'); ok('and opens it', await until(() => !T().isError && T().url === `https://localhost:${sp}/`), T().url);
    await open(`https://localhost:${port}`);
    ok('https to an http site offers http', await until(async () => (await text()).includes('may need http://')));
    await press('Open with http://'); ok('and opens it', await until(() => !T().isError && T().url === `http://localhost:${port}/`), T().url);

    const site = path.join(dir, 'site'); fs.mkdirSync(site); fs.writeFileSync(path.join(site, 'index.html'), '<title>One</title>');
    const folder = createServer({ root: site }), fp = await listen(folder, 0, '127.0.0.1');
    await open(`localhost:${fp}`); await until(() => T().title === 'One'); await sleep(700);
    fs.writeFileSync(path.join(site, 'index.html'), '<title>Two</title>');
    ok('the page reloads when a file changes', await until(() => T().title === 'Two'), T().title);
  } catch (e) { ok('ran to the end', false, String(e.stack || e)); }
  console.log(`PASS ${pass} FAIL ${fail}`);
  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(fail ? 1 : 0);
});
