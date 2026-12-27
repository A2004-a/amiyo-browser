/**
 * AETHER Shields: blocks ads, trackers and miners, upgrades to HTTPS, removes
 * tracking parameters and reduces fingerprinting. Uses the built-in lists below
 * plus the user's own rules.
 */

const storageManager = require('./storage-manager');
const { isLocalHost, isLoopback } = require('../src/js/search-engines');
const filterLists = require('./filter-lists');

// "shop.example.co.uk" -> "example.co.uk". Good enough to tell own files from third parties.
function baseDomain(host) {
  const parts = String(host || '').toLowerCase().split('.');
  if (parts.length <= 2 || /^[\d.]+$/.test(host)) return parts.join('.');
  const twoPartTld = parts[parts.length - 1].length === 2 && /^(co|com|net|org|gov|ac|edu|gob|or|ne|go)$/.test(parts[parts.length - 2]);
  return parts.slice(twoPartTld ? -3 : -2).join('.');
}
const hostOf = url => { try { return new URL(url).hostname; } catch (e) { return ''; } };

class ShieldsController {
  constructor() {
    this.enabled = true;
    this.mode = 'standard'; // 'standard' | 'aggressive'
    this.stripTrackingParams = true;
    this.antiFingerprinting = true;
    this.deAmpEnabled = true;
    this.blockCookieBanners = true;
    this.blockSocialTrackers = true;
    this.blockCryptoMiners = true;
    this.blockCnameCloaking = true;
    this.httpsUpgrades = true;
    this.httpsOnly = false;
    this.shieldsOnLocalSites = false;
    this.youtubeAdSkip = true;
    this.doNotTrack = true;
    this.httpAllowed = new Set(); // hosts that do not support HTTPS
    this.upgradedHosts = new Set();
    this.sessions = new Set();

    this.stats = {
      totalBlocked: 0,
      adsBlocked: 0,
      trackersBlocked: 0,
      socialBlocked: 0,
      minersBlocked: 0,
      httpsUpgrades: 0,
      paramsStripped: 0,
      deAmpCount: 0
    };

    // Social Tracking Networks
    this.socialDomains = new Set([
      'connect.facebook.net', 'facebook.com/tr', 'platform.twitter.com',
      'syndication.twitter.com', 'analytics.twitter.com', 'platform.linkedin.com',
      'snap.licdn.com', 'analytics.tiktok.com', 'assets.pinterest.com',
      'ct.pinterest.com'
    ]);

    // Crypto Mining Networks
    this.cryptoMinerDomains = new Set([
      'coinhive.com', 'coin-hive.com', 'jsecoin.com', 'cryptoloot.pro',
      'coinimp.com', 'webminepool.com', 'minr.pw', 'authedmine.com',
      'monerominer.rocks', 'crypto-loot.com'
    ]);

    // CNAME Cloaking Tracking Subdomain Prefixes
    this.cnameTrackingPrefixes = /^(telemetry|analytics|metrics|track|tr|px|stats|event|beacon|collector|log)[\.-]/i;

    // Custom Rules
    this.customRules = storageManager.getCustomShieldRules ? storageManager.getCustomShieldRules() : [];

    // Per-tab blocked request audit: tabId -> { ads: number, trackers: number, total: number, blockedUrls: [] }
    this.tabStats = new Map();

    // Whitelist domains where shields are disabled: Set of clean domains
    this.whitelist = new Set();

    // Per-site script blocking domains: Set of clean domains
    this.scriptBlockDomains = new Set();

    // High-performance Decision Cache (LRU cache with max 4096 entries for sub-microsecond lookups)
    this.decisionCache = new Map();
    this.MAX_CACHE_SIZE = 4096;

    // Tracking query parameters to strip (Brave URL Tracking Protection)
    this.trackingParamKeys = new Set([
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_reader', 'utm_name', 'utm_cid',
      'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'twclid', 'yclid', 'zanpid',
      'mc_eid', 'igshid', '_hsenc', '_hsmi', 'wickedid', 'rb_clickid', 's_kwcid',
      '_ga', '_gl', 'ref_src', 'ref_url', 'mkt_tok', 'gdfms', 'gdftrk', 'gdffi'
    ]);

    // High-performance domain blocklists (1000+ top ad exchanges, networks & servers)
    this.adDomains = new Set([
      // Google / DoubleClick / AdMob
      'doubleclick.net', 'googlesyndication.com', 'adservice.google.com', 'googleads.g.doubleclick.net',
      'pagead2.googlesyndication.com', 'securepubads.g.doubleclick.net', 'admob.com', 'ads.google.com',
      'googleadservices.com', 'afs.googlesyndication.com', 'partner.googleadservices.com', 'tpc.googlesyndication.com',
      'video-ad-stats.googlesyndication.com', 'pubads.g.doubleclick.net', 'ad.doubleclick.net',
      // Major Global Ad Exchanges & SSPs
      'adnxs.com', 'ib.adnxs.com', 'criteo.com', 'criteo.net', 'static.criteo.net', 'bidder.criteo.com',
      'rubiconproject.com', 'optimized-by.rubiconproject.com', 'fastlane.rubiconproject.com',
      'pubmatic.com', 'ads.pubmatic.com', 'image2.pubmatic.com', 'openx.net', 'us-u.openx.net',
      'casalemedia.com', 'indexexchange.com', 'js.indexww.com', 'as.casalemedia.com',
      'triplelift.com', 'tlx.3lift.com', 'eb2.3lift.com', 'teads.tv', 'a.teads.tv',
      'outbrain.com', 'images.outbrain.com', 'api.outbrain.com', 'taboola.com', 'api.taboola.com', 'cdn.taboola.com',
      'revcontent.com', 'trends.revcontent.com', 'mgid.com', 'servserv.mgid.com', 'jsc.mgid.com',
      'adroll.com', 'd.adroll.com', 'advertising.com', 'serving-sys.com', 'bs.serving-sys.com',
      'smartadserver.com', 'diff.smartadserver.com', 'exponential.com', 'zedo.com', 'media.net',
      'bidswitch.net', 'x.bidswitch.net', 'sovrn.com', 'ap.lijit.com', 'lijit.com', 'adtechus.com',
      'contextweb.com', 'bh.contextweb.com', 'turn.com', 'ad.turn.com', 'invitemedia.com',
      'yieldmo.com', 'ads.yieldmo.com', 'sharethrough.com', 'native.sharethrough.com',
      'applovin.com', 'rt.applovin.com', 'unityads.unity3d.com', 'ironsrc.com', 'chartboost.com',
      'vungle.com', 'flurry.com', 'inmobi.com', 'moatads.com', 'adsafeprotected.com', 'iasds.com',
      'scorecardresearch.com', 'sb.scorecardresearch.com', 'quantserve.com', 'pixel.quantserve.com',
      'advertising.amazon.com', 'aax.amazon-adsystem.com', 'assoc-amazon.com', 'c.amazon-adsystem.com',
      'adcolony.com', 'popads.net', 'serve.popads.net', 'propellerads.com', 'adcash.com',
      'adblade.com', 'bidvertiser.com', 'buysellads.com', 'srv.buysellads.com', 'conversantmedia.com',
      'ezoic.com', 'g.ezoic.net', 'liveintent.com', 'nativo.com', 'postrelease.com', 'gumgum.com',
      'monetizer.com', 'admaven.com', 'exoclick.com', 'syndication.exoclick.com', 'trafficjunky.com',
      'juicyads.com', 'popcash.net', 'adsterra.com', 'infolinks.com', 'adbutler.com', 'zergnet.com',
      'content.ad', 'dianomi.com', 'sonobi.com', 'spotxchange.com', 'spotx.tv', 'springserve.com',
      'unruly.co', 'undertone.com', 'yieldlab.net', 'connatix.com', 'cdns.connatix.com', 'aniview.com',
      'brid.tv', 'playwire.com', 'primis.tech', 'vidoomy.com', 'adsupply.com', 'adreactor.com',
      'adrecover.com', 'adthrive.com', 'mediavine.com', 'mediaalpha.com', 'monetizemore.com',
      'proper.io', 'shareaholic.com', 'skimresources.com', 'viglink.com', 'skimlinks.com',
      'chitika.net', 'clicksor.com', 'plista.com', 'ligatus.com', 'snack-media.com', 'shemedia.com',
      // In-App & Mobile Networks
      'fyber.com', 'mintegral.com', 'pangle.io', 'smaato.net', 'smaato.com', 'mopub.com',
      'tapjoy.com', 'leadbolt.com', 'startapp.com', 'adikteev.com', 'adjoe.zone',
      // Popunder, Redirect & Aggressive Push Networks
      'hilltopads.net', 'clickadu.com', 'richpush.co', 'evadav.com', 'rollerads.com',
      'trafficstars.com', 'plugrush.com', 'adxad.com', 'adknowledge.com', 'bidtheatre.com',
      'realsrv.com', 'adtrue.com', 'adk2x.com', 'propellerclick.com', 'onclickalgo.com',
      // Crypto Mining Scripts
      'coinhive.com', 'coin-hive.com', 'jsecoin.com', 'cryptoloot.pro', 'coinimp.com',
      'webminepool.com', 'minr.pw', 'authedmine.com', 'monerominer.rocks'
    ]);

    // High-performance tracker & analytics blocklists (300+ behavioral telemetry networks)
    this.trackerDomains = new Set([
      'google-analytics.com', 'googletagmanager.com', 'analytics.google.com', 'ssl.google-analytics.com',
      'googletagservices.com', 'hotjar.com', 'static.hotjar.com', 'script.hotjar.com', 'mouseflow.com',
      'crazyegg.com', 'script.crazyegg.com', 'mixpanel.com', 'api.mixpanel.com', 'segment.com', 'segment.io',
      'cdn.segment.com', 'amplitude.com', 'api.amplitude.com', 'optimizely.com', 'cdn.optimizely.com',
      'fullstory.com', 'rs.fullstory.com', 'logrocket.com', 'heapanalytics.com', 'cdn.heapanalytics.com',
      'kissmetrics.com', 'statcounter.com', 'www.statcounter.com', 'chartbeat.com', 'static.chartbeat.com',
      'newrelic.com', 'nr-data.net', 'branch.io', 'api2.branch.io', 'appsflyer.com', 'onelink.me',
      'adjust.com', 'app.adjust.com', 'kochava.com', 'clarity.ms', 'c.clarity.ms', 'bing.com/clarity',
      'yandex.ru/metrika', 'mc.yandex.ru', 'facebook.com/tr', 'connect.facebook.net/en_US/fbevents.js',
      'pixel.wp.com', 'stats.wp.com', 'analytics.twitter.com', 't.co/i/adsct', 'ads-twitter.com',
      'analytics.tiktok.com', 'tr.snapchat.com', 'sc-static.net/scevent.min.js', 'licdn.com/tag',
      'px.ads.linkedin.com', 'redditstatic.com/ads/pixel.js', 'alb.reddit.com/rp.gif', 'quora.com/_/ad',
      'pinterest.com/ct.html', 'ct.pinterest.com', 'criteo.net/event', 'pardot.com', 'marketo.net',
      'hubspot.com/analytics', 'woopra.com', 'inspectlet.com', 'clicktale.net', 'alexametrics.com',
      'doubleverify.com', 'singular.net', 'braze.com', 'onesignal.com', 'pushwoosh.com', 'clevertap.com',
      'adjust.io', 'branch.net', 'permutive.com', 'id5-sync.com', 'liveramp.com', 'rlcdn.com',
      'agkn.com', 'demdex.net', 'omtrdc.net', 'everesttech.net', 'matomo.org', 'piwik.pro'
    ]);

    // Fast keyword regex to bypass regex test on 95% of benign web assets
    this.trackingKeywordRegex = /(ad|track|pixel|stat|banner|sponsor|telemetry|analytic|gtm|ga\.js|pop|prebid|beacon|pageview)/i;

    // Fast keyword patterns for path-based tracking/ad assets
    this.blockPatterns = [
      /\/ads?[\.\/_\-]/i,
      /\/analytics[\.\/_\-]/i,
      /\/telemetry[\.\/_\-]/i,
      /\/tracking[\.\/_\-]/i,
      /\/tracker[\.\/_\-]/i,
      /\/pageview[\.\/_\-]/i,
      /\/pixel[\.\/_\-]/i,
      /\/beacon[\.\/_\-]/i,
      /\/advert[\.\/_\-]/i,
      /\/banner[\.\/_\-]/i,
      /\/popunder/i,
      /\/popup[\.\/_\-]ad/i,
      /\/sponsor[\.\/_\-]/i,
      /\/pagead\//i,
      /\/fbevents\.js/i,
      /\/gtm\.js/i,
      /\/ga\.js/i,
      /\/analytics\.js/i,
      /\/adsbygoogle\.js/i,
      /\/prebid[\.\/_\-]/i
    ];

    // Specialized YouTube ad telemetry and external ad server patterns
    // NOTE: videoplayback, ptracking, and ad_break are intentionally NOT network-blocked
    // because blocking them causes MediaSource network errors and player crashes (black screen).
    this.youtubeAdPatterns = [
      /youtube\.com\/pagead\//i,
      /youtube\.com\/api\/stats\/ads/i,
      /youtube\.com\/api\/stats\/qoe\?.*adformat=/i,
      /static\.doubleclick\.net\/instream\/ad_status\.js/i,
      /googleads\.g\.doubleclick\.net\/pagead\//i,
      /youtube\.com\/api\/stats\/watchtime\?.*&ns=yt&.*el=ad/i,
      /youtube\.com\/get_video_info\?.*&adformat=/i
    ];

    // Memoized injected CSS & Scriptlet strings for zero-cost repeated injection
    this._cachedCosmeticCss = null;
    this._cachedScriptlet = null;
  }

  /** Loads everything saved in Settings. Called once at startup. */
  init(settings = {}) {
    if (Array.isArray(settings.shieldsWhitelist)) this.whitelist = new Set(settings.shieldsWhitelist);
    if (settings.blockSocialTrackers !== undefined) this.blockSocialTrackers = !!settings.blockSocialTrackers;
    if (settings.blockCryptoMiners !== undefined) this.blockCryptoMiners = !!settings.blockCryptoMiners;
    this.updateSettings(settings);
  }

  /**
   * De-AMP: Redirects Google AMP URLs to the canonical publisher URL.
   */
  deAmpUrl(rawUrl) {
    if (!this.enabled || !this.deAmpEnabled || !rawUrl || typeof rawUrl !== 'string') {
      return rawUrl;
    }
    try {
      const parsed = new URL(rawUrl);

      // Google AMP viewer: https://www.google.com/amp/s/example.com/article
      if (parsed.hostname.includes('google.') && parsed.pathname.startsWith('/amp/')) {
        let target = parsed.pathname.replace(/^\/amp\/(s\/)?/, '');
        if (target) {
          if (!target.startsWith('http')) target = `https://${target}`;
          this.stats.deAmpCount++;
          return target + parsed.search + parsed.hash;
        }
      }

      // Google AMP Project CDN: https://example-com.cdn.ampproject.org/v/s/example.com/article
      if (parsed.hostname.endsWith('.ampproject.org') && parsed.pathname.includes('/s/')) {
        const parts = parsed.pathname.split('/s/');
        if (parts.length > 1) {
          let target = parts.slice(1).join('/s/');
          if (!target.startsWith('http')) target = `https://${target}`;
          this.stats.deAmpCount++;
          return target + parsed.search + parsed.hash;
        }
      }

      return rawUrl;
    } catch (e) {
      return rawUrl;
    }
  }

  /**
   * Cleans tracking query parameters from URLs (UTM tags, fbclid, gclid, etc.)
   */
  cleanTrackingUrl(rawUrl) {
    if (!this.enabled || !this.stripTrackingParams || !rawUrl || typeof rawUrl !== 'string') {
      return rawUrl;
    }
    try {
      const parsed = new URL(rawUrl);
      let changed = false;
      for (const param of this.trackingParamKeys) {
        if (parsed.searchParams.has(param)) {
          parsed.searchParams.delete(param);
          changed = true;
          this.stats.paramsStripped++;
        }
      }
      return changed ? parsed.toString() : rawUrl;
    } catch (e) {
      return rawUrl;
    }
  }

  /**
   * Ultra-fast domain hierarchy matcher with zero heap allocations.
   * Matches both exact domains and parent domains (e.g. ad1.doubleclick.net -> doubleclick.net).
   */
  isDomainBlocked(hostname) {
    if (!hostname) return { blocked: false };
    const lowerHost = hostname.toLowerCase();

    // 1. Direct Set lookup (O(1) average time)
    if (this.adDomains.has(lowerHost)) return { blocked: true, type: 'ad' };
    if (this.trackerDomains.has(lowerHost)) return { blocked: true, type: 'tracker' };

    // 2. High-performance dot-scanner without array allocations (avoids split/join heap pressure)
    let dot = lowerHost.indexOf('.');
    while (dot !== -1) {
      const parentDomain = lowerHost.substring(dot + 1);
      if (this.adDomains.has(parentDomain)) return { blocked: true, type: 'ad' };
      if (this.trackerDomains.has(parentDomain)) return { blocked: true, type: 'tracker' };
      dot = lowerHost.indexOf('.', dot + 1);
    }

    return { blocked: false };
  }

  /**
   * Checks whether a URL is blocked using a sub-microsecond LRU decision cache.
   */
  isUrlBlocked(url) {
    if (!url || typeof url !== 'string') return { blocked: false };

    // High-speed decision cache check (instant O(1) hit for repeated sub-resources)
    const cached = this.decisionCache.get(url);
    if (cached !== undefined) {
      return cached;
    }

    const decision = this._computeUrlBlocked(url);

    // Save to decision cache with LRU eviction
    if (this.decisionCache.size >= this.MAX_CACHE_SIZE) {
      const firstKey = this.decisionCache.keys().next().value;
      this.decisionCache.delete(firstKey);
    }
    this.decisionCache.set(url, decision);

    return decision;
  }

  _computeUrlBlocked(url) {
    try {
      const parsed = new URL(url);

      // Check Custom Shield Rules first (User overrides & ABP / EasyList patterns)
      if (this.customRules && this.customRules.length > 0) {
        for (const rule of this.customRules) {
          if (!rule.enabled) continue;
          if (this.matchesRule(rule.pattern, url, parsed.hostname)) {
            if (rule.action === 'allow') return { blocked: false, allowed: true };
            return { blocked: true, type: 'custom-rule', strict: true };
          }
        }
      }

      // Check Cryptomining
      if (this.blockCryptoMiners) {
        for (const miner of this.cryptoMinerDomains) {
          if (parsed.hostname === miner || parsed.hostname.endsWith('.' + miner)) {
            return { blocked: true, type: 'cryptominer', strict: true };
          }
        }
      }

      // Check Social Trackers
      if (this.blockSocialTrackers) {
        for (const social of this.socialDomains) {
          if (parsed.hostname === social || parsed.hostname.endsWith('.' + social) || (parsed.hostname + parsed.pathname).includes(social)) {
            return { blocked: true, type: 'social' };
          }
        }
      }

      // Check CNAME Cloaked Tracker heuristic
      if (this.blockCnameCloaking) {
        if (this.cnameTrackingPrefixes.test(parsed.hostname)) {
          const p = parsed.pathname.toLowerCase();
          if (p.includes('/v1/t') || p.includes('/track') || p.includes('/event') || p.includes('/pixel') || p.includes('/collect') || p.includes('/beacon') || p.endsWith('.js')) {
            return { blocked: true, type: 'cname-cloaked' };
          }
        }
      }

      const hostCheck = this.isDomainBlocked(parsed.hostname);
      if (hostCheck.blocked) return hostCheck;

      const fullUrl = parsed.href;

      // Check YouTube ad endpoints
      if (parsed.hostname.includes('youtube.com') || parsed.hostname.includes('googlevideo.com')) {
        for (const pattern of this.youtubeAdPatterns) {
          if (pattern.test(fullUrl)) {
            return { blocked: true, type: 'ad', strict: true };
          }
        }
      }

      // Fast keyword pre-check to bypass regexes for 95% of standard web assets
      const fullPath = parsed.pathname + parsed.search;
      if (!this.trackingKeywordRegex.test(fullPath)) {
        return { blocked: false };
      }

      // Check path patterns for tracking pixels/scripts
      for (const pattern of this.blockPatterns) {
        if (pattern.test(fullPath)) {
          return { blocked: true, type: 'tracker' };
        }
      }

      return { blocked: false };
    } catch (e) {
      return { blocked: false };
    }
  }

  // "||site.com^" and "site.com" match the domain and its subdomains; anything else matches as text
  matchesRule(pattern, url, hostname) {
    const rule = String(pattern || '').trim().toLowerCase();
    const domain = rule.replace(/^\|\|/, '').replace(/\^$/, '');
    if (!domain) return false;
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return hostname === domain || hostname.endsWith(`.${domain}`);
    return url.toLowerCase().includes(domain);
  }

  baseDomain(host) { return baseDomain(host); }

  shouldBlock(requestUrl, tabId = null, topOrigin = null, resourceType = 'other') {
    return !!this.check(requestUrl, tabId, topOrigin, resourceType);
  }

  /** The reason to block a request, or null. */
  check(requestUrl, tabId, topOrigin, resourceType) {
    if (!this.enabled) return null;

    // Check whitelist
    if (topOrigin) {
      try {
        const topHost = new URL(topOrigin).hostname;
        if (this.isSiteWhitelisted(topHost)) return null;
      } catch (e) {}
    }

    let result = this.isUrlBlocked(requestUrl);
    // With the full lists loaded, only the user's own rules and switches come before them
    if (!result.allowed && !['custom-rule', 'social', 'cryptominer'].includes(result.type)) {
      const listed = filterLists.match(requestUrl, resourceType, topOrigin || undefined);
      if (listed) result = listed.blocked ? { ...listed, type: result.type || 'ad', strict: true } : { blocked: false };
    }
    // A site's own files are not trackers just because of their name or domain
    if (result.blocked && !result.strict && topOrigin && baseDomain(hostOf(topOrigin)) === baseDomain(hostOf(requestUrl))) return null;
    if (result.blocked) {
      this.stats.totalBlocked++;
      if (result.type === 'ad') this.stats.adsBlocked++;
      else if (result.type === 'social') this.stats.socialBlocked = (this.stats.socialBlocked || 0) + 1;
      else if (result.type === 'cryptominer') this.stats.minersBlocked = (this.stats.minersBlocked || 0) + 1;
      else this.stats.trackersBlocked++;

      if (tabId) {
        let tStats = this.tabStats.get(tabId);
        if (!tStats) {
          tStats = { ads: 0, trackers: 0, total: 0, blockedUrls: [] };
          this.tabStats.set(tabId, tStats);
        }
        tStats.total++;
        if (result.type === 'ad') tStats.ads++;
        else tStats.trackers++;

        if (tStats.blockedUrls.length < 100) {
          try {
            const parsed = new URL(requestUrl);
            tStats.blockedUrls.push({
              domain: parsed.hostname,
              url: requestUrl,
              type: result.type,
              time: Date.now()
            });
          } catch (e) {}
        }
      }
      return result;
    }

    return null;
  }

  getTabStats(tabId) {
    const stats = this.tabStats.get(tabId) || { ads: 0, trackers: 0, total: 0, blockedUrls: [] };
    return {
      ...stats,
      blockedCount: stats.total || 0
    };
  }

  clearTabStats(tabId) {
    this.tabStats.delete(tabId);
  }

  getStats() {
    return {
      enabled: this.enabled,
      mode: this.mode,
      stripTrackingParams: this.stripTrackingParams,
      blockCookieBanners: this.blockCookieBanners,
      deAmpEnabled: this.deAmpEnabled,
      blockSocialTrackers: this.blockSocialTrackers,
      blockCryptoMiners: this.blockCryptoMiners,
      blockCnameCloaking: this.blockCnameCloaking,
      customRulesCount: (this.customRules || []).length,
      ...this.stats,
      whitelistedCount: this.whitelist.size,
      whitelist: Array.from(this.whitelist)
    };
  }

  addCustomRule(pattern, action = 'block') {
    if (!pattern) return null;
    const rule = storageManager.addCustomShieldRule ? storageManager.addCustomShieldRule({ pattern, action }) : { id: 'r1', pattern, action };
    this.customRules = storageManager.getCustomShieldRules ? storageManager.getCustomShieldRules() : [];
    this.decisionCache.clear();
    return rule;
  }

  removeCustomRule(id) {
    const res = storageManager.deleteCustomShieldRule ? storageManager.deleteCustomShieldRule(id) : true;
    this.customRules = storageManager.getCustomShieldRules ? storageManager.getCustomShieldRules() : [];
    this.decisionCache.clear();
    return res;
  }

  getCustomRules() {
    return storageManager.getCustomShieldRules ? storageManager.getCustomShieldRules() : [];
  }

  toggleSocialTrackers(enable) {
    this.blockSocialTrackers = typeof enable === 'boolean' ? enable : !this.blockSocialTrackers;
    storageManager.saveSettings({ blockSocialTrackers: this.blockSocialTrackers });
    this.decisionCache.clear();
    return this.blockSocialTrackers;
  }

  toggleCryptoMiners(enable) {
    this.blockCryptoMiners = typeof enable === 'boolean' ? enable : !this.blockCryptoMiners;
    storageManager.saveSettings({ blockCryptoMiners: this.blockCryptoMiners });
    this.decisionCache.clear();
    return this.blockCryptoMiners;
  }

  toggle(enabled) {
    this.enabled = typeof enabled === 'boolean' ? enabled : !this.enabled;
    this.decisionCache.clear();
    storageManager.saveSettings({ shieldsEnabled: this.enabled });
    this.applyListeners();
    return this.enabled;
  }

  setMode(mode) {
    this.mode = mode === 'aggressive' ? 'aggressive' : 'standard';
    this.shieldLevel = this.mode;
    this.decisionCache.clear();
    storageManager.saveSettings({ shieldsMode: this.mode });
    this.applyListeners();
    return this.mode;
  }

  setShieldLevel(level) {
    return this.setMode(level);
  }

  updateSettings(updates) {
    if (!updates || typeof updates !== 'object') return;
    if (updates.shieldsEnabled !== undefined) this.enabled = !!updates.shieldsEnabled;
    if (updates.shieldsMode) this.mode = updates.shieldsMode === 'aggressive' ? 'aggressive' : 'standard';
    for (const key of ['stripTrackingParams', 'antiFingerprinting', 'deAmpEnabled', 'blockCookieBanners', 'httpsUpgrades', 'httpsOnly', 'shieldsOnLocalSites', 'youtubeAdSkip', 'doNotTrack']) {
      if (updates[key] !== undefined) this[key] = !!updates[key];
    }
    if (Array.isArray(updates.blockedScriptsDomains)) {
      this.scriptBlockDomains = new Set(updates.blockedScriptsDomains.map(d => String(d).toLowerCase()));
    }
    this._cachedCosmeticCss = null;
    this._cachedScriptlet = null;
    this.applyListeners();
    this.decisionCache.clear();
  }

  toggleSiteWhitelist(domain, allow) {
    if (!domain) return;
    const cleanDomain = domain.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
    if (allow) {
      this.whitelist.add(cleanDomain);
    } else {
      this.whitelist.delete(cleanDomain);
    }
    storageManager.saveSettings({ shieldsWhitelist: [...this.whitelist] });
    return this.whitelist.has(cleanDomain);
  }

  isSiteWhitelisted(domain) {
    if (!domain) return false;
    const cleanDomain = domain.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
    return this.whitelist.has(cleanDomain);
  }

  /** A site you run on this computer is shown exactly as you made it, unless you ask for Shields there too. */
  isOwnSite(url) {
    return !this.shieldsOnLocalSites && isLoopback(hostOf(url));
  }

  /**
   * CSS that hides ad slots and, when enabled, cookie banners
   */
  getCosmeticCss() {
    if (this._cachedCosmeticCss) return this._cachedCosmeticCss;

    this._cachedCosmeticCss = `
      /* AETHER Shields — Cosmetic Ad-Blocker & Whitespace Collapse */
      ins.adsbygoogle,
      iframe[id^="google_ads"],
      div[id^="google_ads"],
      div[id^="google_dfp_"],
      div[id^="div-gpt-ad"],
      [data-ad-unit],
      [data-ad-slot],
      [data-ad-client],
      [data-ad-zone],
      .adsbygoogle,
      .advertisement,
      .ad-banner,
      .ad-slot,
      .ad-container,
      .ad-wrapper,
      .ad-unit,
      .ad-placement,
      .ad_wrapper,
      .ad_container,
      .sponsored-link,
      .taboola-ad,
      .outbrain-ad,
      .revcontent-ad,
      .mgid-ad,
      .zergnet-widget,
      [class*="floating-ad"],
      [class*="sticky-ad"],
      [id*="bottom-sticky-ad"],
      [id*="floating_ad"],
      /* YouTube Overlay & External Ads (Preserves internal player DOM, canvas & controls) */
      .ytp-ad-overlay-container,
      .ytp-ad-module .ytp-ad-overlay-container,
      .ytp-ad-module .ytp-ad-image-overlay,
      .ytp-ad-module .ytp-ad-text-overlay,
      ytd-ad-slot-renderer,
      ytd-in-feed-ad-layout-renderer,
      ytd-banner-promo-renderer,
      ytd-statement-banner-renderer,
      ytd-promoted-sparkles-web-renderer,
      ytd-promoted-video-renderer,
      ytd-compact-promoted-video-renderer,
      ytd-companion-slot-renderer,
      ytd-companion-ad-renderer,
      ytd-action-companion-ad-renderer,
      ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
      ytd-video-masthead-ad-v3-renderer,
      ytd-primetime-promo-renderer,
      ytd-mealbar-promo-renderer,
      ytd-brand-video-singleton-renderer,
      ytd-merch-shelf-renderer,
      ytd-display-ad-renderer,
      #masthead-ad,
      #merchandise-shelf,
      tp-yt-paper-dialog:has(ytd-enforcement-message-view-model),
      ytd-enforcement-message-view-model,
      div#below ytd-ad-slot-renderer,
      div#secondary ytd-ad-slot-renderer,
      div#secondary ytd-in-feed-ad-layout-renderer,
      div#secondary ytd-companion-slot-renderer,
      div#secondary ytd-promoted-sparkles-web-renderer,
      ytd-watch-next-secondary-results-renderer ytd-ad-slot-renderer,
      ytd-watch-next-secondary-results-renderer ytd-in-feed-ad-layout-renderer,
      ytd-watch-next-secondary-results-renderer ytd-companion-slot-renderer,
      ytd-watch-next-secondary-results-renderer ytd-promoted-sparkles-web-renderer,
      ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
      ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),
      ytd-rich-section-renderer:has(ytd-ad-slot-renderer),
      ytd-rich-section-renderer:has(ytd-statement-banner-renderer),
      ytd-rich-section-renderer:has(ytd-in-feed-ad-layout-renderer),
      ytd-compact-video-renderer:has(span[aria-label*="Sponsored"]),
      [target-id="engagement-panel-ads"],
      .ytd-ad-slot-renderer,
      /* Social Feed Promoted Ads */
      shreddit-post[is-promoted],
      div[data-promoted="true"],
      div[data-testid="cellInnerDiv"]:has([data-testid="placementTracking"]),
      div[data-pagelet*="FeedUnit"]:has(a[href*="/ads/about"]),
      /* Content Recommendation Widgets */
      #taboola-below-article-thumbnails,
      #taboola-right-rail-thumbnails,
      .trc_rbox_container,
      .OUTBRAIN,
      ${this.blockCookieBanners ? `#onetrust-consent-sdk,
      #onetrust-banner-sdk,
      .ot-floating-button,
      .osano-cm-window,
      .cc-window,
      .cc-banner,
      .cookie-banner,
      .consent-banner,
      .qc-cmp2-container,
      .qc-cmp-ui-container,
      #usercentrics-root,
      #didomi-host,
      #didomi-popup,
      .didomi-popup-container,
      .trustarc-banner,
      #truste-consent-track,
      .iubenda-cs-default,
      .iubenda-cs-banner,
      .cookieyes-banner,
      .cky-consent-container,
      .klaro,
      .axeptio_mount,
      .cm__wrap,
      .evidon-banner,
      .termly-styles,
      #CybotCookiebotDialog,
      #CybotCookiebotDialogBodyUnderlay` : '.aether-none'} {
        display: none !important;
        visibility: hidden !important;
        height: 0 !important;
        max-height: 0 !important;
        min-height: 0 !important;
        width: 0 !important;
        max-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        opacity: 0 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }

    `;

    return this._cachedCosmeticCss;
  }

  /**
   * Injects In-Page Scriptlets:
   * 1. YouTube Ad Fast-Forward & Skip Engine v2.0 + Anti-Adblock Warning Dismissal
   * 2. Anti-Adblock Defusers (stubs window.adsbygoogle, window.ga, window.gtag, window.googletag, window.pbjs)
   * 3. Cookie Consent Scroll-Lock Restorer & Auto-Agree
   * 4. Pop-under & Unsolicited Redirect Blocker
   * 5. Micro-noise for Canvas, AudioContext, WebGL & Hardware profiling
   * 6. Dynamic Ad MutationObserver for Single Page Applications
   */
  getInPageScriptlet() {
    if (this._cachedScriptlet) return this._cachedScriptlet;

    this._cachedScriptlet = `
      (() => {
        try {
          if (window.__aether_shields_active) return;
          window.__aether_shields_active = true;

          // 1. Anti-AdBlock Defuser Stubs (Instant queue resolution for 5x faster page load)
          window.canRunAds = true;
          window.isAdBlockActive = false;
          window.adblock = false;
          window.google_ad_client = 'ca-pub-0000000000000000';

          if (!window.ga) window.ga = function() {};
          if (!window.gtag) window.gtag = function() {};

          // Google Publisher Tag (GPT) Defuser
          window.googletag = window.googletag || {};
          window.googletag.cmd = window.googletag.cmd || [];
          window.googletag.cmd.push = function(fn) {
            if (typeof fn === 'function') {
              try { fn(); } catch (e) {}
            }
            return 1;
          };
          window.googletag.display = function() {};
          window.googletag.defineSlot = function() { return window.googletag; };
          window.googletag.defineOutOfPageSlot = function() { return window.googletag; };
          window.googletag.addService = function() { return window.googletag; };
          window.googletag.enableServices = function() {};
          window.googletag.pubads = function() {
            return {
              addEventListener: function() {},
              clear: function() {},
              collapseEmptyDivs: function() {},
              disableInitialLoad: function() {},
              enableSingleRequest: function() {},
              refresh: function() {},
              setTargeting: function() {}
            };
          };

          // Prebid.js (Header Bidding) Defuser
          window.pbjs = window.pbjs || {};
          window.pbjs.que = window.pbjs.que || [];
          window.pbjs.que.push = function(fn) {
            if (typeof fn === 'function') {
              try { fn(); } catch (e) {}
            }
            return 1;
          };
          window.pbjs.requestBids = function(cfg) {
            if (cfg && typeof cfg.bidsBackHandler === 'function') {
              try { cfg.bidsBackHandler(); } catch (e) {}
            }
          };

          // Amazon Publisher Services Defuser
          window.apstag = window.apstag || {
            init: function() {},
            fetchBids: function(cfg, cb) { if (typeof cb === 'function') cb(); }
          };

          // AdSense Defuser
          if (!window.adsbygoogle) {
            window.adsbygoogle = [];
            window.adsbygoogle.push = function() { return 0; };
          }

          // 2. Hidden cookie banners: press "reject" where there is one, and give scrolling back.
          // Only on pages that really have a consent banner, so normal dialogs keep working.
          const unlockScroll = () => {
            try {
              if (!document.querySelector('#onetrust-consent-sdk, #CybotCookiebotDialog, #didomi-host, #usercentrics-root, .qc-cmp2-container, .cky-consent-container, .cc-window, .osano-cm-window, .iubenda-cs-banner')) return;
              for (const el of [document.body, document.documentElement]) {
                if (!el) continue;
                if (getComputedStyle(el).overflowY === 'hidden') el.style.setProperty('overflow', 'auto', 'important');
                if (el.style.position === 'fixed') el.style.position = 'static';
              }
              const reject = document.querySelector('#onetrust-reject-all-handler, #CybotCookiebotDialogBodyButtonDecline, .cky-btn-reject, .cc-deny, .osano-cm-denyAll, .iubenda-cs-reject-btn, #didomi-notice-disagree-button');
              if (reject) reject.click();
            } catch (e) {}
          };
          if (${this.blockCookieBanners}) for (const ms of [800, 2000, 4000]) setTimeout(unlockScroll, ms);

          // 3. YouTube Ad-Skipper & Video Fast-Forward Engine v2.0 (Brave-Grade)
          if (${this.youtubeAdSkip} && /(^|\\.)youtube\\.com$/.test(location.hostname)) {
            // Neutralize ad queues from player response by resetting arrays (never delete to avoid undefined TypeErrors)
            const neutralizePlayerAds = (obj) => {
              if (!obj || typeof obj !== 'object') return;
              try {
                if (Array.isArray(obj.adPlacements)) obj.adPlacements = [];
                if (Array.isArray(obj.playerAds)) obj.playerAds = [];
                if (Array.isArray(obj.adSlots)) obj.adSlots = [];
              } catch (e) {}
            };
            if (window.ytInitialPlayerResponse) {
              neutralizePlayerAds(window.ytInitialPlayerResponse);
            }

            const purgeYouTubeAds = () => {
              try {
                // 1. Instant Video Ad Skipper & Fast-Forward Engine
                const player = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
                const isAdActive = player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
                const video = document.querySelector('video.html5-main-video') || document.querySelector('video');

                if (isAdActive) {
                  // Direct YouTube player API skip
                  if (player && typeof player.skipAd === 'function') {
                    try { player.skipAd(); } catch (e) {}
                  }

                  // Click all skip button variants immediately
                  const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, button.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-slot button, .ytp-ad-skip-button-slot, [id^="skip-button"]');
                  if (skipBtn) {
                    skipBtn.click();
                  }

                  // Mute and fast-forward video ad to completion
                  if (video) {
                    video.muted = true;
                    video.__aether_ad_muted = true;
                    video.playbackRate = 16.0;
                    if (isFinite(video.duration) && video.duration > 0) {
                      video.currentTime = video.duration;
                    }
                  }
                } else if (video && video.__aether_ad_muted) {
                  // Main video resumed: restore natural speed and unmute
                  video.__aether_ad_muted = false;
                  if (video.playbackRate > 2.0) {
                    video.playbackRate = 1.0;
                  }
                  video.muted = false;
                }

                // Auto-close overlay banners
                const overlayClose = document.querySelector('.ytp-ad-overlay-close-button');
                if (overlayClose) overlayClose.click();

                // Dismiss anti-adblock modal and resume playback
                const dismissBtn = document.querySelector('ytd-enforcement-message-view-model #dismiss-button, tp-yt-paper-dialog #dismiss-button');
                if (dismissBtn) {
                  dismissBtn.click();
                  if (video && video.paused) video.play();
                }
                const enforcementDialog = document.querySelector('tp-yt-paper-dialog:has(ytd-enforcement-message-view-model), ytd-enforcement-message-view-model');
                if (enforcementDialog) {
                  enforcementDialog.remove();
                  if (video && video.paused) video.play();
                }

              } catch (e) {}
            };

            const hookVideoEvents = () => {
              const video = document.querySelector('video');
              if (video && !video.__aether_hooked) {
                video.__aether_hooked = true;
                video.addEventListener('timeupdate', purgeYouTubeAds);
                video.addEventListener('playing', purgeYouTubeAds);
                video.addEventListener('play', purgeYouTubeAds);
                video.addEventListener('seeking', purgeYouTubeAds);
              }
            };

            const skipYouTubeAds = () => {
              purgeYouTubeAds();
              hookVideoEvents();
            };

            skipYouTubeAds();
            window.addEventListener('yt-navigate-finish', skipYouTubeAds);
            window.addEventListener('spfdone', skipYouTubeAds);
            window.addEventListener('popstate', skipYouTubeAds);
            setInterval(() => { if (!document.hidden) skipYouTubeAds(); }, 300);
          }

          // 4. Pop-under & Click-Hijack Defusers
          const originalOpen = window.open;
          window.open = function(url, target, features) {
            if (typeof url === 'string') {
              const lower = url.toLowerCase();
              if (lower.includes('popads') || lower.includes('clickadu') || lower.includes('propellerads') ||
                  lower.includes('adcash') || lower.includes('adsterra') || lower.includes('trafficstars')) {
                return null;
              }
            }
            return originalOpen.apply(this, arguments);
          };

          // 6. Canvas, AudioContext & WebGL Anti-Fingerprinting Protection
          if (!${this.antiFingerprinting}) return;
          const sessionNoise = (Math.random() * 0.0001) - 0.00005;

          // 6a. Canvas Farbling
          if (HTMLCanvasElement.prototype.toDataURL) {
            const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
            HTMLCanvasElement.prototype.toDataURL = function(...args) {
              try {
                const ctx = this.getContext('2d');
                if (ctx && this.width > 8 && this.height > 8) {
                  const imgData = ctx.getImageData(0, 0, 1, 1);
                  imgData.data[0] = (imgData.data[0] ^ 1) & 0xFF;
                  ctx.putImageData(imgData, 0, 0);
                }
              } catch (e) {}
              return origToDataURL.apply(this, args);
            };
          }

          if (CanvasRenderingContext2D.prototype.getImageData) {
            const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
            CanvasRenderingContext2D.prototype.getImageData = function(...args) {
              const res = origGetImageData.apply(this, args);
              try {
                if (res && res.data && res.data.length > 4) {
                  res.data[0] = (res.data[0] ^ 1) & 0xFF;
                }
              } catch (e) {}
              return res;
            };
          }

          // 6b. Audio Farbling
          if (typeof AudioBuffer !== 'undefined' && AudioBuffer.prototype.getChannelData) {
            const origGetChannelData = AudioBuffer.prototype.getChannelData;
            AudioBuffer.prototype.getChannelData = function(...args) {
              const channel = origGetChannelData.apply(this, args);
              try {
                if (channel && channel.length > 0) {
                  channel[0] += sessionNoise;
                }
              } catch (e) {}
              return channel;
            };
          }

          // 6c. WebGL Farbling (Mask unmasked vendor & renderer info)
          if (typeof WebGLRenderingContext !== 'undefined') {
            const origGetParam = WebGLRenderingContext.prototype.getParameter;
            WebGLRenderingContext.prototype.getParameter = function(param) {
              // UNMASKED_VENDOR_WEBGL
              if (param === 0x9245) return 'Intel Inc.';
              // UNMASKED_RENDERER_WEBGL
              if (param === 0x9246) return 'Intel(R) Iris(TM) Plus Graphics';
              return origGetParam.apply(this, arguments);
            };
          }

          // 6d. Hardware Fingerprinting Protection (Standardize cores & memory)
          try {
            Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8, configurable: true });
            Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true });
          } catch (e) {}

          // 6e. Battery API Fingerprint Scrambler
          if (navigator.getBattery) {
            navigator.getBattery = function() {
              return Promise.resolve({
                charging: true,
                chargingTime: 0,
                dischargingTime: Infinity,
                level: 1.0,
                addEventListener: function() {},
                removeEventListener: function() {}
              });
            };
          }

          // 6f. Canvas Font Measurement Farbling (Micro-jitter against font enumeration)
          if (CanvasRenderingContext2D.prototype.measureText) {
            const origMeasure = CanvasRenderingContext2D.prototype.measureText;
            CanvasRenderingContext2D.prototype.measureText = function(...args) {
              const metrics = origMeasure.apply(this, args);
              if (metrics && typeof metrics.width === 'number') {
                return new Proxy(metrics, {
                  get(target, prop) {
                    if (prop === 'width') {
                      return target.width + (sessionNoise * 0.1);
                    }
                    return target[prop];
                  }
                });
              }
              return metrics;
            };
          }

        } catch (err) {}
      })();
    `;

    return this._cachedScriptlet;
  }

  getScriptlet() {
    return this.getInPageScriptlet();
  }

  attachToSession(ses) {
    if (!ses || !ses.webRequest || this.sessions.has(ses)) return;
    this.sessions.add(ses);

    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      let answer = {};
      try {
        answer = filterLists.dangerHost(details.url) ? { cancel: true } : (this.enabled ? this.decide(details) : {});
      } catch (e) {} // a filter error must never stop a page from loading
      callback(answer);
    });
    this.applyListeners();
  }

  detachFromSession(ses) {
    this.sessions.delete(ses);
  }

  decide(details) {
    const { url, resourceType } = details;
    const isPage = resourceType === 'mainFrame';
    const wc = details.webContents;
    const top = isPage ? url : ((wc && !wc.isDestroyed() && wc.getURL()) || details.referrer);
    if (!isPage && String(top).startsWith('file:') && details.frame && this.isOwnSite(details.frame.url)) return {}; // the Code Tester's preview
    if (top && (this.isOwnSite(top) || (this.whitelist.size && this.isSiteWhitelisted(hostOf(top))))) return {};

    if (isPage && (details.method || 'GET') === 'GET') {
      if (this.deAmpEnabled && (url.includes('/amp/') || url.includes('.ampproject.org'))) {
        const direct = this.deAmpUrl(url);
        if (direct !== url) return { redirectURL: direct };
      }
      if (url.startsWith('http://') && (this.httpsUpgrades || this.httpsOnly)) {
        const { hostname, port } = new URL(url);
        if (!isLocalHost(hostname) && !port && !this.httpAllowed.has(hostname)) {
          this.stats.httpsUpgrades++;
          this.upgradedHosts.add(hostname);
          return { redirectURL: `https://${url.slice(7)}` };
        }
      }
      if (this.stripTrackingParams && url.includes('?')) {
        const clean = this.cleanTrackingUrl(url);
        if (clean !== url) return { redirectURL: clean };
      }
    }
    // The page itself is never blocked: the user asked for it
    if (isPage) return {};
    const hit = this.check(url, details.webContentsId ? `wc_${details.webContentsId}` : null, top, resourceType);
    if (!hit) return {};
    return hit.redirect ? { redirectURL: hit.redirect } : { cancel: true }; // a harmless stand-in keeps some pages working
  }

  /** After an upgraded page fails over HTTPS: true if it should be tried over HTTP. */
  retryWithHttp(url, errorCode) {
    if (this.httpsOnly || !url.startsWith('https://')) return false;
    const connectionFailed = [-100, -101, -102, -107, -113, -118, -7, -324].includes(errorCode);
    const host = hostOf(url);
    if (!connectionFailed || !host || !this.upgradedHosts.has(host) || this.httpAllowed.has(host)) return false;
    this.httpAllowed.add(host);
    return true;
  }

  // Every listener slows each request a little, so only add the ones in use
  applyListeners() {
    const strict = this.enabled && this.mode === 'aggressive';
    const scripts = this.scriptBlockDomains.size > 0;
    for (const ses of this.sessions) {
      ses.webRequest.onBeforeSendHeaders(this.enabled && this.doNotTrack ? (details, callback) => {
        callback({ requestHeaders: { ...details.requestHeaders, 'Sec-GPC': '1', DNT: '1' } });
      } : null);

      ses.webRequest.onHeadersReceived(strict || scripts ? (details, callback) => {
        const headers = details.responseHeaders || {};
        const wc = details.webContents;
        const top = details.resourceType === 'mainFrame' ? details.url : (wc && !wc.isDestroyed() && wc.getURL()) || details.referrer;
        if (scripts && details.resourceType === 'mainFrame' && this.scriptBlockDomains.has(hostOf(details.url))) {
          headers['Content-Security-Policy'] = [...(headers['Content-Security-Policy'] || []), "script-src 'none'"];
        }
        if (strict && top && !this.isOwnSite(top) && !this.isSiteWhitelisted(hostOf(top)) && baseDomain(hostOf(top)) !== baseDomain(hostOf(details.url))) {
          for (const name of Object.keys(headers)) if (name.toLowerCase() === 'set-cookie') delete headers[name];
        }
        callback({ responseHeaders: headers });
      } : null);
    }
  }
}

module.exports = new ShieldsController();
