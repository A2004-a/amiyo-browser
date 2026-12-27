const REASONS = {
  '-105': ['Site not found', 'Check the address for typing mistakes.'],
  '-137': ['Site not found', 'Check the address for typing mistakes.'],
  '-106': ['You are offline', 'Check your Wi-Fi or network cable.'],
  '-21': ['Your network changed', 'Try again now that the connection has settled.'],
  '-102': ['The site refused to connect', 'It may be down, or not running at this address.'],
  '-118': ['The site took too long to answer', 'It may be busy, or your connection may be slow.'],
  '-7': ['The site took too long to answer', 'It may be busy, or your connection may be slow.'],
  '-130': ['The proxy is not answering', 'Check the proxy in Settings, or turn it off.'],
  '-120': ['The proxy is not answering', 'Check the proxy in Settings, or turn it off.'],
  '-310': ['Too many redirects', 'Clearing this site\'s cookies often fixes this.'],
  '-20': ['Blocked by AETHER Shields', 'You can turn Shields off for this site from the shield button.']
};

/** Script that draws the error message. All values are set as text, never as HTML. */
function errorPageScript({ url, code, description, local, waiting, badCertificate, other }) {
  let host = url;
  try { host = new URL(url).host || url; } catch (e) {}
  const insecure = code <= -200 && code > -300;
  let [title, advice] = REASONS[String(code)] || (insecure
    ? ['This connection is not private', 'The site\'s security certificate is not valid, so someone could read what you send. AETHER did not open it.']
    : ['This page could not be opened', 'Check your connection and try again.']);
  let action = null;
  if (waiting) {
    [title, advice] = [`Nothing is running at ${host}`, 'Start your local server. This page opens by itself as soon as it answers.'];
  } else if (local && code === -102) {
    advice = 'Check that the program on that device is running and that the port is right.';
  } else if (badCertificate) {
    [title, advice] = ['This certificate is not trusted', 'That is normal for a certificate you made yourself. Open it only if you know this site: it is on your computer or local network.'];
    action = { answer: 'trust', label: 'Open anyway' };
  } else if (other) {
    const wanted = other.split(':')[0];
    [title, advice] = [`This site may need ${wanted}://`, `It answered, but not in the way ${url.split(':')[0]}:// expects.`];
    action = { answer: 'other', label: `Open with ${wanted}://` };
  }
  const data = JSON.stringify({ host, action, title, advice, detail: `${description || 'ERROR'} (${code})` }).replace(/</g, '\\u003c');
  return `new Promise(resolve => {
    const d = ${data};
    const el = (tag, text, css, parent) => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; parent.append(n); return n; };
    document.title = d.title;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.replaceChildren(document.createElement('head'), document.createElement('body'));
    document.body.style.cssText = 'margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' + (dark ? 'background:#0B0F14;color:#DCE3EB' : 'background:#fff;color:#1b2430');
    const box = el('main', '', 'max-width:440px;padding:32px', document.body);
    el('h1', d.title, 'font-size:22px;font-weight:600;margin:0 0 8px', box);
    el('p', d.host, 'margin:0 0 12px;opacity:.75;overflow-wrap:anywhere', box);
    el('p', d.advice, 'margin:0 0 24px', box);
    const b = el('button', 'Try again', 'font:inherit;font-weight:600;padding:9px 20px;border:0;border-radius:8px;background:#0E8FA8;color:#fff;cursor:pointer', box);
    b.onclick = () => location.reload();
    if (d.action) {
      const a = el('button', d.action.label, 'font:inherit;padding:8px 18px;margin-left:10px;border:1px solid currentColor;border-radius:8px;background:none;color:inherit;cursor:pointer', box);
      a.onclick = () => resolve(d.action.answer);
    }
    el('p', d.detail, 'margin:24px 0 0;font-size:12px;opacity:.6', box);
    if (!d.action) resolve('');
  })`;
}

/** Warning for a known phishing or malware site. Resolves to 'back' or 'open'. */
function dangerPageScript(host) {
  return `new Promise(resolve => {
    const el = (tag, text, css, parent) => { const n = document.createElement(tag); n.textContent = text; n.style.cssText = css; parent.append(n); return n; };
    document.title = 'Dangerous site blocked';
    document.documentElement.replaceChildren(document.createElement('head'), document.createElement('body'));
    document.body.style.cssText = 'margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#7A1420;color:#fff';
    const box = el('main', '', 'max-width:480px;padding:32px', document.body);
    el('h1', 'Dangerous site blocked', 'font-size:24px;font-weight:600;margin:0 0 8px', box);
    el('p', ${JSON.stringify(host).replace(/</g, '\\u003c')}, 'margin:0 0 12px;font-weight:600;overflow-wrap:anywhere', box);
    el('p', 'This site is on a list of phishing and malware sites. It may try to steal passwords or card numbers, or install harmful software.', 'margin:0 0 24px', box);
    const b = el('button', 'Go back', 'font:inherit;font-weight:600;padding:9px 20px;border:0;border-radius:8px;background:#fff;color:#7A1420;cursor:pointer', box);
    b.onclick = () => resolve('back');
    const more = el('details', '', 'margin-top:28px;font-size:13px', box);
    el('summary', 'I am sure this is a mistake', 'cursor:pointer', more);
    el('p', 'Lists can be wrong. If you open it, do not enter any personal details.', 'margin:10px 0', more);
    const o = el('button', 'Open the site anyway', 'font:inherit;padding:6px 14px;border:1px solid #fff;border-radius:8px;background:none;color:#fff;cursor:pointer', more);
    o.onclick = () => resolve('open');
    b.focus();
  })`;
}

module.exports = { errorPageScript, dangerPageScript };
