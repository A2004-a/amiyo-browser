/**
 * Single source of truth for search engines, used by both the browser UI and
 * the main process. Add an engine here and it appears everywhere.
 *
 * suggest: endpoint that returns live suggestions, or null when the engine has
 * none. An engine without one simply shows no online suggestions: the typed
 * text is never sent to a different company's server.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SearchEngines = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const ENGINES = [
    // General
    { id: 'google', name: 'Google', group: 'Popular', color: '#4285F4', letter: 'G', keywords: ['g', 'google'], url: 'https://www.google.com/search?q=%s', suggest: 'https://suggestqueries.google.com/complete/search?client=chrome&q=%s' },
    { id: 'bing', name: 'Bing', group: 'Popular', color: '#0C8484', letter: 'b', keywords: ['b', 'bing'], url: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' },
    { id: 'yahoo', name: 'Yahoo', group: 'Popular', color: '#6001D2', letter: 'Y', keywords: ['yahoo'], url: 'https://search.yahoo.com/search?p=%s', suggest: 'https://search.yahoo.com/sugg/gossip/gossip-us-ura/?output=sd1&command=%s' },

    // Privacy
    { id: 'duckduckgo', name: 'DuckDuckGo', group: 'Private', color: '#DE5833', letter: 'D', keywords: ['d', 'ddg'], url: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?q=%s&type=list' },
    { id: 'brave', name: 'Brave Search', group: 'Private', color: '#FB542B', letter: 'B', keywords: ['br', 'brave'], url: 'https://search.brave.com/search?q=%s', suggest: 'https://search.brave.com/api/suggest?q=%s' },
    { id: 'startpage', name: 'Startpage', group: 'Private', color: '#5B6BF5', letter: 'S', keywords: ['sp', 'startpage'], url: 'https://www.startpage.com/do/search?q=%s', suggest: 'https://www.startpage.com/osuggestions?q=%s' },
    { id: 'qwant', name: 'Qwant', group: 'Private', color: '#5C4DDC', letter: 'Q', keywords: ['q', 'qwant'], url: 'https://www.qwant.com/?q=%s', suggest: null },
    { id: 'mojeek', name: 'Mojeek', group: 'Private', color: '#5A9E2F', letter: 'M', keywords: ['mj', 'mojeek'], url: 'https://www.mojeek.com/search?q=%s', suggest: null },
    { id: 'swisscows', name: 'Swisscows', group: 'Private', color: '#D9363E', letter: 'S', keywords: ['sw', 'swisscows'], url: 'https://swisscows.com/en/web?query=%s', suggest: 'https://api.swisscows.com/suggest?query=%s' },
    { id: 'kagi', name: 'Kagi', group: 'Private', note: 'paid account', color: '#C58A00', letter: 'K', keywords: ['k', 'kagi'], url: 'https://kagi.com/search?q=%s', suggest: 'https://kagisuggest.com/api/autosuggest?q=%s' },

    // Planet, AI, regional
    { id: 'ecosia', name: 'Ecosia', group: 'More', note: 'plants trees', color: '#36846A', letter: 'E', keywords: ['e', 'ecosia'], url: 'https://www.ecosia.org/search?q=%s', suggest: 'https://ac.ecosia.org/autocomplete?q=%s&type=list' },
    { id: 'perplexity', name: 'Perplexity', group: 'More', note: 'AI answers', color: '#20808D', letter: 'P', keywords: ['p', 'pplx'], url: 'https://www.perplexity.ai/search?q=%s', suggest: null },
    { id: 'yandex', name: 'Yandex', group: 'More', color: '#E8352B', letter: 'Я', keywords: ['ya', 'yandex'], url: 'https://yandex.com/search/?text=%s', suggest: 'https://suggest.yandex.com/suggest-ff.cgi?part=%s' },
    { id: 'baidu', name: 'Baidu', group: 'More', color: '#2932E1', letter: 'B', keywords: ['bd', 'baidu'], url: 'https://www.baidu.com/s?wd=%s', suggest: null },
    { id: 'naver', name: 'Naver', group: 'More', color: '#03A94D', letter: 'N', keywords: ['nv', 'naver'], url: 'https://search.naver.com/search.naver?query=%s', suggest: 'https://ac.search.naver.com/nx/ac?q=%s&st=100&r_format=json&r_enc=UTF-8' },
    { id: 'wikipedia', name: 'Wikipedia', group: 'More', color: '#54595D', letter: 'W', keywords: ['w', 'wiki'], url: 'https://en.wikipedia.org/wiki/Special:Search?search=%s', suggest: 'https://en.wikipedia.org/w/api.php?action=opensearch&search=%s' }
  ];

  // Site shortcuts: usable as "!yt cats" but not offered as a default engine.
  const SITES = [
    { id: 'youtube', name: 'YouTube', keywords: ['yt', 'y', 'youtube'], url: 'https://www.youtube.com/results?search_query=%s' },
    { id: 'github', name: 'GitHub', keywords: ['gh', 'github'], url: 'https://github.com/search?q=%s' },
    { id: 'reddit', name: 'Reddit', keywords: ['r', 'reddit'], url: 'https://www.reddit.com/search/?q=%s' },
    { id: 'stackoverflow', name: 'Stack Overflow', keywords: ['so'], url: 'https://stackoverflow.com/search?q=%s' },
    { id: 'amazon', name: 'Amazon', keywords: ['a', 'amazon'], url: 'https://www.amazon.com/s?k=%s' },
    { id: 'maps', name: 'Google Maps', keywords: ['m', 'maps'], url: 'https://www.google.com/maps/search/%s' },
    { id: 'images', name: 'Google Images', keywords: ['i', 'img'], url: 'https://www.google.com/search?udm=2&q=%s' },
    { id: 'translate', name: 'Google Translate', keywords: ['tr'], url: 'https://translate.google.com/?sl=auto&text=%s' },
    { id: 'x', name: 'X', keywords: ['t', 'x'], url: 'https://x.com/search?q=%s' },
    { id: 'npm', name: 'npm', keywords: ['npm'], url: 'https://www.npmjs.com/search?q=%s' },
    { id: 'mdn', name: 'MDN', keywords: ['mdn'], url: 'https://developer.mozilla.org/en-US/search?q=%s' }
  ];

  const byId = new Map(ENGINES.map(e => [e.id, e]));
  const byKeyword = new Map();
  for (const e of [...ENGINES, ...SITES]) {
    for (const k of e.keywords) if (!byKeyword.has(k)) byKeyword.set(k, e);
  }

  const fill = (template, query) => template.split('%s').join(encodeURIComponent(query));

  function hostOf(url) {
    try { return new URL(url.replace('%s', 'x')).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  // The engine the user picked. "custom" uses the URL typed in Settings.
  function current(settings) {
    const id = String((settings && settings.searchEngine) || 'google').toLowerCase();
    if (id === 'custom' && settings && isValidTemplate(settings.customSearchUrl)) {
      const url = settings.customSearchUrl;
      return { id: 'custom', name: hostOf(url) || 'Custom', color: '#64748B', letter: '?', keywords: [], url, suggest: null };
    }
    return byId.get(id) || byId.get('google');
  }

  function isValidTemplate(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url) && url.includes('%s') && !!hostOf(url);
  }

  // "!yt cats" -> YouTube, or null when it is not a known shortcut.
  function matchBang(input) {
    const m = /^!([a-z0-9]+)\s+(\S.*)$/i.exec(String(input || '').trim());
    const engine = m && byKeyword.get(m[1].toLowerCase());
    return engine ? { engine, query: m[2].trim() } : null;
  }

  // Suggestion endpoints use several response shapes.
  function parseSuggestions(data) {
    const text = x => (typeof x === 'string' ? x : (x && (x.phrase || x.suggestion || x.q || x.k)) || '');
    let list = [];
    if (Array.isArray(data)) list = Array.isArray(data[1]) ? data[1] : data;
    else if (data && Array.isArray(data.r)) list = data.r;
    else if (data && Array.isArray(data.items)) list = (data.items[0] || []).map(i => (Array.isArray(i) ? i[0] : i));
    return list.map(text).filter(Boolean);
  }

  const badge = engine =>
    `<span class="engine-chip" style="background:${engine.color || '#64748B'}" aria-hidden="true">${engine.letter || engine.name[0]}</span>`;

  function optionsHtml(selected) {
    const groups = [...new Set(ENGINES.map(e => e.group))];
    const id = String(selected || 'google').toLowerCase();
    return groups.map(g => `<optgroup label="${g}">${ENGINES.filter(e => e.group === g).map(e =>
      `<option value="${e.id}"${e.id === id ? ' selected' : ''}>${e.name}${e.note ? ` (${e.note})` : ''}</option>`).join('')}</optgroup>`).join('');
  }

  // Short ways to type an address on this computer or network: ":3000", "::1", "myserver:8080", "myserver/"
  function localAddress(text) {
    if (/^::1$/.test(text)) return '[::1]';
    const port = /^:(\d{2,5})([/?#].*)?$/.exec(text);
    if (port) return Number(port[1]) <= 65535 ? `localhost${text}` : null;
    if (/^[a-z][a-z0-9-]*\/$/i.test(text)) return text;
    const named = /^([a-z][a-z0-9-]*):(\d{3,5})([/?#].*)?$/i.exec(text);
    return named && Number(named[2]) <= 65535 && !/^(tel|sms|mailto|callto|fax)$/i.test(named[1]) ? text : null;
  }

  // Shared by the UI and the main process so both agree on "address or search?"
  function isDirectUrl(input) {
    if (!input || typeof input !== 'string') return false;
    const text = input.trim();
    if (!text || /\s/.test(text)) return false;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return true;

    if (localAddress(text)) return true;

    const m = /^([^/?#:]+)(:\d{1,5})?([/?#].*)?$/.exec(text);
    if (!m) return /^\[[0-9a-f:]+\](:\d+)?([/?#].*)?$/i.test(text);
    const host = m[1].toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host.split('.').every(n => Number(n) <= 255);
    if (!host.includes('.')) return false;

    const parts = host.split('.');
    if (parts.some(p => !p || p.startsWith('-') || p.endsWith('-') || !/^[\p{L}\p{N}_-]+$/u.test(p))) return false;
    const tld = parts[parts.length - 1];
    if (!/^(xn--[a-z0-9-]+|\p{L}{2,})$/u.test(tld)) return false; // rules out 3.14 and v1.2
    // "index.js", "notes.txt": file names people search for, not sites.
    const fileLike = /^(js|jsx|ts|tsx|json|css|html|htm|txt|md|pdf|png|jpg|jpeg|gif|svg|exe|dmg|doc|docx|xls|xlsx|csv|log|cpp|java|yml|yaml)$/;
    return !(parts.length === 2 && !m[2] && !m[3] && fileLike.test(tld));
  }

  // This computer itself, not other machines on the network
  const isLoopback = host => {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0' || /^127\.\d+\.\d+\.\d+$/.test(h);
  };

  const isLocalHost = host => {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    return isLoopback(h) || h.endsWith('.local') || h.endsWith('.test') || h.endsWith('.internal') ||
      /^10\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^169\.254\.\d+\.\d+$/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h) || (!!h && !h.includes('.') && !h.includes(':')) || /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(h);
  };

  return {
    ENGINES, SITES, current, matchBang, parseSuggestions, isValidTemplate, isDirectUrl, isLocalHost, isLoopback, localAddress, optionsHtml, badge,
    get: id => byId.get(String(id || '').toLowerCase()) || null,
    buildUrl: (engine, query) => fill(engine.url, query),
    buildSuggestUrl: (engine, query) => (engine.suggest ? fill(engine.suggest, query) : null)
  };
});
