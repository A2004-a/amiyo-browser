#!/usr/bin/env node
/*
 * A small local web server.
 *   npm run serve                      a test page
 *   npm run serve -- path/to/folder    shows that folder; open pages reload when a file changes
 *   npm run serve -- page.html         the same, and prints the address of that page
 * Options: --port 3000   --lan (other devices on your network may open it)   --no-reload
 */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');

const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', xml: 'application/xml; charset=utf-8', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff',
  woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm',
  mov: 'video/quicktime', m4v: 'video/mp4', m4a: 'audio/mp4', cjs: 'text/javascript; charset=utf-8', ts: 'text/plain; charset=utf-8', tsx: 'text/plain; charset=utf-8',
  jsx: 'text/javascript; charset=utf-8', yaml: 'text/plain; charset=utf-8', yml: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', webmanifest: 'application/manifest+json'
};
const EVENTS = '/__aether_reload';
const RELOAD = `<script>(() => { let lost = false; const e = new EventSource('${EVENTS}'); e.onmessage = () => location.reload(); e.onerror = () => { lost = true; }; e.onopen = () => { if (lost) location.reload(); }; })()</script>`;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const shell = (title, body) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:10vh auto;padding:0 20px}h1{font-size:24px;overflow-wrap:anywhere}a{color:#0E8FA8}li{overflow-wrap:anywhere}</style>
<h1>${esc(title)}</h1>${body}</html>`;

function createServer({ root = null, reload = true, lan = false } = {}) {
  const base = root && fs.realpathSync(root);
  const inside = file => file === base || file.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
  const pages = new Set();
  let watcher = null;

  const send = (req, res, status, body, headers = {}) => {
    const data = Buffer.from(body);
    res.writeHead(status, { 'Content-Type': TYPES.html, 'Content-Length': data.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(req.method === 'HEAD' ? undefined : data);
  };
  // Your own 404.html if there is one. It reloads too, so a page appears as soon as you create it.
  const missing = (req, res) => {
    let own = null;
    try { const file = fs.realpathSync(path.join(base, '404.html')); if (inside(file)) own = fs.readFileSync(file); } catch (e) { /* none */ }
    const wantsPage = reload && /text\/html/.test(req.headers.accept || '');
    send(req, res, 404, Buffer.concat([own || Buffer.from(shell('Page not found', `<p>${esc(req.url)}</p>`)), Buffer.from(wantsPage ? RELOAD : '')]));
  };
  const problem = (req, res, status, text) => send(req, res, status, shell(text, `<p>${esc(req.url)}</p>`));

  const answer = (req, res) => {
    // A website could point its own name at 127.0.0.1 to read your files through your browser
    const host = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
    if (!lan && !/^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(host)) return problem(req, res, 403, 'This address is not allowed');
    if (!['GET', 'HEAD'].includes(req.method)) return send(req, res, 405, shell('Only reading is supported', ''), { Allow: 'GET, HEAD' });

    const [rawPath, query] = req.url.split('?');
    if (reload && base && rawPath === EVENTS) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(':ok\n\n');
      pages.add(res);
      return res.on('close', () => pages.delete(res));
    }
    if (!base) return send(req, res, 200, shell('Your local server works', `<p>This page comes from <strong>${esc(req.headers.host)}</strong>.</p><p>To show a folder, run <code>npm run serve -- path/to/folder</code></p>`));

    let name;
    try { name = decodeURIComponent(rawPath); } catch (e) { return problem(req, res, 400, 'This address is not valid'); }
    if (name.includes('\0')) return problem(req, res, 400, 'This address is not valid');
    if (name.split(/[/\\]/).some(p => p.startsWith('.') && p !== '.well-known')) return missing(req, res); // also keeps .env and .git private
    let file, info;
    try {
      file = fs.realpathSync(path.join(base, name));
      info = fs.statSync(file);
    } catch (e) {
      try { file = fs.realpathSync(path.join(base, name + '.html')); info = fs.statSync(file); } catch (e2) { return missing(req, res); }
    }
    if (!inside(file)) return missing(req, res); // a link that leads out of the folder

    if (info.isDirectory()) {
      if (!rawPath.endsWith('/')) return send(req, res, 301, '', { Location: rawPath.replace(/^\/+/, '/') + '/' + (query ? '?' + query : '') });
      const index = path.join(file, 'index.html');
      let real = null;
      try { real = fs.realpathSync(index); } catch (e) { /* no index page */ }
      if (real && inside(real) && fs.statSync(real).isFile()) { file = real; info = fs.statSync(real); } else {
        const items = fs.readdirSync(file, { withFileTypes: true }).filter(d => !d.name.startsWith('.')).sort((a, b) => b.isDirectory() - a.isDirectory() || a.name.localeCompare(b.name));
        const rows = items.map(d => { const n = d.name + (d.isDirectory() ? '/' : ''); return `<li><a href="./${esc(encodeURIComponent(d.name) + (d.isDirectory() ? '/' : ''))}">${esc(n)}</a></li>`; });
        return send(req, res, 200, shell(name, `<ul>${name === '/' ? '' : '<li><a href="../">Up</a></li>'}${rows.join('')}</ul>${items.length ? '' : '<p>This folder is empty.</p>'}`) + (reload ? RELOAD : ''));
      }
    }
    if (!info.isFile()) return missing(req, res);

    const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
    if (reload && type === TYPES.html) return fs.readFile(file, (e, data) => {
      if (e) return problem(req, res, 500, 'This file could not be read');
      const utf16 = data[0] === 0xff && data[1] === 0xfe; // some Windows editors save like this
      send(req, res, 200, Buffer.concat([data, Buffer.from(RELOAD, utf16 ? 'utf16le' : 'utf8')]), utf16 ? { 'Content-Type': 'text/html; charset=utf-16le' } : {});
    });

    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
    const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); return res.end(); }
    let start = 0, end = info.size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); // needed to jump around in a video
    if (range && (range[1] || range[2])) {
      start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
      if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); return res.end(); }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    }
    headers['Content-Length'] = Math.max(0, end - start + 1);
    if (req.method === 'HEAD' || !info.size) { res.writeHead(status, headers); return res.end(); }
    const stream = fs.createReadStream(file, { start, end });
    stream.once('open', () => { res.writeHead(status, headers); stream.pipe(res); });
    stream.on('error', () => { if (res.headersSent) res.destroy(); else problem(req, res, 500, 'This file could not be read'); });
    res.on('close', () => stream.destroy());
  };
  const server = http.createServer((req, res) => {
    // One bad file or folder must never stop the server
    try { answer(req, res); } catch (e) { if (res.headersSent) res.destroy(); else problem(req, res, 500, 'This could not be read'); }
  });

  if (base && reload) {
    let timer;
    try {
      watcher = fs.watch(base, { recursive: true }, (event, changed) => {
        if (changed && /(^|[/\\])(\.|node_modules([/\\]|$))/.test(String(changed))) return;
        clearTimeout(timer);
        timer = setTimeout(() => pages.forEach(p => p.write('data: reload\n\n')), 80);
      });
      watcher.on('error', () => {});
    } catch (e) { console.log('Files cannot be watched here, so pages will not reload by themselves.'); }
  }
  server.on('close', () => { if (watcher) watcher.close(); });
  return server;
}

/** Starts on the wanted port, or the next free one. */
function listen(server, port, host, tries = 20) {
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      const failed = e => { if (e.code === 'EADDRINUSE' && left > 0 && p < 65535) attempt(p + 1, left - 1); else reject(e); };
      server.once('error', failed);
      server.listen(p, host, () => { server.removeListener('error', failed); resolve(server.address().port); });
    };
    attempt(port, tries);
  });
}

module.exports = { createServer, listen };

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = { port: 3000, lan: false, reload: true, root: null };
  const stop = text => { console.error(text); process.exit(1); };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port') options.port = Number(args[++i]);
    else if (args[i] === '--lan') options.lan = true;
    else if (args[i] === '--no-reload') options.reload = false;
    else if (args[i].startsWith('-')) stop(`Unknown option ${args[i]}. Use --port, --lan or --no-reload.`);
    else options.root = args[i];
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) stop('The port must be a number from 1 to 65535.');
  let page = '';
  if (options.root) {
    if (!fs.existsSync(options.root)) stop(`There is no file or folder at ${options.root}`);
    options.root = path.resolve(options.root);
    if (!fs.statSync(options.root).isDirectory()) { page = encodeURIComponent(path.basename(options.root)); options.root = path.dirname(options.root); }
  }
  listen(createServer(options), options.port, options.lan ? '0.0.0.0' : '127.0.0.1').then(port => {
    if (port !== options.port) console.log(`Port ${options.port} is in use, so this uses ${port}.`);
    console.log(`Showing ${options.root ? options.root : 'a test page'} at http://localhost:${port}/${page}`);
    if (options.lan) Object.values(os.networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal).forEach(n => console.log(`On your network: http://${n.address}:${port}/${page} (anyone on it can open this)`));
    console.log('Press Ctrl+C to stop.');
  }).catch(e => stop(`Could not start: ${e.message}`));
}
