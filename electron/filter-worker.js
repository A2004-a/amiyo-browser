// Turning 170,000 text rules into an engine takes a second or two, so it happens off the main thread
const { parentPort, workerData } = require('worker_threads');
const { FiltersEngine } = require('@ghostery/adblocker');

// The engine misreads these uBlock-only options: "header=" rules turned into patterns that match nearly every script
const UNSUPPORTED = /[$,](?:header|responseheader|ipaddress|permissions|urlskip|replace|uritransform|removeparam)(?:=|,|$)/;
const lines = workerData.lists.join('\n').split('\n').filter(line => line.includes('##') || line.includes('#@#') || !UNSUPPORTED.test(line));
const engine = FiltersEngine.parse(lines.join('\n'), { enableCompression: false, loadCSPFilters: false });
if (workerData.resources) engine.updateResources(workerData.resources, `${workerData.resources.length}`);
const { networkFilters, cosmeticFilters } = engine.getFilters();
const data = engine.serialize();
parentPort.postMessage({ data, rules: networkFilters.length + cosmeticFilters.length });
