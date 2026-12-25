/**
 * Keyboard shortcuts pressed while a web page has focus. On macOS only Command
 * counts, so Control+A/E/K/H keep their usual text-editing meaning.
 */
function matchShortcut(input, isMac) {
  const key = String(input.key || '').toLowerCase();
  const mod = isMac ? input.meta : input.control;
  const { shift, alt } = input;
  const hit = (name, payload = {}) => ({ name, payload });

  if (key === 'f11') return hit('toggle-fullscreen');
  if (key === 'f5') return hit(shift || mod ? 'force-reload' : 'reload');
  if (key === 'f6' && !mod) return hit('focus-omnibox');
  if (key === 'f12' && !isMac) return hit('toggle-devtools');
  if (input.control && key === 'tab') return hit('cycle-tab', { direction: shift ? -1 : 1 });
  if (!mod) {
    if (!isMac && alt && !shift) {
      if (key === 'arrowleft') return hit('go-back');
      if (key === 'arrowright') return hit('go-forward');
      if (key === 'd') return hit('focus-omnibox');
    }
    return null;
  }

  if (alt) {
    if (isMac && key === 'arrowright') return hit('cycle-tab', { direction: 1 });
    if (isMac && key === 'arrowleft') return hit('cycle-tab', { direction: -1 });
    if (isMac && (key === 'i' || input.code === 'KeyI')) return hit('toggle-devtools');
    if (key === 'r' || input.code === 'KeyR') return hit('reader-mode');
    if (key === 'n' || input.code === 'KeyN') return hit('quick-notes');
    return null;
  }

  if (shift) {
    const table = { t: 'restore-closed-tab', r: 'force-reload', a: 'tab-search', s: 'web-capture', n: 'new-private-window', o: 'open-bookmarks', b: 'toggle-bookmarks-bar', m: 'toggle-mobile', p: 'print-pdf' };
    if (key === ']' || key === '}') return hit('cycle-tab', { direction: 1 });
    if (key === '[' || key === '{') return hit('cycle-tab', { direction: -1 });
    if (key === '+') return hit('zoom-in');
    if (!isMac && key === 'i') return hit('toggle-devtools');
    if (key === 'delete' || key === 'backspace') return hit('clear-browsing-data');
    return table[key] ? hit(table[key]) : null;
  }

  if (key >= '1' && key <= '8') return hit('select-tab', { index: Number(key) - 1 });
  const table = {
    9: 'select-last-tab', t: 'new-tab', w: 'close-tab', n: 'new-window', r: 'reload', f: 'open-find-in-page', l: 'focus-omnibox',
    d: 'bookmark-current-tab', p: 'print', u: 'view-source', k: 'command-palette', ',': 'open-settings',
    '[': 'go-back', ']': 'go-forward', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', 0: 'zoom-reset',
    ...(isMac ? { y: 'open-history' } : { h: 'open-history', j: 'open-downloads' })
  };
  return table[key] ? hit(table[key]) : null;
}

module.exports = { matchShortcut };
