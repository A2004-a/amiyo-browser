const storageManager = require('./storage-manager');
const SearchEngines = require('../src/js/search-engines');
const localSites = require('./local-sites');

class NavigationController {
  constructor() {
    this.searchEngines = Object.fromEntries(SearchEngines.ENGINES.map(e => [e.id, e.url]));
    this.suggestionCache = new Map(); // "engine:query" -> { timestamp, results }
  }

  isInternalUrl(url) {
    if (!url) return false;
    return url.startsWith('amiyo://') || url.startsWith('aether://');
  }

  isDirectUrl(input) {
    return SearchEngines.isDirectUrl(input);
  }

  resolveBang(input) {
    const match = SearchEngines.matchBang(input);
    return match ? SearchEngines.buildUrl(match.engine, match.query) : null;
  }

  resolveCustomEngine(input, customEnginesList = null) {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim();
    try {
      const customEngines = customEnginesList || (storageManager.getCustomSearchEngines ? storageManager.getCustomSearchEngines() : []);
      const spaceIdx = trimmed.indexOf(' ');
      if (spaceIdx > 0) {
        const potentialKw = trimmed.substring(0, spaceIdx).toLowerCase();
        const customQ = trimmed.substring(spaceIdx + 1).trim();
        const matched = customEngines.find(e => e.keyword.toLowerCase() === potentialKw);
        if (matched && matched.searchUrl) {
          return matched.searchUrl.split('%s').join(encodeURIComponent(customQ));
        }
      }
    } catch (e) {}
    return null;
  }

  formatUrl(input, customSearchEngine) {
    return this.resolveUrl(input, customSearchEngine);
  }

  resolveUrl(input, customSearchEngine) {
    if (!input || typeof input !== 'string') {
      return 'aether://newtab';
    }

    const trimmed = input.trim();
    if (!trimmed) {
      return 'aether://newtab';
    }

    // Check if the URL is a search engine wrapper around a direct URL (e.g. https://duckduckgo.com/?q=https%3A%2F%2Fscholarship.up.gov.in%2F)
    if (trimmed.includes('search?q=') || trimmed.includes('duckduckgo.com/?q=') || trimmed.includes('search?p=')) {
      try {
        const u = new URL(trimmed);
        const qParam = u.searchParams.get('q') || u.searchParams.get('p') || u.searchParams.get('text');
        if (qParam && this.isDirectUrl(qParam)) {
          return this.resolveUrl(qParam);
        }
      } catch (e) { }
    }

    // Check for view-source: prefix (Chrome standard)
    if (trimmed.toLowerCase().startsWith('view-source:')) {
      const targetUrl = trimmed.substring('view-source:'.length).trim();
      return `aether://source?url=${encodeURIComponent(targetUrl)}`;
    }

    // Check for internal protocols
    if (trimmed.startsWith('amiyo://') || trimmed.startsWith('aether://')) {
      return trimmed;
    }

    // Brave-style IPFS & IPNS Decentralized Web Gateways
    if (trimmed.startsWith('ipfs://')) {
      const cid = trimmed.substring('ipfs://'.length).replace(/^\/+/, '');
      return `https://dweb.link/ipfs/${cid}`;
    }
    if (trimmed.startsWith('ipns://')) {
      const name = trimmed.substring('ipns://'.length).replace(/^\/+/, '');
      return `https://dweb.link/ipns/${name}`;
    }

    // Check for DuckDuckGo & Chrome Search Bangs
    const bangResolved = this.resolveBang(trimmed);
    if (bangResolved) {
      return bangResolved;
    }

    // Check for user-defined Custom Search Engines (keyword + space + query)
    const customResolved = this.resolveCustomEngine(trimmed);
    if (customResolved) {
      return customResolved;
    }

    // Anything with a scheme is used as typed, except script URLs
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
    if (/^about:blank$/i.test(trimmed)) return 'about:blank';

    if (this.isDirectUrl(trimmed)) {
      const local = SearchEngines.localAddress(trimmed);
      if (local) return `http://${local}`;
      let host = trimmed.split(/[/?#]/)[0];
      host = host.startsWith('[') ? host.replace(/\]:\d+$/, ']') : host.replace(/:\d+$/, '');
      return `${SearchEngines.isLocalHost(host) || /^[\d.]+$/.test(host) ? 'http' : 'https'}://${trimmed}`;
    }

    // Otherwise treat as search query
    return this.buildSearchUrl(trimmed, customSearchEngine);
  }

  buildSearchUrl(query, engineId) {
    const settings = storageManager.getSettings();
    const engine = SearchEngines.current(engineId ? { ...settings, searchEngine: engineId } : settings);
    return SearchEngines.buildUrl(engine, query);
  }

  getCleanUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
    try {
      const u = new URL(rawUrl);
      const trackers = [
        'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
        'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'twclid', 'yclid', 'zanpid',
        'mc_eid', 'igshid', '_hsenc', '_hsmi', 'wickedid', 'rb_clickid', 's_kwcid',
        '_ga', '_gl', 'ref_src', 'ref_url', 'mkt_tok', 'gdfms', 'gdftrk', 'gdffi'
      ];
      trackers.forEach(param => u.searchParams.delete(param));
      return u.toString();
    } catch (e) {
      return rawUrl;
    }
  }

  getSecurityStatus(url) {
    if (!url) return { isSecure: false, type: 'unknown', text: 'Not secure' };
    if (url.startsWith('amiyo://') || url.startsWith('aether://')) {
      return { isSecure: true, type: 'internal', text: 'AETHER Internal' };
    }
    if (localSites.isTrustedByUser(url)) {
      return { isSecure: false, type: 'untrusted', text: 'Certificate not checked' };
    }
    if (localSites.isOnThisComputer(url)) {
      return { isSecure: true, type: 'local', text: 'Site on this computer' };
    }
    if (url.startsWith('https://')) {
      return { isSecure: true, type: 'secure', text: 'Secure Connection' };
    }
    if (url.startsWith('http://')) {
      return { isSecure: false, type: 'insecure', text: 'Connection is not secure' };
    }
    if (url.startsWith('file://')) {
      return { isSecure: false, type: 'file', text: 'File on this computer' };
    }
    return { isSecure: false, type: 'unknown', text: 'Unknown' };
  }

  getOmniboxSuggestions(query, isPrivate = false) {
    if (!query || typeof query !== 'string') return [];
    const q = query.toLowerCase().trim();
    if (!q) return [];

    const suggestions = [];
    const addedUrls = new Set();

    // 1. Check internal pages
    const internalPages = [
      { title: 'New Tab', url: 'aether://newtab' },
      { title: 'History', url: 'aether://history' },
      { title: 'Bookmarks', url: 'aether://bookmarks' },
      { title: 'Downloads', url: 'aether://downloads' },
      { title: 'Settings', url: 'aether://settings' },
      { title: 'Code Tester', url: 'aether://code' }
    ];
    for (const page of internalPages) {
      if (page.title.toLowerCase().includes(q) || page.url.toLowerCase().includes(q)) {
        suggestions.push({
          type: 'internal',
          title: page.title,
          url: page.url,
          favicon: ''
        });
        addedUrls.add(page.url);
      }
    }

    // 2. Check Bookmarks
    const bookmarks = storageManager.getBookmarks();
    for (const bm of bookmarks) {
      if ((bm.title && bm.title.toLowerCase().includes(q)) || (bm.url && bm.url.toLowerCase().includes(q))) {
        if (!addedUrls.has(bm.url)) {
          suggestions.push({
            type: 'bookmark',
            title: bm.title,
            url: bm.url,
            favicon: bm.favicon
          });
          addedUrls.add(bm.url);
          if (suggestions.length >= 6) break;
        }
      }
    }

    // 3. Check History (suppressed in private windows to protect privacy)
    if (!isPrivate) {
      const history = storageManager.getHistory();
      for (const h of history) {
        if ((h.title && h.title.toLowerCase().includes(q)) || (h.url && h.url.toLowerCase().includes(q))) {
          if (!addedUrls.has(h.url)) {
            suggestions.push({
              type: 'history',
              title: h.title,
              url: h.url,
              favicon: h.favicon
            });
            addedUrls.add(h.url);
            if (suggestions.length >= 10) break;
          }
        }
      }
    }

    // 4. Add Search Query or Direct Navigate item
    if (this.isDirectUrl(query)) {
      const directUrl = this.resolveUrl(query);
      suggestions.unshift({
        type: 'navigate',
        title: `Open ${query}`,
        url: directUrl,
        query: query,
        isDirect: true
      });
    } else {
      const bang = SearchEngines.matchBang(query);
      const engine = bang ? bang.engine : SearchEngines.current(storageManager.getSettings());
      const text = bang ? bang.query : query.trim();
      suggestions.unshift({
        type: 'search',
        title: `Search ${engine.name} for "${text}"`,
        url: SearchEngines.buildUrl(engine, text),
        query: text,
        engine: engine.id
      });
    }

    return suggestions.slice(0, 8);
  }

  /**
   * Live suggestions from the chosen engine only. Requests go through the tab's
   * own session, so they follow the proxy setting and send no cookies.
   */
  async fetchSearchSuggestions(query, engineId = 'google', fetcher = null) {
    const engine = SearchEngines.get(engineId);
    const url = engine && SearchEngines.buildSuggestUrl(engine, query);
    if (!url) return [];

    const cacheKey = `${engine.id}:${query.toLowerCase()}`;
    const cached = this.suggestionCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 300000) return cached.results;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    try {
      const res = await (fetcher || fetch)(url, { credentials: 'omit', signal: controller.signal });
      if (!res.ok) return [];
      const results = SearchEngines.parseSuggestions(await res.json()).slice(0, 10);
      if (this.suggestionCache.size > 300) this.suggestionCache.delete(this.suggestionCache.keys().next().value);
      this.suggestionCache.set(cacheKey, { timestamp: Date.now(), results });
      return results;
    } catch (e) {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  // Never send keystrokes from private windows, addresses, or when the setting is off.
  shouldFetchOnline(query, isPrivate) {
    const q = (query || '').trim();
    if (isPrivate || q.length < 2 || q.length > 100 || q.startsWith('@')) return false;
    if (storageManager.getSettings().searchSuggestions === false) return false;
    return !this.isDirectUrl(q) && !/^[a-z][a-z0-9+.-]*:/i.test(q);
  }

  async getSuggestionsAsync(query, isPrivate = false, fetcher = null) {
    const local = this.getOmniboxSuggestions(query, isPrivate);
    if (typeof query !== 'string' || !this.shouldFetchOnline(query, isPrivate)) return local;

    const bang = SearchEngines.matchBang(query);
    const engine = bang ? bang.engine : SearchEngines.current(storageManager.getSettings());
    const text = bang ? bang.query : query.trim();
    const online = await this.fetchSearchSuggestions(text, engine.id, fetcher);

    const saved = local.slice(1);
    const extra = online
      .filter(s => s.toLowerCase() !== text.toLowerCase())
      .map(s => ({ type: 'search', title: s, url: SearchEngines.buildUrl(engine, s), query: s, engine: engine.id }));
    // Top saved pages first, then what the engine suggests, then the rest
    return [local[0], ...saved.slice(0, 2), ...extra.slice(0, 5), ...saved.slice(2)].filter(Boolean).slice(0, 8);
  }
}

module.exports = new NavigationController();

