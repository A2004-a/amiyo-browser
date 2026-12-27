/**
 * Help for sites running on this computer or the local network.
 */
const net = require('net');
const { isLocalHost, isLoopback } = require('../src/js/search-engines');

const parse = url => { try { return new URL(url); } catch (e) { return null; } };

class LocalSites {
  constructor() {
    this.seen = new Map(); // "host:port" -> fingerprint of the last certificate that was refused
    this.trusted = new Map(); // the same, for those the user opened anyway. Forgotten when AETHER closes.
  }

  key(url) {
    const u = parse(url);
    return u && /^(https|wss):$/.test(u.protocol) && isLocalHost(u.hostname) ? `${u.hostname}:${u.port || 443}` : null;
  }

  /** For Electron's certificate-error event: true only for the exact certificate the user accepted. */
  acceptCertificate(url, certificate) {
    const key = this.key(url);
    if (!key) return false;
    this.seen.set(key, certificate.fingerprint);
    return this.trusted.get(key) === certificate.fingerprint;
  }

  /** The user chose to open it. Only possible for local addresses. */
  trust(url) {
    const key = this.key(url);
    if (!key || !this.seen.has(key)) return false;
    this.trusted.set(key, this.seen.get(key));
    return true;
  }

  isTrustedByUser(url) {
    const key = this.key(url);
    return !!key && this.trusted.has(key);
  }

  isOnThisComputer(url) {
    const u = parse(url);
    return !!u && /^https?:$/.test(u.protocol) && isLoopback(u.hostname);
  }

  /** The other way to open a local site when it does not speak the protocol that was asked for */
  otherProtocol(url, code) {
    const u = parse(url);
    if (!u || !u.port || !isLocalHost(u.hostname)) return null;
    if (u.protocol === 'https:' && code === -107) return url.replace(/^https:/i, 'http:');
    if (u.protocol === 'http:' && code === -324) return url.replace(/^http:/i, 'https:');
    return null;
  }

  /** Calls back once something answers at this address. Stops when `stillWanted` is false, or after half an hour. */
  waitUntilRunning(url, stillWanted, done, { every = 1000, limit = 30 * 60 * 1000 } = {}) {
    const u = parse(url);
    const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const end = Date.now() + limit;
    const again = () => { const t = setTimeout(attempt, every); if (t.unref) t.unref(); };
    const attempt = () => {
      if (Date.now() > end || !stillWanted()) return;
      const socket = net.connect({ host: host.endsWith('.localhost') ? 'localhost' : host, port });
      socket.setTimeout(900, () => socket.destroy(new Error('timeout')));
      socket.once('connect', () => { socket.destroy(); if (stillWanted()) done(); });
      socket.once('error', again);
    };
    again();
  }
}

module.exports = new LocalSites();
