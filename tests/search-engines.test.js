const assert = require('assert');
const SE = require('../src/js/search-engines');
const nav = require('../electron/navigation-controller');

function run() {
  console.log('\nRunning Search Engine tests...');
  const ids = SE.ENGINES.map(e => e.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'Engine ids are unique');
  for (const id of ['google', 'bing', 'duckduckgo', 'brave', 'startpage', 'qwant', 'kagi', 'ecosia', 'perplexity', 'wikipedia']) assert(SE.get(id), `${id} exists`);

  const words = [...SE.ENGINES, ...SE.SITES].flatMap(e => e.keywords);
  assert.strictEqual(new Set(words).size, words.length, 'No two engines share a shortcut');

  for (const engine of [...SE.ENGINES, ...SE.SITES]) {
    const url = new URL(SE.buildUrl(engine, 'a&b c#d'));
    assert.strictEqual(url.protocol, 'https:', `${engine.id} uses https`);
    assert(!url.hash.includes('d'), `${engine.id} escapes the search words`);
  }

  assert.strictEqual(SE.current({ searchEngine: 'no-such-engine' }).id, 'google', 'Unknown engine falls back');
  assert.strictEqual(SE.current({ searchEngine: 'custom', customSearchUrl: 'javascript:alert(1)%s' }).id, 'google', 'Unsafe custom engine is refused');
  assert.strictEqual(SE.isValidTemplate('https://example.com/?q=%s'), true);
  assert.strictEqual(SE.isValidTemplate('https://example.com/'), false);

  for (const text of ['example.com', 'localhost:3000', '192.168.1.1', '[::1]:3000', 'https://a.b/c']) assert.strictEqual(SE.isDirectUrl(text), true, `${text} is an address`);
  for (const text of ['hello world', 'what is node.js', 'weather']) assert.strictEqual(SE.isDirectUrl(text), false, `${text} is a search`);

  assert.deepStrictEqual(SE.parseSuggestions(['q', ['one', 'two']]), ['one', 'two']);
  assert.deepStrictEqual(SE.parseSuggestions({ unexpected: true }), []);
  assert.strictEqual(nav.shouldFetchOnline && nav.shouldFetchOnline('secret', true), false, 'Private windows never ask for suggestions');
  console.log('  ✔ Engines, shortcuts, address detection and suggestions passed');
}
module.exports = { run };
