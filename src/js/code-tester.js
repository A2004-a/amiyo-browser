/**
 * Code Tester (aether://code): write or open web pages and see them run.
 * See code-editor.js for the editor and code-projects.js for how work is kept.
 */
const CodeTester = {
  KEY: 'aether-code-tester',
  project: null,
  editors: new Map(), // file -> CodeEditor. One for each file, so each keeps its own Undo
  auto: true,
  size: 'full',
  split: 50, // width of the editor in percent
  consoleHeight: 180,
  url: '',

  restore() {
    if (this.project) return;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { /* nothing saved */ }
    if (saved.auto === false) this.auto = false;
    if (saved.split >= 15 && saved.split <= 85) this.split = saved.split;
    if (saved.consoleHeight >= 60 && saved.consoleHeight <= 600) this.consoleHeight = saved.consoleHeight;
    const last = CodeProjects.list()[0];
    this.setProject((saved.id && CodeProjects.load(saved.id)) || (last && CodeProjects.load(last.id)) || CodeProjects.fromTemplate('simple'));
  },

  saveSettings() {
    try { localStorage.setItem(this.KEY, JSON.stringify({ id: this.project.id, auto: this.auto, split: this.split, consoleHeight: this.consoleHeight })); } catch (e) { /* full */ }
  },

  save() {
    const kept = CodeProjects.save(this.project);
    this.root?.querySelector('.ct-unsaved').classList.toggle('hidden', kept);
    this.saveSettings();
  },

  setProject(project) {
    this.project = project;
    this.editors.clear();
    const pages = project.files.filter(f => this.isPage(f));
    this.page = pages.find(f => f.name === 'index.html') || pages[0] || null;
    this.file = this.page || project.files[0];
  },

  isPage(file) { return /\.html?$/i.test(file.name) && file.data === undefined; },

  /** Shows another project. The current one is already saved. */
  openProject(project) {
    clearTimeout(this.timer);
    this.save();
    this.setProject(project);
    this.save();
    this.drawProjects(); this.showFile(this.file); this.run();
  },

  render(container) {
    this.restore();
    const templates = Object.entries(CodeProjects.TEMPLATES).map(([key, t]) => `<button role="menuitem" data-ct="template" data-key="${key}">${t.title}</button>`).join('');
    container.innerHTML = `
      <div class="code-tester">
        <div class="ct-bar">
          <select class="settings-select ct-projects" aria-label="Project"></select>
          <div class="ct-menu"><button class="btn-secondary" aria-haspopup="menu" aria-expanded="false">New</button><div role="menu">${templates}</div></div>
          <div class="ct-menu"><button class="btn-secondary" aria-haspopup="menu" aria-expanded="false">Open</button><div role="menu">
            <button role="menuitem" data-ct="open">Files…</button><button role="menuitem" data-ct="open-folder">Folder…</button></div></div>
          <div class="ct-menu"><button class="btn-secondary" aria-haspopup="menu" aria-expanded="false">Save</button><div role="menu">
            <button role="menuitem" data-ct="save-file">This file</button><button role="menuitem" data-ct="save-page">Whole page as one HTML file</button></div></div>
          <div class="ct-menu"><button class="btn-secondary" aria-haspopup="menu" aria-expanded="false" aria-label="More" title="More">⋯</button><div role="menu">
            <button role="menuitem" data-ct="find">Find and replace <kbd>${Utils.shortcut('F')}</kbd></button>
            <button role="menuitem" data-ct="comment">Turn lines into a comment <kbd>${Utils.shortcut('/')}</kbd></button>
            <button role="menuitem" data-ct="rename-project">Rename project</button><button role="menuitem" data-ct="delete-project">Delete project</button></div></div>
          <span class="ct-unsaved hidden" role="alert">This project is too large to keep. Save your files before you leave.</span>
          <span class="ct-space"></span>
          <label class="ct-auto"><input type="checkbox" data-ct="auto"> Run while typing</label>
          <select class="settings-select" data-ct="size" aria-label="Preview size">
            <option value="full">Full width</option><option value="768">Tablet (768)</option><option value="390">Phone (390)</option>
          </select>
          <button class="btn-secondary" data-ct="tab" title="Open the page in its own tab, for example to use the developer tools">Open in tab</button>
          <button class="btn-primary" data-ct="run" title="${Utils.shortcut('Enter')}">Run</button>
          <input type="file" class="ct-pick" multiple hidden><input type="file" class="ct-pick-folder" webkitdirectory hidden>
        </div>
        <div class="ct-main">
          <div class="ct-files-area">
            <div class="ct-tabs" role="tablist" aria-label="Files"></div>
            <form class="ct-find hidden" role="search">
              <input class="ct-find-text" type="text" placeholder="Find" aria-label="Find" spellcheck="false"><span class="ct-count" aria-live="polite"></span>
              <button type="button" class="btn-secondary" data-ct="previous" aria-label="Previous match">↑</button><button class="btn-secondary" aria-label="Next match">↓</button>
              <input class="ct-replace-text" type="text" placeholder="Replace with" aria-label="Replace with" spellcheck="false">
              <button type="button" class="btn-secondary" data-ct="replace">Replace</button><button type="button" class="btn-secondary" data-ct="replace-all">All</button>
              <button type="button" class="btn-secondary" data-ct="close-find" aria-label="Close">✕</button>
            </form>
            <div class="ct-edit"></div>
          </div>
          <div class="ct-divider" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the editor"></div>
          <div class="ct-result">
            <div class="ct-stage"></div>
            <div class="ct-dialog"></div>
            <div class="ct-stuck hidden" role="alert"><span>The page is not responding. It may have an endless loop.</span><button class="btn-primary" data-ct="stop">Stop it</button></div>
            <div class="ct-divider ct-flat" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Height of the console"></div>
            <div class="ct-console">
              <div class="ct-console-head"><span>Console</span><button data-ct="clear">Clear</button></div>
              <div class="ct-log" role="log"></div>
              <input class="ct-input" type="text" spellcheck="false" placeholder="Type JavaScript and press Enter" aria-label="Run JavaScript in the page">
            </div>
          </div>
        </div>
      </div>`;
    this.root = container.querySelector('.code-tester');
    const $ = this.$ = s => this.root.querySelector(s);
    $('[data-ct="auto"]').checked = this.auto;
    $('[data-ct="size"]').value = this.size;
    this.drawProjects();

    const actions = {
      template: b => { this.openProject(CodeProjects.fromTemplate(b.dataset.key)); this.editor?.area.focus(); },
      open: () => $('.ct-pick').click(),
      'open-folder': () => $('.ct-pick-folder').click(),
      'save-file': () => this.saveFile(),
      'save-page': () => this.savePage(),
      find: () => this.toggleFind(true),
      comment: () => { this.editor?.area.focus(); this.editor?.area.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, cancelable: true })); },
      'rename-project': () => this.renameProject(),
      'delete-project': () => this.deleteProject(),
      'add-file': () => this.nameFile(null),
      'delete-file': b => this.deleteFile(this.project.files[Number(b.dataset.file)]),
      tab: async () => { if (await this.send()) IpcClient.createTab(this.pageUrl()); },
      run: () => this.run(),
      stop: () => this.stop(),
      clear: () => $('.ct-log').replaceChildren(),
      previous: () => this.findNext(-1),
      replace: () => this.replaceOne(),
      'replace-all': () => this.replaceAll(),
      'close-find': () => this.toggleFind(false),
      line: b => this.goTo(b.dataset.name, Number(b.dataset.line))
    };
    this.root.addEventListener('click', e => {
      const button = e.target.closest('button');
      const menu = button && !button.dataset.ct && button.parentElement.matches('.ct-menu') ? button.parentElement : null;
      this.closeMenus(menu);
      if (menu) return this.toggleMenu(menu);
      if (button?.dataset.ct) actions[button.dataset.ct]?.(button);
    });
    this.root.addEventListener('focusout', e => { const m = e.target.closest('.ct-menu'); if (m && e.relatedTarget && !m.contains(e.relatedTarget)) this.closeMenus(); });
    $('.ct-projects').addEventListener('change', e => { const p = CodeProjects.load(e.target.value); if (p) this.openProject(p); else this.drawProjects(); });
    $('[data-ct="auto"]').addEventListener('change', e => { this.auto = e.target.checked; this.saveSettings(); if (this.auto) this.run(); });
    $('[data-ct="size"]').addEventListener('change', e => { this.size = e.target.value; this.applySize(); });
    for (const s of ['.ct-pick', '.ct-pick-folder']) $(s).addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; await this.openFiles(files); });
    this.root.addEventListener('keydown', e => this.keydown(e));
    this.root.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    this.root.addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); this.openFiles([...e.dataTransfer.files]); } });

    const tabs = $('.ct-tabs');
    tabs.addEventListener('mousedown', e => { const t = e.target.closest('[role="tab"]'); const file = t && this.project.files[Number(t.dataset.file)]; if (file && e.button === 0 && file !== this.file) this.showFile(file); });
    tabs.addEventListener('dblclick', e => { const t = e.target.closest('[role="tab"]'); if (t) this.nameFile(this.project.files[Number(t.dataset.file)]); });
    tabs.addEventListener('keydown', e => {
      const files = this.project.files, at = files.indexOf(this.file);
      if (!e.target.matches('[role="tab"]')) return;
      const next = { ArrowRight: files[at + 1], ArrowLeft: files[at - 1] }[e.key];
      if (next) { this.showFile(next, false); tabs.querySelector('[aria-selected="true"]').focus(); }
      if (e.key === 'F2') { e.preventDefault(); this.nameFile(this.file); }
      if (e.key === 'Delete') this.deleteFile(this.file);
    });

    $('.ct-find').addEventListener('submit', e => { e.preventDefault(); this.findNext(1); });
    $('.ct-find-text').addEventListener('input', () => this.countMatches());

    const history = []; let at = 0;
    $('.ct-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && e.target.value.trim()) {
        const text = e.target.value;
        at = history.push(text);
        e.target.value = '';
        this.log('input', text);
        this.frame?.contentWindow.postMessage({ aetherRun: text }, '*');
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && history.length) {
        e.preventDefault();
        at = Math.max(0, Math.min(history.length, at + (e.key === 'ArrowUp' ? -1 : 1)));
        e.target.value = history[at] || '';
      }
    });
    this.setUpDividers();
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('message', e => this.receive(e));
      window.aetherAPI.code.onDialog(q => { if (this.frame?.isConnected && q.page === this.url) this.showDialog(q); else window.aetherAPI.code.reply(q.id, null); });
      window.addEventListener('beforeunload', () => { if (this.timer) this.save(); });
      setInterval(() => this.checkAlive(), 1000);
    }
    this.showFile(this.file);
    this.run();
  },

  isOpen() { return !!this.root && this.root.isConnected && !!this.root.offsetParent; },

  keydown(e) {
    const menu = e.target.closest('.ct-menu');
    if (menu && ['Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const open = menu.classList.contains('open');
      if (e.key === 'Escape') { this.closeMenus(); menu.firstElementChild.focus(); return; }
      if (!open) this.toggleMenu(menu);
      const items = [...menu.querySelectorAll('[role="menuitem"]')], at = items.indexOf(document.activeElement);
      items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % items.length].focus();
      return;
    }
    if (e.key === 'Escape' && e.target.closest('.ct-find')) { this.toggleFind(false); return; }
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    if (e.key === 'Enter') { e.preventDefault(); this.run(); }
    if (e.key.toLowerCase() === 's' && !e.shiftKey) { e.preventDefault(); this.saveFile(); }
  },

  toggleMenu(menu) {
    const open = menu.classList.toggle('open');
    menu.firstElementChild.setAttribute('aria-expanded', open);
  },

  closeMenus(except) {
    this.root.querySelectorAll('.ct-menu.open').forEach(m => { if (m !== except) this.toggleMenu(m); });
  },

  // --- Projects and files ---

  drawProjects() {
    const list = CodeProjects.list();
    if (!list.some(p => p.id === this.project.id)) list.unshift(this.project);
    this.$('.ct-projects').replaceChildren(...list.map(p => new Option(p.name, p.id, false, p.id === this.project.id)));
  },

  drawTabs() {
    const bar = this.$('.ct-tabs');
    bar.replaceChildren(...this.project.files.map((f, i) => {
      const on = f === this.file, tab = document.createElement('div');
      tab.className = `ct-tab${on ? ' on' : ''}`;
      tab.innerHTML = `<button role="tab" data-file="${i}" aria-selected="${on}" tabindex="${on ? 0 : -1}" title="Double-click to rename"></button>${this.project.files.length > 1 ? `<button data-ct="delete-file" data-file="${i}" tabindex="-1">✕</button>` : ''}`;
      tab.firstElementChild.textContent = f.name;
      tab.children[1]?.setAttribute('aria-label', `Delete ${f.name}`);
      return tab;
    }));
    const add = document.createElement('button');
    Object.assign(add, { className: 'ct-add', textContent: '+', title: 'New file' });
    add.dataset.ct = 'add-file';
    add.setAttribute('aria-label', 'New file');
    bar.append(add);
    bar.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },

  get editor() { return this.editors.get(this.file); },

  showFile(file, focus = true) {
    this.file = file;
    const box = this.$('.ct-edit');
    if (file.data !== undefined) {
      const note = document.createElement('div');
      note.className = 'ct-binary';
      const type = file.name.split('.').pop().toLowerCase();
      const image = /^(png|jpe?g|gif|webp|avif|ico)$/.test(type) ? `<img alt="" src="data:image/${type === 'jpg' ? 'jpeg' : type === 'ico' ? 'x-icon' : type};base64,${file.data}">` : '';
      note.innerHTML = `${image}<p>${Math.max(1, Math.round(file.data.length * 0.75 / 1024))} KB. This kind of file cannot be edited here, but your page can use it.</p>`;
      box.replaceChildren(note);
    } else {
      if (!this.editors.has(file)) this.editors.set(file, new CodeEditor(file.name, file.code, code => this.changed(file, code)));
      const { el, area } = this.editor;
      if (box.firstChild !== el) {
        const { scrollTop, scrollLeft } = area;
        box.replaceChildren(el);
        area.scrollTop = scrollTop || this.scrolled?.get(file) || 0; area.scrollLeft = scrollLeft;
        this.editor.follow();
      }
      if (focus) setTimeout(() => { if (this.file === file && !document.querySelector('.ct-name-input')) area.focus(); }, 0);
    }
    this.drawTabs();
    this.countMatches();
    // Another page of the project was chosen: show that one
    if (this.isPage(file) && this.page !== file) { this.page = file; if (this.frame) this.run(); }
  },

  changed(file, code) {
    file.code = code;
    clearTimeout(this.timer);
    this.countMatches();
    this.timer = setTimeout(() => { this.timer = null; this.save(); if (this.auto && this.isOpen()) this.run(); }, 500);
  },

  /** Asks for a file name in the row of tabs. Without a file, makes a new one. */
  nameFile(file) {
    const bar = this.$('.ct-tabs');
    const input = document.createElement('input');
    input.className = 'ct-name-input';
    input.setAttribute('aria-label', 'File name');
    input.placeholder = 'style.css';
    input.value = file ? file.name : '';
    const place = file ? bar.children[this.project.files.indexOf(file)] : bar.querySelector('.ct-add');
    place.replaceWith(input);
    input.focus();
    input.setSelectionRange(0, file && file.name.includes('.') ? file.name.lastIndexOf('.') : input.value.length);
    let done = false;
    const finish = keep => {
      if (done) return;
      const name = input.value.trim().replace(/^\/+/, '');
      const problem = keep && (file || name) ? CodeProjects.nameProblem(name, this.project.files, file) : '';
      if (problem) { input.setCustomValidity(problem); input.reportValidity(); return; }
      done = true;
      if (keep && name) {
        if (file) { file.name = name; this.editors.get(file)?.rename(name); this.editors.get(file)?.draw(); if (!this.page || !this.isPage(this.page)) this.page = this.project.files.find(f => this.isPage(f)) || null; }
        else { file = { name, code: '' }; this.project.files.push(file); }
        this.save(); this.showFile(file); this.run();
      } else this.drawTabs();
    };
    input.oninput = () => input.setCustomValidity('');
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
    input.onblur = () => setTimeout(() => { if (!done && document.activeElement !== input) finish(!CodeProjects.nameProblem(input.value.trim(), this.project.files, file)); }, 0);
  },

  ask(title, text, label, yes) {
    App.showModal(title, '<p class="ct-ask"></p>', [
      { label: 'Cancel', class: 'btn-secondary', click: () => App.closeModal() },
      { label, class: 'btn-danger', click: () => { App.closeModal(); yes(); } }
    ]);
    document.querySelector('.ct-ask').textContent = text;
  },

  deleteFile(file) {
    if (this.project.files.length < 2) return;
    const remove = () => {
      const files = this.project.files, at = files.indexOf(file);
      if (at < 0) return;
      files.splice(at, 1);
      this.editors.delete(file);
      if (this.page === file) this.page = files.find(f => this.isPage(f)) || null;
      this.save(); this.showFile(this.file === file ? files[Math.min(at, files.length - 1)] : this.file); this.run();
    };
    if (file.data === undefined && !file.code.trim()) remove();
    else this.ask('Delete this file?', `${file.name} is removed from this project. This cannot be undone.`, 'Delete file', remove);
  },

  renameProject() {
    App.showModal('Rename project', '<input type="text" class="ct-project-name" maxlength="80" aria-label="Project name">', [
      { label: 'Cancel', class: 'btn-secondary', click: () => App.closeModal() },
      { label: 'Rename', class: 'btn-primary', click: () => {
        const name = document.querySelector('.ct-project-name').value.trim();
        App.closeModal();
        if (name) { this.project.name = name; this.save(); this.drawProjects(); }
      } }
    ]);
    const input = document.querySelector('.ct-project-name');
    input.value = this.project.name;
    input.focus(); input.select();
  },

  deleteProject() {
    const { id, name } = this.project;
    this.ask('Delete this project?', `“${name}” and its files are removed from AETHER. This cannot be undone.`, 'Delete project', () => {
      clearTimeout(this.timer);
      CodeProjects.remove(id);
      const next = CodeProjects.list()[0];
      this.setProject((next && CodeProjects.load(next.id)) || CodeProjects.fromTemplate('simple'));
      this.save(); this.drawProjects(); this.showFile(this.file); this.run();
    });
  },

  /** Opens files as a new project, so nothing you were working on is replaced */
  async openFiles(list) {
    const pathOf = f => f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name;
    const wanted = list.filter(f => !pathOf(f).split('/').some(p => p.startsWith('.') || p === 'node_modules'));
    if (!wanted.length) return this.log('error', 'There are no files to open here.');
    if (wanted.length > CodeProjects.MAX_FILES || wanted.reduce((n, f) => n + f.size, 0) > CodeProjects.MAX_SIZE) {
      return this.log('error', `This is too large. A project can hold ${CodeProjects.MAX_FILES} files and 5 MB. For a large site, use the local server described in the README.`);
    }
    const files = [], left = [];
    for (const f of wanted) {
      if (CodeProjects.nameProblem(pathOf(f), files)) left.push(pathOf(f));
      else files.push(await CodeProjects.readFile(f, pathOf(f)));
    }
    if (!files.length) return this.log('error', 'These file names cannot be used.');
    const depth = f => f.name.split('/').length;
    files.sort((a, b) => depth(a) - depth(b) || (b.name === 'index.html') - (a.name === 'index.html') || a.name.localeCompare(b.name));
    const name = list[0].webkitRelativePath ? list[0].webkitRelativePath.split('/')[0] : files[0].name.replace(/\.[^.]+$/, '');
    this.openProject(CodeProjects.create(CodeProjects.freeName(name), files));
    if (left.length) this.notice = `Left out because of their names: ${left.join(', ')}`;
  },

  download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name.split('/').pop();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },

  saveFile() {
    const f = this.file;
    this.download(f.name, new Blob([f.data === undefined ? f.code : Uint8Array.from(atob(f.data), c => c.charCodeAt(0))]));
  },

  async savePage() {
    if (!this.page) return this.log('error', 'This project has no HTML file.');
    this.download(this.page.name, new Blob([CodeText.bundle(this.project.files, this.page, await window.aetherAPI.code.types())], { type: 'text/html' }));
  },

  // --- Find and replace ---

  toggleFind(open) {
    const bar = this.$('.ct-find');
    if (open && !this.editor) return;
    bar.classList.toggle('hidden', !open);
    if (!open) { this.editor?.mark([]); this.editor?.area.focus(); return; }
    const { value, selectionStart: a, selectionEnd: b } = this.editor.area;
    const input = this.$('.ct-find-text');
    if (b > a && b - a < 200 && !value.slice(a, b).includes('\n')) input.value = value.slice(a, b);
    input.focus(); input.select();
    this.countMatches();
  },

  matches() { return this.editor ? CodeText.find(this.editor.area.value, this.$('.ct-find-text').value) : []; },

  countMatches() {
    if (!this.root || this.$('.ct-find').classList.contains('hidden')) return;
    const list = this.matches(), n = list.length;
    if (this.editor) this.editor.mark(list); else CSS.highlights.clear();
    this.$('.ct-count').textContent = !this.$('.ct-find-text').value ? '' : n ? `${n} found` : 'Not found';
  },

  findNext(step) {
    const list = this.matches();
    this.countMatches();
    if (!list.length) return;
    const { selectionStart: a, selectionEnd: b } = this.editor.area;
    let i = step > 0 ? list.findIndex(m => m[0] >= (a === b ? a : a + 1)) : list.findLastIndex(m => m[0] < a);
    if (i < 0) i = step > 0 ? 0 : list.length - 1;
    this.editor.select(...list[i], false);
    this.editor.mark(list, i);
    this.$('.ct-count').textContent = `${i + 1} of ${list.length}`;
  },

  replaceOne() {
    if (!this.editor) return;
    const { selectionStart: a, selectionEnd: b } = this.editor.area;
    if (this.matches().some(m => m[0] === a && m[1] === b)) this.editor.replace(a, b, this.$('.ct-replace-text').value);
    this.findNext(1);
  },

  replaceAll() {
    const list = this.matches();
    if (!list.length) return this.countMatches();
    const code = this.editor.area.value, text = this.$('.ct-replace-text').value;
    let out = '', last = 0;
    for (const [a, b] of list) { out += code.slice(last, a) + text; last = b; }
    this.editor.replace(0, code.length, out + code.slice(last)); // one step, so one Undo brings it all back
    this.$('.ct-count').textContent = `${list.length} replaced`;
  },

  goTo(name, line) {
    const file = this.project.files.find(f => f.name === name);
    if (!file || file.data !== undefined) return;
    this.showFile(file);
    this.editor.goToLine(line);
  },

  // --- Panels ---

  setUpDividers() {
    const main = this.$('.ct-main'), result = this.$('.ct-result');
    const draw = () => {
      main.style.setProperty('--ct-split', `${this.split}%`);
      result.style.setProperty('--ct-console', `${this.consoleHeight}px`);
      this.$('.ct-divider').setAttribute('aria-valuenow', Math.round(this.split));
      this.$('.ct-flat').setAttribute('aria-valuenow', Math.round(this.consoleHeight));
    };
    const limit = (v, a, b) => Math.max(a, Math.min(b, v));
    const set = { split: v => { this.split = limit(v, 15, 85); }, height: v => { this.consoleHeight = limit(v, 60, Math.max(60, Math.min(600, result.clientHeight - 80))); } };
    for (const divider of this.root.querySelectorAll('.ct-divider')) {
      const flat = divider.classList.contains('ct-flat');
      divider.addEventListener('pointerdown', e => { e.preventDefault(); divider.setPointerCapture(e.pointerId); this.root.classList.add('dragging'); });
      divider.addEventListener('pointermove', e => {
        if (!divider.hasPointerCapture(e.pointerId)) return;
        const m = main.getBoundingClientRect(), stacked = getComputedStyle(main).flexDirection === 'column';
        if (flat) set.height(result.getBoundingClientRect().bottom - e.clientY);
        else set.split(stacked ? (e.clientY - m.top) / m.height * 100 : (e.clientX - m.left) / m.width * 100);
        draw();
      });
      divider.addEventListener('lostpointercapture', () => { this.root.classList.remove('dragging'); this.saveSettings(); });
      divider.addEventListener('keydown', e => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        if (flat) set.height(this.consoleHeight - step * 20); else set.split(this.split + step * 2);
        draw(); this.saveSettings();
      });
      divider.addEventListener('dblclick', () => { if (flat) set.height(180); else set.split(50); draw(); this.saveSettings(); });
    }
    draw();
  },

  // --- Running ---

  pageUrl() { return this.url + (this.page ? this.page.name.split('/').map(encodeURIComponent).join('/') : ''); },

  async send() {
    if (!this.page) { this.log('error', 'Add an HTML file to see a page here.'); return false; }
    const result = await window.aetherAPI.code.run(this.project.files, this.url);
    if (result.error) { this.log('error', result.error); return false; }
    this.url = result.url;
    return true;
  },

  async run() {
    clearTimeout(this.timer);
    if (this.timer) { this.timer = null; this.save(); }
    const turn = this.turn = (this.turn || 0) + 1;
    if (!await this.send() || turn !== this.turn || !this.root.isConnected) return;
    const stuck = !this.$('.ct-stuck').classList.contains('hidden');
    if (stuck) await window.aetherAPI.code.stop();
    if (turn !== this.turn) return;
    this.$('.ct-stuck').classList.add('hidden');
    this.$('.ct-log').replaceChildren();
    if (this.notice) { this.log('warn', this.notice); this.notice = ''; }
    // A new frame each time: nothing is left over from the last run
    const frame = document.createElement('iframe');
    frame.title = 'Your page';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-pointer-lock');
    frame.src = this.pageUrl();
    this.frame = frame;
    this.inDialog = false;
    this.away = false;
    this.greeted = false;
    frame.addEventListener('load', () => {
      if (frame !== this.frame) return;
      this.away = !this.greeted; // some other site: it cannot answer, so it must not count as stuck
      this.greeted = false;
      if (this.away) this.log('warn', 'Your page opened an address outside this project. Use “Open in tab” to follow it. Press Run to come back.');
    });
    this.$('.ct-dialog').replaceChildren();
    this.lastSeen = Date.now();
    this.$('.ct-stage').replaceChildren(frame);
    this.applySize();
  },

  applySize() {
    if (this.frame) this.frame.style.width = this.size === 'full' ? '100%' : `${this.size}px`;
  },

  checkAlive() {
    if (!this.isOpen() || !this.frame?.isConnected || this.inDialog || this.away || document.hidden) { this.lastSeen = Date.now(); return; }
    this.frame.contentWindow.postMessage({ aetherPing: true }, '*');
    if (Date.now() - this.lastSeen > 4000) this.$('.ct-stuck').classList.remove('hidden');
  },

  async stop() {
    this.auto = false; // or the same loop would start again with the next key
    this.$('[data-ct="auto"]').checked = false;
    this.saveSettings();
    this.turn++;
    await window.aetherAPI.code.stop();
    this.frame?.remove();
    this.frame = null;
    this.inDialog = false;
    this.$('.ct-dialog').replaceChildren();
    this.$('.ct-stuck').classList.add('hidden');
    this.log('warn', 'Stopped. Change the code, then press Run.');
  },

  receive(e) {
    if (!this.frame || e.source !== this.frame.contentWindow || !e.data || typeof e.data.aetherCode !== 'string') return;
    this.lastSeen = Date.now();
    this.$('.ct-stuck').classList.add('hidden');
    const { aetherCode: type, text, file, line } = e.data;
    if (type === 'hello') { this.greeted = true; this.away = false; }
    else if (type === 'clear') this.$('.ct-log').replaceChildren();
    else if (['log', 'warn', 'error', 'result'].includes(type)) this.log(type, String(text).slice(0, 5000), String(file || ''), Number(line) || 0);
  },

  /** alert, confirm and prompt from the tested page */
  showDialog({ id, type, text, value }) {
    this.inDialog = true; // the page rightly stands still until this is answered
    const box = document.createElement('form');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', 'Message from your page');
    box.innerHTML = '<p></p><input type="text" aria-label="Answer"><div><button type="button" class="btn-secondary">Cancel</button><button type="submit" class="btn-primary">OK</button></div>';
    const [message, input, cancel, okButton] = ['p', 'input', '[type="button"]', '[type="submit"]'].map(s => box.querySelector(s));
    message.textContent = text;
    input.value = value;
    if (type !== 'prompt') input.remove();
    if (type === 'alert') cancel.remove();
    const answer = result => {
      box.remove();
      this.lastSeen = Date.now();
      this.inDialog = false;
      window.aetherAPI.code.reply(id, result);
    };
    const no = () => answer(type === 'prompt' ? null : false);
    box.onsubmit = e => { e.preventDefault(); answer(type === 'prompt' ? input.value : true); };
    cancel.onclick = no;
    box.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); no(); } };
    this.$('.ct-dialog').replaceChildren(box);
    // Do not take the keyboard away from someone who is typing code
    if (!this.root.querySelector('.ct-files-area')?.contains(document.activeElement)) (type === 'prompt' ? input : okButton).focus();
  },

  log(type, text, file = '', line = 0) {
    const box = this.$('.ct-log');
    const row = document.createElement('div');
    row.className = `ct-row is-${type}`;
    row.textContent = text; // never as HTML: this comes from the tested page
    if (line && this.project.files.some(f => f.name === file && f.data === undefined)) {
      const link = document.createElement('button');
      link.textContent = `${file}, line ${line}`;
      link.title = 'Show this line';
      Object.assign(link.dataset, { ct: 'line', name: file, line });
      row.append(link);
    }
    box.append(row);
    while (box.children.length > 600) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
};
