const { app, session } = require('electron');

/** Asks GitHub for the newest release. Nothing about the user is sent. */
async function check() {
  try {
    const res = await session.defaultSession.fetch('https://api.github.com/repos/A2004-a/amiyo-browser/releases/latest', { signal: AbortSignal.timeout(10000), credentials: 'omit' });
    if (res.status === 404) return { ok: true, latest: null, current: app.getVersion() };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const release = await res.json();
    const latest = String(release.tag_name || '').replace(/^v/, '');
    const parts = v => v.split('.').map(n => parseInt(n, 10) || 0);
    const [a, b] = [parts(latest), parts(app.getVersion())];
    const diff = a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || 0;
    return { ok: true, latest, current: app.getVersion(), newer: diff > 0, url: release.html_url };
  } catch (e) {
    return { ok: false, error: 'Could not reach GitHub to check.' };
  }
}

module.exports = { check };
