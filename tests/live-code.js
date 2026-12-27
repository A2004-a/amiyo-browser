/* The Code Tester (aether://code) in the real app. Run with: npm run test:code */
const path = require('path'), fs = require('fs'), http = require('http'), os = require('os');
const dir = process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-code-'));
const { app } = require('electron');
app.commandLine.appendSwitch('use-mock-keychain'); // never touch the real Keychain from a test
app.setPath('userData', path.join(dir, 'ud'));
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ downloadPath: dir, askBeforeDownload: false }));
const root = path.join(__dirname, '..');
const wm = require(path.join(root, 'electron/window-manager.js'));
const lab = require(path.join(root, 'electron/code-tester.js'));
const storage = require(path.join(root, 'electron/storage-manager.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { try { const v = await f(); if (v) return v; } catch (e) { /* not yet */ } } return false; };
let pass = 0, fail = 0;
const ok = (name, good, extra = '') => { good ? pass++ : fail++; console.log((good ? 'ok   ' : 'FAIL ') + name, good ? '' : JSON.stringify(extra)); };
require(path.join(root, 'main.js'));
setTimeout(() => { console.log('FAIL took too long'); app.exit(1); }, 110000);
app.whenReady().then(async () => {
  try {
    const { window: w, tabController: tc } = await until(() => [...wm.windows.values()][0]);
    const js = c => w.webContents.executeJavaScript(c, true);
    const problems = []; w.webContents.on('console-message', e => { if (e.level === 'error' && String(e.sourceId).startsWith('file:')) problems.push(`${e.message} ${e.sourceId}:${e.lineNumber}`); });
    await until(() => js('State.tabs.length > 0')); await sleep(600);
    const frame = () => w.webContents.mainFrame.framesInSubtree.find(f => f !== w.webContents.mainFrame && lab.owns(f.url));
    // A frame that is being replaced never answers, so do not wait long
    const P = c => Promise.race([frame().executeJavaScript(c, true), sleep(800).then(() => { throw new Error('no answer'); })]);
    const logs = () => js(`[...document.querySelectorAll('.ct-row')].map(r => r.className.split('is-')[1] + ': ' + r.textContent)`);
    const has = text => until(async () => (await logs()).includes(text));
    const write = code => js(`CodeTester.editor.replace(0, CodeTester.editor.area.value.length, ${JSON.stringify(code)}); CodeTester.run()`);
    const shot = async name => { if (process.env.SHOTS_DIR) fs.writeFileSync(path.join(process.env.SHOTS_DIR, `code-${name}.png`), (await w.webContents.capturePage()).toPNG()); };

    wm.handleAction('open-code-tester', {}, w);
    ok('opens from the menu and runs the first page', await until(() => P('document.querySelector("h1").textContent === "Hello!"')));
    w.show(); w.focus(); // a covered window is paused by the system
    ok('has its own tab name', tc.getActiveTab().title === 'Code Tester', tc.getActiveTab().title);
    await P('document.getElementById("button").click()'); ok('console messages appear', await has('log: Clicked 1'), await logs());
    await sleep(300); await shot('start');

    await js(`(() => { const a = CodeTester.editor.area; a.focus(); a.setSelectionRange(a.value.indexOf('Hello!'), a.value.indexOf('Hello!') + 6); document.execCommand('insertText', false, 'Typed'); })()`);
    ok('runs while typing', await until(() => P('document.querySelector("h1").textContent === "Typed"')));

    await write('<!doctype html>\n<p id=a>x</p>\n<img src="cat.png">\n<script>\nconst o = {a: [1, {b: 2}]}; o.me = o;\nconsole.log("list", [1, 2], null, undefined, 10n); console.log(o); console.warn("careful"); console.log("<img src=x onerror=window.hacked=1>");\nPromise.reject(new Error("later"));\nboom();\n</script>');
    ok('errors show the right line', await has('error: Uncaught ReferenceError: boom is not definedindex.html, line 8'), await logs());
    ok('values are readable', (await logs()).some(l => l.replace(/\s+/g, ' ') === 'log: list [ 1, 2 ] null undefined 10n') && (await logs()).some(l => l.includes('[circular]')), await logs());
    ok('warnings, rejected promises and missing files', await has('warn: careful') && await has('error: Unhandled promise: Error: laterindex.html, line 7') && await until(async () => (await logs()).some(l => /^error: Could not load .*cat\.png$/.test(l))), await logs());
    ok('messages are never run as HTML', await js('window.hacked === undefined'));
    ok('the page is in standards mode', await P('document.compatMode') === 'CSS1Compat');

    await js(`(() => { const i = document.querySelector('input.ct-input'); i.value = 'document.getElementById("a").textContent + 1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    ok('JavaScript can be typed into the console', await has('result: x1'), await logs());

    await write(`<!doctype html><script>
      let r = []; const t = f => { try { return String(f()); } catch (e) { return e.name; } };
      r.push(t(() => window.aetherAPI), t(() => parent.aetherAPI), t(() => parent.document), t(() => typeof require));
      try { top.location = 'https://example.com'; } catch (e) { r.push('top ' + e.name); }
      localStorage.setItem('k', 'v'); r.push(localStorage.getItem('k')); window.done = r;
    </script>`);
    const reach = await until(() => P('window.done'));
    ok('tested code cannot reach the browser', JSON.stringify((reach || []).slice(0, 4)) === '["undefined","SecurityError","SecurityError","undefined"]' && w.webContents.getURL().startsWith('file:'), reach);
    ok('but has normal page storage', (reach || []).at(-1) === 'v', reach);
    ok('it runs in its own process', frame().osProcessId !== w.webContents.mainFrame.osProcessId);
    const other = u => new Promise(r => http.get(u, { headers: { host: 'evil.example' } }, x => r(x.statusCode)));
    ok('other names for this computer are refused', await other(frame().url) === 404);

    // Scripts from other sites, which Shields would block on an ordinary page
    const cdn = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end('window.cdn=1'); }); await new Promise(r => cdn.listen(0, '127.0.0.1', r));
    await write(`<!doctype html><script src="http://localhost:${cdn.address().port}/adsbygoogle.js"></script><script type="module">window.mod = 1</script>`);
    ok('scripts from other addresses and modules work', await until(() => P('window.cdn === 1 && window.mod === 1')));

    await write('<!doctype html><script>console.log("before"); setTimeout(() => { for (;;) {} }, 300)</script>');
    await sleep(800); const t = Date.now(); await js('1 + 1');
    ok('an endless loop does not freeze AETHER', Date.now() - t < 500, Date.now() - t);
    ok('and is noticed', await until(() => js(`!document.querySelector('.ct-stuck').classList.contains('hidden')`), 9000)); await shot('stuck');
    await js(`document.querySelector('[data-ct="stop"]').click()`);
    ok('and can be stopped', await until(async () => !frame() && (await logs()).some(l => l.startsWith('warn: Stopped'))), await logs());
    await write('<!doctype html><title>T</title><h1>Back</h1>');
    ok('and the next run works', await until(() => P('document.querySelector("h1").textContent === "Back"')));

    await js('CodeTester.saveFile()'); ok('saves a file', await until(() => fs.readFileSync(path.join(dir, 'index.html'), 'utf8').includes('<h1>Back</h1>')), fs.readdirSync(dir));

    // Links and forms
    const alive = async () => { await sleep(5200); return js(`document.querySelector('.ct-stuck').classList.contains('hidden')`); };
    const tabsBefore = tc.tabs.length;
    await write(`<!doctype html><a id="a" href="http://localhost:${cdn.address().port}/out">out</a><form id="f"><input name="q"></form>`);
    await until(() => P('!!document.getElementById("a")')); await P('document.getElementById("a").click()');
    ok('a link to another site opens in a new tab', await until(() => tc.tabs.length === tabsBefore + 1 && tc.getActiveTab().url.endsWith('/out')), tc.tabs.map(x => x.url));
    tc.closeTab(tc.activeTabId); wm.handleAction('open-code-tester', {}, w); await sleep(500);
    await until(async () => { if (!frame().url.includes('?q=')) await P('document.getElementById("f").submit()').catch(() => {}); await sleep(200); return frame().url.includes('?q='); });
    ok('sending a form is not mistaken for an endless loop', await until(() => frame().url.includes('?q=')) && await alive());

    // Several files
    const F = (name, text) => `new File([${JSON.stringify(text)}], ${JSON.stringify(name)})`;
    const png = '137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,13,73,68,65,84,120,156,99,248,207,192,240,31,0,5,0,1,255,137,153,61,29,0,0,0,0,73,69,78,68,174,66,96,130';
    await js(`CodeTester.auto = true; CodeTester.openFiles([${F('app.js', 'document.title = "from js";\nfetch("data.json").then(r => r.json()).then(d => { window.data = d.ok; });\nfunction no() { missing(); }\nno();')}, ${F('look.css', 'h1 { color: rgb(1, 2, 3); }')}, ${F('data.json', '{"ok": 5}')}, new File([new Uint8Array([${png}])], 'dot.png'), ${F('two.html', '<!doctype html><h1>Second</h1>')}, ${F('index.html', '<!doctype html><link rel="stylesheet" href="look.css"><h1>Many</h1><img src="dot.png"><a href="two.html">two</a><script src="app.js"></script>')}])`);
    ok('several files work together', await until(() => P('getComputedStyle(document.querySelector("h1")).color === "rgb(1, 2, 3)" && document.title === "from js" && window.data === 5 && document.querySelector("img").naturalWidth === 1')));
    ok('index.html comes first', await js(`CodeTester.project.files[0].name === 'index.html' && document.querySelectorAll('.ct-tab').length === 6`));
    ok('an error in another file names that file', await has('error: Uncaught ReferenceError: missing is not definedapp.js, line 3'), await logs());
    await shot('files');
    await js(`document.querySelector('.ct-row [data-ct="line"]').click()`);
    ok('and a click shows that line', await until(() => js(`(() => { const a = CodeTester.editor.area; return CodeTester.file.name === 'app.js' && a.value.slice(a.selectionStart, a.selectionEnd) === 'function no() { missing(); }' && document.activeElement === a; })()`)));
    await P('document.querySelector("a").click()'); ok('links between your pages work', await until(() => P('document.querySelector("h1").textContent === "Second"')) && await js('!CodeTester.away'));
    await js(`CodeTester.showFile(CodeTester.project.files[0]); CodeTester.savePage()`);
    const one = await until(() => { const t = fs.readdirSync(dir).filter(n => /^index.*\.html$/.test(n)).map(n => fs.readFileSync(path.join(dir, n), 'utf8')).find(x => x.includes('Many')); return t; });
    ok('the whole page saves as one file', one && !/look\.css|app\.js|dot\.png/.test(one.replace(/base64,[^"]*/g, '')), one);
    await js(`CodeTester.openFiles([new File([${JSON.stringify(one || '')}], 'single.html')])`);
    ok('and that file works alone', await until(() => P('getComputedStyle(document.querySelector("h1")).color === "rgb(1, 2, 3)" && document.title === "from js" && document.querySelector("img").naturalWidth === 1')));

    // Adding, renaming and deleting files with the keyboard and mouse
    const type = async text => { for (const ch of text) { w.webContents.sendInputEvent({ type: 'char', keyCode: ch }); } await sleep(80); };
    const press = async (keyCode, modifiers = []) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (keyCode.length === 1 || keyCode === 'Enter') { if (!modifiers.length) w.webContents.sendInputEvent({ type: 'char', keyCode }); } w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await sleep(60); };
    const value = () => js('CodeTester.editor.area.value');
    await js(`document.querySelector('[data-ct="add-file"]').click()`); await type('new.html'); await press('Enter');
    ok('a new file can be added', await until(() => js(`CodeTester.file.name === 'new.html' && document.activeElement === CodeTester.editor.area`)), await js('CodeTester.file.name'));
    for (const c of '<div') await press(c); await press('>'); await press('Enter'); await press('x');
    ok('typing help closes tags and indents', await value() === '<div>\n  x\n</div>', await value());
    const undo = async () => { w.webContents.undo(); await sleep(60); };
    for (let i = 0; i < 12 && (await value()) !== ''; i++) await undo(); ok('and Undo takes it all back', await value() === '', await value());
    await js(`CodeTester.nameFile(CodeTester.project.files[0])`); await js(`document.querySelector('.ct-name-input').value = 'new.html'`); await press('Enter');
    ok('two files cannot have the same name', await js(`!document.querySelector('.ct-name-input').validity.valid && CodeTester.project.files[0].name === 'single.html'`)); await press('Escape');
    await js(`CodeTester.deleteFile(CodeTester.file)`); ok('a file can be deleted', await js(`CodeTester.project.files.length === 1 && CodeTester.page.name === 'single.html'`));

    // Projects
    ok('opening files kept the earlier project', await js(`CodeProjects.list().length`) >= 3, await js('CodeProjects.list()'));
    await js(`document.querySelector('[data-key="separate"]').click()`);
    ok('a template starts a new project', await until(() => P('document.querySelector("h1").textContent === "To-do list" && getComputedStyle(document.querySelector("form")).display === "flex"')));
    await js(`(() => { const s = document.querySelector('.ct-projects'); s.value = [...s.options].find(o => o.textContent === 'index').value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok('and you can go back to another one', await until(() => P('document.querySelector("h1").textContent === "Many"')));
    await js('CodeTester.deleteProject()'); await js(`[...document.querySelectorAll('#modal-dialog-content button')].find(b => b.textContent.trim() === 'Delete project').click()`);
    ok('a project can be deleted', await until(() => js(`!CodeProjects.list().some(p => p.name === 'index')`)));

    // Find and replace
    await js(`CodeTester.openProject(CodeProjects.fromTemplate('simple'))`); await write('<!doctype html>\n<p>cat Cat</p>\n<p>cat</p>');
    wm.handleAction('open-find-in-page', {}, w); await until(() => js(`document.activeElement === document.querySelector('.ct-find-text')`)); await type('cat');
    ok('Find counts matches', await until(() => js(`document.querySelector('.ct-count').textContent === '3 found'`)));
    await press('Enter'); await press('Enter'); ok('and moves between them', await js(`document.querySelector('.ct-count').textContent`) === '2 of 3', await js(`document.querySelector('.ct-count').textContent`)); await shot('find');
    ok('the match is highlighted in the code', await js(`[...CSS.highlights.get('ct-current')].map(String).join() === 'Cat' && [...CSS.highlights.get('ct-match')].map(String).join() === 'cat,Cat,cat'`));
    await js(`document.querySelector('.ct-replace-text').value = 'dog'; CodeTester.replaceAll()`);
    ok('Replace all', await value() === '<!doctype html>\n<p>dog dog</p>\n<p>dog</p>', await value());
    await undo(); ok('is undone in one step', (await value()).includes('cat Cat'), await value());
    await js('CodeTester.toggleFind(false)'); ok('closing Find removes the highlight', await js(`!CSS.highlights.has('ct-match')`));

    // The colours must sit exactly under the text
    await write(Array.from({ length: 300 }, (_, i) => `<p class="a${i}">${'word '.repeat(i % 40)}</p>`).join('\n'));
    await js('CodeTester.editor.goToLine(290)'); await sleep(200);
    ok('colours follow the text when scrolling', await js(`(() => { const e = CodeTester.editor, t = e.paint.style.transform, a = e.area; return a.scrollTop > 1000 && t.includes('-' + a.scrollTop + 'px') && Math.abs(e.paint.offsetWidth - a.scrollWidth) < 12 && Math.abs(e.paint.offsetHeight - a.scrollHeight) < 25 && e.paint.textContent === a.value + '\\n'; })()`), await js(`(() => { const e = CodeTester.editor, a = e.area; return [e.paint.style.transform, a.scrollTop, e.paint.offsetWidth, a.scrollWidth, e.paint.offsetHeight, a.scrollHeight]; })()`));
    const box = await js(`(() => { const r = document.querySelector('.ct-divider').getBoundingClientRect(); return { x: Math.round(r.x + 2), y: Math.round(r.y + 200) }; })()`);
    for (const [t, x] of [['mouseDown', box.x], ['mouseMove', box.x - 100], ['mouseMove', box.x - 200], ['mouseUp', box.x - 200]]) { w.webContents.sendInputEvent({ type: t, x, y: box.y, button: 'left', clickCount: 1, modifiers: t === 'mouseUp' ? [] : ['leftButtonDown'] }); await sleep(50); }
    ok('the panels can be resized', await js(`CodeTester.split < 40 && Math.abs(document.querySelector('.ct-files-area').offsetWidth - ${box.x - 200}) < 8`), await js('CodeTester.split'));
    await write('<!doctype html>\n<style>\n  /* note */\n  h1 { color: #0af; }\n</style>\n<h1 title="x">Back</h1>\n<script>\n  const n = 5; // five\n  console.log("n", n);\n</script>'); await js(`document.documentElement.dataset.theme = 'light'`); await sleep(500); await shot('light');
    w.setSize(640, 700); await sleep(500); await shot('small'); w.setSize(1280, 840); await js(`document.documentElement.dataset.theme = 'dark'`); await sleep(300);
    await js(`(() => { const s = document.querySelector('[data-ct="size"]'); s.value = '390'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok('phone width', await until(() => P('innerWidth === 390')), await P('innerWidth')); await shot('phone');

    await js(`document.querySelector('[data-ct="tab"]').click()`);
    ok('opens in its own tab', await until(async () => lab.owns(tc.getActiveTab().url) && await tc.getActiveTab().view.webContents.executeJavaScript('document.querySelector("h1").textContent') === 'Back'));
    ok('without the console helper', !(await tc.getActiveTab().view.webContents.executeJavaScript('String(console.log)')).includes('real('));
    await sleep(300);
    ok('and leaves no dead address in history or saved tabs', !JSON.stringify(storage.getHistory()).includes(lab.origin) && !JSON.stringify(tc.sessionItems()).includes(lab.origin) && JSON.stringify(tc.sessionItems()).includes('aether://code'));
    wm.handleAction('open-code-tester', {}, w);
    ok('coming back keeps the code', await until(() => js('CodeTester.editor.area.isConnected && CodeTester.editor.area.value.includes("Back")')) && tc.tabs.filter(x => x.url === 'aether://code').length === 1);
    ok('no errors in the browser itself', !problems.some(p => /src\/js\/code-/.test(p)), problems);
    cdn.close();
    await write('<!doctype html><script>setTimeout(() => { alert("Hi there"); const n = prompt("Name?", "A"); console.log("answers", n, confirm("Sure?"), confirm("Really?")); }, 50)</script>');
    const asked = text => until(() => js(`document.querySelector('.ct-dialog p')?.textContent === ${JSON.stringify(text)}`));
    const choose = name => js(`[...document.querySelectorAll('.ct-dialog button')].find(b => b.textContent === '${name}').click()`);
    ok('alert is shown', await asked('Hi there')); await shot('alert');
    await sleep(5500); ok('and not mistaken for an endless loop', await js(`document.querySelector('.ct-stuck').classList.contains('hidden')`));
    await choose('OK'); await asked('Name?'); await js(`document.querySelector('.ct-dialog input').value = 'Amy'`); await choose('OK');
    await asked('Sure?'); await choose('OK'); await asked('Really?'); await choose('Cancel');
    ok('prompt and confirm return the answers', await has('log: answers Amy true false'), await logs());
  } catch (e) { ok('ran to the end', false, String(e.stack || e)); }
  console.log(`PASS ${pass} FAIL ${fail}`);
  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(fail ? 1 : 0);
});
