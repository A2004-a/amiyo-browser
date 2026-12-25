/** Toolbar popover for the proxy. Shows only what was really checked. */
const ProxyPopover = {
  init() {
    this.button = document.getElementById('proxy-tool-btn');
    this.el = document.getElementById('proxy-popover');
    if (!this.button || !this.el) return;
    this.button.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
    this.el.addEventListener('click', e => e.stopPropagation());
    document.addEventListener('click', () => this.close());
    window.aetherAPI?.triggers?.onProxyChanged(status => this.setBadge(status));
    window.aetherAPI?.proxy?.getStatus().then(status => this.setBadge(status)).catch(() => {});
  },

  setBadge(status) {
    this.button.classList.toggle('proxy-on', !!status.active);
    this.button.title = status.active ? `Proxy on: ${this.describe(status)}` : 'Proxy: off';
  },

  describe: s => (s.mode === 'tor' ? 'Tor' : `${s.scheme}://${s.host}:${s.port}`),

  async toggle() {
    if (!this.el.classList.contains('hidden')) return this.close();
    Omnibox.closeShieldsPopover();
    this.render(await window.aetherAPI.proxy.getStatus());
    await App.freezePage();
    this.el.classList.remove('hidden');
  },

  close() {
    if (!this.el || this.el.classList.contains('hidden')) return;
    this.el.classList.add('hidden');
    App.unfreezePage();
  },

  render(s) {
    const esc = v => Utils.escapeHtml(String(v ?? ''));
    this.el.innerHTML = `
      <h3 class="proxy-title">Proxy</h3>
      <p class="proxy-note">Sends pages, downloads and search suggestions through another server. AETHER has no VPN servers of its own: use Tor, or the proxy address from your VPN or company.</p>
      <label class="proxy-row"><input type="radio" name="proxy-mode" value="off" ${s.mode === 'off' ? 'checked' : ''}> <span>Off (use system settings)</span></label>
      <label class="proxy-row"><input type="radio" name="proxy-mode" value="tor" ${s.mode === 'tor' ? 'checked' : ''}> <span>Tor running on this computer</span></label>
      <label class="proxy-row"><input type="radio" name="proxy-mode" value="custom" ${s.mode === 'custom' ? 'checked' : ''}> <span>My own proxy</span></label>
      <div class="proxy-custom" id="proxy-custom">
        <select id="proxy-scheme" class="settings-select" aria-label="Proxy type">${['socks5', 'socks4', 'http', 'https'].map(x => `<option value="${x}" ${s.scheme === x ? 'selected' : ''}>${x.toUpperCase()}</option>`).join('')}</select>
        <input id="proxy-host" class="settings-input" placeholder="Address" aria-label="Proxy address" value="${esc(s.host)}" spellcheck="false">
        <input id="proxy-port" class="settings-input" placeholder="Port" aria-label="Proxy port" inputmode="numeric" value="${esc(s.port || '')}">
      </div>
      <label class="proxy-bypass" id="proxy-bypass-row">Skip the proxy for these sites, separated by commas
        <input id="proxy-bypass" class="settings-input" placeholder="intranet.example.com" value="${esc((s.bypass || []).join(', '))}" spellcheck="false"></label>
      <p class="proxy-message" id="proxy-message" role="status"></p>
      <div class="proxy-actions">
        <button class="btn-secondary" id="proxy-check">Check my address</button>
        <button class="btn-primary" id="proxy-apply">Apply</button>
      </div>`;
    const $ = id => this.el.querySelector(id);
    const mode = () => $('input[name="proxy-mode"]:checked').value;
    const sync = () => {
      $('#proxy-custom').classList.toggle('hidden', mode() !== 'custom');
      $('#proxy-bypass-row').classList.toggle('hidden', mode() === 'off');
    };
    const say = (text, kind = '') => { $('#proxy-message').textContent = text; $('#proxy-message').className = `proxy-message ${kind}`; };
    this.el.querySelectorAll('input[name="proxy-mode"]').forEach(r => r.addEventListener('change', sync));
    sync();

    $('#proxy-apply').addEventListener('click', async () => {
      say('Connecting…');
      const result = await window.aetherAPI.proxy.save({
        mode: mode(), scheme: $('#proxy-scheme').value, host: $('#proxy-host').value, port: $('#proxy-port').value,
        bypass: $('#proxy-bypass').value.split(',').map(d => d.trim()).filter(Boolean)
      });
      if (!result.ok) return say(result.error, 'error');
      say(result.status.active ? `On: ${this.describe(result.status)}. If it stops working, pages will fail rather than use your own address.` : 'Off.', 'ok');
    });
    $('#proxy-check').addEventListener('click', async () => {
      say('Checking…');
      const r = await window.aetherAPI.proxy.check();
      if (!r.ok) return say(r.error, 'error');
      const tor = r.isTor === undefined ? '' : (r.isTor ? ' Tor is working.' : ' This is not a Tor address.');
      say(`Sites see ${r.ip}${r.country ? ` (${r.country})` : ''}.${tor} The answer took ${r.latencyMs} ms.`, r.isTor === false ? 'error' : 'ok');
    });
  }
};
