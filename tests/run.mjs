// KakiBudget browser checks. No dependencies: Node 22+ (built-in WebSocket) drives Chrome over CDP.
//   node tests/run.mjs [flows|preferences|persistence|sync|data|layouts ...]
// Chrome: set CHROME_PATH, or the Playwright "Chrome for Testing" cache is used.
// The app is served from this folder on 127.0.0.1 with real localStorage. Sync uses a mocked fetch:
// these tests never contact Google.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'tests', 'screenshots');
const STORAGE = 'house-spending-tracker.v1', SYNC = 'house-spending-tracker.sync', QUEUE = 'house-spending-tracker.queue', PREFS = 'kakibudget.preferences.v2';
const SHEET_URL = 'https://script.google.com/macros/s/test-only/exec';

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  for (const dir of existsSync(base) ? readdirSync(base).filter(d => d.startsWith('chromium-')).sort().reverse() : []) {
    for (const arch of ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64']) {
      const p = join(base, dir, arch, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (existsSync(p)) return p;
    }
  }
  throw new Error('Chrome not found. Set CHROME_PATH.');
}
const freePort = () => new Promise(res => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- results ----------
const results = []; let suiteName = '';
function check(ok, name) { results.push({ suite: suiteName, name, ok: !!ok }); if (!ok) console.log(`  ✗ ${suiteName}: ${name}`); }

// ---------- CDP ----------
class Browser {
  static async launch() {
    const profile = mkdtempSync(join(tmpdir(), 'kakibudget-chrome-'));
    const proc = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const url = await new Promise((res, rej) => {
      let buf = ''; const t = setTimeout(() => rej(new Error('Chrome did not start')), 15000);
      proc.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); res(m[1]); } });
    });
    const b = new Browser(); b.proc = proc; b.profile = profile; b.ws = new WebSocket(url); b.id = 0; b.pending = new Map(); b.handlers = new Map();
    await new Promise(r => b.ws.addEventListener('open', r, { once: true }));
    b.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && b.pending.has(msg.id)) { const { res, rej } = b.pending.get(msg.id); b.pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
      else if (msg.method) b.handlers.get(msg.sessionId)?.(msg);
    });
    return b;
  }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((res, rej) => this.pending.set(id, { res, rej })); }
  async close() { try { this.ws.close(); } catch {} this.proc.kill(); await sleep(300); rmSync(this.profile, { recursive: true, force: true }); }
}

class Page {
  static async open(browser, origin, { width = 390, height = 844, reduced = 'no-preference', storage = null, before = '' } = {}) {
    const p = new Page(); p.b = browser; p.origin = origin; p.errors = [];
    p.ctx = (await browser.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    p.target = (await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: p.ctx })).targetId;
    p.sid = (await browser.send('Target.attachToTarget', { targetId: p.target, flatten: true })).sessionId;
    p.loaded = null;
    browser.handlers.set(p.sid, msg => {
      if (msg.method === 'Runtime.exceptionThrown') p.errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') p.errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
      if (msg.method === 'Page.loadEventFired') p.loaded?.();
    });
    await p.send('Page.enable'); await p.send('Runtime.enable');
    // Headless tabs in extra contexts start in the background, where animations and rAF stall.
    await p.send('Page.bringToFront'); await p.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await p.viewport(width, height); await p.media(reduced);
    // Test hooks installed before the app's own script on every load.
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      (()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.__blockWrites&&k!=='__probe')throw new DOMException('Storage blocked','QuotaExceededError');return set.call(this,k,v);};})();
      ${before}` });
    await p.goto('/tests/blank.html');
    await p.eval(`localStorage.clear();${storage ? Object.entries(storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)},${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))});`).join('') : ''}`);
    await p.goto('/index.html');
    await p.settle(900);
    return p;
  }
  send(m, params) { return this.b.send(m, params, this.sid); }
  async goto(path) { const done = new Promise(r => (this.loaded = r)); await this.send('Page.navigate', { url: this.origin + path }); await done; }
  async reload() { const done = new Promise(r => (this.loaded = r)); await this.send('Page.reload'); await done; await this.settle(900); }
  viewport(width, height = 844) { this.width = width; return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); }
  media(value) { return this.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] }); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '\n  in: ' + expression.slice(0, 160));
    return r.result.value;
  }
  settle(ms = 650) { return sleep(ms); }
  async waitFor(expr, timeout = 4000) { const end = Date.now() + timeout; while (Date.now() < end) { if (await this.eval(expr)) return true; await sleep(40); } throw new Error('Timed out waiting for: ' + expr); }
  async box(sel) {
    return this.eval(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length);if(!e)return null;e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  }
  async click(sel) {
    const p = await this.box(sel); if (!p) throw new Error('Not visible: ' + sel);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
  }
  async press(sel) { const p = await this.box(sel); await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 }); return p; }
  async release(p) { await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 }); }
  fill(sel, value) { return this.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();e.value=${JSON.stringify(String(value))};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`); }
  async key(key) {
    const codes = { Escape: 27, Enter: 13, Tab: 9 }; const vk = codes[key] || key.toUpperCase().charCodeAt(0);
    const text = key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    await this.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, windowsVirtualKeyCode: vk, text, code: key.length === 1 ? 'Key' + key.toUpperCase() : key });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: vk, code: key.length === 1 ? 'Key' + key.toUpperCase() : key });
  }
  text(sel) { return this.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`); }
  async screenshot(name) { mkdirSync(SHOTS, { recursive: true }); const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64')); }
  async close() { this.b.handlers.delete(this.sid); await this.b.send('Target.disposeBrowserContext', { browserContextId: this.ctx }); }
}

// ---------- app helpers ----------
const amount = (p, id = 'monthTotal') => p.eval(`(document.querySelector('#${id} .motion-value')||document.getElementById('${id}')).innerText.replace('RM ','').replace(/,/g,'').trim()`);
const isOpen = (p, id) => p.eval(`document.getElementById('${id}').open`);
const go = async (p, name) => { await p.eval(`location.hash=${JSON.stringify(name)}`); await p.waitFor(`!document.getElementById('${name}View').hidden`); await p.settle(); };
const store = (p, key) => p.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}))`);
async function openEntry(p) { await p.eval(`document.querySelector('.bottom-nav [data-action=add], [data-action=add]').click()`); await p.waitFor(`document.getElementById('entryDialog').open`); await p.settle(400); }
async function closeSheet(p, id = 'entryDialog') { await p.click(`#${id} .close-dialog`); await p.waitFor(`!document.getElementById('${id}').open`); }
async function saveEntry(p, value, description, kind = 'expense') {
  await openEntry(p); await p.fill('#fAmount', value); await p.fill('#fDesc', description);
  await p.click(`[data-entry-type="${kind}"]`); await p.click('#saveEntry');
  await p.waitFor(`!document.getElementById('entryDialog').open`); await p.settle();
}
const REAL = (entries = [], funds = [], extra = {}) => ({ [PREFS]: { started: true }, [STORAGE]: { entries, funds }, ...extra });
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const today = () => `${thisMonth()}-${String(new Date().getDate()).padStart(2, '0')}`;
// A fetch mock that behaves like Code.gs: keeps a sheet copy and answers every action with the full data.
const sheetMock = (entries = [], funds = [], opts = {}) => `
  (()=>{const S={entries:${JSON.stringify(entries)},funds:${JSON.stringify(funds)}};window.__sheet=S;window.__calls=[];window.__offline=${!!opts.offline};
  window.fetch=async(url,init)=>{
    if(!String(url).startsWith('https://script.google.com/'))throw new Error('unexpected fetch '+url);
    const body=JSON.parse(init.body);window.__calls.push({url:String(url),body,contentType:init.headers?.['Content-Type']});
    if(window.__offline)throw new TypeError('Failed to fetch');
    if(body.key!=='test-only-key')return new Response(JSON.stringify({ok:false,error:'Wrong secret key'}));
    const up=(l,r)=>{const i=l.findIndex(x=>x.id===r.id);i>=0?l[i]=r:l.push(r);};
    if(body.action==='put')up(S.entries,body.entry);
    if(body.action==='del')S.entries=S.entries.filter(r=>r.id!==body.id);
    if(body.action==='putFund')up(S.funds,body.fund);
    if(body.action==='delFund')S.funds=S.funds.filter(r=>r.id!==body.id);
    if(body.action==='replace'){S.entries=body.entries;S.funds=body.funds;}
    return new Response(JSON.stringify({ok:true,entries:S.entries,funds:S.funds}),{headers:{'Content-Type':'application/json'}});
  };})();`;

// ---------- suites ----------
const suites = {
  // The host caches app.js for hours and the page for minutes; mismatched versions blank the app on phones.
  async release() {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8'), js = readFileSync(join(ROOT, 'app.js'), 'utf8');
    const v = js.match(/const APP_VERSION = '([^']+)'/)?.[1];
    check(v, 'app.js declares APP_VERSION');
    check(html.includes(`<meta name="kakibudget-version" content="${v}">`), 'index.html version meta matches APP_VERSION');
    check(html.includes(`src="app.js?v=${v}"`), 'app.js URL carries the release version');
    check(html.includes(`href="style.css?v=${v}"`), 'style.css URL carries the release version');
  },
  async flows(b, origin) {
    const p = await Page.open(b, origin);
    const start = Number(await amount(p));
    check(await p.eval(`!document.getElementById('demoBanner').hidden`), 'New browser opens the labelled sample playground');
    check(await p.waitFor('document.getAnimations().length===0', 3000).catch(() => false), 'Initial animations finish and release resources');
    check(!(await p.eval('document.documentElement.scrollWidth>innerWidth')), 'Mobile home has no horizontal overflow');
    const pt = await p.press('.bottom-nav [data-action="add"]'); await sleep(40);
    check(await p.eval(`document.querySelectorAll('.bottom-nav [data-action="add"] .tap-ripple-host').length===1`), 'Pointer press creates a contained ripple');
    check(await p.eval(`parseFloat(getComputedStyle(document.querySelector('.bottom-nav [data-action="add"]')).scale)<1`), 'Button has a pressed scale');
    await p.release(pt); await sleep(40);
    check(await isOpen(p, 'entryDialog'), 'Add opens the native dialog');
    check(await p.eval(`document.getElementById('entryDialog').getAnimations().length>0`), 'Sheet entrance is animated');
    await p.settle(400);
    check(await p.eval(`document.getElementById('entryDialog').getAttribute('aria-labelledby')==='entryTitle'`), 'Dialog keeps its accessible name');
    await p.click('[data-category="Food ordering"]');
    check(await p.eval(`document.getElementById('fCategory').value==='Food ordering' && document.querySelector('[data-category="Food ordering"]').getAttribute('aria-pressed')==='true'`), 'Category chip sets the category and pressed state');
    await p.click('[data-entry-type=refund]'); await p.settle(300);
    check(await p.text('#saveEntryText') === 'Save refund', 'Refund selection updates the save button');
    check(await p.eval(`(()=>{const e=document.querySelector('.entry-type .segment-indicator');return e && e.getBoundingClientRect().right<=e.parentElement.getBoundingClientRect().right+1})()`), 'Sliding indicator stays inside its control');
    await p.click('[data-entry-type=expense]');
    await p.click('#saveEntry');
    check(await isOpen(p, 'entryDialog'), 'Empty amount keeps the sheet open');
    check(await p.eval(`document.getElementById('toast').hidden || !document.getElementById('toast').classList.contains('toast-success')`), 'Validation failure shows no success');
    await p.fill('#fAmount', '36.50'); await p.fill('#fDesc', 'Motion test lunch');
    await p.eval(`document.querySelector('#entryForm').requestSubmit();document.querySelector('#entryForm').requestSubmit();`);
    check(Number(await amount(p)) === Math.round((start + 36.5) * 100) / 100, 'Commit updates the exact total immediately');
    check(await p.eval(`document.getElementById('saveEntry').disabled`), 'Save locks after a successful commit');
    await p.key('Enter'); await p.settle(300);
    check(!(await isOpen(p, 'entryDialog')), 'Save closes the sheet');
    check((await p.text('#toastText')).includes('Expense added'), 'Expense confirmation wording');
    check(!/\d/.test(await p.text('#toastText')), 'Success notification contains no amounts');
    check(await p.eval(`document.getElementById('toast').classList.contains('toast-success')`), 'Success uses the check treatment');
    check(await p.eval(`document.querySelectorAll('.save-spark').length`) <= 6, 'Celebration is the small six-accent burst');
    check(await p.eval(`[...document.querySelectorAll('#recentTransactions .transaction-row')].filter(r=>r.innerText.includes('Motion test lunch')).length`) === 1, 'Double submit + Enter adds exactly one record');
    check(await p.eval(`localStorage.getItem('${STORAGE}')`) === null, 'Sample edits never write real storage');
    check(await p.eval(`(()=>{const r=[...document.querySelectorAll('#recentTransactions .transaction-row')].find(r=>r.innerText.includes('Motion test lunch'));return getComputedStyle(r).backgroundColor!=='rgba(0, 0, 0, 0)'})()`), 'Saved row is highlighted');
    await p.settle(2300);
    check(await p.eval('document.getAnimations().length') === 0, 'Save feedback does not run indefinitely');
    check(await p.eval(`document.querySelectorAll('.save-spark, .tap-ripple-host, .motion-number').length`) === 0, 'Temporary animation elements are removed');
    const oldId = await p.eval(`[...document.querySelectorAll('#recentTransactions .transaction-row')].find(r=>r.innerText.includes('Motion test lunch')).dataset.edit`);
    await p.click(`[data-edit="${oldId}"]`); await p.settle(400);
    check(await p.eval(`document.getElementById('editId').value`) === oldId, 'Editing keeps the record id');
    await p.fill('#fAmount', '40'); await p.click('#saveEntry'); await p.settle();
    check(Number(await amount(p)) === Math.round((start + 40) * 100) / 100, 'Edit recalculates the exact total');
    check((await p.text('#toastText')).includes('Changes saved'), 'Edit confirmation wording');
    await p.click(`[data-edit="${oldId}"]`); await p.settle(400);
    await p.click('#deleteEntry'); await p.settle(400); await p.click('#confirmCancel'); await p.settle(300);
    check(await isOpen(p, 'entryDialog'), 'Cancelling delete keeps the form open');
    await p.click('#deleteEntry'); await p.settle(400); await p.click('#confirmAccept'); await p.settle();
    check(Number(await amount(p)) === start, 'Confirmed delete updates totals');
    check(await p.eval(`!document.getElementById('toastUndo').hidden`), 'Delete offers Undo');
    await p.click('#toastUndo'); await p.settle();
    check(Number(await amount(p)) === Math.round((start + 40) * 100) / 100, 'Undo restores the record');
    await saveEntry(p, '12.50', 'Motion test refund', 'refund');
    check(Number(await amount(p)) === Math.round((start + 27.5) * 100) / 100, 'Refund lowers net spending');
    check((await p.text('#toastText')).includes('Refund recorded'), 'Refund confirmation wording');
    await go(p, 'plan'); await p.click('#planSummary [data-action=budget]'); await p.settle(400);
    await p.fill('#budgetAmount', '4500'); await p.click('#budgetForm button[type=submit]'); await p.settle(800);
    check((await p.text('#planSummary')).includes('4,500.00'), 'Budget saves the exact limit');
    check((await p.text('#toastText')).includes('Plan saved'), 'Budget confirmation wording');
    const fundsBefore = Number(await amount(p, 'fundTotal'));
    await p.click('#planView [data-action=fund]'); await p.settle(400);
    await p.fill('#fundAmount', '100'); await p.fill('#fundDesc', 'Motion test funds'); await p.click('#fundForm button[type=submit]'); await p.settle();
    check(Number(await amount(p, 'fundTotal')) === fundsBefore + 100, 'Funds keep all-time arithmetic');
    check((await p.text('#toastText')).includes('Funds recorded'), 'Funds confirmation wording');
    await go(p, 'home');
    check(Number(await amount(p)) === Math.round((start + 27.5) * 100) / 100, 'Funds do not change spending totals');
    // Privacy during a number animation.
    await saveEntry(p, '1', 'Privacy counter'); await p.eval(`document.getElementById('privacyToggle').click()`);
    check(await p.eval(`document.querySelectorAll('.motion-number').length`) === 0, 'Privacy mode removes counting overlays immediately');
    check(await p.eval(`document.body.classList.contains('amounts-hidden')`), 'Privacy mode hides amounts');
    await p.eval(`document.getElementById('privacyToggle').click()`);
    // Year-only date.
    await openEntry(p); await p.fill('#fAmount', '25'); await p.fill('#fDesc', 'Year-only motion test');
    await p.click('#entryDetails summary'); await p.eval(`(()=>{const s=document.getElementById('datePrecision');s.value='year';s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await p.fill('#fDate', '2024');
    await p.click('#saveEntry'); await p.settle(900);
    check(await p.eval(`!document.getElementById('activityView').hidden`), 'Year-only record opens All-time Activity');
    await p.fill('#search', 'Year-only motion test'); await p.settle(80);
    check(await p.eval(`document.querySelectorAll('#activityTransactions .transaction-row').length`) === 1, 'Search finds the year-only record');
    check(p.errors.length === 0, 'No console errors (flows)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();
  },

  async preferences(b, origin) {
    let p = await Page.open(b, origin, { storage: REAL([{ id: 'a1', date: today(), amount: 10, category: 'Grocery', description: 'Seed', note: '' }]) });
    await go(p, 'more'); await p.click('#motionToggle'); await sleep(40);
    check(await p.eval(`document.documentElement.classList.contains('motion-off')`), 'In-app toggle disables motion');
    check(await p.eval(`document.getElementById('motionToggle').getAttribute('aria-pressed')`) === 'false', 'Toggle exposes its state');
    const prefs = await store(p, PREFS);
    check(prefs.reduceMotion === true && prefs.started === true, 'reduceMotion saved in preferences, other fields kept');
    check(!JSON.stringify(await store(p, STORAGE)).includes('reduceMotion'), 'reduceMotion stays out of expense records');
    check(await p.eval('document.getAnimations().length') === 0, 'Disabling motion cancels animations');
    await p.reload();
    check(await p.eval(`document.documentElement.classList.contains('motion-off')`), 'Motion setting survives reload');
    await openEntry(p);
    check(await p.eval('document.getAnimations().length') === 0, 'Motion off: sheet opens without animation');
    await p.fill('#fAmount', '2'); await p.fill('#fDesc', 'Reduced-motion save'); await p.click('#saveEntry'); await sleep(120);
    check(!(await isOpen(p, 'entryDialog')), 'Motion off: save closes without waiting');
    check(await p.eval(`!document.getElementById('toast').hidden`), 'Motion off: static confirmation still shows');
    check(await p.eval(`document.querySelectorAll('.save-spark, .motion-number').length`) === 0, 'Motion off: no particles or counters');
    await p.close();

    p = await Page.open(b, origin, { reduced: 'reduce', storage: REAL([], [], { [PREFS]: { started: true, futureSetting: 'keep-me' } }) });
    check(await p.eval('document.getAnimations().length') === 0, 'OS reduced motion: no initial animations');
    await go(p, 'more');
    check(await p.eval(`document.getElementById('motionToggle').disabled`), 'In-app toggle cannot override OS setting');
    check((await p.text('#motionSettingLabel')).includes('device'), 'Setting explains the OS override');
    await p.media('no-preference'); await sleep(60);
    check(!(await p.eval(`document.getElementById('motionToggle').disabled`)), 'Live OS preference change is picked up');
    await p.click('#motionToggle'); await p.click('#motionToggle');
    check((await store(p, PREFS)).futureSetting === 'keep-me', 'Unknown preference fields are kept on save');
    await go(p, 'home');
    await p.eval(`document.getElementById('main').focus()`); await p.key('n'); await p.settle(400);
    check(await isOpen(p, 'entryDialog'), 'N opens Add');
    check(await p.eval(`document.activeElement?.closest('#entryDialog') && document.activeElement.id!=='fAmount'`), 'Phone: focus moves into the sheet without forcing the keyboard open');
    await p.media('reduce'); await sleep(50);
    check(await p.eval('document.getAnimations().length') === 0, 'Turning on OS reduced motion cancels running effects');
    await p.media('no-preference');
    await p.key('Escape'); await p.settle(300);
    check(!(await isOpen(p, 'entryDialog')), 'Escape closes the sheet');
    check(await p.eval(`!!document.activeElement && document.activeElement!==document.body`), 'Focus returns to the page after closing');
    await p.eval(`document.getElementById('main').focus()`); await p.key('/'); await p.settle(200);
    check(await p.eval(`document.activeElement?.id`) === 'search', '/ focuses search');
    check(p.errors.length === 0, 'No console errors (preferences)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();
  },

  async persistence(b, origin) {
    let p = await Page.open(b, origin, { storage: REAL() });
    check(await p.eval(`document.getElementById('demoBanner').hidden`), 'Existing tracker does not open in sample mode');
    await p.eval('window.__blockWrites=true');
    await openEntry(p); await p.fill('#fAmount', '20'); await p.fill('#fDesc', 'Do not celebrate'); await p.click('#saveEntry'); await p.settle(350);
    check(await isOpen(p, 'entryDialog'), 'Storage failure keeps the form open');
    check(await p.eval(`document.getElementById('fAmount').value==='20' && document.getElementById('fDesc').value==='Do not celebrate'`), 'Storage failure keeps the typed values');
    check((await p.text('#entryError')).toLowerCase().includes('could not save'), 'Storage failure is explained');
    check(await p.eval(`!document.getElementById('toast').classList.contains('toast-success') && !document.querySelector('.save-spark')`), 'No success or celebration on failure');
    check((await store(p, STORAGE)).entries.length === 0 && Number(await amount(p)) === 0, 'Failure rolls back data and totals');
    await p.eval('window.__blockWrites=false'); await p.click('#saveEntry'); await p.settle();
    const saved = (await store(p, STORAGE)).entries;
    check(saved.length === 1 && saved[0].amount === 20, 'Retry saves exactly one record');
    await p.reload();
    check(Number(await amount(p)) === 20, 'Record survives reload');
    check(await p.eval(`document.querySelector('#recentTransactions .transaction-row')?.dataset.edit`) === saved[0].id, 'Reload keeps the record id');
    check(p.errors.length === 0, 'No console errors (persistence)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();

    p = await Page.open(b, origin, { storage: REAL(), before: 'delete Element.prototype.animate; Element.prototype.animate=undefined;' });
    check(await p.eval(`document.documentElement.classList.contains('motion-off')`), 'No Web Animations API: static fallback');
    await saveEntry(p, '1', 'Static fallback save');
    check(Number(await amount(p)) === 1 && (await p.text('#toastText')).includes('Expense added'), 'Saving works without the animation API');
    check(p.errors.length === 0, 'No console errors (no animation API)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();

    // Sync configured but nothing downloaded yet: must be the real tracker, never sample mode.
    p = await Page.open(b, origin, { storage: { [SYNC]: { url: SHEET_URL, key: 'test-only-key' } }, before: sheetMock([{ id: 's1', date: today(), amount: 7, category: 'Water', description: 'From sheet', note: '' }]) });
    check(await p.eval(`document.getElementById('demoBanner').hidden`), 'Saved connection without local data skips sample mode');
    check(Number(await amount(p)) === 7, 'Saved connection loads the Sheet copy on start');
    await p.close();
  },

  async sync(b, origin) {
    const seed = [{ id: 'e1', date: today(), amount: 10, category: 'Grocery', description: 'Seed one', note: '' }];
    let p = await Page.open(b, origin, { storage: REAL(seed, [], { [SYNC]: { url: SHEET_URL, key: 'test-only-key' } }), before: sheetMock(seed, []) });
    await p.settle(400);
    const first = await p.eval('window.__calls[0]');
    check(first?.body.action === 'list' && first.body.key === 'test-only-key' && /^text\/plain/.test(first.contentType), 'Start-up list request keeps the text/plain JSON contract');
    await saveEntry(p, '5', 'Synced put'); await p.settle(300);
    const put = await p.eval(`window.__calls.find(c=>c.body.action==='put')?.body`);
    check(put && Object.keys(put.entry).sort().join() === 'amount,category,date,description,id,note', 'put sends the original entry shape');
    check(await p.eval(`window.__sheet.entries.length`) === 2, 'Sheet copy received the new expense');
    check((await p.text('#toastText')).includes('Expense added') && !(await p.text('#toastText')).toLowerCase().includes('sheet'), 'Save toast does not claim the Sheet was updated');
    const id = put.entry.id;
    await p.click(`[data-edit="${id}"]`); await p.settle(400); await p.click('#deleteEntry'); await p.settle(400); await p.click('#confirmAccept'); await p.settle(500);
    check(await p.eval(`window.__calls.some(c=>c.body.action==='del'&&c.body.id===${JSON.stringify(id)})`), 'Delete sends del with the id');
    await go(p, 'plan'); await p.click('#planView [data-action=fund]'); await p.settle(400);
    await p.fill('#fundAmount', '50'); await p.fill('#fundDesc', 'Synced fund'); await p.click('#fundForm button[type=submit]'); await p.settle(500);
    const fund = await p.eval(`window.__calls.find(c=>c.body.action==='putFund')?.body.fund`);
    check(fund && Object.keys(fund).sort().join() === 'amount,description,id', 'putFund sends the original fund shape');
    await p.click(`[data-delete-fund="${fund.id}"]`); await p.settle(400); await p.click('#confirmAccept'); await p.settle(500);
    check(await p.eval(`window.__calls.some(c=>c.body.action==='delFund')`), 'Removing funds sends delFund');
    check(!(await p.eval(`window.__calls.some(c=>JSON.stringify(c.body).includes('budget'))`)), 'Budgets are never sent to the Sheet');

    // Offline: queued, persisted, then flushed when back online.
    await p.eval(`window.__offline=true;Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});window.dispatchEvent(new Event('offline'))`);
    await go(p, 'home'); await saveEntry(p, '3', 'Offline save');
    const q = await store(p, QUEUE);
    check(q.length === 1 && q[0].action === 'put' && q[0].entry.description === 'Offline save', 'Offline save is queued with the put shape');
    check((await store(p, STORAGE)).entries.some(e => e.description === 'Offline save'), 'Offline save is local-first');
    check((await p.eval(`document.querySelector('.storage-label')?.innerText||''`)).includes('waiting'), 'Status shows changes waiting');
    await p.eval(`window.__offline=false;Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});window.dispatchEvent(new Event('online'))`); await p.settle(500);
    check((await store(p, QUEUE)).length === 0 && await p.eval(`window.__sheet.entries.some(e=>e.description==='Offline save')`), 'Queue flushes when back online');

    // Rows typed into the sheet that the app cannot read are skipped and reported.
    await p.eval(`window.__sheet.entries.push({id:'bad',date:'Nov 2026',amount:5,category:'Other',description:'Bad date',note:''})`);
    await p.eval(`document.dispatchEvent(new Event('visibilitychange'))`); await p.settle(500);
    check(/1 row skipped/.test(await p.eval(`document.querySelector('.storage-label')?.innerText||''`)), 'Unreadable sheet rows are skipped and reported');
    check(!(await store(p, STORAGE)).entries.some(e => e.id === 'bad'), 'Skipped rows are not stored locally');
    check(p.errors.length === 0, 'No console errors (sync)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();

    // Connect flow: both sides have data -> choose; bad link rejected.
    p = await Page.open(b, origin, { storage: REAL(seed), before: sheetMock([{ id: 'x', date: today(), amount: 99, category: 'Water', description: 'Sheet row', note: '' }]) });
    await go(p, 'more'); await p.eval(`document.querySelector('[data-action=sync]').click()`); await p.settle(400);
    await p.fill('#sUrl', 'https://example.com/exec'); await p.fill('#sKey', 'test-only-key'); await p.click('#sConnect'); await p.settle(200);
    check((await p.text('#sMsg')).includes('script.google.com') && await p.eval('window.__calls.length') === 0, 'Non-Apps-Script links are rejected without a request');
    await p.fill('#sUrl', SHEET_URL); await p.click('#sConnect'); await p.settle(400);
    check(await p.eval(`!document.getElementById('sChoice').hidden`), 'Both copies non-empty: asks which copy to keep');
    await p.click('#sUseSheet'); await p.settle(400); await p.click('#confirmAccept'); await p.settle(700);
    check(Number(await amount(p)) === 99, 'Choosing the Sheet copy loads it');
    check((await store(p, SYNC))?.url === SHEET_URL, 'Connection saved');
    check(p.errors.length === 0, 'No console errors (connect)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();

    // Sample mode never syncs.
    p = await Page.open(b, origin, { before: sheetMock() });
    await saveEntry(p, '4', 'Sample only');
    check(await p.eval('window.__calls.length') === 0 && await p.eval(`localStorage.getItem('${QUEUE}')`) === null, 'Sample records never reach the Sheet or the queue');
    await p.close();
  },

  async data(b, origin) {
    const p = await Page.open(b, origin, { storage: REAL([{ id: 'k1', date: '2025', amount: 3000, category: 'Medical', description: 'Year only', note: '' }], [], { [SYNC]: { url: SHEET_URL, key: 'test-only-key' } }), before: sheetMock([{ id: 'k1', date: '2025', amount: 3000, category: 'Medical', description: 'Year only', note: '' }]) + `
      window.__downloads=[];const oc=URL.createObjectURL;URL.createObjectURL=b=>{window.__downloads.push(b);return oc.call(URL,b);};HTMLAnchorElement.prototype.click=function(){window.__lastName=this.download;};` });
    await p.settle(400);
    // Old-format backup (entries + funds only), including month-only, zero and refund rows.
    const old = { app: 'house-spending-tracker', version: 1, entries: [{ date: '2025-08', category: 'Grocery', description: 'Month only', amount: 0 }, { date: '2025-09-01', category: 'Other', description: 'Refund', amount: -12.5, note: 'n' }], funds: [{ description: 'Sell Gold', amount: 7000 }] };
    await p.eval(`(()=>{const i=document.getElementById('importJson');const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(JSON.stringify(old))}],'old.json',{type:'application/json'}));i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await p.settle(500); await p.click('#confirmAccept'); await p.settle(700);
    const s = await store(p, STORAGE);
    check(s.entries.length === 2 && s.entries.some(e => e.date === '2025-08' && e.amount === 0) && s.entries.some(e => e.amount === -12.5) && s.funds[0].amount === 7000, 'Old-format backup imports month-only, zero and refund rows');
    check(await p.eval(`window.__calls.some(c=>c.body.action==='replace'&&c.body.entries.length===2&&c.body.funds.length===1)`), 'Import sends replace to the Sheet');
    await go(p, 'more');
    await p.eval(`document.getElementById('exportJson').click()`); await p.settle(200);
    const json = await p.eval(`window.__downloads.at(-1).text()`);
    check(JSON.parse(json).entries.length === 2 && !json.includes('test-only-key') && !json.includes('script.google.com'), 'JSON backup has the data and no connection secrets');
    await p.eval(`document.getElementById('exportCsv').click()`); await p.settle(200);
    const csv = await p.eval(`window.__downloads.at(-1).text()`);
    check(csv.includes('"2025-08"') && csv.includes('-12.50') && !csv.includes('test-only-key'), 'CSV export includes all rows and no secrets');
    await go(p, 'activity'); await p.eval(`document.querySelector('[data-scope=all]').click()`); await p.settle(200);
    await p.fill('#search', 'refund'); await p.settle(100);
    check(await p.eval(`document.querySelectorAll('#activityTransactions .transaction-row').length`) === 1, 'Search across all time works');
    await p.fill('#search', ''); await p.eval(`(()=>{const s=document.getElementById('categoryFilter');s.value='Grocery';s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await p.settle(100);
    check(await p.eval(`document.querySelectorAll('#activityTransactions .transaction-row').length`) === 1, 'Category filter works');
    check(p.errors.length === 0, 'No console errors (data)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();
  },

  async layouts(b, origin) {
    const entries = Array.from({ length: 30 }, (_, i) => ({ id: 'L' + i, date: `${thisMonth()}-${String((i % 27) + 1).padStart(2, '0')}`, amount: 12.5 * (i + 1), category: ['Grocery', 'Food ordering (Huiwen)', 'Internet (Unifi)', '家用', 'Medical'][i % 5], description: 'A fairly long description to test wrapping number ' + i, note: i % 3 ? '' : 'note' }));
    const p = await Page.open(b, origin, { reduced: 'reduce', storage: REAL(entries, [{ id: 'f', description: 'Withdraw mum Epf', amount: 10000 }]) });
    for (const width of [320, 360, 390, 430, 600, 768, 900, 1024, 1440]) {
      await p.viewport(width); await p.settle(60);
      for (const view of ['home', 'activity', 'plan', 'insights', 'more']) {
        await p.eval(`location.hash=${JSON.stringify(view)}`); await p.settle(60);
        check(!(await p.eval('document.documentElement.scrollWidth>innerWidth')), `${view} fits at ${width}px`);
        // Nothing clipped behind the fixed bottom nav when scrolled to the end.
        check(await p.eval(`(()=>{scrollTo(0,document.documentElement.scrollHeight);const n=document.querySelector('.bottom-nav');if(!n||!n.getClientRects().length||getComputedStyle(n).display==='none')return true;const nav=n.getBoundingClientRect().top;const last=[...document.querySelectorAll('#${view}View .panel, #${view}View .settings-group, #${view}View button')].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().bottom);return Math.max(0,...last)<=nav+1;})()`), `${view} content clears the bottom nav at ${width}px`);
      }
      await openEntry(p);
      check(await p.eval(`(()=>{const e=document.getElementById('entryDialog');const r=e.getBoundingClientRect();return e.scrollWidth<=e.clientWidth+1&&r.left>=0&&r.right<=innerWidth+1})()`), `Expense sheet fits at ${width}px`);
      check(await p.eval(`(()=>{const b=document.getElementById('saveEntry');b.scrollIntoView({block:'nearest',behavior:'instant'});const r=b.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0&&r.width>0})()`), `Save button reachable at ${width}px`);
      if ([320, 390, 768, 1440].includes(width)) await p.screenshot(`entry-${width}.png`);
      await closeSheet(p);
      if ([320, 390, 768, 1024, 1440].includes(width)) { await p.eval(`location.hash='home';scrollTo(0,0)`); await p.settle(100); await p.screenshot(`home-${width}.png`); }
    }
    await p.viewport(1440);
    check(await p.eval(`getComputedStyle(document.querySelector('.bottom-nav')).display==='none' && document.querySelector('.sidebar').getClientRects().length>0`), 'Desktop uses the sidebar instead of the bottom nav');
    check(await p.eval(`!!document.querySelector('.sidebar a[href="#insights"]')`), 'Insights reachable from the desktop sidebar');
    await p.viewport(390);
    check(await p.eval(`[...document.querySelectorAll('.bottom-nav > *')].map(e=>e.innerText.trim()).join('|')`) === 'Home|Activity|Add|Plan|More', 'Mobile bottom nav is Home / Activity / Add / Plan / More');
    check(p.errors.length === 0, 'No console errors (layouts)' + (p.errors.length ? ': ' + p.errors[0] : ''));
    await p.close();
  },
};

// ---------- main ----------
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(suites);
const port = await freePort();
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i++) { try { await fetch(origin + '/tests/blank.html'); break; } catch { await sleep(100); } }
const browser = await Browser.launch();
try {
  for (const name of wanted) {
    suiteName = name; console.log(`▶ ${name}`);
    try { await suites[name](browser, origin); } catch (err) { check(false, `suite crashed: ${err.message}`); }
  }
} finally { await browser.close(); server.kill(); }
const failed = results.filter(r => !r.ok);
mkdirSync(join(ROOT, 'tests', 'results'), { recursive: true });
writeFileSync(join(ROOT, 'tests', 'results', 'latest.json'), JSON.stringify(results, null, 2));
for (const name of wanted) { const r = results.filter(x => x.suite === name); console.log(`${name}: ${r.filter(x => x.ok).length}/${r.length} passed`); }
console.log(failed.length ? `FAILED: ${failed.length}` : `ALL ${results.length} CHECKS PASSED`);
process.exit(failed.length ? 1 : 0);
