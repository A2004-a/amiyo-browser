/**
 * Community filter lists: ads and trackers (EasyList, EasyPrivacy, uBlock Origin)
 * and dangerous sites (phishing and malware). They are downloaded, not shipped,
 * and matched on this computer: no visited address is ever sent anywhere.
 */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { session } = require('electron');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const storageManager = require('./storage-manager');

const AD_LISTS = [
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/easyprivacy.txt',
  'https://ublockorigin.github.io/uAssetsCDN/filters/filters.min.txt',
  'https://ublockorigin.github.io/uAssetsCDN/filters/quick-fixes.min.txt',
  'https://ublockorigin.github.io/uAssetsCDN/filters/unbreak.min.txt'
];
const RESOURCES = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json';
const DANGER_LISTS = [
  'https://malware-filter.pages.dev/phishing-filter-domains.txt',
  'https://malware-filter.pages.dev/urlhaus-filter-domains-online.txt'
];
const HOUR = 3600 * 1000;

// Ordinary files that must load, and trackers that must not. A new list that gets these wrong is not used.
const MUST_LOAD = [
  ['https://code.jquery.com/jquery.js', 'script', 'https://news.example/'],
  ['https://cdn.jsdelivr.net/npm/vue@3/dist/vue.global.js', 'script', 'https://shop.example/'],
  ['https://www.youtube.com/s/desktop/abc/jsbin/desktop_polymer.vflset/desktop_polymer.js', 'script', 'https://www.youtube.com/'],
  ['https://github.githubassets.com/assets/app.js', 'script', 'https://github.com/'],
  ['https://js.stripe.com/v3/', 'script', 'https://shop.example/'],
  ['https://accounts.google.com/gsi/client', 'script', 'https://shop.example/'],
  ['https://fonts.googleapis.com/css2?family=Inter', 'stylesheet', 'https://news.example/'],
  ['https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg', 'image', 'https://en.wikipedia.org/'],
  ['https://api.example.com/v1/items', 'xhr', 'https://app.example.com/']
];
const MUST_BLOCK = [
  ['https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script', 'https://news.example/'],
  ['https://www.google-analytics.com/analytics.js', 'script', 'https://news.example/']
];
function selfTest(engine) {
  const hit = ([url, type, sourceUrl]) => { const m = engine.match(Request.fromRawDetails({ url, type, sourceUrl })); return m.match || !!m.redirect; };
  const wrong = [...MUST_LOAD.filter(hit), ...MUST_BLOCK.filter(x => !hit(x))];
  if (wrong.length) throw new Error(`self-test failed for ${wrong.map(w => w[0]).join(', ')}`);
}

class FilterLists {
  constructor() {
    this.engine = null;
    this.danger = new Set();
    this.allowed = new Set(); // dangerous sites the user chose to open, until the app closes
    this.meta = {};
    this.busy = null;
    this.error = null;
  }

  get dir() { return path.join(storageManager.dataDir, 'filters'); }
  file(name) { return path.join(this.dir, name); }

  async start() {
    const read = (name, encoding) => fs.promises.readFile(this.file(name), encoding).catch(() => null);
    const [meta, engine, danger] = await Promise.all([read('meta.json', 'utf8'), read('engine.bin'), read('danger.txt', 'utf8')]);
    try { this.meta = JSON.parse(meta) || {}; } catch (e) {}
    if (engine) {
      try { const e = this.open(engine); selfTest(e); this.engine = e; } catch (e) { this.meta.ads = 0; } // made by another version
    } else this.meta.ads = 0;
    if (danger) this.setDanger(danger); else this.meta.danger = 0;
    const refresh = () => this.update().catch(e => console.error('Filter lists:', e.message));
    setTimeout(refresh, this.engine ? 15000 : 1500).unref();
    setInterval(refresh, 3 * HOUR).unref();
  }

  open(data) {
    const engine = FiltersEngine.deserialize(data);
    engine.updateEnv(new Map([['env_chromium', true]])); // some rules are only for Chromium browsers
    return engine;
  }

  setDanger(text) {
    this.danger = new Set(text.split('\n').map(l => l.trim().toLowerCase()).filter(l => l && !/^[#!]/.test(l)));
  }

  status() {
    return { rules: this.engine ? this.meta.rules : 0, sites: this.danger.size, updated: this.meta.ads || null, dangerUpdated: this.meta.danger || null, busy: !!this.busy, error: this.error };
  }

  update(force = false) {
    if (!this.busy) this.busy = this._update(force).finally(() => { this.busy = null; });
    return this.busy;
  }

  async _update(force) {
    const settings = storageManager.getSettings();
    const due = (when, hours) => force || !when || Date.now() - when > hours * HOUR;
    const jobs = [];
    if (settings.filterLists !== false && due(this.meta.ads, 48)) jobs.push(this.updateAds());
    if (settings.dangerousSites !== false && due(this.meta.danger, 12)) jobs.push(this.updateDanger());
    if (!jobs.length) return this.status();
    const failed = (await Promise.allSettled(jobs)).find(r => r.status === 'rejected');
    this.error = failed ? 'Some lists could not be downloaded. The previous ones stay in use.' : null;
    if (failed) console.error('Filter lists:', failed.reason.message);
    await this.write('meta.json', JSON.stringify(this.meta));
    return this.status();
  }

  // Goes through the browser's own network, so a proxy is respected
  async download(url, minLength) {
    const res = await session.defaultSession.fetch(url, { signal: AbortSignal.timeout(60000), credentials: 'omit' });
    const text = await res.text();
    if (!res.ok || text.length < minLength || /^\s*<(!doctype|html)/i.test(text)) throw new Error(`${url} answered ${res.status} with ${text.length} characters`);
    return text;
  }

  async write(name, data) {
    await fs.promises.mkdir(this.dir, { recursive: true });
    await fs.promises.writeFile(this.file(`${name}.tmp`), data);
    await fs.promises.rename(this.file(`${name}.tmp`), this.file(name));
  }

  async updateAds() {
    const [resources, ...lists] = await Promise.all([this.download(RESOURCES, 10000), ...AD_LISTS.map(url => this.download(url, 10000))]);
    const { data, rules } = await new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'filter-worker.js'), { workerData: { lists, resources } });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', code => reject(new Error(`worker ended (${code})`)));
    });
    if (rules < 50000) throw new Error(`only ${rules} rules`);
    const engine = this.open(data);
    selfTest(engine);
    this.engine = engine;
    Object.assign(this.meta, { ads: Date.now(), rules });
    await this.write('engine.bin', data);
  }

  async updateDanger() {
    const text = (await Promise.all(DANGER_LISTS.map(url => this.download(url, 1000)))).join('\n');
    this.setDanger(text);
    this.meta.danger = Date.now();
    await this.write('danger.txt', text);
  }

  // ---- matching ----
  match(url, type, sourceUrl) {
    if (!this.engine || storageManager.cache.settings.filterLists === false) return null;
    const { match, redirect } = this.engine.match(Request.fromRawDetails({ url, type, sourceUrl }));
    return { blocked: match || !!redirect, redirect: redirect ? redirect.dataUrl : null };
  }

  dangerHost(url) {
    if (!this.danger.size || storageManager.cache.settings.dangerousSites === false) return null;
    let host;
    try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return null; }
    if (this.allowed.has(host)) return null;
    for (let name = host; name.includes('.'); name = name.slice(name.indexOf('.') + 1)) {
      if (this.danger.has(name)) return host;
      if (/^[\d.]+$/.test(name)) return null;
    }
    return null;
  }

  /** CSS and scripts for one page. Pass what the page contains to also get the rules for its own classes. */
  cosmetics(url, domain, dom) {
    if (!this.engine || storageManager.cache.settings.filterLists === false) return null;
    const { hostname } = new URL(url);
    const first = !dom;
    const { active, styles, scripts } = this.engine.getCosmeticsFilters({
      url, hostname, domain, ...(dom || {}),
      getBaseRules: first, getInjectionRules: first, getExtendedRules: false, getRulesFromHostname: first, getRulesFromDOM: !first
    });
    return active === false ? { styles: '', scripts: [] } : { styles, scripts };
  }
}

module.exports = new FilterLists();
