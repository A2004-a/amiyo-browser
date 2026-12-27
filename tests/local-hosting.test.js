const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const SE = require('../src/js/search-engines.js');
const local = require('../electron/local-sites.js');
const navigation = require('../electron/navigation-controller.js');
const { createServer, listen } = require('../scripts/serve.js');

function addresses() {
  const opens = {
    ':3000': 'http://localhost:3000', ':8080/a?b=1': 'http://localhost:8080/a?b=1', '::1': 'http://[::1]', '[::1]:3000': 'http://[::1]:3000',
    'myserver:8080': 'http://myserver:8080', 'raspberrypi:8123/lovelace': 'http://raspberrypi:8123/lovelace', 'myserver/': 'http://myserver/',
    'localhost:3000': 'http://localhost:3000', '0.0.0.0:5173': 'http://0.0.0.0:5173', 'mymac.local:3000': 'http://mymac.local:3000', 'https://localhost:8443': 'https://localhost:8443'
  };
  for (const [typed, url] of Object.entries(opens)) assert.strictEqual(navigation.resolveUrl(typed), url, `${typed} must open ${url}`);
  for (const text of ['covid:19', '3:16', 'note:this', 'tel:12345', 'and/or', ':)', ':99999', 'abc:99999', 'what is localhost', '1:300']) assert.strictEqual(SE.isDirectUrl(text), false, `${text} is a search`);
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '[::1]', '0.0.0.0']) assert(SE.isLoopback(host) && SE.isLocalHost(host), host);
  for (const host of ['192.168.1.5', 'myserver', 'localhost.example.com', '127.0.0.1.example.com', '1270.0.0.1', 'example.com']) assert(!SE.isLoopback(host), host);
  assert(SE.isLocalHost('fe80::1') && !SE.isLocalHost('example.com') && !SE.isLocalHost('localhost.example.com'));
}

function certificates() {
  const url = 'https://localhost:8443/', a = { fingerprint: 'sha256/a' }, b = { fingerprint: 'sha256/b' };
  assert.strictEqual(local.trust(url), false, 'nothing to trust before a certificate was seen');
  assert.strictEqual(local.acceptCertificate(url, a), false, 'refused until the user accepts it');
  assert.strictEqual(local.trust(url), true);
  assert.strictEqual(local.acceptCertificate(url + 'page', a), true);
  assert.strictEqual(navigation.getSecurityStatus(url).type, 'untrusted', 'must not be shown as secure');
  assert.strictEqual(local.acceptCertificate(url, b), false, 'a changed certificate is refused');
  assert.strictEqual(local.acceptCertificate('https://localhost:9443/', a), false, 'other ports are separate');
  local.acceptCertificate('https://example.com/', a);
  assert.strictEqual(local.trust('https://example.com/'), false, 'never for sites on the internet');
}

const ask = (port, url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, res => { let body = ''; res.on('data', d => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers })); });
  req.on('error', reject); req.end();
});

async function server() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-serve-')), dir = path.join(top, 'site'), servers = [];
  try {
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(top, 'secret.txt'), 'SECRET'); fs.writeFileSync(path.join(dir, '.env'), 'SECRET');
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Hi</h1>'); fs.writeFileSync(path.join(dir, 'about.html'), 'About');
    fs.writeFileSync(path.join(dir, 'data.txt'), '0123456789'); fs.writeFileSync(path.join(dir, 'docs', 'a & _b_.txt'), 'x'); fs.writeFileSync(path.join(dir, 'empty.txt'), '');
    let linked = true; try { fs.symlinkSync(path.join(top, 'secret.txt'), path.join(dir, 'link.txt')); } catch (e) { linked = false; }
    const one = createServer({ root: dir }), two = createServer({}); servers.push(one, two);
    const port = await listen(one, 0, '127.0.0.1');
    assert.notStrictEqual(await listen(two, port, '127.0.0.1'), port, 'a busy port moves on to the next one');
    const get = (u, h, m) => ask(port, u, { host: 'localhost:' + port, ...h }, m);

    assert(/<h1>Hi<\/h1>.*EventSource/s.test((await get('/')).body), 'pages reload by themselves');
    assert((await get('/about')).body.startsWith('About'), 'addresses work without .html');
    assert.strictEqual((await get('/docs')).headers.location, '/docs/');
    assert((await get('/docs/')).body.includes('a &#38; _b_.txt'), 'folder list');
    assert.strictEqual((await get('//docs')).headers.location, '/docs/', 'must not send people to another site');
    assert.strictEqual((await get('/data.txt')).headers['content-type'], 'text/plain; charset=utf-8');
    const part = await get('/data.txt', { range: 'bytes=2-4' }); assert.deepStrictEqual([part.status, part.body, part.headers['content-range']], [206, '234', 'bytes 2-4/10']);
    assert.strictEqual((await get('/data.txt', { range: 'bytes=-3' })).body, '789');
    assert.strictEqual((await get('/data.txt', { range: 'bytes=50-' })).status, 416);
    assert.strictEqual((await get('/data.txt', { 'if-none-match': (await get('/data.txt')).headers.etag })).status, 304);
    assert.strictEqual((await get('/empty.txt')).status, 200);
    assert.strictEqual((await get('/data.txt', {}, 'HEAD')).body, '');
    assert.strictEqual((await get('/data.txt', {}, 'POST')).status, 405);
    for (const bad of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/docs/..%5c..%5c..%5csecret.txt', '/.env', '/%2eenv', '/nothing', '/%zz', '/%00', ...(linked ? ['/link.txt'] : [])]) {
      const r = await get(bad); assert([400, 404].includes(r.status) && !r.body.includes('SECRET'), `${bad} gave ${r.status}`);
    }
    if (process.platform !== 'win32' && process.getuid() !== 0) { // one unreadable item must not stop the server
      fs.mkdirSync(path.join(dir, 'locked')); fs.writeFileSync(path.join(dir, 'locked.txt'), 'x');
      fs.chmodSync(path.join(dir, 'locked'), 0); fs.chmodSync(path.join(dir, 'locked.txt'), 0);
      try { for (const u of ['/locked/', '/locked.txt']) assert.strictEqual((await get(u)).status, 500, u); } finally { fs.chmodSync(path.join(dir, 'locked'), 0o700); }
    }
    assert((await get('/new', { accept: 'text/html' })).body.includes('EventSource'), 'a missing page appears once it is created');
    fs.writeFileSync(path.join(dir, '404.html'), 'My own'); assert((await get('/nothing')).body.startsWith('My own'));
    fs.writeFileSync(path.join(dir, 'wide.html'), Buffer.from('\ufeffhi', 'utf16le')); assert.strictEqual((await get('/wide.html')).headers['content-type'], 'text/html; charset=utf-16le');
    assert.strictEqual((await get('/', { host: 'evil.example' })).status, 403, 'other names for this computer are refused');
    assert.strictEqual((await get('/', { host: 'app.localhost:' + port })).status, 200);

    // Waiting for a server that is not running yet
    const spare = http.createServer(); const free = await listen(spare, 0, '127.0.0.1'); await new Promise(r => spare.close(r));
    const url = `http://localhost:${free}/`, late = createServer({}); servers.push(late);
    const answered = new Promise((done, fail) => { local.waitUntilRunning(url, () => true, done, { every: 60 }); setTimeout(() => fail(new Error('did not notice the server')), 4000).unref(); });
    await new Promise(r => setTimeout(r, 200)); await listen(late, free, '127.0.0.1', 0); await answered;
  } finally {
    for (const s of servers) { s.close(); s.closeAllConnections(); }
    fs.rmSync(top, { recursive: true, force: true });
  }
}

function codeTester() {
  const { withBridge } = require('../electron/code-tester.js');
  const tag = '<script src="/bridge.js"></script>';
  assert.strictEqual(withBridge('<!DOCTYPE html>\n<p>'), `<!DOCTYPE html>${tag}\n<p>`, 'after the doctype, on the same line');
  assert.strictEqual(withBridge('<!-- a -->\n<!doctype html><p>'), `<!-- a -->\n<!doctype html>${tag}<p>`);
  assert.strictEqual(withBridge('<p>'), `${tag}<p>`);

  const T = require('../src/js/code-editor.js');
  // "|" is the caret; two of them mark a selection
  const press = (key, text, lang = 'html') => {
    const a = text.indexOf('|'), b = text.lastIndexOf('|');
    const code = text.replace(/\|/g, ''), end = a === b ? a : b - 1;
    const e = T.key(key, code, a, end, lang);
    if (!e) return null;
    const out = code.slice(0, e.from) + e.insert + code.slice(e.to);
    return e.start === e.end ? out.slice(0, e.start) + '|' + out.slice(e.start) : `${out.slice(0, e.start)}|${out.slice(e.start, e.end)}|${out.slice(e.end)}`;
  };
  const cases = [
    ['>', '<div|', '<div>|</div>'], ['>', '<a href="x>y"|', '<a href="x>y">|</a>'], ['>', '<br|', null], ['>', '<img src="a"|', null], ['>', '<p|</p>', null], ['>', '<br/|', null],
    ['>', '<script>if (a<b|', null], ['>', 'a < b |', null], ['Enter', '<div>|</div>', '<div>\n  |\n</div>'], ['Enter', '  <p>x</p>|', '  <p>x</p>\n  |'], ['Enter', '<br>|', null], ['Enter', 'x|', null],
    ['Enter', 'if (a) {|}', 'if (a) {\n  |\n}', 'js'], ['Enter', '  a {|', '  a {\n    |', 'css'], ['(', 'f|', 'f(|)', 'js'], ['(', 'f|x', null, 'js'], [')', 'f(|)', 'f()|', 'js'], ['"', 'a = |', 'a = "|"', 'js'],
    ["'", "don|", null, 'js'], ["'", '<p>it |', null], ['"', '<a href=|', '<a href="|"'], ['"', '|word|', '"|word|"', 'js'], ['Backspace', 'f(|)', 'f|', 'js'], ['Backspace', 'f(|', null, 'js'],
    ['Tab', 'a|', 'a  |'], ['Tab', '|a\nb|', '|  a\n  b|'], ['Tab', '|a\n|b', '|  a|\nb'], ['Shift+Tab', '    a|', '  a|'], ['Shift+Tab', '|  a\n b|', '|a\nb|'], ['Shift+Tab', 'a|', 'a|'],
    ['Comment', '  a|', '  // a|', 'js'], ['Comment', '  // a|', '  a|', 'js'], ['Comment', '<p>|', '<!-- <p>| -->'.replace('| -->', ' -->|')], ['Comment', '|a\n\nb|', '|// a\n\n// b|', 'js'], ['Comment', '|/* a */|', '|a|', 'css'],
    ['Comment', '<script>\nx|', '<script>\n// x|'], ['Comment', 'x|', null, 'text']
  ];
  for (const [key, from, to, lang] of cases) {
    if (key === 'Comment' && from === '<p>|') { assert.strictEqual(press(key, from).replace('|', ''), '<!-- <p> -->'); continue; }
    assert.strictEqual(press(key, from, lang), to, `${key} in ${JSON.stringify(from)}`);
  }

  const plain = html => html.replace(/<\/?span[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const fs = require('fs'), path = require('path');
  for (const f of ['src/index.html', 'src/styles/global.css', 'src/js/app.js', 'electron/code-tester.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    for (const lang of ['html', 'css', 'js', 'text']) assert.strictEqual(plain(T.colour(code, lang)), code, `colours must not change ${f} as ${lang}`);
  }
  assert(!/<(?!\/?span\b)/.test(T.colour('<img src=x onerror=alert(1)><script>"</script><b>', 'html')), 'code is never turned into real HTML');
  const start = Date.now();
  for (const text of ['a', '<', '"', '`\\', '=/[', '<a "', '<script>', '<!--', '1', ' b', '&a']) for (const lang of ['html', 'css', 'js']) T.colour(text.repeat(100000 / text.length), lang);
  assert(Date.now() - start < 3000, 'odd text must not freeze the editor');

  assert.deepStrictEqual(T.find('a.b A.B axb', 'a.b'), [[0, 3], [4, 7]]);
  const files = [{ name: 'index.html', code: '<link rel="stylesheet" href="css/a.css"><script src="b.js" defer></script><img src="https://x.y/b.js"><img src=\'no.png\'><a href="b.js">x</a>' }, { name: 'css/a.css', code: 'a { background: url(../i.png); }' }, { name: 'b.js', code: 'é' }, { name: 'i.png', data: 'AAAA' }];
  const page = T.bundle(files, files[0], { css: 'text/css', js: 'text/javascript', png: 'image/png' });
  const css = Buffer.from(/href="data:text\/css;base64,([^"]+)"/.exec(page)[1], 'base64').toString();
  assert.strictEqual(css, 'a { background: url("data:image/png;base64,AAAA"); }');
  assert(page.includes(`src="data:text/javascript;base64,${Buffer.from('é').toString('base64')}" defer`) && page.includes('src="https://x.y/b.js"') && page.includes("src='no.png'"), page);
}

module.exports = {
  async run() {
    console.log('Testing local hosting...');
    addresses(); certificates(); await server(); codeTester();
    console.log('  ✔ Local addresses, certificates and the local server passed');
  }
};
