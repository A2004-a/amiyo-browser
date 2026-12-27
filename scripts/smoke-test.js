/* Starts a packaged copy of AETHER and checks that its window loads. Usage: node scripts/smoke-test.js <program> */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-smoke-'));
const port = 9300 + Math.floor(Math.random() * 500);
const env = { ...process.env, AETHER_DATA_DIR: dir };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.resolve(process.argv[2]), [`--remote-debugging-port=${port}`, `--user-data-dir=${path.join(dir, 'ud')}`, '--use-mock-keychain'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '', exited = false;
child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
child.on('exit', code => { exited = true; log += `\n(program ended with code ${code})`; });
child.on('error', e => { exited = true; log += e.message; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let page;
  for (const end = Date.now() + 40000; Date.now() < end && !page && !exited; await sleep(500)) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && /src\/index\.html/.test(t.url)); } catch (e) { /* not ready */ }
  }
  let result = null;
  if (page && typeof WebSocket !== 'undefined') {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const ask = expression => new Promise(ok => { ws.onmessage = m => ok(JSON.parse(m.data).result.result.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
    for (let i = 0; i < 20 && !result; i++, await sleep(500)) {
      result = await ask(`typeof State !== 'undefined' && State.tabs.length ? aetherAPI.app.info().then(i => JSON.stringify({ version: i.version, platform: i.platform, tabs: State.tabs.length })) : null`);
    }
    ws.close();
  }
  await sleep(3000); // still running after it has settled?
  const good = result && !exited && JSON.parse(result).version === require('../package.json').version;
  console.log(good ? `The packaged app works: ${result}` : `The packaged app did not start properly. Window: ${page ? page.url : 'none'}, answer: ${result}\n${log.slice(-3000)}`);
  child.kill(); await sleep(1500);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* Windows may still hold a file */ }
  process.exit(good ? 0 : 1);
})();
