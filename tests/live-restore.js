/* Kills the real app and starts it again, to check that open tabs survive. Run with: npm run test:restore */
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const root = path.join(__dirname, '..');

if (process.versions.electron) {
  const { app } = require('electron'), dir = process.env.AETHER_DATA_DIR, base = process.env.BASE, J = JSON.stringify;
  app.commandLine.appendSwitch('use-mock-keychain');
  app.setPath('userData', path.join(dir, 'ud'));
  const wm = require(path.join(root, 'electron/window-manager.js'));
  require(path.join(root, 'main.js'));
  const until = async f => { for (let i = 0; i < 160; i++) { try { const v = await f(); if (v) return v; } catch (e) { } await sleep(50); } return false; };
  app.whenReady().then(async () => {
    const { window: w, tabController: tc } = await until(() => [...wm.windows.values()][0]);
    const js = c => w.webContents.executeJavaScript(c, true);
    await until(() => js('State.tabs.length>0 && !!document.getElementById("security-badge")')); await sleep(600);
    if (process.env.PHASE === 'open') {
      tc.navigateTab(tc.activeTabId, base + '/one'); await until(() => tc.getActiveTab().title === 'one');
      const two = tc.createTab(base + '/two'); await until(() => two.title === 'two');
      const three = tc.createTab(base + '/three', { active: false }); await until(() => three.title === 'three');
      tc.createGroup({ title: 'Work', color: 'red', tabIds: [three.id] });
    }
    if (process.env.PHASE === 'click') { await until(() => js('!!document.getElementById("restore-notice")')); await js('document.getElementById("restore-notice").click()'); await sleep(800); }
    const notice = await js('document.getElementById("restore-notice")?.textContent||""');
    console.log('STATE ' + J({ notice, active: tc.getActiveTab().title, tabs: tc.tabs.map(t => [t.title, t.isSuspended, tc.groups.get(t.groupId)?.title || '']) }));
    await sleep(6500); // long enough for the backup
    if (process.env.END === 'kill') process.kill(process.pid, 'SIGKILL'); else app.quit();
  });
} else {
  const { spawn } = require('child_process');
  let fail = 0, pass = 0;
  const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + n, c ? '' : JSON.stringify(x)); };
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<title>${q.url.slice(1)}</title>x`); }).listen(0, '127.0.0.1', async () => {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const run = (dir, PHASE, END) => new Promise(done => {
      const env = { ...process.env, AETHER_DATA_DIR: dir, BASE: base, PHASE, END }; delete env.ELECTRON_RUN_AS_NODE;
      const p = spawn(require('electron'), [__filename], { env, stdio: ['ignore', 'pipe', 'ignore'] }); let out = '';
      p.stdout.on('data', d => { out += d; }); const t = setTimeout(() => p.kill('SIGKILL'), 30000);
      p.on('close', () => { clearTimeout(t); done(JSON.parse((out.match(/STATE (.*)/) || [0, '{"tabs":[]}'])[1])); });
    });
    const fresh = restore => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-restore-')); fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ restoreTabsOnStartup: restore })); return d; };
    const names = s => s.tabs.map(t => t[0]).join();
    await Promise.all([
      (async () => {
        const d = fresh(true); await run(d, 'open', 'kill'); let s = await run(d, '', 'quit');
        ok('tabs come back after a crash', names(s) === 'one,two,three', s);
        ok('the open tab is open again', s.active === 'two', s);
        ok('other tabs wait until opened', s.tabs[0]?.[1] && !s.tabs[1]?.[1] && s.tabs[2]?.[1], s);
        ok('tab group comes back', s.tabs[2]?.[2] === 'Work', s);
        s = await run(d, '', 'quit'); ok('tabs come back after a normal quit', names(s) === 'one,two,three' && s.active === 'two' && !s.notice, s);
      })(),
      (async () => {
        const d = fresh(false); await run(d, 'open', 'kill'); let s = await run(d, 'click', 'quit');
        ok('with restore off, the button brings crashed tabs back', /one,two,three/.test(names(s)) && s.active === 'two', s);
        s = await run(d, '', 'quit'); ok('no offer after a normal quit', !s.notice && s.tabs.length === 1, s);
      })()
    ]);
    console.log('PASS', pass, 'FAIL', fail); srv.close(); process.exit(fail ? 1 : 0);
  });
}
