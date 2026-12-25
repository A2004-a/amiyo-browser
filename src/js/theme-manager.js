const ThemeManager = {
  currentTheme: 'dark',

  init(settings) {
    this.currentTheme = settings.theme || 'dark';
    this.applyTheme(this.currentTheme);

    // Watch system theme
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
      if (this.currentTheme === 'system') {
        this.applyTheme('system');
      }
    });
  },

  applyTheme(theme) {
    this.currentTheme = theme;
    // Private windows are always dark, so they cannot be mistaken for normal ones
    const isPrivate = new URLSearchParams(window.location.search).get('private') === '1';
    let effectiveTheme = isPrivate ? 'dark' : theme;

    if (effectiveTheme === 'system') {
      effectiveTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    document.documentElement.setAttribute('data-theme', effectiveTheme);
    document.documentElement.style.colorScheme = effectiveTheme === 'light' ? 'light' : 'dark';
  },

  setTheme(theme) {
    if (this.currentTheme === theme && document.documentElement.getAttribute('data-theme') === theme) {
      return;
    }
    this.applyTheme(theme);
    if (typeof State !== 'undefined' && State.settings) {
      State.settings.theme = theme;
    }
    IpcClient.saveSettings({ theme });
  }
};

