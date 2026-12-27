// Tests must never touch the real profile
if (!process.env.AETHER_DATA_DIR) {
  const fs = require('fs');
  const dir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'aether-tests-'));
  process.env.AETHER_DATA_DIR = dir;
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
}

const navTests = require('./navigation.test');
const bmTests = require('./bookmarks.test');
const histTests = require('./history.test');
const setTests = require('./settings.test');
const tabTests = require('./tabs.test');
const aiTests = require('./ai.test');
const shieldsTests = require('./shields.test');
const groupTests = require('./tab-groups.test');
const memoryTests = require('./memory-saver.test');
const readerTests = require('./reader-mode.test');
const featureTests = require('./browser-features.test');
const incognitoTests = require('./incognito.test');
const superFeatureTests = require('./browser-super-features.test');
const aetherShieldSuperTests = require('./aether-shield-and-super-features.test');
const searchTests = require('./search-engines.test');
const proxyTests = require('./proxy-controller.test');
const mobileTests = require('./mobile-features.test');
const localTests = require('./local-hosting.test');

console.log('========================================');
console.log('       AETHER Browser Test Suite       ');
console.log('========================================\n');

async function main() {
  try {
    navTests.run();
    bmTests.run();
    histTests.run();
    setTests.run();
    tabTests.run();
    aiTests.run();
    shieldsTests.run();
    groupTests.run();
    memoryTests.run();
    readerTests.run();
    featureTests.run();
    incognitoTests.run();
    superFeatureTests.run();
    aetherShieldSuperTests.run();
    searchTests.run();
    await proxyTests.run();
    mobileTests.run();
    await localTests.run();

    console.log('\n========================================');
    console.log('  ALL UNIT TEST SUITES PASSED (18/18)!  ');
    console.log('========================================');
  } catch (err) {
    console.error('\n❌ Test failure:', err);
    process.exit(1);
  }
}

main();
