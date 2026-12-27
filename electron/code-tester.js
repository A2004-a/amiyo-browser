/**
 * Runs the page written in the Code Tester (aether://code).
 * It is served from its own address on this computer, so the code runs as an ordinary web page
 * in a separate process and never as part of the browser's own interface.
 */
const http = require('http');
const crypto = require('crypto');

const MAX_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 200;
const MAX_PAGES = 20;
const TYPES = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain', md: 'text/plain',
  csv: 'text/csv', xml: 'application/xml', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav',
  ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', webmanifest: 'application/manifest+json'
};
const typeOf = name => TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

// Runs in the preview before the user's code: passes console messages and errors to the Code Tester
const BRIDGE = `(() => {
  document.currentScript.remove();
  const up = window.parent; if (up === window) return;
  let sent = 0;
  const send = (type, text, from) => { if (type !== 'alive' && type !== 'result' && type !== 'hello' && ++sent > 500) { if (sent === 501) up.postMessage({ aetherCode: 'warn', text: 'More messages are not shown.' }, '*'); return; } up.postMessage({ aetherCode: type, text, ...from }, '*'); };
  send('hello', '');
  const base = location.origin + '/' + location.pathname.split('/')[1] + '/';
  // Where in the project an error happened
  const place = (url, line) => { try { return url && url.startsWith(base) && line ? { file: decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]), line } : {}; } catch (e) { return {}; } };
  const placeOf = error => { const m = error instanceof Error && /(https?:[^\\s()]+?):(\\d+):\\d+/.exec(error.stack || ''); return m ? place(m[1], Number(m[2])) : {}; };
  const show = v => {
    if (typeof v === 'string') return v;
    if (typeof v === 'function') return String(v);
    if (typeof v === 'bigint') return v + 'n';
    if (v instanceof Error) return v.name + ': ' + v.message;
    if (v instanceof Element) return v.outerHTML;
    if (v instanceof Map || v instanceof Set) return v.constructor.name + ' ' + show([...v]);
    if (typeof v !== 'object' || v === null) return String(v);
    const above = [];
    try {
      return JSON.stringify(v, function (k, x) {
        while (above.length && above[above.length - 1] !== this) above.pop();
        if (typeof x === 'bigint') return x + 'n';
        if (typeof x === 'function') return '[function]';
        if (x === undefined) return '[undefined]';
        if (typeof x === 'object' && x !== null) { if (above.includes(x)) return '[circular]'; above.push(x); }
        return x;
      }, 1);
    } catch (e) { return String(v); }
  };
  const line = list => { let s; try { s = list.map(show).join(' '); } catch (e) { s = '[could not be shown]'; } return s.slice(0, 5000); };
  for (const type of ['log', 'info', 'debug', 'warn', 'error', 'table', 'dir']) {
    const real = console[type].bind(console);
    console[type] = (...a) => { real(...a); send(type === 'warn' || type === 'error' ? type : 'log', line(a)); };
  }
  const clear = console.clear.bind(console);
  console.clear = () => { clear(); sent = 0; send('clear', ''); };
  // Embedded pages may not open these, so the Code Tester shows them. The request waits for the answer.
  const ask = (type, text, value) => {
    const say = v => String(v === undefined ? '' : v).slice(0, 2000);
    try { const x = new XMLHttpRequest(); x.open('POST', '/ask/' + location.pathname.split('/')[1], false); x.send(JSON.stringify({ type, text: say(text), value: say(value) })); return JSON.parse(x.responseText); } catch (e) { return null; } finally { send('alive', ''); }
  };
  window.alert = text => { ask('alert', text); };
  window.confirm = text => ask('confirm', text) === true;
  window.prompt = (text, value) => ask('prompt', text, value);
  addEventListener('error', e => {
    if (e.target && e.target !== window) { const u = e.target.currentSrc || e.target.src || e.target.href; if (u) send('error', 'Could not load ' + u); return; }
    send('error', e.message, place(e.filename, e.lineno));
  }, true);
  addEventListener('unhandledrejection', e => send('error', 'Unhandled promise: ' + line([e.reason]), placeOf(e.reason)));
  // Links to other sites open in a new tab. The preview shows only your own pages.
  addEventListener('click', e => {
    const a = e.target instanceof Element && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || !/^https?:$/.test(a.protocol) || a.href.startsWith(base) || a.hasAttribute('download')) return;
    e.preventDefault();
    window.open(a.href, '_blank');
  });
  addEventListener('message', e => {
    if (e.source !== up || !e.data) return;
    if (e.data.aetherPing) send('alive', '');
    if (typeof e.data.aetherRun === 'string') {
      e.stopImmediatePropagation();
      try {
        const v = (0, eval)(e.data.aetherRun);
        if (v instanceof Promise) v.then(x => send('result', line([x])), x => send('error', line([x]))); else send('result', line([v]));
      } catch (x) { send('error', line([x])); }
    }
  }, true);
})()`;

/** On the first line and after the doctype, so line numbers and page layout stay the same */
function withBridge(html) {
  const start = /^\uFEFF?\s*(<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  const at = start ? start[0].length : 0;
  return `${html.slice(0, at)}<script src="/bridge.js"></script>${html.slice(at)}`;
}

class CodeTester {
  constructor() {
    this.pages = new Map(); // secret -> { files: Map of name -> contents, owner }
    this.asks = new Map(); // open alert, confirm and prompt boxes: id -> waiting response
    this.origin = null;
    this.starting = null;
  }

  start() {
    if (!this.starting) {
      this.starting = new Promise((resolve, reject) => {
        this.server = http.createServer((req, res) => this.answer(req, res));
        this.server.once('error', reject);
        this.server.listen(0, '127.0.0.1', () => {
          this.server.unref();
          this.origin = `http://127.0.0.1:${this.server.address().port}`;
          resolve();
        });
      }).catch(e => { this.starting = null; throw e; });
    }
    return this.starting;
  }

  answer(req, res) {
    const [path] = req.url.split('?');
    if (path === '/bridge.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      return res.end(BRIDGE);
    }
    const ours = req.headers.host === this.origin.slice(7); // refuses other names pointed at this computer
    if (path.startsWith('/ask/') && req.method === 'POST' && ours && req.headers.origin === this.origin) return this.ask(path.slice(5), req, res);
    const [, id, rest] = /^\/([^/]*)\/(.*)$/.exec(path) || [];
    const page = ours && this.pages.get(id);
    let name;
    try { name = decodeURIComponent(rest); } catch (e) { name = ''; }
    const found = page && page.files.has(name);
    let body = found ? page.files.get(name) : page ? '<!doctype html><title>Not found</title><p style="font:16px system-ui">This page is not in your project.' : '';
    const type = found ? typeOf(name) : 'text/html';
    // Only the preview gets the console helper, not the page in its own tab
    if (page && type === 'text/html' && req.headers['sec-fetch-dest'] === 'iframe') body = withBridge(String(body));
    res.writeHead(found ? 200 : 404, { 'Content-Type': /^text|json|javascript|xml/.test(type) ? `${type}; charset=utf-8` : type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(req.method === 'HEAD' ? '' : body);
  }

  /** Returns the address where these files now run. Pass the old address to replace them. */
  async run(list, previous, owner = null) {
    if (!Array.isArray(list) || !list.length || list.length > MAX_FILES) return { error: `A project can hold up to ${MAX_FILES} files.` };
    const files = new Map();
    let size = 0;
    for (const f of list) {
      if (!f || typeof f.name !== 'string' || (typeof f.code !== 'string' && typeof f.data !== 'string')) return { error: 'A file could not be read.' };
      const contents = Buffer.from(f.data === undefined ? f.code : f.data, f.data === undefined ? 'utf8' : 'base64');
      size += contents.length;
      files.set(f.name, contents);
    }
    if (size > MAX_SIZE) return { error: 'This project is too large. The limit is 5 MB.' };
    await this.start();
    const old = typeof previous === 'string' && this.owns(previous) ? previous.slice(this.origin.length + 1).split('/')[0] : '';
    const id = this.pages.has(old) ? old : crypto.randomBytes(16).toString('hex');
    this.pages.delete(id);
    this.pages.set(id, { files, owner });
    if (this.pages.size > MAX_PAGES) this.pages.delete(this.pages.keys().next().value);
    return { url: `${this.origin}/${id}/` };
  }

  /** alert, confirm or prompt: shown by the window that runs this page */
  ask(page, req, res) {
    const owner = this.pages.get(page)?.owner;
    let body = '';
    req.setEncoding('utf8');
    req.on('data', part => { body += part; if (body.length > 20000) req.destroy(); });
    req.on('end', () => {
      let question;
      try { question = JSON.parse(body); } catch (e) { question = null; }
      if (!question || !owner || owner.isDestroyed() || this.asks.size >= 50) { res.writeHead(400); return res.end('null'); }
      const id = crypto.randomUUID();
      this.asks.set(id, res);
      res.on('close', () => this.asks.delete(id));
      owner.send('code-dialog', { id, page: `${this.origin}/${page}/`, type: String(question.type), text: String(question.text), value: String(question.value) });
    });
  }

  /** The user's answer to an alert, confirm or prompt. False if the page is no longer waiting. */
  reply(id, value) {
    const res = this.asks.get(id);
    if (!res) return false;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value === undefined ? null : value));
    return true;
  }

  owns(url) {
    return !!this.origin && String(url).startsWith(`${this.origin}/`);
  }

  /** Ends a preview that no longer responds, for example because of an endless loop */
  stop(webContents) {
    const main = webContents.mainFrame;
    let stopped = false;
    for (const frame of main.framesInSubtree) {
      if (frame === main || !this.owns(frame.url) || frame.osProcessId === main.osProcessId) continue;
      try { process.kill(frame.osProcessId, 'SIGKILL'); stopped = true; } catch (e) { /* already gone */ }
    }
    return stopped;
  }
}

module.exports = new CodeTester();
module.exports.withBridge = withBridge;
module.exports.TYPES = TYPES;
