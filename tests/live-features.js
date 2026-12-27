/* Drives features the other suites do not cover, in the real app. Run with: npm run test:features */
const path = require('path'), fs = require('fs'), http = require('http'), os = require('os');
const appdir = path.join(__dirname, '..'), out = process.env.SHOTS_DIR;
if (!process.env.AETHER_DATA_DIR) process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-features-'));
const dir = process.env.AETHER_DATA_DIR, dl = path.join(dir, 'dl');
fs.mkdirSync(dl, { recursive: true });
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ downloadPath: dl, askBeforeDownload: false, shieldsOnLocalSites: true }));
const { app, clipboard } = require('electron');
app.commandLine.appendSwitch('use-mock-keychain'); // never touch the real Keychain from a test
app.setPath('userData', path.join(dir, 'ud'));
const wm = require(path.join(appdir, 'electron/window-manager.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const e = Date.now() + ms; while (Date.now() < e) { try { const v = await f(); if (v) return v; } catch (x) { } await sleep(50); } return false; };
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + n, c ? '' : (typeof x === 'string' ? x : JSON.stringify(x))); };
const step = async (n, f) => { try { await Promise.race([f(), sleep(12000).then(() => { throw new Error('took over 12 s'); })]); } catch (e) { ok(n, false, String(e.message || e).slice(0, 200)); } };
const seen = [];
const long = '<p>Solar panels turn sunlight into power. The city of Oslo tested them in winter and found good results. Costs fell by half in ten years.</p>'.repeat(12);
const pages = {
  '/': '<title>Home</title><h1>Home</h1><a id=a href="/two">two</a>',
  '/two': '<title>Two</title><h1>Two</h1>two',
  '/article': '<title>Solar report</title><article><h1>Solar report</h1>' + long + '</article>',
  '/evil': '<title>&lt;img src=x onerror="window.pwned=1"&gt;</title>evil',
  '/form': '<title>Form</title><input id=i>',
  '/dark': '<title>Dark</title><body style="height:3000px">tall'
};
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0]; seen.push({ u, h: q.headers });
  if (u === '/file.bin') { r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="report.bin"', 'content-length': 50000 }); return r.end(Buffer.alloc(50000, 1)); }
  if (u === '/slow.bin') { r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="slow.bin"', 'content-length': 4000000 }); let n = 0; const t = setInterval(() => { if (n++ >= 40 || r.destroyed) { clearInterval(t); return r.end(); } r.write(Buffer.alloc(100000, 2)); }, 150); return; }
  r.writeHead(pages[u] ? 200 : 404, { 'content-type': 'text/html' }); r.end(pages[u] || 'nf');
}).listen(0, '127.0.0.1');
require(path.join(appdir, 'main.js'));
process.on('unhandledRejection', e => console.log('UNHANDLED', e));
app.whenReady().then(async () => {
  try {
    const info = await until(() => [...wm.windows.values()][0]); const { window: w, tabController: tc } = info;
    const errs = []; w.webContents.on('console-message', e => { if (e.level === 'error' || e.level === 'warning') errs.push(e.message); });
    const js = c => w.webContents.executeJavaScript(c, true);
    await until(() => js('State.tabs.length>0 && !!document.querySelector("#newtab-search-input")')); await sleep(800);
    const base = 'http://127.0.0.1:' + srv.address().port, J = JSON.stringify;
    const T = () => tc.getActiveTab(), P = c => T().view.webContents.executeJavaScript(c, true);
    const go = async (p, t) => { tc.navigateTab(tc.activeTabId, base + p); return until(() => T().title === t && !T().isLoading); };
    const open = async (p, t) => { await js(`aetherAPI.tabs.create(${J(base + p)},{active:true})`); return until(() => T().title === t); };
    const shot = async n => { if (out) fs.writeFileSync(path.join(out, n + '.png'), (await w.webContents.capturePage()).resize({ width: 1200 }).toPNG()); };
    await go('/', 'Home');

    await step('download', async () => {
      await js(`aetherAPI.tabs.navigate(State.activeTabId, ${J(base + '/file.bin')})`);
      ok('download saves the whole file', await until(() => fs.existsSync(dl + '/report.bin') && fs.statSync(dl + '/report.bin').size === 50000), fs.readdirSync(dl));
      ok('download listed as completed', await until(() => js('aetherAPI.downloads.get().then(d=>d.some(x=>/report/.test(x.filename||x.fileName)&&x.state==="completed"))')), await js('aetherAPI.downloads.get()'));
      await js(`aetherAPI.tabs.navigate(State.activeTabId, ${J(base + '/file.bin')})`);
      ok('second download keeps the first file', await until(() => fs.readdirSync(dl).filter(f => /report/.test(f)).length === 2), fs.readdirSync(dl));
      await js(`aetherAPI.tabs.navigate(State.activeTabId, ${J(base + '/slow.bin')})`);
      const id = await until(() => js('aetherAPI.downloads.get().then(d=>(d.find(x=>/slow/.test(x.filename||x.fileName)&&!/completed/.test(x.state))||{}).id)'));
      ok('tab returns to its page while a file downloads', await until(() => T().title === 'Home' && !T().isLoading && T().url === base + '/', 2000), T().title + ' ' + T().url);
      tc.navigateTab(tc.activeTabId, 'aether://downloads'); await until(() => js('!!document.querySelector(".pause-btn")'));
      await js('document.querySelector(".pause-btn").click()'); ok('Pause button works', await until(() => js('document.querySelector(".pause-btn")?.textContent==="Resume" && /Paused/.test(document.querySelector(".download-status").textContent)')), await js('document.querySelector("#dl-list").innerText')); await shot('paused');
      const at = (await js('aetherAPI.downloads.get()')).find(x => x.id === id).receivedBytes; await sleep(700);
      ok('nothing arrives while paused', (await js('aetherAPI.downloads.get()')).find(x => x.id === id).receivedBytes - at < 400000);
      await js('document.querySelector(".pause-btn").click()'); ok('Resume button works', await until(() => js('document.querySelector(".pause-btn")?.textContent==="Pause"')));
      await js(`aetherAPI.downloads.pause(${J(id)})`); ok('download pauses', await until(() => js(`aetherAPI.downloads.get().then(d=>{const x=d.find(x=>x.id===${J(id)});return x.state==="paused"||x.isPaused||x.paused})`)), await js('aetherAPI.downloads.get()'));
      await js(`aetherAPI.downloads.resume(${J(id)})`); await sleep(200);
      await js(`aetherAPI.downloads.cancel(${J(id)})`); ok('download cancels', await until(() => js(`aetherAPI.downloads.get().then(d=>{const x=d.find(x=>x.id===${J(id)});return !x||/cancel/.test(x.state)})`)));
      ok('cancelled download can be tried again', await until(() => js('!!document.querySelector(".retry-btn")')));
      const n = tc.tabs.length; await js(`aetherAPI.tabs.create(${J(base + '/file.bin')},{active:true})`); await sleep(900);
      ok('a tab opened only for a download closes itself', tc.tabs.length === n, tc.tabs.map(t => t.title)); await go('/', 'Home');
    });

    await step('tabs', async () => {
      await open('/two', 'Two'); const two = tc.activeTabId;
      await js(`aetherAPI.tabs.duplicate(${J(two)})`); ok('duplicate tab', await until(() => tc.tabs.length === 3 && T().title === 'Two'), tc.tabs.length);
      await js(`aetherAPI.tabs.pin(${J(two)},true)`); ok('pin moves tab to the front', await until(() => tc.tabs[0].id === two && tc.tabs[0].isPinned), tc.tabs.map(t => t.title + t.isPinned));
      await js(`aetherAPI.tabs.mute(${J(two)},true)`); ok('mute', await until(() => tc.tabs.find(t => t.id === two).view.webContents.isAudioMuted()));
      await js(`aetherAPI.tabs.pin(${J(two)},false)`); await until(() => !tc.getTab(two).isLoading); await js(`aetherAPI.tabs.suspend(${J(two)})`); ok('tab sleeps', await until(() => js(`State.tabs.find(t=>t.id===${J(two)}).isSuspended`)));
      await js(`aetherAPI.tabs.switch(${J(two)})`); ok('sleeping tab wakes with its page', await until(() => T().id === two && T().view && T().view.webContents.getURL() === base + '/two'), T().url);
      ok('waking keeps mute', T().view.webContents.isAudioMuted()); await js(`aetherAPI.tabs.pin(${J(two)},true)`);
      const g = await js(`aetherAPI.tabs.createGroup({title:'<b>Work</b>',color:'blue',tabIds:[State.tabs[1].id]})`);
      ok('tab group shown', await until(() => js('document.body.innerText.includes("<b>Work</b>")')), g);
      ok('no empty tab icons', await until(() => js('[...document.querySelectorAll(".browser-tab .tab-favicon")].every(e=>e.querySelector("svg")||e.querySelector("img")?.naturalWidth>0)')), await js('[...document.querySelectorAll(".browser-tab .tab-favicon")].map(e=>e.innerHTML.slice(0,80))'));
      await shot('groups');
      const keep = tc.tabs[1].id; await js(`aetherAPI.tabs.closeOther(${J(keep)})`); await sleep(300);
      ok('close others keeps pinned tabs', tc.tabs.some(t => t.id === two) && tc.tabs.some(t => t.id === keep) && tc.tabs.length === 2, tc.tabs.map(t => t.title));
      await js(`aetherAPI.tabs.pin(${J(two)},false)`);
    });

    await step('split', async () => {
      const [a, b] = tc.tabs.map(t => t.id); await js(`aetherAPI.tabs.switch(${J(a)})`); await js(`aetherAPI.tabs.setSplit(${J(b)})`); await sleep(500);
      const r = tc.tabs.slice(0, 2).map(t => t.view.getBounds());
      ok('split shows both pages side by side', r[0].width > 200 && r[1].width > 200 && (r[0].x + r[0].width <= r[1].x + 1 || r[1].x + r[1].width <= r[0].x + 1), r); await shot('split');
      await js('aetherAPI.tabs.closeSplit()'); await sleep(300); ok('split closes', T().view.getBounds().width > r[0].width * 1.5, T().view.getBounds());
    });

    await step('zoom', async () => {
      await go('/', 'Home'); await js(`aetherAPI.zoom.set(State.activeTabId,1.5)`); await sleep(200);
      await go('/two', 'Two'); await sleep(200); ok('zoom kept on the same site', Math.abs(T().view.webContents.getZoomFactor() - 1.5) < 0.01, T().view.webContents.getZoomFactor());
      await js(`aetherAPI.zoom.set(State.activeTabId,1)`);
    });

    await step('bookmarks', async () => {
      await js(`aetherAPI.bookmarks.add({title:'A & <i>B</i>',url:'https://b.test/?a=1&b=2'})`);
      const h = await js('aetherAPI.bookmarks.exportHtml()'); const html = typeof h === 'string' ? h : h.html || h.data || '';
      ok('bookmark export is escaped', /A &amp; &lt;i&gt;B/.test(html) && html.includes('a=1&amp;b=2'), html.slice(0, 300));
      await js(`aetherAPI.bookmarks.get().then(b=>Promise.all(b.filter(x=>x.url.includes('b.test')).map(x=>aetherAPI.bookmarks.remove(x.id))))`);
      await js(`aetherAPI.bookmarks.importHtml(${J(html)})`);
      const b = (await js('aetherAPI.bookmarks.get()')).find(x => x.url.includes('b.test'));
      ok('bookmark import restores title and address', b && b.title === 'A & <i>B</i>' && b.url === 'https://b.test/?a=1&b=2', b || 'missing');
      await js(`aetherAPI.bookmarks.importHtml('<DL><DT><A HREF="javascript:alert(1)">x</A></DL>')`);
      ok('javascript: bookmarks refused', !(await js('aetherAPI.bookmarks.get()')).some(x => /^javascript/.test(x.url)));
    });

    await step('titles', async () => {
      await go('/evil', '<img src=x onerror="window.pwned=1">');
      await js(`aetherAPI.bookmarks.add({title:State.tabs.find(t=>t.id===State.activeTabId).title,url:${J(base + '/evil')}})`);
      await js(`aetherAPI.readingList.add({title:'<img src=x onerror="window.pwned=1">',url:${J(base + '/evil')}})`);
      for (const c of ['App.openTabSearch()', 'App.closeModal()', 'App.openReadingList()', 'App.closeModal()', 'App.openTaskManager()', 'App.closeModal()', 'App.openShareSheet()', 'App.closeModal()', 'App.openWebCapture()', 'App.closeModal()']) { await js(c); await sleep(200); }
      for (const p of ['history', 'bookmarks', 'downloads', 'settings']) { tc.navigateTab(tc.activeTabId, 'aether://' + p); await sleep(350); await shot('page-' + p); }
      ok('a hostile page title never runs as code', !(await js('window.pwned')));
    });

    await step('reader', async () => {
      await go('/article', 'Solar report');
      const s = await js('aetherAPI.ai.summarize(State.activeTabId)'); const st = J(s);
      ok('built-in summary uses the page', /solar|oslo|sunlight/i.test(st), st.slice(0, 300));
      const c = await js(`aetherAPI.ai.getPageContent(State.activeTabId).then(p=>aetherAPI.ai.chat({message:'Which city tested the panels?',pageContext:p}))`);
      ok('built-in answer finds the fact', /oslo/i.test(J(c)), J(c).slice(0, 300));
      const cap = await js('aetherAPI.capture.viewport(State.activeTabId)'); ok('screenshot has an image', /^data:image\/jpeg/.test(cap.dataUrl) && cap.dataUrl.length > 3000, J(cap).slice(0, 120));
      await go('/dark', 'Dark'); await js('App.openWebCapture()'); await until(() => js('!!document.getElementById("cap-full-btn")')); await sleep(500);
      const had = await clipboard.read().catch(() => []); // put the user's clipboard back afterwards
      await js('document.getElementById("cap-copy-btn").click()'); ok('screenshot copies to the clipboard', await until(async () => (await clipboard.has('image/png')) && await js('/Copied/.test(document.getElementById("cap-copy-btn").textContent)')), await js('document.getElementById("cap-copy-btn").textContent'));
      if (had.length) await clipboard.write(had).catch(() => {}); else clipboard.clear();
      await js('App.closeModal()'); await sleep(200); const full = await js('aetherAPI.capture.shot(State.activeTabId,true)'); ok('full page capture includes the part below', full.success && full.size.height >= 3000, full.size || full); await go('/article', 'Solar report');
      const pdf = await T().view.webContents.printToPDF({}); ok('page prints to PDF', pdf.length > 1000);
      const src = await js(`aetherAPI.navigation.getSource(${J(base + '/article')})`); ok('page source', J(src).includes('Solar report'));
    });

    await step('tools', async () => {
      ok('tracking parameters removed', /^https:\/\/x\.test\/p\?id=5$/.test(await js(`aetherAPI.navigation.getCleanUrl('https://x.test/p?id=5&utm_source=a&fbclid=z&gclid=1').then(r=>r.url||r.cleanUrl||r)`)), await js(`aetherAPI.navigation.getCleanUrl('https://x.test/p?id=5&utm_source=a&fbclid=z&gclid=1')`));
      await js('CommandPalette.toggle(true)'); await sleep(250); await shot('palette');
      const cmds = await js('CommandPalette.getAllCommands().map(c=>c.title||c.name||c.label)'); ok('command palette lists commands', cmds.length > 15 && cmds.every(Boolean), cmds.length + ''); await js('CommandPalette.close()');
      await js('App.openKeyboardShortcuts()'); await sleep(150); ok('shortcut list opens', await js('document.body.innerText.includes(aetherAPI.platform==="darwin"?"⌘":"Ctrl")')); await shot('shortcuts'); await js('App.closeModal()');
      await js('KeepNotes.isOpen()||KeepNotes.toggle()'); await sleep(200);
      await js(`KeepNotes.processBulkAdd('<img src=x onerror="window.pwned=1">note one\\n\\nnote two')`); await sleep(300);
      ok('notes are saved and safe', await js('!window.pwned && document.body.innerText.includes("note two")')); await shot('notes'); await js('KeepNotes.close()');
      await js(`aetherAPI.customEngines.add({name:'Mine',keyword:'mine',searchUrl:'${base}/two?q=%s'})`);
      await js(`Omnibox.navigateToUrl('mine cats')`); ok('own search engine works', await until(() => T().url === base + '/two?q=cats'), T().url);
      const mob = tc.activeTabId; await js(`aetherAPI.tabs.setMobileMode(${J(mob)},true)`); await sleep(900); ok('phone view changes the page width', (await P('innerWidth')) < 500 && /Mobile/.test(await P('navigator.userAgent')), await P('innerWidth+navigator.userAgent')); await shot('phone'); await js(`aetherAPI.tabs.setMobileMode(${J(mob)},false)`); await sleep(500);
    });

    await step('share and downloads for other devices', async () => {
      await tc.navigateTab(tc.activeTabId, base + '/two'); await until(() => T().url === base + '/two');
      await js('App.openShareSheet()'); await sleep(300);
      const qr = await js(`(() => { const c = document.getElementById('share-qr-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++; return { corner: d[0], share: dark / (d.length / 4) }; })()`);
      ok('share QR code is dark on white', qr.corner === 255 && qr.share > .2 && qr.share < .5, qr); await shot('share'); await js('App.closeModal()');
      const box = await js(`(() => { const b = document.createElement('div'); b.innerHTML = SettingsManager.downloadCards(); return [...b.querySelectorAll('button')].map(x => x.getAttribute('onclick').match(/https:[^']+/)[0]); })()`);
      ok('every download leads to the newest release', box.length === 10 && box.every(u => /releases\/latest|ios\/README/.test(u)), box);
    });

    await step('shields', async () => {
      await go('/', 'Home'); const h = seen.filter(x => x.u === '/').pop().h; ok('privacy signal is sent', h['sec-gpc'] === '1', h);
      const blocked = () => P(`fetch('https://www.google-analytics.com/analytics.js',{mode:'no-cors'}).then(()=>false,()=>true)`);
      ok('tracker blocked', await blocked());
      const st = await js('aetherAPI.shields.getTabStats(State.activeTabId)'); ok('blocked count goes up', /[1-9]/.test(J(st)), st);
      await js(`aetherAPI.shields.addCustomRule('/two','block')`); await sleep(150);
      ok('own rule blocks', await P(`fetch('/two?x=ad').then(()=>false,()=>true)`), await js('aetherAPI.shields.getCustomRules()'));
      await js(`aetherAPI.shields.getCustomRules().then(r=>Promise.all(r.map(x=>aetherAPI.shields.deleteCustomRule(x.id))))`); await sleep(150);
      ok('removing the rule unblocks', await P(`fetch('/two?x=ad').then(()=>true,()=>false)`));
      await js(`aetherAPI.shields.toggle(false)`); ok('shields off lets it load', !(await blocked())); await js(`aetherAPI.shields.toggle(true)`);
    });

    await step('settings', async () => {
      tc.navigateTab(tc.activeTabId, 'aether://settings'); await sleep(400);
      const r = await js(`(async()=>{const bad=[];for(const el of document.querySelectorAll('input[type=checkbox][id^=setting-]')){const id=el.id;const b=JSON.stringify(await aetherAPI.settings.get());document.getElementById(id).click();await new Promise(r=>setTimeout(r,180));if(JSON.stringify(await aetherAPI.settings.get())===b)bad.push(id);document.getElementById(id)?.click();await new Promise(r=>setTimeout(r,120))}return bad})()`);
      ok('every settings switch is saved', !r.length, r);
      for (const t of ['light', 'dark']) { await js(`aetherAPI.settings.save({theme:${J(t)}})`); await sleep(500); await shot('theme-' + t); }
    });

    await step('address', async () => {
      tc.navigateTab(tc.activeTabId, 'aether://history'); ok('history page lists pages just visited', await until(() => js('/Solar report/.test(document.getElementById("hist-list")?.innerText)')), await js('document.getElementById("hist-list")?.innerText.slice(0,200)')); await shot('history');
      await js('Omnibox.inputEl.focus();Omnibox.inputEl.value="half typed"'); await go('/two', 'Two');
      ok('address bar follows the page after a click into it', await until(() => js(`Omnibox.inputEl.value===${J(base + '/two')}`), 2000), await js('Omnibox.inputEl.value+" "+document.hasFocus()'));
      tc.navigateTab(tc.activeTabId, 'aether://bookmarks'); await sleep(400); ok('bookmark buttons stay on one line', await js('[...document.querySelectorAll(".manager-actions button")].every(b=>b.offsetHeight<44)')); await shot('bookmarks');
    });

    await step('permissions', async () => {
      await go('/', 'Home'); const { dialog } = require('electron'), real = dialog.showMessageBox; let asked = [], answer = 1;
      dialog.showMessageBox = async (win, o) => { asked.push(o.message); return { response: answer, checkboxChecked: true }; };
      try {
        ok('blocked notifications stay blocked', await P('Notification.requestPermission()') === 'denied' && asked.length === 1, asked);
        await P('Notification.requestPermission()'); ok('a remembered answer is not asked again', asked.length === 1, asked);
        require('../electron/permission-controller').reset(); answer = 0;
        ok('allowed after a reset and Allow', await P('Notification.requestPermission()') === 'granted', asked);
        answer = 1; ok('MIDI is asked by name and refused', await P('navigator.requestMIDIAccess({sysex:true}).then(()=>false,()=>true)') && /MIDI/.test(asked[2]), asked);
      } finally { dialog.showMessageBox = real; require('../electron/permission-controller').reset(); }
    });

    await step('crash', async () => {
      const pid = T().view.webContents.getOSProcessId(); T().view.webContents.forcefullyCrashRenderer();
      ok('a crashed page comes back by itself', await until(() => T().view.webContents.getOSProcessId() && T().view.webContents.getOSProcessId() !== pid && !T().isLoading && T().title === 'Home') && await P('document.body.innerText.includes("Home")'), T().title);
    });

    await step('tasks', async () => {
      await js('App.openTaskManager()'); await until(() => js('document.querySelectorAll("#task-manager-tbody tr").length>2'));
      const rows = await js('[...document.querySelectorAll("#task-manager-tbody tr")].map(r=>[r.innerText,!!r.querySelector("button")])');
      ok('task manager can close tabs but not the browser', rows.some(r => /Tab: Home/.test(r[0]) && r[1]) && rows.every(r => /Tab: /.test(r[0]) === r[1]), rows); await sleep(300); await shot('tasks'); await js('App.closeModal()');
    });

    await step('video', async () => { ok('PiP without a video says so', /video/i.test((await js('aetherAPI.pip.toggle(State.activeTabId)')).error)); });

    await step('private', async () => {
      const store = require('../electron/storage-manager'), pw = wm.createWindow(true), pi = [...wm.windows.values()].find(i => i.isPrivate);
      await until(() => pw.webContents.executeJavaScript('State.tabs.length>0')); pi.tabController.navigateTab(pi.tabController.activeTabId, base + '/form?secret=yes');
      await until(() => pi.tabController.getActiveTab().title === 'Form'); await pi.tabController.getActiveTab().view.webContents.executeJavaScript('document.cookie="hidden=1;max-age=9999";localStorage.x=1');
      await sleep(5500); store.flush();
      ok('private window leaves nothing on disk', !fs.readdirSync(dir).filter(f => f.endsWith('.json')).some(f => /secret=yes/.test(fs.readFileSync(path.join(dir, f), 'utf8'))));
      ok('normal tabs cannot see private cookies', !/hidden/.test(await P('document.cookie'))); pw.close(); await sleep(300);
    });

    ok('no errors in the browser window', !errs.filter(e => !/net::ERR|Autofill|Electron Security/.test(e)).length, errs.slice(0, 5));
  } catch (e) { console.log('CRASH', e); fail++; }
  console.log('PASS', pass, 'FAIL', fail); srv.close(); app.exit(fail ? 1 : 0);
});
