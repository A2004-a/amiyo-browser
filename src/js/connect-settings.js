/** Settings sections: AI Connections, Extensions, filter list status. Also the address bar buttons for logins and AI. */
const ConnectSettings = {
  api: name => window.aetherAPI[name],

  card(title, desc, control, extra = '') {
    return `<div class="settings-card"><div class="settings-card-info"><span class="settings-card-title">${title}</span><span class="settings-card-desc">${desc}</span></div>${control}</div>${extra}`;
  },
  toggle: (id, on) => `<label class="toggle-switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} /><span class="toggle-slider"></span></label>`,

  // ---- AI Connections ----
  async renderAi(pane) {
    const s = await this.api('mcp').status();
    const esc = Utils.escapeHtml;
    const on = s.mode !== 'off';
    const state = s.error ? `Not running. ${esc(s.error)}` : !on ? 'Off' : s.client ? `${s.active ? 'In use by' : 'Last used by'} ${esc(s.client)}` : 'On, waiting for an AI tool';
    pane.innerHTML = `
      <div class="settings-section">
        <h3 class="settings-section-title">AI Connections</h3>
        <p class="connect-lead">Let Claude Code, Codex and OpenCode open pages, read them and test your sites in this browser. It uses MCP and works on this computer only.</p>
        ${this.card('Access for AI tools', `<span id="mcp-state" class="connect-state ${on && !s.error ? 'on' : ''}">${state}</span>`, `
          <select id="mcp-mode" class="settings-select">
            <option value="off" ${s.mode === 'off' ? 'selected' : ''}>Off</option>
            <option value="read" ${s.mode === 'read' ? 'selected' : ''}>Read only</option>
            <option value="control" ${s.mode === 'control' ? 'selected' : ''}>Read, click and type</option>
          </select>`)}
        ${on ? `
        ${s.mode === 'control' ? this.card('Allow scripts', 'AI tools may run their own JavaScript, only in tabs they opened. Useful for web development.', this.toggle('mcp-scripts', s.scripts)) : ''}
        <h4 class="connect-heading">Connect a tool</h4>
        ${s.clients.map(c => `
          <div class="settings-card connect-client" data-client="${c.id}">
            <div class="settings-card-info">
              <span class="settings-card-title">${c.label}</span>
              <span class="settings-card-desc">${c.connected ? 'Added to' : 'Connect adds AETHER to'} ${esc(c.file)}${c.connected ? '. Restart the tool if it was open.' : '. A copy of the old file is kept.'}</span>
              <span class="connect-error" role="alert"></span>
            </div>
            <div class="connect-actions">
              <button class="btn-secondary" data-act="copy">Copy setup</button>
              <button class="${c.connected ? 'btn-secondary' : 'btn-primary'}" data-act="${c.connected ? 'disconnect' : 'connect'}">${c.connected ? 'Disconnect' : 'Connect'}</button>
            </div>
          </div>`).join('')}
        ${this.card('Other tools', `Any MCP app that supports HTTP servers: <code>${esc(s.url)}</code> with the header <code>Authorization: Bearer</code> and the token.`, `<div class="connect-actions"><button class="btn-secondary" id="mcp-copy-token">Copy token</button><button class="btn-secondary" id="mcp-new-token">New token</button></div>`)}
        ` : ''}
        <h4 class="connect-heading">What AI tools can reach</h4>
        <ul class="connect-list">
          <li>Tabs they open. These have separate storage, so they are not signed in to your accounts.</li>
          <li>Tabs you share: right-click a tab and choose "Share with AI". Sharing ends when the tab goes to another site.</li>
          <li>Never your other tabs, private windows, history, bookmarks or saved passwords.</li>
          <li>A web page can contain text meant to trick an AI. Share signed-in tabs only when you need to.</li>
        </ul>
        ${s.activity.length ? `<h4 class="connect-heading">Recent activity</h4><div class="connect-log">${s.activity.map(a => `<div><time>${new Date(a.time).toLocaleTimeString()}</time><span>${esc(a.tool)}</span><span>${esc(a.site)}</span><span>${a.ok ? '' : 'refused or failed'}</span></div>`).join('')}</div>` : ''}
      </div>`;
    const redraw = () => pane.isConnected && SettingsManager.activeSection === 'connections' && this.renderAi(pane);
    pane.querySelector('#mcp-mode').onchange = async e => { await this.api('mcp').set({ mode: e.target.value }); redraw(); };
    const scripts = pane.querySelector('#mcp-scripts');
    if (scripts) scripts.onchange = e => this.api('mcp').set({ scripts: e.target.checked });
    const copied = (button, value) => navigator.clipboard.writeText(value).then(() => {
      const old = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = old; }, 1500);
    });
    pane.querySelectorAll('.connect-client').forEach(row => {
      const client = s.clients.find(c => c.id === row.dataset.client);
      row.querySelectorAll('button').forEach(b => {
        b.onclick = async () => {
          if (b.dataset.act === 'copy') return copied(b, client.manual);
          const r = await this.api('mcp')[b.dataset.act](client.id);
          if (r.ok) redraw(); else row.querySelector('.connect-error').textContent = r.error;
        };
      });
    });
    const token = pane.querySelector('#mcp-copy-token');
    if (token) token.onclick = () => copied(token, s.token);
    const fresh = pane.querySelector('#mcp-new-token');
    if (fresh) fresh.onclick = async () => { await this.api('mcp').newToken(); redraw(); };
  },

  // ---- Extensions ----
  async renderExtensions(pane) {
    const items = await this.api('extensions').list();
    const esc = Utils.escapeHtml;
    pane.innerHTML = `
      <div class="settings-section">
        <h3 class="settings-section-title">Extensions</h3>
        <p class="connect-lead">Add Chrome extensions from a folder on this computer. Extensions that change pages usually work. Ones that need Chrome's own toolbar, tabs or account features may not. The Chrome Web Store cannot install into this browser.</p>
        ${this.card('Add an extension', 'Choose the unpacked folder that contains manifest.json.', '<button class="btn-primary" id="ext-add">Choose folder</button>')}
        <span class="connect-error" id="ext-error" role="alert"></span>
        ${items.map((x, i) => this.card(`${esc(x.name)} ${esc(x.version)}`, x.error ? `<span class="connect-error">${esc(x.error)}</span>` : esc(x.path), `
          <div class="connect-actions" data-i="${i}">
            ${x.running && x.hasPopup ? '<button class="btn-secondary" data-act="popup">Open</button>' : ''}
            ${x.running && x.hasOptions ? '<button class="btn-secondary" data-act="options">Options</button>' : ''}
            <button class="btn-secondary" data-act="remove">Remove</button>${this.toggle(`ext-on-${i}`, x.enabled)}
          </div>`)).join('')}
      </div>`;
    const api = this.api('extensions');
    const redraw = () => pane.isConnected && SettingsManager.activeSection === 'extensions' && this.renderExtensions(pane);
    pane.querySelector('#ext-add').onclick = async () => {
      const r = await api.add();
      if (r.error) pane.querySelector('#ext-error').textContent = r.error; else redraw();
    };
    pane.querySelectorAll('.connect-actions').forEach(row => {
      const item = items[row.dataset.i];
      row.querySelectorAll('button').forEach(b => {
        b.onclick = async () => { if (b.dataset.act === 'remove') { await api.remove(item.path); redraw(); } else api.open(item.path, b.dataset.act); };
      });
      row.querySelector('input').onchange = async e => { await api.toggle(item.path, e.target.checked); redraw(); };
    });
  },

  // ---- Filter lists, inside the Shield section ----
  async renderFilters(box) {
    const s = await this.api('filters').status();
    const n = x => Number(x || 0).toLocaleString();
    const when = t => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet');
    box.innerHTML = `
      ${this.card('Community Filter Lists', `EasyList, EasyPrivacy and uBlock Origin filters. ${s.rules ? `${n(s.rules)} rules, updated ${when(s.updated)}.` : 'Downloading on first use.'}`, this.toggle('filters-on', State.settings.filterLists !== false))}
      ${this.card('Warn About Dangerous Sites', `Stops known phishing and malware sites. ${s.sites ? `${n(s.sites)} sites, updated ${when(s.dangerUpdated)}.` : ''} Checked on this computer, so no address leaves it.`, this.toggle('danger-on', State.settings.dangerousSites !== false))}
      ${this.card('Update Lists', `<span id="filters-note">${s.error ? Utils.escapeHtml(s.error) : 'Updates by itself while the browser is open.'}</span>`, '<button class="btn-secondary" id="filters-update">Update now</button>')}`;
    box.querySelector('#filters-on').onchange = async e => { State.settings = await IpcClient.saveSettings({ filterLists: e.target.checked }); };
    box.querySelector('#danger-on').onchange = async e => { State.settings = await IpcClient.saveSettings({ dangerousSites: e.target.checked }); };
    box.querySelector('#filters-update').onclick = async e => {
      e.target.disabled = true;
      box.querySelector('#filters-note').textContent = 'Updating…';
      await this.api('filters').update();
      if (box.isConnected) this.renderFilters(box);
    };
  },

  // ---- Address bar ----
  init() {
    const triggers = window.aetherAPI?.triggers;
    if (!triggers?.onMcpChanged) return;
    this.aiButton = document.getElementById('ai-connect-btn');
    this.loginButton = document.getElementById('login-fill-btn');
    this.aiButton.onclick = () => { SettingsManager.activeSection = 'connections'; IpcClient.createTab('aether://settings'); };
    this.loginButton.onclick = () => this.api('logins').fill(State.activeTabId);
    const showAi = s => {
      this.aiButton.classList.toggle('hidden', s.mode === 'off');
      this.aiButton.classList.toggle('ai-active', !!(s.running && s.active && s.client));
      this.aiButton.title = s.error ? `AI Connections: ${s.error}` : s.client ? `${s.client} is connected to this browser` : 'AI Connections is on';
    };
    triggers.onMcpChanged(showAi);
    this.api('mcp').status().then(showAi);
    setInterval(() => { if (this.aiButton.classList.contains('ai-active')) this.api('mcp').status().then(showAi); }, 30000);
    triggers.onLoginOffer(offer => this.offerLogin(offer));
    triggers.onUpdateAvailable(({ latest, url }) => this.notice('update-notice', `Version ${latest} is available`, [['See it', () => IpcClient.createTab(url)]]));
  },

  onTabShown(tab) {
    this.loginButton?.classList.toggle('hidden', !(tab && tab.savedLogins && !tab.isInternal));
  },

  notice(id, text, buttons) {
    document.getElementById(id)?.remove();
    const box = document.createElement('span');
    box.id = id;
    box.className = 'bar-notice';
    box.setAttribute('role', 'status');
    const label = document.createElement('span');
    label.textContent = text;
    label.title = text;
    box.append(label);
    for (const [name, act] of [...buttons, ['✕', () => {}]]) {
      const b = document.createElement('button');
      b.textContent = name;
      if (name === '✕') b.setAttribute('aria-label', 'Dismiss');
      b.onclick = () => { box.remove(); act(); };
      box.append(b);
    }
    document.getElementById('url-input').after(box);
    setTimeout(() => box.remove(), 60000);
  },

  offerLogin({ id, host, username, update }) {
    const answer = value => () => this.api('logins').answer(id, value);
    this.notice('login-notice', `${update ? 'Update' : 'Save'} password for ${username} on ${host}?`, [[update ? 'Update' : 'Save', answer('save')], ['Never', answer('never')]]);
  }
};
