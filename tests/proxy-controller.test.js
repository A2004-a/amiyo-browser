const assert = require('assert');
const net = require('net');
const proxy = require('../electron/proxy-controller');

async function run() {
  console.log('\nRunning Proxy tests...');
  const applied = [];
  const ses = { setProxy: async c => applied.push(c), closeAllConnections: async () => {} };
  await proxy.applyTo(ses);
  assert.deepStrictEqual(applied.pop(), { mode: 'system' }, 'Off respects the system proxy');

  assert.strictEqual((await proxy.save({ mode: 'custom', scheme: 'socks5', host: 'bad host;', port: 1080 })).ok, false);
  assert.strictEqual((await proxy.save({ mode: 'custom', scheme: 'ftp', host: '127.0.0.1', port: 1080 })).ok, false);
  assert.strictEqual(proxy.isActive(), false, 'A refused proxy changes nothing');

  const server = net.createServer(s => s.destroy());
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const result = await proxy.save({ mode: 'custom', scheme: 'socks5', host: '127.0.0.1', port, bypass: ['example.com', 'x;evil'] });
  assert.strictEqual(result.ok, true);
  const config = applied.pop();
  assert.strictEqual(config.proxyRules, `socks5://127.0.0.1:${port}`);
  assert(!/direct/i.test(JSON.stringify(config)), 'Never falls back to a direct connection');
  assert.strictEqual(config.proxyBypassRules, '<local>,example.com');
  await new Promise(r => server.close(r));

  assert.strictEqual((await proxy.save({ mode: 'custom', host: '127.0.0.1', port })).ok, false, 'A dead proxy is refused');
  assert.strictEqual((await proxy.save({ mode: 'off' })).ok, true);
  assert.deepStrictEqual(applied.pop(), { mode: 'system' });
  proxy.forget(ses);
  console.log('  ✔ Proxy settings, refusal and no-fallback behaviour passed');
}
module.exports = { run };
