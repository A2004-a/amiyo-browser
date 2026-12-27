/**
 * The editor of the Code Tester: colours, typing help and jumping to a line.
 * The part that works out what to do is plain functions, so it can be tested without a window.
 */
const CodeText = (() => {
  const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
  const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  const esc = s => s.replace(/[&<>]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
  const span = (type, s) => (s ? `<span class="t-${type}">${esc(s)}</span>` : '');

  function language(name) {
    const ext = String(name).split('.').pop().toLowerCase();
    if (/^(html?|svg|xml|vue)$/.test(ext)) return 'html';
    if (ext === 'css') return 'css';
    if (/^(js|mjs|cjs|jsx|ts|tsx|json|webmanifest)$/.test(ext)) return 'js';
    return 'text';
  }

  const JS = /(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|("(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?|`(?:[^`\\]|\\[\s\S])*`?|(?<=[(,=:[!&|?{};]\s?)\/(?![*/])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.){0,200}\]){1,300}\/[a-z]*)|\b(async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)\b|\b(\d[\w.]*)|([A-Za-z_$][\w$]*)/g;
  const CSS = /(\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(@[\w-]+|!important)|(#[\da-f]{3,8}\b|-?\b\d[\d.]*(?:%|[a-z]+)?)|(--[\w-]+|[a-z][\w-]*)|([{}])/gi;

  // Words are matched whole and then checked: looking ahead inside the pattern is slow for very long words
  const followedBy = (code, at, sign) => code[at] === sign || (code[at] === ' ' && code[at + 1] === sign);

  function paint(code, pattern, types, accept = () => true) {
    let out = '', last = 0;
    for (const m of code.matchAll(pattern)) {
      const i = m.findIndex((g, n) => n > 0 && g !== undefined);
      if (!accept(i, m[0], m.index + m[0].length)) continue;
      out += esc(code.slice(last, m.index)) + (types[i] ? span(types[i], m[0]) : esc(m[0]));
      last = m.index + m[0].length;
    }
    return out + esc(code.slice(last));
  }

  function css(code) {
    let depth = 0;
    return paint(code, CSS, [0, 'comment', 'string', 'keyword', 'number', 'name', ''], (i, text, end) => {
      if (i === 6) depth = Math.max(0, depth + (text === '{' ? 1 : -1));
      return i < 4 || (depth > 0 && (i !== 5 || followedBy(code, end, ':'))); // "a:hover {" is a selector, not a property
    });
  }

  function html(code) {
    let out = '', last = 0;
    const tag = /<!--[\s\S]*?(?:-->|$)|<!doctype[^>]*>?|<\/?([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>?|&(?:#\w+|\w+);/gi;
    for (let m; (m = tag.exec(code));) {
      out += esc(code.slice(last, m.index));
      last = m.index + m[0].length;
      if (!m[1]) { out += span(m[0].startsWith('&') ? 'number' : 'comment', m[0]); continue; }
      const head = m[0].startsWith('</') ? 2 : 1;
      const end = m[0].endsWith('>') ? '>' : '';
      out += span('tag', m[0].slice(0, head + m[1].length)) +
        paint(m[2], /("[^"]*"|'[^']*')|([^\s=/"']+)/g, [0, 'string', 'name']) + span('tag', end);
      const inner = head === 1 && end && !m[2].endsWith('/') && /^(script|style)$/i.exec(m[1]);
      if (inner) {
        const close = code.slice(last).search(new RegExp(`</${m[1]}`, 'i'));
        const body = close < 0 ? code.slice(last) : code.slice(last, last + close);
        out += inner[0].toLowerCase() === 'style' ? css(body) : colour(body, 'js');
        last += body.length;
        tag.lastIndex = last;
      }
    }
    return out + esc(code.slice(last));
  }

  /** The same text as HTML, with colours. */
  function colour(code, lang) {
    if (lang === 'html') return html(code);
    if (lang === 'css') return css(code);
    if (lang === 'js') return paint(code, JS, [0, 'comment', 'string', 'keyword', 'number', 'call'], (i, text, end) => i !== 5 || followedBy(code, end, '('));
    return esc(code);
  }

  /** The language at one place: script and style parts of a page count as their own */
  function languageAt(code, at, lang) {
    if (lang !== 'html') return lang;
    const before = code.slice(0, at).toLowerCase();
    for (const [name, type] of [['script', 'js'], ['style', 'css']]) {
      const open = before.lastIndexOf(`<${name}`);
      if (open >= 0 && open > before.lastIndexOf(`</${name}`) && before.indexOf('>', open) >= 0) return type;
    }
    return 'html';
  }

  /**
   * What a key should do. Returns { from, to, insert, start, end }: replace from..to, then select start..end.
   * null means: let the key do its normal work.
   */
  function key(name, code, start, end, lang) {
    const before = code.slice(0, start), after = code.slice(end);
    const here = () => languageAt(code, start, lang);
    const lineStart = before.lastIndexOf('\n') + 1;
    const put = (insert, caret = insert.length, from = start, to = end) => ({ from, to, insert, start: from + caret, end: from + caret });

    if (name === 'Tab' && (start === end || !code.slice(start, end).includes('\n'))) return put('  ');
    if (name === 'Tab' || name === 'Shift+Tab' || name === 'Comment') {
      const last = end > start && code[end - 1] === '\n' ? end - 1 : end;
      const next = code.indexOf('\n', last), to = next < 0 ? code.length : next;
      const old = code.slice(lineStart, to), lines = old.split('\n');
      let changed;
      if (name === 'Tab') changed = lines.map(l => (l ? '  ' + l : l));
      else if (name === 'Shift+Tab') changed = lines.map(l => l.replace(/^(\t| {1,2})/, ''));
      else {
        const [a, b] = { html: ['<!-- ', ' -->'], css: ['/* ', ' */'], js: ['// ', ''] }[here()] || ['', ''];
        if (!a) return null;
        const filled = lines.filter(l => l.trim());
        const on = filled.length && filled.every(l => l.trim().startsWith(a.trim()) && l.trim().endsWith(b.trim()));
        changed = lines.map(l => {
          if (!l.trim() && lines.length > 1) return l;
          const space = /^\s*/.exec(l)[0], text = l.slice(space.length);
          if (!on) return space + a + text + b;
          const inner = text.trimEnd().slice(a.trim().length, b ? -b.trim().length : undefined);
          return space + inner.replace(/^ /, '').replace(b ? / $/ : /$^/, '');
        });
      }
      const insert = changed.join('\n');
      if (insert === old) return { from: start, to: start, insert: '', start, end };
      if (start !== end) return { from: lineStart, to, insert, start: lineStart, end: lineStart + insert.length };
      return put(insert, Math.max(0, start - lineStart + changed[0].length - lines[0].length), lineStart, to);
    }

    if (name === 'Enter') {
      const indent = /^[ \t]*/.exec(before.slice(lineStart))[0];
      const opened = /[{[(]\s*$/.test(before.slice(lineStart)) ||
        (here() !== 'text' && lang === 'html' && (m => m && !VOID.test(m[1]))(/<([a-z][\w-]*)(?:\s[^<>]*)?(?<!\/)>$/i.exec(before.slice(lineStart))));
      const closes = opened && /^(\s*[}\])]|<\/)/.test(after);
      const insert = `\n${indent}${opened ? '  ' : ''}`;
      return insert === '\n' && !closes ? null : put(insert + (closes ? `\n${indent}` : ''), insert.length);
    }

    if (name === 'Backspace') {
      return start === end && start > 0 && PAIRS[code[start - 1]] === code[start] && code[start] ? put('', 0, start - 1, start + 1) : null;
    }

    if (name === '>' && start === end && lang === 'html' && here() === 'html') {
      const m = /<([a-z][\w-]*)(?:\s(?:"[^"]*"|'[^']*'|[^"'<>])*)?$/i.exec(before);
      if (m && !before.endsWith('/') && !VOID.test(m[1]) && !new RegExp(`^\\s*</${m[1]}`, 'i').test(after)) return put(`></${m[1]}>`, 1);
      return null;
    }

    if (start === end && /^[)\]}"'`]$/.test(name) && code[start] === name) return { from: start, to: start, insert: '', start: start + 1, end: start + 1 };
    if (PAIRS[name] && lang !== 'text') {
      if (start !== end) return { from: start, to: end, insert: name + code.slice(start, end) + PAIRS[name], start: start + 1, end: end + 1 };
      const quote = name === PAIRS[name];
      if (quote && (/[\w"'`\\]$/.test(before) || (here() === 'html' && !/=\s*$/.test(before)))) return null;
      return /^($|[\s)\]},;>])/.test(after) ? put(name + PAIRS[name], 1) : null;
    }
    return null;
  }

  /** Every place where `text` occurs, capital letters ignored */
  function find(code, text) {
    if (!text) return [];
    const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return [...code.matchAll(pattern)].map(m => [m.index, m.index + m[0].length]);
  }

  /** One HTML file that holds all the others, or the page itself if it uses none */
  function bundle(files, page, types) {
    const list = new Map(files.map(f => [f.name, f]));
    const folder = page.name.split('/').slice(0, -1).join('/');
    const locate = (from, link) => {
      if (/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(link)) return null;
      try { return list.get(decodeURIComponent(new URL(link, `http://x/${from ? from + '/' : ''}`).pathname.slice(1))); } catch (e) { return null; }
    };
    const base64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
    const styles = (code, from) => code.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, q, link) => {
      const f = locate(from, link);
      return f && language(f.name) !== 'css' ? `url("${data(f)}")` : all;
    });
    const data = f => {
      const type = types[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream';
      if (f.data !== undefined) return `data:${type};base64,${f.data}`;
      return `data:${type};base64,${base64(language(f.name) === 'css' ? styles(f.code, f.name.split('/').slice(0, -1).join('/')) : f.code)}`;
    };
    const inTag = page.code.replace(/<(script|link|img|source|audio|video|iframe|input)\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi, tag =>
      tag.replace(/(\s(?:src|href|poster)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, start, q, a, b) => {
        const f = locate(folder, a ?? b);
        return f && f !== page ? `${start}"${data(f)}"` : all;
      }));
    return inTag.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style)/gi, (all, a, code, b) => a + styles(code, folder) + b);
  }

  return { language, languageAt, colour, key, find, bundle };
})();

if (typeof module !== 'undefined') module.exports = CodeText;

class CodeEditor {
  constructor(name, code, onChange) {
    this.onChange = onChange;
    this.el = document.createElement('div');
    this.el.className = 'ct-editor';
    this.el.innerHTML = `<div class="ct-gutter" aria-hidden="true"><pre class="ct-lines"></pre></div><div class="ct-text"><pre class="ct-paint" aria-hidden="true"><code></code></pre>
      <textarea class="ct-code" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" title=""></textarea></div>`;
    [this.lines, this.paint, this.area] = ['.ct-lines', '.ct-paint code', 'textarea'].map(s => this.el.querySelector(s));
    this.rename(name);
    this.area.value = code;
    this.area.setSelectionRange(0, 0);
    this.area.addEventListener('input', () => { this.draw(); this.onChange(this.area.value); });
    this.area.addEventListener('scroll', () => this.follow());
    this.area.addEventListener('keydown', e => this.keydown(e));
    this.draw();
  }

  rename(name) {
    this.name = name;
    this.lang = CodeText.language(name);
    this.area.setAttribute('aria-label', `${name}. Press Escape, then Tab to leave the editor.`);
  }

  draw() {
    const code = this.area.value;
    // Very large files stay fast without colours
    const colours = code.length <= 100000;
    if (colours) this.paint.innerHTML = CodeText.colour(code, this.lang) + '\n';
    else this.paint.textContent = code + '\n';
    let count = 1;
    for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) count++;
    if (count !== this.count) {
      this.count = count;
      this.lines.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
    }
    this.follow();
  }

  follow() {
    const { scrollTop, scrollLeft } = this.area;
    this.paint.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
    this.lines.style.transform = `translateY(${-scrollTop}px)`;
  }

  /** Shows search matches: a selection is invisible while the keyboard is in the search box */
  mark(list, current = -1) {
    CSS.highlights.delete('ct-match');
    CSS.highlights.delete('ct-current');
    if (!list.length) return;
    const from = Math.max(0, Math.min(current - 1000, list.length - 2000)), shown = list.slice(from, from + 2000);
    const walker = document.createTreeWalker(this.paint, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode(), start = 0;
    const place = at => {
      while (node && start + node.length < at) { start += node.length; node = walker.nextNode(); }
      return [node, at - start];
    };
    const ranges = shown.map(([a, b]) => { const r = new Range(); r.setStart(...place(a)); r.setEnd(...place(b)); return r; });
    CSS.highlights.set('ct-match', new Highlight(...ranges));
    if (ranges[current - from]) {
      const now = new Highlight(ranges[current - from]);
      now.priority = 1;
      CSS.highlights.set('ct-current', now);
    }
  }

  /** Every change goes through the browser's own typing, so Undo works */
  replace(from, to, text) {
    this.area.focus();
    this.area.setSelectionRange(from, to);
    if (from === to && !text) return;
    if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) {
      this.area.setRangeText(text, from, to, 'end');
      this.area.dispatchEvent(new Event('input'));
    }
  }

  keydown(e) {
    if (e.isComposing) return;
    const command = e.metaKey || e.ctrlKey;
    let name = e.key;
    if (command && !e.altKey && !e.shiftKey && name === '/') { name = 'Comment'; e.preventDefault(); e.stopPropagation(); } // not the shortcuts list
    else if (command || (e.altKey && name.length > 1)) return;
    if (name === 'Escape') { this.leaving = true; return; }
    if (name === 'Tab') {
      if (this.leaving) { this.leaving = false; return; }
      if (e.shiftKey) name = 'Shift+Tab';
    }
    if (name !== 'Shift') this.leaving = false;
    const { value, selectionStart, selectionEnd } = this.area;
    const edit = CodeText.key(name, value, selectionStart, selectionEnd, this.lang);
    if (!edit) return;
    e.preventDefault();
    this.replace(edit.from, edit.to, edit.insert);
    this.area.setSelectionRange(edit.start, edit.end);
    if (name === 'Enter') this.show(edit.start);
  }

  /** Scrolls so that this place can be seen */
  show(at, middle = false) {
    const before = this.area.value.slice(0, at), line = before.split('\n').length - 1, height = 20;
    const top = line * height, { scrollTop, clientHeight } = this.area;
    if (middle || top < scrollTop || top + 2 * height > scrollTop + clientHeight) this.area.scrollTop = middle ? top - clientHeight / 2 : top < scrollTop ? top : top + 3 * height - clientHeight;
    const left = (at - before.lastIndexOf('\n') - 1) * 7.8;
    if (left < this.area.scrollLeft || left > this.area.scrollLeft + this.area.clientWidth - 40) this.area.scrollLeft = Math.max(0, left - this.area.clientWidth / 2);
  }

  select(from, to, focus = true) {
    if (focus) this.area.focus();
    this.area.setSelectionRange(from, to);
    this.show(from, true);
  }

  goToLine(line) {
    const lines = this.area.value.split('\n'), n = Math.max(1, Math.min(line, lines.length));
    const from = lines.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0);
    this.select(from, from + lines[n - 1].length);
  }
}
