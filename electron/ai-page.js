/**
 * Runs inside a web page, in an isolated world the page's own code cannot see.
 * Lists what is on the page and finds elements again by their ref.
 */
module.exports = function aiPage() {
  if (globalThis.__aetherAi) return true;
  const refs = new Map();
  const ids = new WeakMap();
  let next = 1;
  const refOf = el => {
    if (!ids.has(el)) { const id = `e${next++}`; ids.set(el, id); refs.set(id, new WeakRef(el)); }
    return ids.get(el);
  };
  const clean = (s, n = 120) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
  const visible = el => {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const byId = (el, attr) => (el.getAttribute(attr) || '').split(/\s+/).filter(Boolean).map(id => el.getRootNode().getElementById?.(id)?.textContent || '').join(' ');
  const secret = el => {
    const auto = (el.getAttribute('autocomplete') || '').toLowerCase();
    return el.type === 'password' || /(^|\s)(cc-|current-password|new-password|one-time-code)/.test(auto);
  };
  const ROLES = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'button', IMG: 'image', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading' };
  const roleOf = el => {
    const given = el.getAttribute('role');
    if (given) return given.split(' ')[0];
    if (el.tagName === 'INPUT') return { checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button', image: 'button', range: 'slider', file: 'file' }[el.type] || 'textbox';
    if (el.tagName === 'A' && !el.hasAttribute('href')) return '';
    return ROLES[el.tagName] || '';
  };
  const nameOf = el => clean(byId(el, 'aria-labelledby') || el.getAttribute('aria-label') || (el.labels && [...el.labels].map(l => l.textContent).join(' ')) ||
    el.getAttribute('placeholder') || el.getAttribute('alt') || (/^(button|submit|reset)$/.test(el.type) && el.tagName === 'INPUT' ? el.value : '') ||
    (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? el.name : el.innerText || el.textContent) || el.title);
  const INTERACTIVE = /^(link|button|checkbox|radio|textbox|searchbox|combobox|listbox|option|menuitem|menuitemcheckbox|menuitemradio|tab|switch|slider|spinbutton|file|treeitem)$/;

  function snapshot({ limit = 400 } = {}) {
    const lines = [];
    let cut = false;
    const add = line => { if (lines.length < limit) lines.push(line); else cut = true; };
    const walk = root => {
      for (const node of root.childNodes) {
        if (cut) return;
        if (node.nodeType === 3) {
          const text = clean(node.data, 300);
          if (text.length > 1) add(`text: ${text}`);
          continue;
        }
        if (node.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|SVG|svg)$/.test(node.tagName)) continue;
        if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') {
          if (!visible(node)) continue;
          let doc = null;
          try { doc = node.contentDocument; } catch (e) {}
          if (doc && doc.body) { add(`frame "${clean(node.title || node.name || node.src, 80)}"`); walk(doc.body); } else add(`frame from another site: ${clean(node.src, 100)} (not readable)`);
          continue;
        }
        if (getComputedStyle(node).display !== 'contents' && !visible(node) && !node.querySelector('*')) continue;
        const role = roleOf(node);
        const clickable = INTERACTIVE.test(role) || node.isContentEditable && !node.parentElement?.isContentEditable || (node.tabIndex >= 0 && node.hasAttribute('tabindex') && node.hasAttribute('onclick'));
        if (clickable && visible(node)) {
          const extra = [];
          if (role === 'link') { try { const u = new URL(node.href); extra.push(clean(u.origin === location.origin ? u.pathname + u.search : u.href, 100)); } catch (e) {} }
          if (/^(INPUT|TEXTAREA)$/.test(node.tagName) && !/checkbox|radio|button|submit/.test(node.type) && node.value) extra.push(secret(node) ? 'filled in' : `value="${clean(node.value, 80)}"`);
          if (secret(node)) extra.push('secret field');
          if (node.tagName === 'SELECT') extra.push(`selected="${clean(node.selectedOptions[0]?.text, 60)}" options=[${[...node.options].slice(0, 25).map(o => clean(o.text, 40)).join(' | ')}]`);
          if (node.checked || node.getAttribute('aria-checked') === 'true') extra.push('checked');
          if (node.disabled || node.getAttribute('aria-disabled') === 'true') extra.push('disabled');
          if (node.getAttribute('aria-expanded')) extra.push(node.getAttribute('aria-expanded') === 'true' ? 'expanded' : 'collapsed');
          add(`${role || 'editable'} "${nameOf(node)}" [ref=${refOf(node)}]${extra.length ? ` ${extra.join(' ')}` : ''}`);
          if (!/^(combobox|listbox|tab|treeitem)$/.test(role) || node.tagName === 'SELECT') continue;
          if (!node.querySelector('a,button,input,select,textarea')) continue;
        } else if (role === 'heading') {
          if (visible(node)) add(`heading${/^H\d$/.test(node.tagName) ? ` ${node.tagName[1]}` : ''}: ${clean(node.innerText || node.textContent, 200)}`);
          if (!node.querySelector('a[href],button')) continue;
        } else if (role === 'image') {
          if (visible(node) && nameOf(node)) add(`image "${nameOf(node)}"`);
          continue;
        }
        walk(node.shadowRoot || node);
        if (node.shadowRoot) walk(node);
      }
    };
    walk(document.body || document.documentElement);
    return { title: document.title, url: location.href, lines, cut };
  }

  // Plain text with links and headings kept, for reading
  function read({ selector } = {}) {
    let root = null;
    if (selector) {
      root = document.querySelector(selector);
      if (!root) return { error: `Nothing on the page matches ${selector}` };
    }
    const main = [...document.querySelectorAll('main, article, [role=main]')].sort((a, b) => b.innerText.length - a.innerText.length)[0];
    if (!root) root = main && main.innerText.length > 400 ? main : document.body || document.documentElement;
    const out = [];
    const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|UL|OL|TABLE|TR|BLOCKQUOTE|FIGURE|DL|DT|DD|FORM|FIELDSET|DETAILS|HEADER|FOOTER|NAV|ASIDE)$/;
    const walk = node => {
      if (node.nodeType === 3) { out.push(node.data.replace(/\s+/g, ' ')); return; }
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|svg|IFRAME)$/.test(node.tagName)) return;
      if (getComputedStyle(node).display === 'none' || getComputedStyle(node).visibility === 'hidden') return;
      const tag = node.tagName;
      if (/^H[1-6]$/.test(tag)) { out.push(`\n\n${'#'.repeat(Number(tag[1]))} ${clean(node.innerText, 300)}\n\n`); return; }
      if (tag === 'PRE') { out.push(`\n\n\`\`\`\n${node.innerText}\n\`\`\`\n\n`); return; }
      if (tag === 'BR') { out.push('\n'); return; }
      if (tag === 'IMG') { if (node.alt) out.push(`[image: ${clean(node.alt)}]`); return; }
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (tag === 'A' && /^https?:/.test(node.href) && clean(node.innerText)) { out.push(`[${clean(node.innerText, 200)}](${node.href})`); return; }
      if (tag === 'LI') out.push('\n- '); else if (BLOCK.test(tag)) out.push('\n');
      (node.shadowRoot || node).childNodes.forEach(walk);
      if (tag === 'TD' || tag === 'TH') out.push(' | '); else if (tag === 'P') out.push('\n\n');
    };
    walk(root);
    return { title: document.title, url: location.href, text: out.join('').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  const find = ref => {
    const el = refs.get(ref)?.deref();
    return el && el.isConnected ? el : null;
  };
  const GONE = { error: 'That element is no longer on the page. Take a new snapshot.' };

  // Where to click, in coordinates of the whole tab (adds the position of any frame around the element)
  function locate({ ref }) {
    const el = find(ref);
    if (!el) return GONE;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    if (!visible(el)) return { error: 'That element is not visible.' };
    if (el.disabled) return { error: 'That element is disabled.' };
    const r = [...el.getClientRects()].find(b => b.width > 0 && b.height > 0) || el.getBoundingClientRect();
    let x = r.x + r.width / 2;
    let y = r.y + r.height / 2;
    const hit = el.getRootNode().elementFromPoint?.(x, y);
    const covered = hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !(el.labels && [...el.labels].some(l => l.contains(hit)));
    for (let w = el.ownerDocument.defaultView; w && w !== window; w = w.parent) {
      const f = w.frameElement?.getBoundingClientRect();
      if (!f) break;
      x += f.x; y += f.y;
    }
    return { x, y, name: nameOf(el), role: roleOf(el), covered: covered ? `${hit.tagName.toLowerCase()} "${nameOf(hit)}"` : null };
  }

  function focus({ ref, clear }) {
    const el = ref ? find(ref) : deepActive();
    if (!el) return GONE;
    if (!(/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable)) return { error: 'That element does not take text.' };
    if (el.disabled || el.readOnly) return { error: 'That field cannot be edited.' };
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.focus();
    if (clear) {
      if (el.select) el.select(); else { const s = getSelection(); s.selectAllChildren(el); }
    }
    return { secret: secret(el), name: nameOf(el), empty: !(el.value ?? el.textContent) };
  }

  function select({ ref, option }) {
    const el = find(ref);
    if (!el) return GONE;
    if (el.tagName !== 'SELECT') return { error: 'That is not a drop-down list. Click it and choose from what opens.' };
    const o = [...el.options].find(x => x.text.trim() === option || x.value === option) || [...el.options].find(x => x.text.toLowerCase().includes(String(option).toLowerCase()));
    if (!o) return { error: `No such option. Choose one of: ${[...el.options].map(x => clean(x.text, 60)).join(' | ')}` };
    el.value = o.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { selected: clean(o.text) };
  }

  const deepActive = () => {
    let el = document.activeElement;
    while (el) {
      if (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      else { let d = null; try { d = el.contentDocument; } catch (e) {} if (d?.activeElement && el.tagName === 'IFRAME') el = d.activeElement; else break; }
    }
    return el;
  };
  const scroll = ({ ref, dx = 0, dy = 0 }) => {
    if (ref) { const el = find(ref); if (!el) return GONE; el.scrollIntoView({ block: 'center', behavior: 'instant' }); } else {
      const box = document.scrollingElement;
      const before = scrollY;
      scrollBy({ left: dx, top: dy, behavior: 'instant' });
      if (scrollY === before && dy) { // the page scrolls inside an element
        const inner = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0];
        if (inner && inner !== box) inner.scrollBy({ left: dx, top: dy, behavior: 'instant' });
      }
    }
    return { y: Math.round(scrollY), height: document.documentElement.scrollHeight, viewport: innerHeight };
  };

  globalThis.__aetherAi = {
    snapshot, read, locate, focus, select, scroll,
    activeIsSecret: () => { const el = deepActive(); return !!el && el.tagName === 'INPUT' && secret(el); },
    hasText: ({ text }) => (document.body?.innerText || '').toLowerCase().includes(String(text).toLowerCase()),
    size: () => ({ w: innerWidth, h: innerHeight, full: Math.max(document.documentElement.scrollHeight, innerHeight) })
  };
  return true;
};
