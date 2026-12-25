/**
 * Real proxy support. AETHER does not run VPN servers, so it never claims to
 * hide an address by itself: traffic goes through a proxy only when the user
 * supplies one (a company or VPN provider's SOCKS5/HTTP proxy) or runs Tor.
 */
const net = require('net');
const storageManager = require('./storage-manager');

const SCHEMES = ['socks5', 'socks4', 'http', 'https'];

class ProxyController {
  constructor() {
    this.sessions = new Set();
    this.torPort = null;
    this.lastCheck = null;
  }

  settings() {
    const s = storageManager.getSettings();
    return { mode: s.proxyMode || 'off', scheme: s.proxyScheme || 'socks5', host: s.proxyHost || '', port: Number(s.proxyPort) || 0, bypass: s.proxyBypass || [] };
  }

  isActive() {
    return this.settings().mode !== 'off';
  }

  /** Returns an error message, or null when the values can be used. */
  validate({ mode, scheme, host, port }) {
    if (mode === 'off' || mode === 'tor') return null;
    if (mode !== 'custom') return 'Unknown proxy mode.';
    if (!SCHEMES.includes(scheme)) return 'Choose SOCKS5, SOCKS4, HTTP or HTTPS.';
    if (!/^([a-z0-9-]+\.)*[a-z0-9-]+$/i.test(host) && !net.isIP(host)) return 'Enter the proxy address, for example 127.0.0.1.';
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'Enter a port between 1 and 65535.';
    return null;
  }

  buildConfig({ mode, scheme, host, port, bypass }) {
    if (mode === 'off') return { mode: 'system' }; // respect the proxy set in macOS or Windows
    const server = mode === 'tor' ? `socks5://127.0.0.1:${this.torPort || 9050}` : `${scheme}://${net.isIP(host) === 6 ? `[${host}]` : host}:${port}`;
    // No "direct://" fallback: if the proxy stops, pages fail instead of revealing the real address
    return { mode: 'fixed_servers', proxyRules: server, proxyBypassRules: ['<local>', ...bypass].join(',') };
  }

  canConnect(host, port, timeout = 2500) {
    return new Promise(resolve => {
      const socket = net.connect({ host, port });
      const done = ok => { socket.destroy(); resolve(ok); };
      socket.setTimeout(timeout, () => done(false));
      socket.once('connect', () => done(true));
      socket.once('error', () => done(false));
    });
  }

  async findTor() {
    for (const port of [9050, 9150]) { // Tor service, Tor Browser
      if (await this.canConnect('127.0.0.1', port, 1000)) return (this.torPort = port);
    }
    return null;
  }

  async applyTo(ses) {
    this.sessions.add(ses);
    await ses.setProxy(this.buildConfig(this.settings()));
  }

  forget(ses) {
    this.sessions.delete(ses);
  }

  async applyAll() {
    const config = this.buildConfig(this.settings());
    for (const ses of this.sessions) {
      await ses.setProxy(config);
      await ses.closeAllConnections(); // drop connections made the old way
    }
  }

  async start() {
    if (this.settings().mode === 'tor') await this.findTor();
    await this.applyAll();
  }

  getStatus() {
    return { ...this.settings(), active: this.isActive(), torPort: this.torPort, lastCheck: this.lastCheck };
  }

  async save(input = {}) {
    const next = {
      ...this.settings(),
      ...Object.fromEntries(['mode', 'scheme', 'host', 'port', 'bypass'].filter(k => input[k] !== undefined).map(k => [k, input[k]]))
    };
    next.host = String(next.host).trim();
    next.port = Number(next.port) || 0;
    next.bypass = (Array.isArray(next.bypass) ? next.bypass : []).map(d => String(d).trim()).filter(d => /^[*a-z0-9.-]+$/i.test(d));

    const error = this.validate(next);
    if (error) return { ok: false, error, status: this.getStatus() };
    if (next.mode === 'tor' && !(await this.findTor())) {
      return { ok: false, error: 'Tor is not running on this computer. Start Tor or Tor Browser, then try again.', status: this.getStatus() };
    }
    if (next.mode === 'custom' && !(await this.canConnect(next.host, next.port))) {
      return { ok: false, error: `Nothing is answering at ${next.host}:${next.port}.`, status: this.getStatus() };
    }
    storageManager.saveSettings({ proxyMode: next.mode, proxyScheme: next.scheme, proxyHost: next.host, proxyPort: next.port || '', proxyBypass: next.bypass });
    this.lastCheck = null;
    await this.applyAll();
    return { ok: true, status: this.getStatus() };
  }

  /** Asks an outside service which address it sees. Runs only when the user clicks. */
  async check(ses) {
    const started = Date.now();
    const signal = AbortSignal.timeout(15000);
    try {
      if (this.settings().mode === 'tor') {
        const r = await (await ses.fetch('https://check.torproject.org/api/ip', { signal, cache: 'no-store', credentials: 'omit' })).json();
        this.lastCheck = { ok: true, ip: r.IP, isTor: !!r.IsTor, latencyMs: Date.now() - started };
      } else {
        const text = await (await ses.fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal, cache: 'no-store', credentials: 'omit' })).text();
        const get = key => (new RegExp(`^${key}=(.*)$`, 'm').exec(text) || [])[1] || '';
        this.lastCheck = { ok: true, ip: get('ip'), country: get('loc'), latencyMs: Date.now() - started };
      }
    } catch (e) {
      this.lastCheck = { ok: false, error: 'The check did not get an answer. The proxy may be down.' };
    }
    return this.lastCheck;
  }
}

module.exports = new ProxyController();
