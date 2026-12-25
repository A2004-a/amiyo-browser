/**
 * Runs in ordinary web pages, in a world their code cannot reach. It only notices
 * login forms: nothing is added to the page, and nothing is filled in by itself.
 */
const { ipcRenderer } = require('electron');

if (/^https?:$/.test(location.protocol) && window === window.top) {
  const visible = el => el.checkVisibility?.({ visibilityProperty: true }) !== false && el.getBoundingClientRect().width > 0;
  const passwordFields = () => [...document.querySelectorAll('input[type=password]')].filter(visible);
  const userField = password => {
    const inputs = [...(password.form || document).querySelectorAll('input')]
      .filter(i => /^(text|email|tel|)$/.test(i.getAttribute('type') || '') && visible(i));
    const named = inputs.find(i => /username|email/.test(i.autocomplete || ''));
    return named || inputs.filter(i => i.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null;
  };

  let announced = false;
  const announce = () => {
    if (announced || !passwordFields().length) return;
    announced = true;
    ipcRenderer.send('page-login:found');
  };
  let sent = '';
  const used = event => {
    if (!event.isTrusted) return;
    const field = passwordFields().filter(f => f.value).pop(); // on "change password" forms the last one is the new password
    if (!field) return;
    const username = userField(field)?.value.trim() || '';
    const key = `${username}\n${field.value}`;
    if (key === sent) return;
    sent = key;
    ipcRenderer.send('page-login:used', { username, password: field.value });
  };

  addEventListener('DOMContentLoaded', () => { announce(); setTimeout(announce, 1500); });
  addEventListener('focusin', event => { if (event.target?.tagName === 'INPUT') announce(); }, true);
  addEventListener('submit', used, true);
  addEventListener('keydown', event => { if (event.key === 'Enter' && event.target?.tagName === 'INPUT') used(event); }, true);
  addEventListener('click', event => { if (event.target?.closest?.('button,input[type=submit],[role=button]')) used(event); }, true);

  ipcRenderer.on('page-login:fill', (event, { username, password }) => {
    const set = (el, value) => {
      el.focus();
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const field = passwordFields()[0];
    if (!field) return;
    const user = userField(field);
    if (user && !user.readOnly) set(user, username);
    set(field, password);
  });
}
