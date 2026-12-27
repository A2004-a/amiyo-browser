/* Drives the real app against a local web server. Run with: npm run test:live */
const path=require('path'),fs=require('fs'),http=require('http');
const os=require('os');
const appdir=path.join(__dirname,'..'), out=process.env.SHOTS_DIR; // set SHOTS_DIR to keep screenshots
if(!process.env.AETHER_DATA_DIR)process.env.AETHER_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'aether-live-'));
const {app}=require('electron');
app.commandLine.appendSwitch('use-mock-keychain'); // never touch the real Keychain from a test
app.setPath('userData',process.env.AETHER_DATA_DIR+'/ud');
fs.writeFileSync(path.join(process.env.AETHER_DATA_DIR,'settings.json'),JSON.stringify({shieldsOnLocalSites:true})); // the test pages are local
const t0=Date.now();
const wm=require(path.join(appdir,'electron/window-manager.js'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=8000)=>{const e=Date.now()+ms;while(Date.now()<e){try{const v=await f();if(v)return v}catch(x){}await sleep(50)}return false};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'ok   ':'FAIL ')+n,c?'':x)};
const pages={'/':'<title>Home</title><h1>Home</h1><a id=a href="/two">two</a><button id=p onclick="window.w=open(\'/pop\',\'x\',\'width=300,height=300\')">pop</button>',
 '/two':'<title>Two</title><h1>Two</h1><article><h1>T</h1>'+'<p>Some long paragraph of article text here for reading, with several words in it. </p>'.repeat(20)+'<img src=x onerror="window.pwned=1"><p onclick="alert(1)">end</p></article>',
 '/pop':'<title>Pop</title><script>opener&&opener.postMessage("hi","*");opener&&(opener.gotPop=true)</script>pop','/auto':'<title>Auto</title><script>setTimeout(()=>{window.r=open("/pop")},200)</script>'};
const srv=http.createServer((q,r)=>{const b=pages[q.url.split('?')[0]];r.writeHead(b?200:404,{'content-type':'text/html'});r.end(b||'nf')}).listen(0,'127.0.0.1');
require(path.join(appdir,'main.js'));
process.on('unhandledRejection',e=>{console.log('UNHANDLED',e)});
app.whenReady().then(async()=>{try{
  const info=await until(()=>[...wm.windows.values()][0]);const {window:w,tabController:tc}=info;
  const errs=[];w.webContents.on('console-message',e=>{if(e.level==='error'||e.level==='warning')errs.push(e.message)});
  const js=c=>w.webContents.executeJavaScript(c,true);
  await until(()=>js('State.tabs.length>0 && !!document.querySelector("#newtab-search-input")'));
  console.log('ready ms',Date.now()-t0);
  await sleep(900);
  const save=async(n,wc)=>{if(out)fs.writeFileSync(path.join(out,n+'.png'),(await wc.capturePage()).resize({width:1200}).toPNG())};
  const snap=n=>save(n,w.webContents);
  const base='http://127.0.0.1:'+srv.address().port;
  const T=()=>tc.getActiveTab(), P=c=>T().view.webContents.executeJavaScript(c,true);
  await snap('01-newtab');
  // omnibox suggestions
  await js(`Omnibox.inputEl.focus();Omnibox.inputEl.value='kolkata wea';Omnibox.fetchSuggestions('kolkata wea')`);await sleep(1800);
  console.log('sugg',await js('Omnibox.currentSuggestions.length')); await snap('02-suggest');
  await js(`Omnibox.closeSuggestions();Omnibox.inputEl.blur()`);
  // navigation incl. internal
  await js(`Omnibox.navigateToUrl(${JSON.stringify(base+'/')})`);
  ok('address bar loads page',await until(()=>T().title==='Home'));
  await P('document.getElementById("a").click()');ok('link',await until(()=>T().title==='Two'));
  tc.navigateTab(tc.activeTabId,'aether://history');await sleep(300);ok('internal',T().isInternal);
  tc.goBack();ok('back from internal page',await until(()=>!T().isInternal&&T().title==='Two'),T().url);
  tc.goBack();ok('back again',await until(()=>T().title==='Home'),T().title);
  tc.goForward();ok('forward',await until(()=>T().title==='Two'));
  // tab strip DOM
  ok('strip title',await until(()=>js('document.querySelector(".browser-tab.active .tab-title")?.textContent==="Two"')));
  // reader
  await js('App.toggleReaderMode(State.activeTabId)');await sleep(700);await snap('03-reader');
  const rd=await js('({vis:!document.getElementById("reader-mode-overlay").classList.contains("hidden"),bad:document.querySelectorAll("#reader-article-content [onerror],#reader-article-content [onclick]").length,p:window.pwned||0,len:document.getElementById("reader-article-content").innerText.length})');
  ok('reader sanitised',rd.vis&&!rd.bad&&!rd.p&&rd.len>300,JSON.stringify(rd));
  await js('App.toggleReaderMode(State.activeTabId)');
  // find
  await js('App.toggleFindBar(true);document.getElementById("find-input").value="paragraph";document.getElementById("find-input").dispatchEvent(new Event("input"))');
  ok('find',await until(()=>js('/\\/ 20/.test(document.getElementById("find-results-count").textContent)')),await js('document.getElementById("find-results-count").textContent'));
  await js('document.getElementById("find-next-btn").click()');
  ok('find next',await until(()=>js('/^2 /.test(document.getElementById("find-results-count").textContent)')),await js('document.getElementById("find-results-count").textContent'));
  await js('App.toggleFindBar(false)');
  // popups
  tc.navigateTab(tc.activeTabId,base+'/');await until(()=>T().title==='Home');
  const n0=require('electron').BrowserWindow.getAllWindows().length;
  const b=await P('(()=>{const r=document.getElementById("p").getBoundingClientRect();return {x:r.x+5,y:r.y+5}})()');
  // Chromium ignores clicks until a new page is drawn, which can take a while on a slow computer
  await until(()=>P('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.getEntriesByName("first-contentful-paint").length>0))))'));
  const vw=T().view.webContents;
  for(let i=0;i<3&&require('electron').BrowserWindow.getAllWindows().length===n0;i++){
    for(const type of ['mouseDown','mouseUp'])vw.sendInputEvent({type,x:Math.round(b.x),y:Math.round(b.y),button:'left',clickCount:1});
    await until(()=>require('electron').BrowserWindow.getAllWindows().length>n0,1500);
  }
  ok('popup keeps opener',await until(()=>P('window.gotPop===true')),'wins '+n0+'->'+require('electron').BrowserWindow.getAllWindows().length);
  require('electron').BrowserWindow.getAllWindows().filter(x=>x!==w).forEach(x=>x.close());
  await sleep(1500); // let the "recent click" window lapse
  const cnt=tc.tabs.length;tc.createTab(base+'/auto');await until(()=>T().title==='Auto');
  ok('unasked popup blocked + notice',await until(()=>js('!!document.getElementById("popup-notice")')),tc.tabs.length+' '+cnt);
  await snap('04-popup-notice');
  // error page
  tc.navigateTab(tc.activeTabId,'http://127.0.0.1:9/');ok('error page',await until(()=>T().isError));await sleep(400);
  await save('05-error',T().view.webContents);
  tc.goBack();ok('back from error',await until(()=>T().title==='Auto'),T().title);
  // popovers
  await js('document.getElementById("proxy-tool-btn").click()');await sleep(600);await snap('06-proxy');
  await js('document.querySelector("input[name=proxy-mode][value=tor]").click();document.getElementById("proxy-apply").click()');
  ok('tor honest',await until(()=>js('/Tor is not running|^On:/.test(document.getElementById("proxy-message").textContent)')),await js('document.getElementById("proxy-message").textContent'));
  await js('document.getElementById("proxy-check").click()');await until(()=>js('/Sites see|did not/.test(document.getElementById("proxy-message").textContent)'));
  console.log('check:',(await js('document.getElementById("proxy-message").textContent')).replace(/see [^ ]+/,'see <ip>'));
  await js('ProxyPopover.close()');
  await js('document.getElementById("shields-tool-btn").click()');await sleep(700);await snap('07-shields');await js('Omnibox.closeShieldsPopover()');
  await js('Omnibox.showSecurityDetails()');await sleep(500);await snap('08-siteinfo');await js('App.closeModal()');
  await js('Omnibox.showSecurityDetails()');await js(`(()=>{const s=document.querySelector('[data-permission=camera]');s.value='block';s.dispatchEvent(new Event('change'))})()`);
  ok('site permission saved',await until(()=>js(`IpcClient.getPermissions().then(p=>p['${base}']?.camera===false)`)));await js('App.closeModal()');
  await js('App.openPasswordsVault()');await sleep(400);
  await js(`(()=>{const f=document.getElementById('pw-add-form');f.url.value='example.com';f.username.value='test';f.password.value='s3cret-test';f.requestSubmit()})()`);
  const store=require(path.join(appdir,'electron/storage-manager.js'));
  if(store.cannotKeepSecrets())ok('password refused without a password store',await until(()=>js('document.getElementById("pw-problem")?.textContent.includes("no password store")')));
  else ok('password add',await until(()=>js('document.getElementById("pw-tbody").textContent.includes("example.com")')));await snap('09-passwords');await js('App.closeModal()');
  const raw=fs.readdirSync(process.env.AETHER_DATA_DIR).filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(path.join(process.env.AETHER_DATA_DIR,f),'utf8')).join('');
  ok('password never plain on disk',!raw.includes('s3cret-test'));
  // view source
  await js(`IpcClient.createTab('view-source:${base}/two')`);
  ok('view source',await until(()=>js('document.querySelector("#view-source-pre")?.textContent.includes("<title>Two</title>")')));
  // settings sections
  tc.navigateTab(tc.activeTabId,'aether://settings');await sleep(500);await snap('10-settings');
  const secs=await js('[...document.querySelectorAll("[data-sec]")].map(e=>e.dataset.sec)');
  for(const s of secs){await js(`document.querySelector('[data-sec="${s}"]').click()`);await sleep(180);await snap('11-set-'+s)}
  console.log('sections',secs.join());
  await js('CommandPalette.toggle(true)');await sleep(200);await snap('12-palette');await js('CommandPalette.close()');
  // keyboard
  const before=tc.tabs.length;w.webContents.sendInputEvent({type:'keyDown',keyCode:'t',modifiers:[process.platform==='darwin'?'meta':'control']});
  ok('new tab shortcut',await until(()=>tc.tabs.length===before+1));
  await js('App.toggleChromeMenu()');await sleep(400);await snap('13-menu');await js('App.closeChromeMenu()');
  tc.navigateTab(tc.activeTabId,base+'/two');await until(()=>T().title==='Two');const n1=tc.tabs.length;tc.closeTab(tc.activeTabId);ok('close tab',tc.tabs.length===n1-1);
  tc.restoreClosedTab();ok('reopen closed tab',await until(()=>tc.tabs.length===n1&&T().title==='Two'),tc.tabs.length+' '+T().title);
  ok('WebRTC leak protection set',T().view.webContents.getWebRTCIPHandlingPolicy()==='default_public_interface_only');
  await js('TabManager.syncVerticalTabsLayout(true)');await sleep(300);await snap('14-vertical');await js('TabManager.syncVerticalTabsLayout(false)');
  // light theme
  await js('ThemeManager.setTheme("light")');await sleep(300);await snap('15-light');
  // private
  wm.createWindow(true);const pi=await until(()=>[...wm.windows.values()].find(i=>i.tabController.isPrivate));await sleep(1500);
  await save('16-private',pi.window.webContents);
  ok('private window stays dark in light theme',await pi.window.webContents.executeJavaScript('document.documentElement.dataset.theme')==='dark');
  await pi.window.webContents.executeJavaScript(`document.getElementById('incognito-search-input').value=${JSON.stringify(base+'/')};document.getElementById('incognito-search-form').requestSubmit()`);
  ok('private search box works',await until(()=>pi.tabController.getActiveTab().title==='Home'));
  pi.window.close();
  // every search engine opens a real address on its own site
  const SE=require('../src/js/search-engines');const nav2=require('../electron/navigation-controller');
  ok('all engines build a search',SE.ENGINES.every(e=>{const u=nav2.buildSearchUrl('x y',e.id);return !u||/^https:/.test(u)}));
  ok('no errors in the browser window',errs.length===0,JSON.stringify(errs));
  console.log('shell errs',JSON.stringify(errs.slice(0,15),null,1));
  console.log('metrics',app.getAppMetrics().map(m=>m.type+':'+Math.round(m.memory.workingSetSize/1024)).join(' '));
 }catch(e){console.log('CRASH',e);fail++}
  console.log('PASS',pass,'FAIL',fail);app.exit(fail?1:0);
});
