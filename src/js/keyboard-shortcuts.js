/**
 * Most shortcuts live in electron/shortcuts.js, which covers both web pages and
 * this window. Only the ones that act purely on the browser's own UI are here.
 */
const KeyboardShortcuts = {
  init() {
    window.addEventListener('keydown', (e) => {
      const mod = Utils.isMac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();
      const typing = /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable;
      const run = (action) => { e.preventDefault(); action(); };

      if (e.shiftKey && key === 'escape') return run(() => App.openTaskManager());
      if (mod && e.shiftKey && key === 'v' && !typing) return run(() => document.getElementById('toggle-vertical-tabs-btn')?.click());
      if (mod && e.shiftKey && key === 'u') return run(() => SpeechEngine.togglePlayPause());
      if (mod && e.shiftKey && key === ' ') return run(() => AiPanel.toggle());
      if (mod && key === '/') return run(() => App.openKeyboardShortcuts());
      if (!mod && !e.altKey && key === '?' && !typing) return run(() => App.openKeyboardShortcuts());
      if (key === 'escape' && App.findBarActive) return run(() => App.toggleFindBar(false));
    });

    const triggers = window.aetherAPI?.triggers;
    triggers?.onFindInPage(() => (CodeTester.isOpen() ? CodeTester.toggleFind(true) : App.toggleFindBar(true)));
    triggers?.onBookmarkCurrent(() => Omnibox.toggleBookmarkCurrentTab());
  }
};
