/*
 * KakiBudget / A little clarity.
 * A dependency-free, mobile-first redesign. Existing v1 records and sync keys are preserved.
 * Sample data lives only in memory. Budgets are local settings, never sent to the Sheet.
 */
(() => {
  'use strict';

  // Release version. Must match index.html (meta tag and the ?v= on app.js / style.css); tests check this.
  // The host caches app.js for hours but the page for minutes, so a phone can pair a new page with old code.
  // Versioned URLs stop that; if it still happens (an old page loading new code), refresh the page once.
  const APP_VERSION = '2026.12.03-3';
  if (document.querySelector('meta[name="kakibudget-version"]')?.content !== APP_VERSION) {
    let tried = false;
    try { tried = sessionStorage.getItem('kakibudget.versionReload') === APP_VERSION; sessionStorage.setItem('kakibudget.versionReload', APP_VERSION); } catch (err) { tried = true; }
    if (!tried) { fetch(location.pathname, {cache: 'reload', credentials: 'same-origin'}).catch(() => {}).finally(() => location.reload()); return; }
  }

  const STORAGE_KEY = 'house-spending-tracker.v1';
  const SYNC_KEY = 'house-spending-tracker.sync';
  const QUEUE_KEY = 'house-spending-tracker.queue';
  const PREFS_KEY = 'kakibudget.preferences.v2';
  const QR_KEY = 'kakibudget.qr.v1';
  const DEFAULT_CATEGORIES = ['Electricity', 'Water', 'Internet (Unifi)', 'Astro', 'Coway', 'Phone (Hotlink)', 'Grocery', 'Food ordering', '\u5bb6\u7528', 'Supplements', 'Medical', 'Transport', 'Other'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const $ = id => document.getElementById(id);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = new Intl.NumberFormat('en-MY', {minimumFractionDigits:2, maximumFractionDigits:2});
  const rm = value => 'RM ' + fmt.format(value);
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const sum = list => round(list.reduce((total, row) => total + row.amount, 0));
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const pad = n => String(n).padStart(2, '0');
  const currentDate = new Date();
  const currentMonth = `${currentDate.getFullYear()}-${pad(currentDate.getMonth() + 1)}`;
  const today = `${currentMonth}-${pad(currentDate.getDate())}`;
  const yesterdayDate = new Date(currentDate); yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = `${yesterdayDate.getFullYear()}-${pad(yesterdayDate.getMonth() + 1)}-${pad(yesterdayDate.getDate())}`;
  const monthOf = row => row.date.length >= 7 ? row.date.slice(0, 7) : null;
  const yearOf = row => row.date.slice(0, 4);
  const sortNewest = (a,b) => b.date.localeCompare(a.date) || b.amount-a.amount || a.id.localeCompare(b.id);
  const monthName = (key, long = false) => `${long ? ['January','February','March','April','May','June','July','August','September','October','November','December'][Number(key.slice(5,7))-1] : MONTHS[Number(key.slice(5,7))-1]} ${key.slice(0,4)}`;
  const shiftMonth = (key, delta) => { const n = Math.max(12, Math.min(119999, Number(key.slice(0,4))*12 + Number(key.slice(5,7))-1 + delta)); return `${String(Math.floor(n/12)).padStart(4,'0')}-${pad(n%12+1)}`; };
  function daysInMonth(key) { const date = new Date(0); date.setFullYear(Number(key.slice(0,4)),Number(key.slice(5,7)),0); return date.getDate(); }
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return false;
    const [y,m,d] = value.split('-').map(Number);
    return y >= 1 && y <= 9999 && (m === undefined || (m >= 1 && m <= 12)) && (d === undefined || (d >= 1 && d <= daysInMonth(value.slice(0,7))));
  }
  function dateLabel(value, year = false) {
    if (value.length === 4) return value + ' \u00b7 year only';
    if (value.length === 7) return monthName(value) + ' \u00b7 month only';
    return `${Number(value.slice(8,10))} ${MONTHS[Number(value.slice(5,7))-1]}${year ? ' ' + value.slice(0,4) : ''}`;
  }
  const relativeDate = value => value === today ? 'Today' : value === yesterday ? 'Yesterday' : dateLabel(value, value.slice(0,4) !== currentMonth.slice(0,4));
  const defaultDate = () => selected === currentMonth ? today : selected + '-01';

  // Small, inline SVG icons. No font, icon library, tracking or third-party requests.
  const PATHS = {
    bell:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
    palette:'<path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2Z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/><circle cx="17" cy="11" r="1"/>',
    brand:'<path fill="currentColor" stroke="none" d="M11 2v9H2a9 9 0 0 1 9-9Zm2 0a9 9 0 0 1 9 9h-9v-9Zm9 11a9 9 0 0 1-9 9v-9h9Zm-11 9a9 9 0 0 1-9-9h9v9Z"/>',
    home:'<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z"/>',
    house:'<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>',
    activity:'<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    wallet:'<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h15v10H6a3 3 0 0 1-3-3V7"/><path d="M21 12h-5v5h5"/><path d="M17.5 14.5h.01"/>',
    chart:'<path d="M4 3v17h17M8 15v-4m5 4V6m5 9V9"/>',
    settings:'<path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    chevronDown:'<path d="m6 9 6 6 6-6"/>',
    chevronRight:'<path d="m9 5 7 7-7 7"/>',
    chevronLeft:'<path d="m15 5-7 7 7 7"/>',
    arrowRight:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    arrowUpRight:'<path d="M6 18 18 6M6 6h12v12"/>',
    arrowDown:'<path d="M12 4v16m-6-6 6 6 6-6"/>',
    arrowUp:'<path d="M12 20V4m-6 6 6-6 6 6"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    receipt:'<path d="M6 3 9 5l3-2 3 2 3-2v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 9h6m-6 4h6m-6 4h3"/>',
    sparkle:'<path d="M12 2c0 7-3 10-10 10 7 0 10 3 10 10 0-7 3-10 10-10-7 0-10-3-10-10Z"/>',
    sprout:'<path d="M12 21V11M12 16C3 16 3 10 3 7c7 0 9 4 9 9Zm0-5c0-6 3-8 9-8 0 6-3 8-9 8Z"/>',
    leaf:'<path d="M20 3C8 3 3 7 3 13a7 7 0 0 0 7 7c6 0 10-5 10-17Z"/><path d="m4 20 11-11"/>',
    bag:'<path d="M5 7h14l2 14H3Z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>',
    utensils:'<path d="M5 3v7a3 3 0 0 0 6 0V3M8 3v18M19 21V3c-4 3-4 9 0 10"/>',
    car:'<path d="m4 9 2-5h12l2 5M3 9h18v9H3ZM5 18v3m14-3v3M6 13h2m8 0h2"/>',
    bolt:'<path d="m13 2-9 12h7l-1 8 10-13h-8Z"/>',
    water:'<path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
    wifi:'<path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0"/><circle cx="12" cy="20" r=".8"/>',
    phone:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 5h4m-3 14h2"/>',
    tv:'<rect x="3" y="7" width="18" height="14" rx="3"/><path d="m8 2 4 5 4-5"/>',
    medical:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
    squares:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    filter:'<path d="M4 7h16M7 12h10m-7 5h4"/>',
    file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8m-8 4h6"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    shield:'<path d="m12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6Z"/><path d="m8 12 3 3 5-6"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    x:'<path d="m6 6 12 12M6 18 18 6"/>',
    trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
    edit:'<path d="m16 3 5 5-12 12-6 1 1-6ZM13 6l5 5"/>',
    cloud:'<path d="M7 19h11a5 5 0 0 0 .7-10A7 7 0 0 0 5 8a5.5 5.5 0 0 0 2 11Z"/>',
    target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff:'<path d="m3 3 18 18M10.5 5.1c.5-.1 1-.1 1.5-.1 6.5 0 10 7 10 7a19 19 0 0 1-4 4M6 6.5A20 20 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 5-1.1M10 10a3 3 0 0 0 4 4"/>',
    qr:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3ZM21 14v.01M14 21h.01M17 21h4v-4"/>',
    share:'<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    refresh:'<path d="M20 7V2m0 5h-5M4 17v5m0-5h5M5 8a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3"/>'
  };
  const icon = (name, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || PATHS.squares}</svg>`;
  function hydrateIcons(root = document) { $$('[data-icon]',root).forEach(el => { if (el.dataset.renderedIcon !== el.dataset.icon) { el.innerHTML=icon(el.dataset.icon); el.dataset.renderedIcon=el.dataset.icon; } }); }
  const PALETTE = [
    {icon:'bag',color:'#77966b',bg:'#edf2e2',bar:'#75966b'},
    {icon:'house',color:'#ab9168',bg:'#f4ecdf',bar:'#ccb994'},
    {icon:'utensils',color:'#c58d63',bg:'#fbefe2',bar:'#e3bd98'},
    {icon:'bolt',color:'#ab9d59',bg:'#f4f0db',bar:'#c8c48c'},
    {icon:'car',color:'#76968e',bg:'#eaf1ed',bar:'#9dbbb0'},
    {icon:'wifi',color:'#8b8eae',bg:'#eeedf5',bar:'#b5b5ce'},
    {icon:'medical',color:'#ad8390',bg:'#f5eaef',bar:'#ceabb4'},
    {icon:'water',color:'#7a9cab',bg:'#eaf2f4',bar:'#a5c4d0'},
    {icon:'leaf',color:'#8e9b6b',bg:'#f0f3e4',bar:'#b1bd8e'},
    {icon:'phone',color:'#8c97a4',bg:'#edf1f5',bar:'#bac5d0'},
    {icon:'tv',color:'#a18caa',bg:'#f1ecf4',bar:'#c4b2cc'},
    {icon:'squares',color:'#9a9c8a',bg:'#f1f2eb',bar:'#c5c9b9'}
  ];
  function categoryStyle(name) {
    const key=name.toLowerCase();
    if (/grocer|pasar|market/.test(key)) return PALETTE[0];
    if (/house|rent|home|\u5bb6\u7528/.test(key)) return PALETTE[1];
    if (/food|dining|coffee|restaurant/.test(key)) return PALETTE[2];
    if (/electric/.test(key)) return PALETTE[3];
    if (/transport|petrol|car|fuel/.test(key)) return PALETTE[4];
    if (/internet|unifi|wifi/.test(key)) return PALETTE[5];
    if (/medical|health|clinic/.test(key)) return PALETTE[6];
    if (/water|coway/.test(key)) return PALETTE[7];
    if (/supplement/.test(key)) return PALETTE[8];
    if (/phone|hotlink/.test(key)) return PALETTE[9];
    if (/astro|subscription|tv/.test(key)) return PALETTE[10];
    return PALETTE[11];
  }
  const displayCategory = name => name === 'Grocery' ? 'Groceries' : name === 'Food ordering' ? 'Food & dining' : name === '\u5bb6\u7528' ? 'Household \u00b7 \u5bb6\u7528' : name;
  const categoryCSS = c => `--cat-bg:${c.bg};--cat-color:${c.color}`;

  let storageIssue = '';
  function readStorage(key, fallback) { try { const raw=localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); } catch (err) { storageIssue='Some saved settings could not be read. Your existing files have not been changed.'; return fallback; } }
  function normalise(raw, lenient = false) {
    const entriesRaw=Array.isArray(raw) ? raw : raw?.entries;
    if (!Array.isArray(entriesRaw)) throw new Error('No valid "entries" list was found in the backup.');
    const skipped=[]; const seen=new Set();
    const entries=entriesRaw.map((entry,index) => {
      if (!entry || typeof entry !== 'object') { if (lenient) { skipped.push(`Row ${index+1}: not an expense`); return null; } throw new Error(`Expense ${index+1} is not a valid record.`); }
      const date=String(entry.date ?? '').trim();
      const amount=Number(entry.amount);
      let error=!validDate(date) ? `invalid date "${date}"` : entry.amount === null || entry.amount === '' || !Number.isFinite(amount) || Math.abs(amount)>999999999.99 ? 'invalid amount' : '';
      if (error) { if (lenient) { skipped.push(`Row ${index+1}: ${error}`); return null; } throw new Error(`Expense ${index+1}: ${error}.`); }
      let id=String(entry.id || uid()); if (seen.has(id)) id=uid(); seen.add(id);
      return {id,date,amount:round(amount),category:String(entry.category || 'Other').trim() || 'Other',description:String(entry.description || '').trim(),note:String(entry.note || '').trim()};
    }).filter(Boolean);
    const fundIds=new Set();
    const funds=(Array.isArray(raw?.funds) ? raw.funds : []).map((fund,index) => {
      if (!fund || !Number.isFinite(Number(fund.amount)) || fund.amount === '' || fund.amount === null || Math.abs(Number(fund.amount))>999999999.99) {
        if (lenient) { skipped.push(`Fund ${index+1}: invalid amount`); return null; }
        throw new Error(`Fund ${index+1} has an invalid amount.`);
      }
      let id=String(fund.id || uid()); if (fundIds.has(id)) id=uid(); fundIds.add(id);
      return {id,description:String(fund.description || 'Funds').trim(),amount:round(Number(fund.amount))};
    }).filter(Boolean);
    return {entries,funds,skipped};
  }
  function cleanData(raw) { const {entries,funds}=normalise(raw); return {entries,funds}; }
  // Accent colours. style.css writes every brand tint as oklch(L C H) with H offset from
  // --accent-h and C scaled by --accent-c, so one hue and one chroma ratio repaint the app.
  // The ratio is measured against the original forest green (#1b4437), so Forest
  // reproduces the old look exactly. Lightness never moves, which keeps contrast intact.
  const ACCENTS = [
    {name:'Indigo',hex:'#2f3a78'},{name:'Ocean',hex:'#17506f'},{name:'Teal',hex:'#145457'},
    {name:'Plum',hex:'#5b2f63'},{name:'Rose',hex:'#7d2e4b'},{name:'Terracotta',hex:'#7f3b24'},
    {name:'Forest',hex:'#1b4437'},{name:'Graphite',hex:'#34363c'}
  ];
  const DEFAULT_ACCENT = ACCENTS[0].hex;
  function accentOf(hex) {
    const m=/^#([0-9a-f]{6})$/i.exec(String(hex||'')); if (!m) return null;
    const lin=c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
    const n=parseInt(m[1],16), [r,g,b]=[n>>16&255,n>>8&255,n&255].map(v=>lin(v/255));
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b), mm=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b), s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    const A=1.9779984951*l-2.4285922050*mm+.4505937099*s, B=.0259040371*l+.7827717662*mm-.8086757660*s;
    const h=(Math.atan2(B,A)*180/Math.PI+360)%360, c=Math.hypot(A,B);
    return {hex:'#'+m[1].toLowerCase(), h:Math.round(h*10)/10, c:Math.round(Math.min(1.6,Math.max(.15,c/.0518))*100)/100};
  }
  function applyAccent() {
    const a=prefs.accent||accentOf(DEFAULT_ACCENT), root=document.documentElement.style;
    root.setProperty('--accent-h',a.h); root.setProperty('--accent-c',a.c);
    const meta=document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content=getComputedStyle(document.body).backgroundColor;
  }
  function setAccent(hex) {
    const a=accentOf(hex); if (!a) return;
    prefs.accent=a; applyAccent(); renderSettings();
    try{localStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}catch(err){notify('Colour changed for this visit. Browser settings could not be saved.');}
  }
  function cleanPrefs(raw) {
    // Keep fields this version does not know about, so newer settings are never dropped.
    const out={...(raw && typeof raw==='object' && !Array.isArray(raw) ? raw : {}),started:raw?.started===true,defaultBudget:null,budgets:{},hideAmounts:raw?.hideAmounts===true,reduceMotion:raw?.reduceMotion===true};
    const good=n => typeof n==='number' && Number.isFinite(n) && n>0 && n<=999999999.99;
    if (good(raw?.defaultBudget)) out.defaultBudget=round(raw.defaultBudget);
    if (raw?.budgets && typeof raw.budgets==='object') Object.entries(raw.budgets).forEach(([key,value]) => { if (key.length===7 && validDate(key) && (good(value)||value===null)) out.budgets[key]=value===null ? null : round(value); });
    if (out.accent!==undefined) { const a=accentOf(out.accent?.hex); if (a) out.accent=a; else delete out.accent; }
    return out;
  }
  const rawStored=readStorage(STORAGE_KEY,null);
  let realData={entries:[],funds:[]};
  if (rawStored) { try { realData=cleanData(rawStored); } catch (err) { storageIssue='Saved data needs attention: '+err.message+' Import a valid backup before making changes.'; } }
  let prefs=cleanPrefs(readStorage(PREFS_KEY,{}));
  // Payment QR codes are a device utility: kept apart from expenses, the same in sample mode, never synced.
  function cleanQrCodes(raw) {
    const list=Array.isArray(raw) ? raw : Array.isArray(raw?.qrCodes) ? raw.qrCodes : [];
    const seen=new Set();
    return list.filter(q=>q && typeof q==='object' && typeof q.image==='string' && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(q.image) && q.image.length<4e6 && String(q.label??'').trim())
      .map(q=>{let id=String(q.id||uid()); if (seen.has(id)) id=uid(); seen.add(id); return {id,label:String(q.label).trim().slice(0,60),note:String(q.note??'').trim().slice(0,120),image:q.image};});
  }
  let qrCodes=cleanQrCodes(readStorage(QR_KEY,[]));
  let sync=readStorage(SYNC_KEY,null);
  if (!sync || typeof sync.url!=='string' || typeof sync.key!=='string') sync=null;
  let queue=readStorage(QUEUE_KEY,[]); if (!Array.isArray(queue)) queue=[];
  let demoData=makeDemo();
  let demoPrefs={defaultBudget:5000,budgets:{}};
  // A saved Sheet connection means this is a real tracker, even before its first download.
  let isDemo=!rawStored && !prefs.started && !sync && !queue.length;
  let selected=currentMonth;
  let view=['home','activity','plan','more','insights'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  let chartMode='daily';
  let chartSelected=null;
  let activityScope='month';
  let activityLimit=40;
  let entryType='expense';
  let syncing=false;
  let syncText=sync ? 'Connection ready' : 'Saved on this device';
  let syncKind=sync ? 'idle' : 'local';
  let syncDetail='';
  let pendingConnection=null;
  let connectionAttempt=0;
  let confirmResolver=null;
  let toastTimer=null;
  let undoAction=null;
  let focusSearchOnRoute=false;
  const getData=() => isDemo ? demoData : realData;
  const getPrefs=() => isDemo ? demoPrefs : prefs;
  const getBudget=() => Object.hasOwn(getPrefs().budgets,selected) ? getPrefs().budgets[selected] : getPrefs().defaultBudget;
  const monthEntries=() => getData().entries.filter(row => monthOf(row)===selected).sort(sortNewest);

  function makeDemo() {
    const source=[
      ['Village Grocer','Grocery',156.40,0,'The usual favourites.'],
      ['Nasi lemak & kopi','Food ordering',12.50,0,'A good start to the day.'],
      ['Grab ride home','Transport',18,1,''],
      ['Coffee with a friend','Food ordering',24,1,'Worth every sip.'],
      ['The weekly grocery run','Grocery',268.50,2,''],
      ['Unifi home internet','Internet (Unifi)',129,4,''],
      ['TNB electricity','Electricity',189,5,''],
      ['Jaya Grocer','Grocery',188.60,6,''],
      ['Family dinner','Food ordering',86,6,'Sunday catch-ups.'],
      ['Petrol top-up','Transport',80,8,''],
      ['Coway water filter','Coway',79,8,''],
      ['Household contribution','\u5bb6\u7528',450,10,''],
      ['Lunch delivery','Food ordering',38,10,''],
      ['Weekend essentials','Grocery',128.40,11,''],
      ['Phone top-up','Phone (Hotlink)',60,12,''],
      ['Health supplements','Supplements',120,13,''],
      ['Water bill','Water',38.60,13,''],
      ['A visit to the clinic','Medical',135,14,''],
      ['Astro subscription','Astro',39.90,16,''],
      ['Grab to town','Transport',25,18,''],
      ['Pasar pagi','Grocery',132.50,20,'Fresh fruit and vegetables.'],
      ['Dinner delivered','Food ordering',52,21,''],
      ['A few things for home','Other',165,22,''],
      ['Pantry restock','Grocery',231.50,24,'']
    ];
    const entries=[];
    const targets=[2471.20,2680.50,2399,3054.10,2715.75,2840.30,3018.20,2634.80,3192.50,2980.40,3471.83,2846.90];
    for (let index=0;index<12;index++) {
      const key=shiftMonth(currentMonth,index-11);
      let total=0;
      const lastDay=index===11 ? currentDate.getDate() : Math.min(currentDate.getDate(),daysInMonth(key));
      source.forEach((r,i) => {
        const amount=i===source.length-1 ? round(targets[index]-total) : round(r[2]*targets[index]/2846.90);
        total=round(total+amount);
        entries.push({id:`sample-${key}-${i}`,date:`${key}-${pad(Math.max(1,lastDay-r[3]))}`,amount,category:r[1],description:r[0],note:r[4]});
      });
    }
    return {entries,funds:[{id:'sample-fund-1',description:'Household contributions',amount:6000},{id:'sample-fund-2',description:'Sold an old bookshelf',amount:180}]};
  }

  /* Motion is a presentation layer only: storage and sync never wait for it. */
  const motion = (() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const active = new Set();
    const channels = new WeakMap();
    const closing = new WeakMap();
    const counters = new Map();
    const values = new Map();
    let refreshFrame = 0;
    let lastRoot = null;
    let lastContext = '';
    let chartContext = '';
    let barHeights = new Map();
    let listIds = new Set();
    let lastPlan = null;
    let lastRing = null;
    let recentRecord = null;
    const enabled = () => !preference.matches && !prefs.reduceMotion && typeof Element.prototype.animate === 'function';
    const visible = el => !!el && el.isConnected && !el.closest('[hidden]') && el.getClientRects().length > 0;
    const ease = 'cubic-bezier(.2,.75,.25,1)';

    // Replace only the animation for this purpose, not unrelated effects on the same element.
    function play(el, frames, options = {}, channel = 'feedback') {
      if (!enabled() || !visible(el)) return null;
      let slots = channels.get(el);
      if (!slots) { slots = new Map(); channels.set(el, slots); }
      slots.get(channel)?.cancel();
      const animation = el.animate(frames, {duration: 320, easing: ease, fill: 'both', ...options});
      slots.set(channel, animation); active.add(animation);
      const release = () => {
        active.delete(animation);
        if (slots.get(channel) === animation) slots.delete(channel);
      };
      animation.finished.then(() => { release(); animation.cancel(); }, release);
      return animation;
    }
    function finishWith(animation, callback) {
      if (!animation) { callback(); return Promise.resolve(); }
      return animation.finished.then(callback, callback);
    }
    function stopNumbers() {
      [...counters.values()].forEach(cancel => cancel());
      counters.clear();
    }
    function syncPreference() {
      document.documentElement.classList.toggle('motion-off', !enabled());
      if (!enabled()) {
        [...active].forEach(animation => animation.cancel());
        stopNumbers();
        $$('.tap-ripple-host, .save-spark').forEach(el => el.remove());
      }
    }
    function formatAmount(value, hero) {
      if (!hero) return esc(rm(value));
      const [whole, cents] = fmt.format(value).split('.');
      return `${esc(whole)}<span class="cents">.${esc(cents)}</span>`;
    }
    function amount(id, value, hero = false) {
      const el = $(id);
      counters.get(el)?.();
      el.dataset.motionAmount = String(value);
      el.dataset.motionFormat = hero ? 'hero' : 'currency';
      el.innerHTML = `<span class="motion-value">${formatAmount(value, hero)}</span>`;
    }
    function countTo(el, from, to) {
      if (!enabled() || prefs.hideAmounts || from === to || !visible(el)) return;
      counters.get(el)?.();
      const final = el.querySelector('.motion-value');
      if (!final) return;
      const hero = el.dataset.motionFormat === 'hero';
      const overlay = document.createElement('span');
      overlay.className = 'motion-number'; overlay.setAttribute('aria-hidden', 'true');
      el.classList.add('motion-number-host');
      // The exact final value remains in the accessibility tree. Only the visual copy counts.
      final.style.opacity = '0'; el.append(overlay);
      let frame = 0;
      const start = performance.now();
      const cancel = () => {
        cancelAnimationFrame(frame); overlay.remove(); final.style.opacity = '';
        if (counters.get(el) === cancel) counters.delete(el);
      };
      counters.set(el, cancel);
      function tick(now) {
        if (!visible(el) || !enabled() || prefs.hideAmounts || !overlay.isConnected) { cancel(); return; }
        const t = Math.min(1, (now - start) / 460);
        overlay.innerHTML = formatAmount(from + (to - from) * (1 - Math.pow(1 - t, 3)), hero);
        if (t < 1) frame = requestAnimationFrame(tick); else cancel();
      }
      tick(start);
    }
    function ripple(target, x, y) {
      if (!enabled() || !visible(target) || target.disabled || target.closest('.is-closing')) return;
      target.querySelector('.tap-ripple-host')?.remove();
      if (getComputedStyle(target).position === 'static') target.classList.add('motion-relative');
      const rect = target.getBoundingClientRect();
      const host = document.createElement('span');
      host.className = 'tap-ripple-host'; host.setAttribute('aria-hidden', 'true');
      const dot = document.createElement('span'); dot.className = 'tap-ripple';
      const size = Math.hypot(rect.width, rect.height) * 2;
      Object.assign(dot.style, {width: `${size}px`, height: `${size}px`, left: `${x ?? rect.width / 2}px`, top: `${y ?? rect.height / 2}px`});
      host.append(dot); target.append(host);
      const animation = play(dot, [{transform: 'translate(-50%, -50%) scale(0)', opacity: .17}, {transform: 'translate(-50%, -50%) scale(1)', opacity: 0}], {duration: 470, easing: 'ease-out'});
      finishWith(animation, () => host.remove());
    }
    function pop(el) {
      return play(el, [{scale: '.88'}, {scale: '1.12', offset: .55}, {scale: '1'}], {duration: 300});
    }
    function segments(root = document) {
      $$('.segmented', root).filter(visible).forEach(group => {
        const selectedButton = group.querySelector('button.active');
        if (!selectedButton) return;
        const hadIndicator = group.classList.contains('motion-segmented');
        group.classList.add('motion-segmented');
        const previous = Number.parseFloat(group.style.getPropertyValue('--segment-x'));
        const previousWidth = Number.parseFloat(group.style.getPropertyValue('--segment-width'));
        const next = selectedButton.offsetLeft;
        group.style.setProperty('--segment-x', `${next}px`);
        group.style.setProperty('--segment-width', `${selectedButton.offsetWidth}px`);
        group.classList.add('motion-segmented');
        if (hadIndicator && previous !== next && enabled()) {
          // A real element keeps the sliding selection compatible with WAAPI implementations.
          const indicator = group.querySelector('.segment-indicator');
          if (indicator) play(indicator, [
            {translate: `${previous}px 0`, width: `${previousWidth}px`},
            {translate: `${next}px 0`, width: `${selectedButton.offsetWidth}px`}
          ], {duration: 260}, 'selection');
        }
        if (!group.querySelector('.segment-indicator')) {
          const indicator = document.createElement('span');
          indicator.className = 'segment-indicator'; indicator.setAttribute('aria-hidden', 'true');
          group.prepend(indicator);
        }
      });
    }
    function reveal(root) {
      const cards = $$('.spending-card, .stat-card, .panel, .profile-card, .insight-stat, .activity-toolbar', root);
      cards.slice(0, 10).forEach((el, index) => play(el,
        [{opacity: 0, translate: '0 15px'}, {opacity: 1, translate: '0 0'}],
        {duration: 420, delay: Math.min(index * 38, 190)}, 'entrance'));
      play(document.querySelector('.page-heading'), [{opacity: .35, translate: '0 5px'}, {opacity: 1, translate: '0 0'}], {duration: 300}, 'entrance');
      $$('[data-view][aria-current="page"] [data-icon]').forEach(pop);
    }
    function graphs(root, entering, context) {
      if (root.id === 'homeView') {
        const key = `${context}|${chartMode}`;
        const reset = entering || chartContext !== key;
        const nextHeights = new Map();
        $$('.chart-column', root).forEach((col, i) => {
          const bar = col.querySelector('.chart-bar');
          const height = parseFloat(bar.style.height) || 0;
          const before = reset ? 0 : (barHeights.get(col.dataset.chartKey) ?? 0);
          nextHeights.set(col.dataset.chartKey, height);
          if (height > 0 && before !== height) play(bar, [
            {transform: `scaleY(${before / height})`}, {transform: 'scaleY(1)'}
          ], {duration: 540, delay: reset ? Math.min(i * 9, 145) : 0}, 'chart');
        });
        barHeights = nextHeights; chartContext = key;
        const fill = root.querySelector('.progress-fill');
        const percent = fill ? parseFloat(fill.style.width) : 0;
        const before = !entering && lastPlan?.context === context ? lastPlan.percent : 0;
        if (fill && percent > 0 && percent !== before) play(fill,
          [{transform: `scaleX(${before / percent})`}, {transform: 'scaleX(1)'}], {duration: 600}, 'progress');
        lastPlan = {context, percent};
      }
      if (root.id === 'planView') {
        const ring = root.querySelector('.budget-ring');
        if (ring) {
          const percent = parseFloat(ring.style.getPropertyValue('--progress')) || 0;
          const before = !entering && lastRing?.context === context ? lastRing.percent : 0;
          if (before !== percent) play(ring,
            [{'--progress': `${before}%`}, {'--progress': `${percent}%`}], {duration: 700}, 'progress');
          lastRing = {context, percent};
        }
      }
      if (entering || context !== lastContext) {
        $$('.mini-track > span, .category-spectrum', root).forEach((el, i) => play(el,
          [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: 550, delay: Math.min(i * 30, 120)}, 'progress'));
      }
    }
    function highlightRecord() {
      if (!recentRecord || performance.now() > recentRecord.until) return;
      const root = document.querySelector('.view:not([hidden])');
      const flash=getComputedStyle(document.documentElement).getPropertyValue('--mint').trim()||'#e9efdf';
      $$('[data-edit]', root).filter(el => el.dataset.edit === recentRecord.id).forEach(el => {
        if (recentRecord.seen.has(el)) return;
        recentRecord.seen.add(el);
        play(el, [{backgroundColor: flash}, {backgroundColor: flash, offset: .32}, {backgroundColor: 'transparent'}], {duration: 1900}, 'record-highlight');
        play(el.querySelector('.transaction-icon'), [{scale: '.85'}, {scale: '1.12', offset: .5}, {scale: '1'}], {duration: 400}, 'record-icon');
      });
    }
    function refresh() {
      cancelAnimationFrame(refreshFrame);
      refreshFrame = requestAnimationFrame(() => {
        const root = document.querySelector('.view:not([hidden])');
        if (!root) return;
        const context = `${isDemo}|${selected}`;
        const entering = root !== lastRoot;
        if (entering) reveal(root);
        $$('[data-motion-amount]', root).forEach(el => {
          const to = Number(el.dataset.motionAmount);
          const previous = values.get(el.id);
          const from = previous?.context === context ? previous.value : 0;
          if (entering || !previous || to !== previous.value || previous.context !== context) countTo(el, entering ? 0 : from, to);
          values.set(el.id, {value: to, context});
        });
        graphs(root, entering, context); segments();
        const rows = $$('[data-edit]', root);
        const newRows = rows.filter(el => entering || !listIds.has(el.dataset.edit));
        if (document.activeElement !== $('search')) newRows.slice(0, 8).forEach((el, i) => play(el,
          [{opacity: 0, translate: '0 8px'}, {opacity: 1, translate: '0 0'}],
          {duration: 340, delay: Math.min(i * 25, 120)}, 'row-entrance'));
        listIds = new Set(rows.map(el => el.dataset.edit));
        lastRoot = root; lastContext = context; highlightRecord();
      });
    }
    function open(dialog) {
      play(dialog, [{opacity: 0, translate: '0 32px', scale: '.985'}, {opacity: 1, translate: '0 0', scale: '1'}], {duration: 350}, 'sheet');
      const fields = $$('.entry-type, .amount-field, .quick-categories, .field, .sheet-footer', dialog);
      fields.slice(0, 6).forEach((el, i) => play(el,
        [{opacity: .15, translate: '0 8px'}, {opacity: 1, translate: '0 0'}], {duration: 270, delay: 40 + i * 24}, 'form-entrance'));
      segments(dialog);
    }
    function close(dialog) {
      if (closing.has(dialog)) return closing.get(dialog);
      if (!dialog.open) return Promise.resolve();
      dialog.classList.add('is-closing');
      const animation = play(dialog, [{opacity: 1, translate: '0 0'}, {opacity: 0, translate: '0 22px'}], {duration: 180, easing: 'ease-in'}, 'sheet');
      const promise = finishWith(animation, () => {
        if (dialog.open) dialog.close();
        dialog.classList.remove('is-closing');
        closing.delete(dialog);
      });
      if (animation) closing.set(dialog, promise);
      return promise;
    }
    function toast(success = false) {
      const el = $('toast');
      el.classList.toggle('toast-success', success);
      play(el, [{opacity: 0, translate: '0 12px', scale: '.97'}, {opacity: 1, translate: '0 0', scale: '1'}], {duration: 340}, 'toast');
      if (!success || !enabled()) return;
      const badge = el.querySelector('.toast-icon'); pop(badge);
      const check = badge.querySelector('path');
      if (check) {
        check.setAttribute('pathLength', '1');
        play(check, [{strokeDasharray: '1', strokeDashoffset: '1'}, {strokeDasharray: '1', strokeDashoffset: '0'}], {duration: 350, delay: 70}, 'check');
      }
      // A small, local burst celebrates recording, not the amount spent.
      for (let i = 0; i < 6; i++) {
        const spark = document.createElement('i'); spark.className = 'save-spark';
        spark.setAttribute('aria-hidden', 'true'); badge.append(spark);
        const angle = i * Math.PI / 3 - Math.PI / 2;
        const x = Math.cos(angle) * 29, y = Math.sin(angle) * 29;
        finishWith(play(spark, [
          {translate: '0 0', scale: '0', opacity: 0},
          {translate: `${x * .65}px ${y * .65}px`, scale: '1', opacity: .85, offset: .35},
          {translate: `${x}px ${y}px`, scale: '.3', opacity: 0}
        ], {duration: 580, delay: i * 15}, 'spark'), () => spark.remove());
      }
    }
    function record(id) {
      recentRecord = {id, until: performance.now() + 2400, seen: new WeakSet()};
      highlightRecord();
    }
    function invalid(el) {
      play(el, [{translate: '0 0'}, {translate: '-3px 0', offset: .25}, {translate: '3px 0', offset: .6}, {translate: '0 0'}], {duration: 220}, 'validation');
    }
    document.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false) return;
      const target = event.target.closest('button:not(:disabled), a[href]:not(.skip-link), summary');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      ripple(target, event.clientX - rect.left, event.clientY - rect.top);
    }, {capture: true, passive: true});
    document.addEventListener('click', event => {
      const target = event.target.closest('button:not(:disabled), a[href]:not(.skip-link), summary');
      if (!target) return;
      if (event.detail === 0) { ripple(target); pop(target.querySelector('svg')); }
      if (target.matches('[data-category], [data-entry-type]')) pop(target.querySelector('svg') || target);
    }, true);
    document.addEventListener('invalid', event => invalid(event.target), true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { stopNumbers(); [...active].forEach(animation => animation.cancel()); }
    });
    preference.addEventListener('change', () => { syncPreference(); renderSettings(); });
    window.addEventListener('resize', () => segments(), {passive: true});
    syncPreference();
    return {enabled, systemReduced: () => preference.matches, play, pop, amount, refresh, segments, open, close, toast, record, invalid, syncPreference, stopNumbers};
  })();

  function finishSavedDialog(id, title, message, recordId = null) {
    const dialog = $(id);
    const button = dialog.querySelector('button[type="submit"]');
    const label = id === 'entryDialog' ? $('saveEntryText') : null;
    const previousLabel = label?.textContent;
    dialog.dataset.saved = 'true';
    if (button) { button.disabled = true; button.classList.add('is-saved'); }
    if (label) label.textContent = 'Saved';
    const suffix = isDemo && id !== 'qrFormDialog' ? ' Sample only; your real data is untouched.' : '';
    closeDialog(id).then(() => {
      if (button) { button.disabled = false; button.classList.remove('is-saved'); }
      if (label) label.textContent = previousLabel;
      notify(title + '. ' + message + suffix);
      const text = $('toastText'); text.textContent = '';
      const heading = document.createElement('strong'); heading.textContent = title;
      const detail = document.createElement('span'); detail.textContent = message + suffix;
      text.append(heading, detail);
      motion.toast(true);
      if (recordId) motion.record(recordId);
    });
  }

  function notify(message, undo = null, persistent = false) {
    clearTimeout(toastTimer); $('toastText').textContent=message; $('toast').hidden=false;
    undoAction=undo; $('toastUndo').hidden=!undo; motion.toast();
    if (!persistent) toastTimer=setTimeout(() => { $('toast').hidden=true; undoAction=null; },undo ? 10000 : 5500);
  }
  function savePreferences(next) {
    if (isDemo) { demoPrefs=next; return true; }
    try { localStorage.setItem(PREFS_KEY,JSON.stringify(next)); prefs=next; return true; }
    catch (err) { notify('Could not save settings. Browser storage may be full or blocked.',null,true); return false; }
  }
  function commit(mutator, operation, message, undo = null) {
    const before=clone(getData());
    mutator(getData());
    if (!isDemo) {
      try { localStorage.setItem(STORAGE_KEY,JSON.stringify(realData)); }
      catch (err) { realData=before; notify('Could not save. Browser storage may be full or blocked. Download a backup.',null,true); return false; }
      if (sync && operation) queueOperation(operation);
    }
    render();
    if (message) notify(message+(isDemo ? ' \u00b7 sample only' : ''),undo);
    return true;
  }
  function groupBy(list,keyFn) {
    const map=new Map();
    list.forEach(row => { const key=keyFn(row); if (!map.has(key)) map.set(key,[]); map.get(key).push(row); });
    return [...map].map(([key,items]) => ({key,items,total:sum(items)})).sort((a,b) => b.total-a.total || a.key.localeCompare(b.key));
  }
  function emptyState(title,text,action='') { return `<div class="empty-state"><span class="empty-icon">${icon('sprout')}</span><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`; }
  function setView(next,scroll=true) {
    view=['home','activity','plan','more','insights'].includes(next) ? next : 'home';
    render();
    if (scroll) { window.scrollTo({top:0,behavior:'instant'}); $('main').focus({preventScroll:true}); }
  }
  function navigate(next) { if (location.hash==='#'+next) setView(next); else location.hash=next; }
  function goMonth(key) { if (key?.length===7 && validDate(key)) { selected=key; chartSelected=null; activityLimit=40; render(); } }
  function render() {
    applyAccent(); renderHeader(); renderHome(); renderActivity(); renderPlan(); renderInsights(); renderSettings(); renderQr(); hydrateIcons(); motion.refresh();
  }
  function renderHeader() {
    const titles={
      home:{eyebrow:'A LITTLE CLARITY, EVERY DAY',title:'Your money, <em>in balance.</em>',sub:"The little things add up. Let's make them count.",crumb:'Overview'},
      activity:{eyebrow:'EVERY LITTLE THING',title:'Your everyday <em>story.</em>',sub:'A coffee. A grocery run. A clearer picture.',crumb:'Transactions'},
      plan:{eyebrow:'MAKE ROOM FOR WHAT MATTERS',title:'A little <em>room to breathe.</em>',sub:'Not a restriction. Just a little intention.',crumb:'Monthly plan'},
      insights:{eyebrow:'TAKE A STEP BACK',title:'See the <em>bigger picture.</em>',sub:'Your spending, with a little perspective.',crumb:'Insights'},
      more:{eyebrow:'JUST THE WAY YOU LIKE IT',title:'Your little <em>control room.</em>',sub:'Your preferences. Your data. Your space.',crumb:'Settings & data'}
    };
    const copy=titles[view];
    $('pageEyebrow').textContent=copy.eyebrow; $('pageTitle').innerHTML=copy.title; $('pageSubtitle').textContent=copy.sub; $('breadcrumbPage').textContent=copy.crumb;
    Object.keys(titles).forEach(key => { $(key+'View').hidden=key!==view; });
    $$('[data-view]').forEach(a => { const active=a.dataset.view===view || (view==='insights' && a.closest('.bottom-nav') && a.dataset.view==='more'); if (active) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
    $('periodTools').hidden=view==='more'; $('monthLabel').textContent=monthName(selected,true); $('monthPicker').value=selected;
    $('thisMonth').hidden=selected===currentMonth;
    $('prevMonth').disabled=selected==='0001-01'; $('nextMonth').disabled=selected==='9999-12';
    $('demoBanner').hidden=!isDemo;
    $('useReal').innerHTML=(realData.entries.length || realData.funds.length ? 'Back to my tracker' : 'Make it yours')+icon('arrowUpRight');
    document.body.classList.toggle('amounts-hidden',prefs.hideAmounts);
    $('privacyToggle').setAttribute('aria-pressed',String(prefs.hideAmounts));
    $('privacyToggle').setAttribute('aria-label',prefs.hideAmounts ? 'Show amounts on screen' : 'Hide amounts on screen');
    $('privacyToggle').innerHTML=icon(prefs.hideAmounts ? 'eyeOff' : 'eye');
    document.title=`${copy.crumb} \u00b7 KakiBudget`;
    updateSyncLabels();
    const cats=[...new Set([...DEFAULT_CATEGORIES,...getData().entries.map(e=>e.category)])].sort((a,b)=>a.localeCompare(b));
    $('categoryList').innerHTML=cats.map(cat=>`<option value="${esc(cat)}">${esc(displayCategory(cat))}</option>`).join('');
    const filter=$('categoryFilter').value;
    const used=[...new Set(getData().entries.map(e=>e.category))].sort((a,b)=>a.localeCompare(b));
    $('categoryFilter').innerHTML='<option value="">All categories</option>'+used.map(cat=>`<option value="${esc(cat)}"${cat===filter?' selected':''}>${esc(displayCategory(cat))}</option>`).join('');
    if (!used.includes(filter)) $('categoryFilter').value='';
  }
  function renderHome() {
    const list=monthEntries(); const total=sum(list); const budget=getBudget();
    motion.amount('monthTotal',total,true);
    $('monthTotal').closest('.hero-money').classList.toggle('long-number',fmt.format(total).length>10);
    $('heroMonth').textContent=selected===currentMonth ? 'THIS MONTH' : MONTHS[Number(selected.slice(5,7))-1].toUpperCase()+' '+selected.slice(0,4);
    const prevKey=shiftMonth(selected,-1); let previous=getData().entries.filter(e=>monthOf(e)===prevKey);
    let comparisonLabel='vs '+monthName(prevKey); let compareTotal=total;
    if (selected===currentMonth && ![...list,...previous].some(e=>e.date.length<10)) {
      previous=previous.filter(e=>Number(e.date.slice(8,10))<=currentDate.getDate());
      compareTotal=sum(list.filter(e=>Number(e.date.slice(8,10))<=currentDate.getDate()));
      comparisonLabel=`vs 1\u2013${Math.min(currentDate.getDate(),daysInMonth(prevKey))} ${MONTHS[Number(prevKey.slice(5,7))-1]}`;
    } else if (selected===currentMonth) comparisonLabel='vs full '+MONTHS[Number(prevKey.slice(5,7))-1];
    const prevTotal=sum(previous);
    if (prevTotal>0 && list.length) {
      const delta=round((compareTotal-prevTotal)/prevTotal*100); const lower=delta<=0;
      $('monthDelta').innerHTML=`<span class="delta-badge${lower?'':' up'}">${icon(lower?'arrowDown':'arrowUp')}<span class="sensitive">${fmt.format(Math.abs(delta)).replace(/\.00$/,'')}%</span></span><span>${esc(comparisonLabel)}${lower ? ' \u00b7 a little lighter' : ''}</span>`;
    } else $('monthDelta').innerHTML=`<span>${list.length ? `${list.length} recorded moment${list.length===1?'':'s'}. A clearer picture.` : 'A fresh start. A little more possibility.'}</span>`;
    if (budget && budget>0) {
      const left=round(budget-total); const pct=Math.max(0,total/budget*100);
      $('heroBudget').innerHTML=`<div class="budget-line"><span><strong class="sensitive">${esc(rm(Math.abs(left)))}</strong> ${left>=0?'left to spend':'over your plan'}</span><button data-action="budget" aria-label="Edit monthly spending limit">Your plan ${icon('edit')}</button></div><div class="progress-track" role="progressbar" aria-label="Monthly budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100,Math.round(pct))}" aria-valuetext="${Math.round(pct)} percent of monthly budget used"><div class="progress-fill${pct>100?' over':''}" style="width:${Math.min(100,pct)}%"></div></div><div class="budget-scale"><span>${Math.round(pct)}% of your plan</span><span class="sensitive">${esc(rm(budget))} limit</span></div>`;
    } else $('heroBudget').innerHTML=`<div class="no-budget"><p>A little plan goes a long way.</p><button data-action="budget">Set a monthly limit ${icon('arrowUpRight').replace('<svg','<svg style="display:inline;width:11px;height:11px;vertical-align:middle"')}</button></div>`;
    const days=selected===currentMonth ? currentDate.getDate() : daysInMonth(selected);
    motion.amount('dailyAverage',total/days);
    $('dailyAverage').classList.toggle('long-number',rm(total/days).length>12);
    $('dailyAverageNote').textContent=selected===currentMonth ? `Across ${days} day${days===1?'':'s'} this month` : selected>currentMonth ? 'Planned, across the full month' : `Across all ${days} days`;
    const expenseCount=list.filter(e=>e.amount>=0).length; const refundCount=list.length-expenseCount;
    $('transactionCount').innerHTML=`${expenseCount}<span class="stat-unit">expense${expenseCount===1?'':'s'}</span>`;
    $('transactionNote').textContent=refundCount ? `Plus ${refundCount} refund${refundCount===1?'':'s'}` : 'Every ringgit, accounted for';
    const daysData=Array.from({length:7},(_,i)=>sum(list.filter(e=>e.date.length===10 && Number(e.date.slice(8,10))===Math.max(1,days-6+i))));
    const max=Math.max(...daysData,1);
    const points=daysData.map((n,i)=>`${i*11},${25-20*Math.max(0,n)/max}`).join(' ');
    $('dailySparkline').innerHTML=`<svg viewBox="0 0 67 30" fill="none"><polyline points="${points}" style="stroke:var(--sage)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
    $('countSparkline').innerHTML=daysData.map(n=>`<i style="height:${Math.max(8,Math.min(100,n/max*100))}%"></i>`).join('');
    renderChart(list);
    $('categoryBreakdown').innerHTML=categoriesHTML(list,4,false);
    const recent=list.slice(0,5);
    $('recentTransactions').innerHTML=recent.length ? recent.map(e=>transactionHTML(e)).join('') : emptyState('Every story starts somewhere.','Add your first expense. We will take care of the big picture.','<button class="button secondary" data-action="add">'+icon('plus')+'Add your first expense</button>');
  }
  function renderChart(list) {
    $$('[data-chart]').forEach(button=>{const active=button.dataset.chart===chartMode; button.classList.toggle('active',active); button.setAttribute('aria-pressed',String(active));});
    let bars=[];
    if (chartMode==='daily') {
      const days=daysInMonth(selected);
      bars=Array.from({length:days},(_,index)=>{ const day=index+1; const key=selected+'-'+pad(day); return {key,value:sum(list.filter(e=>e.date===key)),label:String(day),tick:day===1||day%5===0||day===days,current:key===today,future:key>today}; });
      $('chartCaption').textContent='Your month, one day at a time.'; $('chartLegend').textContent='Daily spending';
    } else {
      bars=Array.from({length:12},(_,index)=>{const key=shiftMonth(selected,index-11);return {key,value:sum(getData().entries.filter(e=>monthOf(e)===key)),label:MONTHS[Number(key.slice(5,7))-1],tick:index%2===0||index===11,current:key===selected,future:key>currentMonth};});
      $('chartCaption').textContent='A little perspective on the past year.'; $('chartLegend').textContent='Monthly spending';
    }
    const maxVal=Math.max(...bars.map(b=>Math.max(0,b.value)),1);
    const unit=maxVal>1000?500:maxVal>250?100:maxVal>50?25:10;
    const ceiling=Math.max(unit,Math.ceil(maxVal/unit)*unit);
    const tickValue=n=>n>=1000 ? `${Math.round(n/100)/10}k` : String(Math.round(n));
    $('spendingChart').innerHTML=`<div class="chart-axis" aria-hidden="true"><span>${tickValue(ceiling)}</span><span>${tickValue(ceiling/2)}</span><span>0</span></div><div class="chart-grid" aria-hidden="true"><i></i><i></i><i></i></div><div class="chart-columns">${bars.map(b=>`<button class="chart-column${b.current?' current':''}${b.future?' future':''}${chartSelected===b.key?' is-selected':''}" data-chart-key="${b.key}" data-chart-value="${b.value}" title="${esc(chartMode==='daily'?dateLabel(b.key,true):monthName(b.key,true))}: ${esc(rm(b.value))}" aria-label="${esc(chartMode==='daily'?dateLabel(b.key,true):monthName(b.key,true))}: ${esc(rm(b.value))}${chartMode==='monthly'?'. Select to view this month.':''}"${prefs.hideAmounts?' tabindex="-1"':''}><span class="chart-bar" style="height:${Math.max(0,b.value)/ceiling*100}%"></span>${b.tick?`<span class="chart-tick" aria-hidden="true">${b.label}</span>`:''}</button>`).join('')}</div>`;
    const picked=bars.find(b=>b.key===chartSelected);
    $('chartReadout').textContent=picked ? `${chartMode==='daily'?dateLabel(picked.key):monthName(picked.key)} \u00b7 ${rm(picked.value)}` : chartMode==='monthly'?'Tap a month to explore':'Tap a bar to explore';
    const undated=list.filter(e=>e.date.length===7);
    const refunds=list.filter(e=>e.amount<0);
    if (chartMode==='daily' && undated.length) $('chartInsight').textContent=`${undated.length} month-only record${undated.length===1?' is':'s are'} in your total, not this daily chart.`;
    else if (chartMode==='daily' && refunds.length) $('chartInsight').textContent='Daily bars show net spending. Negative daily totals sit at the baseline.';
    else {
      const top=groupBy(list,e=>e.category)[0];
      $('chartInsight').textContent=top && sum(list)>0 ? `${displayCategory(top.key)} is your biggest category this month.` : 'A little awareness goes a long way.';
    }
    motion.refresh();
  }
  function categoriesHTML(list,limit=Infinity,withBars=false) {
    const groups=groupBy(list,e=>e.category); const positiveTotal=groups.reduce((s,g)=>s+Math.max(0,g.total),0);
    if (!groups.length) return emptyState('A place for every ringgit.','Your categories will take shape as you add expenses.');
    const shown=groups.slice(0,limit); const max=Math.max(...groups.map(g=>Math.max(0,g.total)),1);
    const spectrum=withBars ? '' : `<div class="category-spectrum" aria-hidden="true">${groups.filter(g=>g.total>0).map(g=>`<span style="width:${g.total/positiveTotal*100}%;background:${categoryStyle(g.key).bar}"></span>`).join('')}</div>`;
    return spectrum+`<div class="category-list">${shown.map(g=>{const c=categoryStyle(g.key); const pct=positiveTotal>0&&g.total>=0 ? Math.round(g.total/positiveTotal*100)+'%' : 'net refund';return `<div class="category-item" style="${categoryCSS(c)}"><span class="category-icon">${icon(c.icon)}</span><div class="category-info"><strong title="${esc(displayCategory(g.key))}">${esc(displayCategory(g.key))}</strong>${withBars?`<div class="mini-track" aria-hidden="true"><span style="width:${Math.max(0,g.total)/max*100}%"></span></div>`:`<small>${g.items.length} moment${g.items.length===1?'':'s'}</small>`}</div><div class="category-amount"><span class="sensitive">${esc(rm(g.total))}</span><small>${pct}${withBars?(groups.some(x=>x.total<0)?' of positive totals':' of spending'):''}</small></div></div>`;}).join('')}</div>`+(groups.length>limit?`<p class="category-more">And ${groups.length-limit} more categor${groups.length-limit===1?'y':'ies'}. All part of the picture.</p>`:'');
  }
  function transactionHTML(entry) {
    const c=categoryStyle(entry.category);
    return `<button class="transaction-row" data-edit="${esc(entry.id)}" aria-label="Edit ${esc(entry.description||displayCategory(entry.category))}, ${esc(rm(entry.amount))}, ${esc(dateLabel(entry.date,true))}"><span class="transaction-icon" style="${categoryCSS(c)}">${icon(c.icon)}</span><span class="transaction-info"><strong>${esc(entry.description||displayCategory(entry.category))}</strong><small>${esc(displayCategory(entry.category))}${entry.note?' \u00b7 '+esc(entry.note):''}</small></span><span class="transaction-right"><strong class="sensitive${entry.amount<0?' refund-amount':''}">${entry.amount<0?'+':'\u2212'} ${esc(rm(Math.abs(entry.amount)))}</strong><small>${entry.amount<0?'Refund \u00b7 ':''}${esc(relativeDate(entry.date))}</small></span><span class="row-chevron">${icon('chevronRight')}</span></button>`;
  }
  function renderActivity() {
    const query=$('search').value.trim().toLowerCase(); const category=$('categoryFilter').value; const sort=$('sortOrder').value;
    let list=getData().entries.filter(e=>(activityScope==='all'||monthOf(e)===selected)&&(!category||e.category===category)&&(!query||`${e.description} ${e.note} ${e.category} ${displayCategory(e.category)} ${e.date}`.toLowerCase().includes(query)));
    list.sort(sort==='largest' ? (a,b)=>b.amount-a.amount||sortNewest(a,b) : sort==='oldest' ? (a,b)=>a.date.localeCompare(b.date)||a.amount-b.amount : sortNewest);
    $$('[data-scope]').forEach(b=>{const active=b.dataset.scope===activityScope;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));if (b.dataset.scope==='month') b.textContent=selected===currentMonth?'This month':monthName(selected);});
    $('resultsCount').textContent=`${list.length} record${list.length===1?'':'s'}${activityScope==='all'?' \u00b7 all time':''}`;
    motion.amount('resultsSum',sum(list));
    const visible=list.slice(0,activityLimit); let html=''; let lastDate=null;
    visible.forEach(entry=>{if (sort!=='largest' && entry.date!==lastDate) { html+=`<div class="date-group-title"><span>${esc(relativeDate(entry.date))}</span><small>${entry.date.length===10?esc(entry.date.slice(0,4)):''}</small></div>`; lastDate=entry.date; } html+=transactionHTML(entry);});
    const hasFilters=query||category;
    $('activityTransactions').innerHTML=html || emptyState(hasFilters?'Nothing here just yet.':'A fresh page in your story.',hasFilters?'Try a different search or category.':'Add a little thing you spent on, or switch to All time to see older records.',hasFilters?'<button class="button secondary" data-action="clearFilters">Clear filters</button>':'<button class="button secondary" data-action="add">'+icon('plus')+'Add an expense</button>');
    $('showMore').hidden=list.length<=activityLimit; $('showMore').textContent=`Show more (${Math.max(0,list.length-activityLimit)} remaining)`; motion.refresh();
  }
  function renderPlan() {
    const list=monthEntries(); const total=sum(list); const budget=getBudget();
    if (budget) {
      const pct=Math.max(0,total/budget*100); const left=budget-total;
      $('planSummary').innerHTML=`<p class="plan-kicker">${esc(monthName(selected,true))} \u00b7 YOUR PLAN</p><h2>${left>=0?'Room to breathe.':'Time for a little reset.'}</h2><div class="budget-ring" style="--progress:${Math.min(100,pct)}%;--ring-color:${pct>100?'#b77b57':'var(--forest)'}" role="img" aria-label="${Math.round(pct)} percent of budget used"><div><strong>${Math.round(pct)}<span style="font-size:18px">%</span></strong><small>of your plan used</small></div></div><p class="remaining-message"><strong class="sensitive">${esc(rm(Math.abs(left)))}</strong> ${left>=0?'left for this month.':'above your monthly plan.'}</p><div class="budget-details"><div><span>Spent so far</span><strong class="sensitive">${esc(rm(total))}</strong></div><div><span>Your monthly limit</span><strong class="sensitive">${esc(rm(budget))}</strong></div></div><button class="button secondary full" data-action="budget">${icon('edit')}Adjust my plan</button>`;
    } else $('planSummary').innerHTML=`<p class="plan-kicker">${esc(monthName(selected,true))}</p><h2>A little intention.</h2>${emptyState('More room for what matters.','Set a monthly spending limit. See where you stand without sweating every little thing.','<button class="button primary" data-action="budget">'+icon('plus')+'Make a monthly plan</button>')}`;
    $('planCategories').innerHTML=categoriesHTML(list,Infinity,true);
    motion.amount('fundTotal',sum(getData().funds));
    $('fundList').innerHTML=getData().funds.length ? getData().funds.map(f=>`<div class="fund-row"><span>${esc(f.description)}</span><strong class="sensitive">${esc(rm(f.amount))}</strong><button class="icon-button danger" data-delete-fund="${esc(f.id)}" aria-label="Delete ${esc(f.description)}">${icon('trash')}</button></div>`).join('') : '<p class="panel-note">Nothing here yet. Record a contribution, gift or other funds when they come in.</p>';
  }
  function renderInsights() {
    const entries=getData().entries; const total=sum(entries); const year=selected.slice(0,4); const yearEntries=entries.filter(e=>yearOf(e)===year);
    const months=[...new Set(entries.map(monthOf).filter(Boolean))].sort();
    const latest=months.length ? (months.at(-1)>currentMonth?months.at(-1):currentMonth) : currentMonth;
    const distance=(a,b)=>(Number(b.slice(0,4))-Number(a.slice(0,4)))*12+Number(b.slice(5,7))-Number(a.slice(5,7))+1;
    const span=months.length ? distance(months[0],latest) : 0;
    const yearOnly=yearEntries.filter(e=>e.date.length===4);
    $('insightStats').innerHTML=`<article class="insight-stat"><small>All-time spending</small><strong class="sensitive">${esc(rm(total))}</strong><p>${entries.length} records${months.length?' \u00b7 since '+esc(monthName(months[0])):''}</p></article><article class="insight-stat"><small>${esc(year)} total</small><strong class="sensitive">${esc(rm(sum(yearEntries)))}</strong><p>${yearEntries.length} records${yearOnly.length?' \u00b7 includes '+yearOnly.length+' year-only':''}</p></article><article class="insight-stat"><small>Monthly average</small><strong class="sensitive">${esc(rm(span?sum(entries.filter(monthOf))/span:0))}</strong><p>${span?`${span} calendar months, including empty months. Year-only records excluded.`:'Add expenses to start seeing your average.'}</p></article>`;
    const years=groupBy(entries,yearOf).sort((a,b)=>b.key.localeCompare(a.key));
    $('yearRows').innerHTML=years.length ? years.map(g=>{const ms=new Set(g.items.map(monthOf).filter(Boolean)).size;return `<tr><td>${esc(g.key)}</td><td>${ms}</td><td class="sensitive">${ms?esc(rm(sum(g.items.filter(monthOf))/ms)):'\u2014'}</td><td class="sensitive">${esc(rm(g.total))}</td></tr>`;}).join('') : '<tr><td colspan="4">Your bigger picture starts with your first expense.</td></tr>';
    $('allCategories').innerHTML=categoriesHTML(entries,Infinity,true);
  }
  // Notification test (Settings). Proves the whole on-device path: support, permission,
  // service worker, and a notification on screen. Real server push needs a sender, which
  // this static site does not have yet; sw.js already handles 'push' for when it does.
  async function testNotification() {
    const say=text=>{$('notifySettingLabel').textContent=text;};
    const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    if (!('serviceWorker' in navigator) || !('Notification' in window)) {
      say(ios&&!standalone?'On iPhone, add KakiBudget to your Home Screen, then open it from there and try again.':'This browser cannot show notifications.');
      return;
    }
    if (Notification.permission==='denied') { say('Notifications are blocked for KakiBudget. Allow them in your phone or browser settings.'); return; }
    // Ask first, straight from the tap: iOS only shows the prompt inside a user gesture.
    const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
    if (permission!=='granted') { say('Permission was not given. Tap again to try.'); return; }
    try {
      await navigator.serviceWorker.register('sw.js');
      const reg=await navigator.serviceWorker.ready;
      await reg.showNotification('KakiBudget',{body:'Notifications work on this device. A little nudge, right on time.',icon:'icons/icon-192.png',badge:'icons/icon-192.png',tag:'kakibudget-test'});
      const at=new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
      say(`Sent at ${at}. No banner? Check your notification list. ${'PushManager' in window?'Push is supported here too.':'Push is not supported in this browser.'}`);
    } catch (err) {
      say(`Could not show a notification: ${err&&err.message?err.message:err}`);
    }
  }
  function renderSettings() {
    const current=(prefs.accent||accentOf(DEFAULT_ACCENT)).hex, preset=ACCENTS.find(a=>a.hex===current);
    $('accentLabel').textContent=preset?`${preset.name}${preset.hex===DEFAULT_ACCENT?' (default)':''}`:'Your own colour';
    $('accentSwatches').innerHTML=ACCENTS.map(a=>`<button type="button" class="accent-swatch" role="radio" aria-checked="${a.hex===current}" aria-label="${a.name}" title="${a.name}" data-accent="${a.hex}" style="--swatch:${a.hex}"></button>`).join('')+`<label class="accent-swatch custom" title="Pick your own colour" style="--swatch:${preset?'transparent':current}" aria-checked="${!preset}"><input type="color" id="accentCustom" value="${current}" aria-label="Pick your own accent colour"></label>`;
    $('motionToggle').setAttribute('aria-pressed',String(motion.enabled()));
    $('motionToggle').disabled=motion.systemReduced();
    $('motionSettingLabel').textContent=motion.systemReduced()?'Off to respect your device\'s reduced-motion setting.':prefs.reduceMotion?'Off. Everything still works at your pace.':'On. Gentle taps, transitions and save moments.';
    $('settingsSyncLabel').textContent=isDemo?'Switch to your tracker before connecting.':sync?syncText:'Optional. Keep your devices in step.';
    $('exploreDemo').querySelector('strong').textContent=isDemo?'Back to my tracker':'Explore sample data';
    $('exploreDemo').querySelector('small').textContent=isDemo?'Leave the playground. Your real data is untouched.':'A safe playground, separate from your data';
  }

  // Dialogs retain focus, close with Escape and behave as bottom sheets on phones.
  function openDialog(id) {
    const dialog=$(id); if(dialog.open)return;
    delete dialog.dataset.saved; dialog.showModal();
    document.body.classList.add('modal-open');
    document.body.classList.toggle('entry-open',$('entryDialog').open);
    motion.open(dialog);
  }
  function closeDialog(id) { return motion.close($(id)); }
  function ask(title,message,accept='Continue',destructive=false) {
    if (confirmResolver) confirmResolver(false);
    $('confirmTitle').textContent=title; $('confirmMessage').textContent=message; $('confirmAccept').textContent=accept;
    $('confirmCancel').textContent=destructive?'Keep it':'Cancel'; $('confirmAccept').classList.toggle('destructive',destructive);
    openDialog('confirmDialog'); $('confirmCancel').focus();
    return new Promise(resolve=>{confirmResolver=resolve;});
  }
  async function resolveAsk(result) { const resolve=confirmResolver; confirmResolver=null; await closeDialog('confirmDialog'); resolve?.(result); }
  function setEntryType(type) { entryType=type; $$('[data-entry-type]').forEach(b=>{const active=b.dataset.entryType===type;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}); $('saveEntryText').textContent=$('editId').value?'Save changes':type==='refund'?'Save refund':'Save expense'; motion.segments($('entryDialog')); }
  function setDatePrecision(value,initial) {
    const old=$('fDate').value || defaultDate();
    if (value==='year') { $('fDate').type='text'; $('fDate').inputMode='numeric'; $('fDate').pattern='[0-9]{4}'; $('fDate').maxLength=4; $('fDate').placeholder='2026'; $('fDate').value=initial||old.slice(0,4); }
    else { $('fDate').removeAttribute('pattern'); $('fDate').removeAttribute('maxlength'); $('fDate').removeAttribute('inputmode'); $('fDate').type=value==='month'?'month':'date'; const month=old.length>=7?old.slice(0,7):old+'-01'; $('fDate').value=initial||(value==='month'?month:old.length===10?old:month+'-01'); }
  }
  function updateQuickCategories() { $$('[data-category]').forEach(button=>{const chosen=button.dataset.category===$('fCategory').value;button.classList.toggle('chosen',chosen);button.setAttribute('aria-pressed',String(chosen));}); }
  function openEntry(id=null) {
    const entry=id?getData().entries.find(e=>e.id===id):null;
    if (id&&!entry) return;
    $('entryForm').reset(); $('editId').value=entry?.id||''; $('entryError').textContent=''; $('entryDetails').open=false;
    $('entryTitle').textContent=entry?'A little adjustment':'Add an expense';
    $('fAmount').value=entry?Math.abs(entry.amount):''; $('fCategory').value=entry?.category||'Grocery'; $('fDesc').value=entry?.description||''; $('fNote').value=entry?.note||'';
    const date=entry?.date||defaultDate(); const precision=date.length===4?'year':date.length===7?'month':'day';
    $('datePrecision').value=precision; setDatePrecision(precision,date);
    if (precision!=='day'||entry?.note) $('entryDetails').open=true;
    $('deleteEntry').hidden=!entry;
    $('entrySaveNote').innerHTML=icon('shield')+(isDemo?'Sample mode. Your real data is untouched.':sync?'Saved locally first, then sent to your Sheet.':'Saved on this device. A little less to remember.');
    setEntryType(entry?.amount<0?'refund':'expense'); updateQuickCategories();
    openDialog('entryDialog');
    // Avoid summoning a software keyboard before the user has seen the form.
    if (matchMedia('(min-width: 600px)').matches) $('fAmount').focus();
    else $('entryDialog').querySelector('.close-dialog').focus({preventScroll:true});
  }
  $('entryForm').addEventListener('submit',event=>{
    event.preventDefault(); if($('entryDialog').dataset.saved==='true')return;
    const id=$('editId').value; const existing=id?getData().entries.find(e=>e.id===id):null;
    const value=Number($('fAmount').value); const date=$('fDate').value.trim();
    if (!Number.isFinite(value)||value<0||value>999999999.99) { $('entryError').textContent='Enter an amount between RM 0.00 and RM 999,999,999.99.'; return; }
    if (!validDate(date)) { $('entryError').textContent='Choose a valid day, month or four-digit year.'; return; }
    const entry={id:id||uid(),date,amount:round(value)*(entryType==='refund'?-1:1),category:$('fCategory').value.trim()||'Other',description:$('fDesc').value.trim(),note:$('fNote').value.trim()};
    if (commit(data=>{const index=data.entries.findIndex(e=>e.id===entry.id); if (index>=0) data.entries[index]=entry; else data.entries.push(entry);},{action:'put',entry})) {
      if (monthOf(entry)) selected=monthOf(entry);
      else { activityScope='all'; if (view==='home') navigate('activity'); }
      render();
      finishSavedDialog('entryDialog',existing?'Changes saved':entryType==='refund'?'Refund recorded':'Expense added','One less thing to remember.',entry.id);
    } else $('entryError').textContent='This browser could not save the change. Check that browser storage is available.';
  });
  async function deleteExpense(id) {
    const entry=getData().entries.find(e=>e.id===id); if (!entry) return;
    if (!await ask('Let this one go?',`Delete ${entry.description||entry.category} (${rm(entry.amount)})?${!isDemo&&sync?' This also deletes it from your Google Sheet.':''}`,'Delete expense',true)) return;
    const mode=isDemo; const snapshot=clone(entry);
    const undo=()=>{if (isDemo!==mode) {notify('Return to the tracker where you deleted this expense first.');return;} commit(data=>{if(!data.entries.some(e=>e.id===snapshot.id))data.entries.push(snapshot);},{action:'put',entry:snapshot},'Expense restored.');};
    if (commit(data=>{data.entries=data.entries.filter(e=>e.id!==id);},{action:'del',id},'Expense deleted.',undo)) closeDialog('entryDialog');
  }
  function openBudget() { $('budgetForm').reset(); $('budgetMonthLabel').textContent=monthName(selected,true); $('budgetAmount').value=getBudget()||''; $('budgetError').textContent=''; $('removeBudget').hidden=!getBudget(); openDialog('budgetDialog'); }
  $('budgetForm').addEventListener('submit',event=>{
    event.preventDefault(); if($('budgetDialog').dataset.saved==='true')return; const amount=Number($('budgetAmount').value);
    if (!Number.isFinite(amount)||amount<=0||amount>999999999.99) { $('budgetError').textContent='Enter a valid monthly limit greater than zero.'; return; }
    const next=clone(getPrefs()); next.budgets[selected]=round(amount); if ($('budgetDefault').checked) next.defaultBudget=round(amount);
    if (savePreferences(next)) {render();finishSavedDialog('budgetDialog','Plan saved','A little intention, set.');} else $('budgetError').textContent='This browser could not save the plan. Check that browser storage is available.';
  });
  $('removeBudget').addEventListener('click',()=>{const next=clone(getPrefs());next.budgets[selected]=null;if(savePreferences(next)){closeDialog('budgetDialog');render();notify("This month's limit has been removed.");}});
  function openFund() { $('fundForm').reset(); $('fundError').textContent=''; openDialog('fundDialog'); }
  $('fundForm').addEventListener('submit',event=>{
    event.preventDefault(); if($('fundDialog').dataset.saved==='true')return; const amount=Number($('fundAmount').value);const description=$('fundDesc').value.trim();
    if (!Number.isFinite(amount)||amount<0||amount>999999999.99||!description) { $('fundError').textContent='Add a description and a valid non-negative amount.'; return; }
    const fund={id:uid(),description,amount:round(amount)};
    if (commit(data=>data.funds.push(fund),{action:'putFund',fund})) finishSavedDialog('fundDialog','Funds recorded','A little coming in, accounted for.'); else $('fundError').textContent='This browser could not save the funds. Check that browser storage is available.';
  });
  async function deleteFund(id) {
    const fund=getData().funds.find(f=>f.id===id);if(!fund)return;
    if (!await ask('Remove these funds?',`Delete ${fund.description} (${rm(fund.amount)})?${!isDemo&&sync?' This also removes it from your Sheet.':''}`,'Delete funds',true))return;
    const snapshot=clone(fund); const mode=isDemo;
    commit(data=>{data.funds=data.funds.filter(f=>f.id!==id);},{action:'delFund',id},'Funds removed.',()=>{if(isDemo!==mode){notify('Return to the same tracker to undo this change.');return;}commit(data=>data.funds.push(snapshot),{action:'putFund',fund:snapshot},'Funds restored.');});
  }

  // Payment QR codes: label + image, stored in this browser (QR_KEY) and in JSON backups.
  let qrViewing=null; let qrPendingImage=null;
  // Earlier versions remembered which codes were saved on this phone; that record is no longer used.
  try { localStorage.removeItem('kakibudget.qr.saved.v1'); } catch (err) { /* nothing to tidy */ }
  function updateQrView() {
    // The share sheet lets her send the image straight to Touch 'n Go (or save it); a download is the fallback.
    $('qrHint').textContent=canShareFiles() ? 'Tap Save Image, then choose Touch ’n Go (or your bank app) to pay straight away, or Save Image to keep it.' : 'Save it, then choose it with your bank app’s "scan from gallery" option.';
  }

  function saveQrCodes(next) {
    try { localStorage.setItem(QR_KEY,JSON.stringify(next)); qrCodes=next; return true; }
    catch (err) { return false; }
  }
  function renderQr() {
    // Tiles show a coloured monogram instead of a shrunken poster: easier to tell apart at a glance.
    const initials=label=>label.replace(/\(.*?\)/g,'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>[...w][0].toUpperCase()).join('')||'QR';
    const tone=id=>PALETTE[[...id].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7)%(PALETTE.length-1)];
    const tiles=qrCodes.map(q=>{const t=tone(q.id);return `<button class="pay-tile" data-qr-open="${esc(q.id)}" style="${categoryCSS(t)}" aria-label="Show QR code for ${esc(q.label)}"><span class="pay-avatar">${esc(initials(q.label))}</span><span class="pay-text"><strong>${esc(q.label)}</strong><small>${esc(q.note||'Scan to pay')}</small></span><span class="pay-glyph">${icon('qr')}</span></button>`;}).join('');
    $('quickPay').innerHTML=tiles+`<button class="pay-tile pay-tile-add" data-action="addQr" aria-label="Add a payment QR code"><span class="pay-avatar">${icon('plus')}</span><span class="pay-text"><strong>${qrCodes.length?'Add a seller':'Add your first QR'}</strong><small>From your photos</small></span></button>`;
    $('qrGrid').innerHTML=qrCodes.length ? qrCodes.map(q=>`<div class="qr-card"><button class="qr-card-main" data-qr-open="${esc(q.id)}" aria-label="Show QR code for ${esc(q.label)}"><span class="qr-thumb"><img src="${esc(q.image)}" alt=""></span><strong>${esc(q.label)}</strong>${q.note?`<small>${esc(q.note)}</small>`:''}</button><button class="icon-button qr-card-edit" data-qr-edit="${esc(q.id)}" aria-label="Edit ${esc(q.label)}">${icon('edit')}</button></div>`).join('')
      : emptyState('No QR codes yet.','Add the DuitNow or Touch ’n Go QR codes you pay most often. They will be one tap away.');
    $('qrSettingLabel').textContent=qrCodes.length ? `${qrCodes.length} saved · one tap away` : 'Your sellers’ DuitNow & TNG codes, one tap away';
  }
  function openPay() { renderQr(); hydrateIcons($('payDialog')); openDialog('payDialog'); }
  async function openQr(id) {
    const q=qrCodes.find(c=>c.id===id); if (!q) return;
    qrViewing=q.id;
    $('qrViewTitle').textContent=q.label; $('qrViewNote').textContent=q.note ? q.note.toUpperCase() : 'SCAN TO PAY';
    $('qrViewImage').src=q.image; $('qrViewImage').alt=`Payment QR code for ${q.label}`;
    updateQrView();
    if ($('payDialog').open) await closeDialog('payDialog');
    openDialog('qrViewDialog'); $('qrSave').focus({preventScroll:true});
  }
  async function openQrForm(id=null) {
    const q=id ? qrCodes.find(c=>c.id===id) : null; if (id && !q) return;
    $('qrForm').reset(); $('qrId').value=q?.id||''; $('qrError').textContent=''; qrPendingImage=q?.image||null;
    $('qrFormTitle').textContent=q ? 'Edit QR code' : 'Add a QR code';
    $('qrLabel').value=q?.label||''; $('qrNote').value=q?.note||''; showQrPreview();
    $('qrDelete').hidden=!q;
    for (const d of ['payDialog','qrViewDialog']) if ($(d).open) await closeDialog(d);
    openDialog('qrFormDialog');
  }
  function showQrPreview() {
    $('qrPreview').hidden=!qrPendingImage; if (qrPendingImage) $('qrPreview').src=qrPendingImage;
    $('qrPickText').textContent=qrPendingImage ? 'Choose a different image' : 'Choose from photos';
  }
  // Re-encode to a modest JPEG so a handful of codes fit comfortably in browser storage.
  function readQrImage(file) {
    return new Promise((resolve,reject)=>{
      if (!file.type.startsWith('image/')) { reject(new Error('Choose an image file (a photo or screenshot of the QR code).')); return; }
      const url=URL.createObjectURL(file); const img=new Image();
      img.onload=()=>{
        const scale=Math.min(1,1100/Math.max(img.naturalWidth,img.naturalHeight));
        const canvas=document.createElement('canvas'); canvas.width=Math.round(img.naturalWidth*scale); canvas.height=Math.round(img.naturalHeight*scale);
        const ctx=canvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
        URL.revokeObjectURL(url); resolve(canvas.toDataURL('image/jpeg',0.9));
      };
      img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('This image could not be opened. Try a screenshot of the QR code instead.'));};
      img.src=url;
    });
  }
  $('qrPick').addEventListener('click',()=>$('qrFile').click());
  $('qrFile').addEventListener('change',async event=>{
    const file=event.target.files[0]; event.target.value=''; if (!file) return;
    try { qrPendingImage=await readQrImage(file); $('qrError').textContent=''; showQrPreview(); }
    catch (err) { $('qrError').textContent=err.message; }
  });
  $('qrForm').addEventListener('submit',event=>{
    event.preventDefault(); if ($('qrFormDialog').dataset.saved==='true') return;
    const label=$('qrLabel').value.trim(); const note=$('qrNote').value.trim(); const id=$('qrId').value;
    if (!label) { $('qrError').textContent='Give this QR code a label.'; return; }
    if (!qrPendingImage) { $('qrError').textContent='Choose the QR code image.'; return; }
    const code={id:id||uid(),label,note,image:qrPendingImage};
    const next=id ? qrCodes.map(c=>c.id===id?code:c) : [...qrCodes,code];
    if (!saveQrCodes(next)) { $('qrError').textContent='This browser could not save the QR code. Storage may be full; try a smaller screenshot.'; return; }
    renderQr(); finishSavedDialog('qrFormDialog',id?'QR code updated':'QR code added',`${label} is one tap away.`);
  });
  $('qrDelete').addEventListener('click',async()=>{
    const id=$('qrId').value; const index=qrCodes.findIndex(c=>c.id===id); if (index<0) return;
    const snapshot=qrCodes[index];
    if (!await ask('Remove this QR code?',`Delete the QR code for ${snapshot.label}? This only removes it from KakiBudget.`,'Delete QR code',true)) return;
    if (!saveQrCodes(qrCodes.filter(c=>c.id!==id))) { notify('Could not update browser storage.'); return; }
    await closeDialog('qrFormDialog'); renderQr();
    notify('QR code removed.',()=>{ if (!qrCodes.some(c=>c.id===snapshot.id)) { const next=[...qrCodes]; next.splice(Math.min(index,next.length),0,snapshot); if (saveQrCodes(next)) { renderQr(); notify('QR code restored.'); } } });
  });
  const qrFileName=q=>(q.label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'qr-code')+'-qr.jpg';
  function qrFile(q) {
    const [meta,data]=q.image.split(','); const type=meta.slice(5,meta.indexOf(';'));
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    return new File([bytes],qrFileName(q).replace(/\.jpg$/,'.'+(type.split('/')[1]==='jpeg'?'jpg':type.split('/')[1])),{type});
  }
  function canShareFiles() { try { return !!navigator.canShare && navigator.canShare({files:[new File([''],'qr.jpg',{type:'image/jpeg'})]}); } catch (err) { return false; } }
  async function saveQrToPhone() {
    const q=qrCodes.find(c=>c.id===qrViewing); if (!q) return;
    if (canShareFiles()) {
      try { await navigator.share({files:[qrFile(q)]}); }
      catch (err) { if (err.name!=='AbortError') notify('Could not open the share sheet. Press and hold the QR image to save it instead.'); }
      return;
    }
    const file=qrFile(q); const url=URL.createObjectURL(file); const a=document.createElement('a'); a.href=url; a.download=file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000);
    notify('QR image saved. Open your bank app and choose it from your gallery.');
  }
  $('qrSave').addEventListener('click',saveQrToPhone);
  $('qrEdit').addEventListener('click',()=>openQrForm(qrViewing));
  $('qrLog').addEventListener('click',async()=>{
    const q=qrCodes.find(c=>c.id===qrViewing); if (!q) return;
    await closeDialog('qrViewDialog'); openEntry();
    $('fCategory').value='Food ordering'; $('fDesc').value=q.label; updateQuickCategories();
  });
  $('exportQr').addEventListener('click',()=>{
    if (!qrCodes.length) { notify('There are no QR codes to send yet.'); return; }
    download(`kakibudget-qr-codes-${stamp()}.json`,JSON.stringify({app:'kakibudget',kind:'qr-codes',version:1,qrCodes},null,2),'application/json');
    notify('QR codes downloaded. Open this file with Import QR codes on the other phone.');
  });
  $('importQrButton').addEventListener('click',()=>$('importQr').click());
  // Adds codes from a QR file or a full backup. Existing codes with the same id are updated, never removed.
  function mergeQrCodes(incoming) {
    const byId=new Map(qrCodes.map(c=>[c.id,c])); let added=0;
    incoming.forEach(c=>{ if (!byId.has(c.id)) added++; byId.set(c.id,c); });
    return saveQrCodes([...byId.values()]) ? {added,updated:incoming.length-added} : null;
  }
  $('importQr').addEventListener('change',async event=>{
    const file=event.target.files[0]; event.target.value=''; if (!file) return;
    try {
      if (file.size>20*1024*1024) throw new Error('This file is larger than 20 MB.');
      const incoming=cleanQrCodes(JSON.parse(await file.text()));
      if (!incoming.length) throw new Error('No QR codes were found in this file.');
      const result=mergeQrCodes(incoming); if (!result) throw new Error('Browser storage is full or blocked.');
      renderQr(); hydrateIcons(); notify(`${result.added} QR code${result.added===1?'':'s'} added${result.updated?`, ${result.updated} updated`:''}.`);
    } catch (err) { notify('Could not import QR codes: '+err.message,null,true); }
  });

  // Backups remain compatible with the original entries/funds data model.
  function download(name,text,type) {
    const url=URL.createObjectURL(new Blob([text],{type})); const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  const stamp=()=>`${new Date().getFullYear()}-${pad(new Date().getMonth()+1)}-${pad(new Date().getDate())}`;
  $('exportJson').addEventListener('click',()=>{
    const {defaultBudget,budgets}=getPrefs();
    download(`kakibudget-${isDemo?'sample-':''}backup-${stamp()}.json`,JSON.stringify({app:'kakibudget',version:2,exported:new Date().toISOString(),sample:isDemo,...getData(),preferences:{defaultBudget,budgets},qrCodes},null,2),'application/json');
    notify(isDemo?'Sample backup downloaded. Real data is unchanged.':'Your backup is on its way to Downloads.');
  });
  $('exportCsv').addEventListener('click',()=>{
    // Prefix formula-like text cells to prevent spreadsheet formula injection.
    const textCell=value=>{let s=String(value??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    const headers=['Date','Category','Description','Amount (RM)','Note'].map(textCell).join(',');
    const rows=[...getData().entries].sort((a,b)=>a.date.localeCompare(b.date)).map(e=>[textCell(e.date),textCell(e.category),textCell(e.description),e.amount.toFixed(2),textCell(e.note)].join(','));
    download(`kakibudget-${isDemo?'sample-':''}${stamp()}.csv`,'\uFEFF'+[headers,...rows].join('\r\n'),'text/csv;charset=utf-8');notify('Spreadsheet exported.');
  });
  $('importButton').addEventListener('click',()=>$('importJson').click());
  $('importJson').addEventListener('change',async event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;
    try {
      if(file.size>20*1024*1024)throw new Error('This backup is larger than 20 MB. Split or reduce it before importing.');
      const raw=JSON.parse(await file.text());const incoming=cleanData(raw);
      const existing=realData.entries.length+realData.funds.length;
      const message=`Import ${incoming.entries.length} expenses and ${incoming.funds.length} funds from "${file.name}"?`+(existing?'\n\nThis replaces your real tracker data. Download a backup first to keep a copy.':'\n\nThis will open your real tracker, not the sample playground.')+(sync?'\n\nIt also replaces expenses and funds in your connected Google Sheet.':'')+(raw.sample?'\n\nThis file is marked as sample data.':'');
      if(!await ask('Bring your story along.',message,'Import backup',existing>0||Boolean(sync)))return;
      const nextPrefs=raw.preferences?{...prefs,...cleanPrefs({...raw.preferences,started:true,hideAmounts:prefs.hideAmounts})}:{...prefs,started:true};
      // Write data first. Preferences are optional; an older backup still imports perfectly.
      localStorage.setItem(STORAGE_KEY,JSON.stringify(incoming));
      realData=incoming;isDemo=false;
      try{localStorage.setItem(PREFS_KEY,JSON.stringify(nextPrefs));prefs=nextPrefs;}catch(err){notify('Data imported, but budget settings could not be saved.',null,true);}
      if(sync)queueOperation({action:'replace',entries:realData.entries,funds:realData.funds});
      const backupQr=cleanQrCodes(raw.qrCodes);if(backupQr.length&&!mergeQrCodes(backupQr))notify('Data imported, but QR codes could not be saved.',null,true);
      selected=currentMonth;activityScope='all';$('search').value='';$('categoryFilter').value='';activityLimit=40;navigate('activity');render();notify('Your story, right where it belongs. Backup imported.');
    } catch(err) {notify('Could not import: '+err.message,null,true);}
  });
  $('resetAll').addEventListener('click',async()=>{
    if(isDemo){if(await ask('Reset the sample playground?','This resets only sample records and sample budgets. Your real data stays untouched.','Reset sample')){demoData=makeDemo();demoPrefs={defaultBudget:5000,budgets:{}};selected=currentMonth;render();notify('Sample playground reset.');}return;}
    if(!await ask('Start a fresh page?',`This deletes all expenses, funds and budget settings stored in this browser.${sync?' Expenses and funds will also be deleted from your connected Google Sheet.':''}\n\nDownload a backup first. This cannot be undone without one.`,'Delete all data',true))return;
    if(commit(data=>{data.entries=[];data.funds=[];},{action:'replace',entries:[],funds:[]},'A fresh page. Your tracker has been reset.')){
      const next={...prefs,started:true,defaultBudget:null,budgets:{}};savePreferences(next);selected=currentMonth;navigate('home');render();
    }
  });
  function useRealTracker() {
    isDemo=false;prefs.started=true;
    try{localStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}catch(err){notify('Browser storage is blocked. Changes may not persist.',null,true);}
    selected=currentMonth;activityScope='month';$('search').value='';$('categoryFilter').value='';chartSelected=null;
    navigate('home');render();flush();
  }
  $('useReal').addEventListener('click',()=>{useRealTracker();notify(realData.entries.length?'Welcome back to your own story.':'A fresh page, just for you. Add your first expense.');});
  $('exploreDemo').addEventListener('click',()=>{if(isDemo){useRealTracker();return;}isDemo=true;demoData=makeDemo();demoPrefs={defaultBudget:5000,budgets:{}};selected=currentMonth;chartSelected=null;activityScope='month';$('search').value='';$('categoryFilter').value='';navigate('home');render();notify('Sample playground. Your real data stays untouched.');});

  // Existing Google Apps Script protocol: list / put / del / putFund / delFund / replace.
  // All changes are local-first. Queue removal is guarded against concurrent replace operations.
  function saveQueue() { try{localStorage.setItem(QUEUE_KEY,JSON.stringify(queue));return true;}catch(err){setSync('Changes saved locally; queue needs attention','warn','The browser could not persist the sync queue. Download a backup.');return false;} }
  function queueOperation(operation) {
    if(!sync||isDemo)return;
    if(operation.action==='replace')queue=[];
    queue.push(clone(operation));saveQueue();flush();
  }
  function setSync(text,kind,detail='') {syncText=text;syncKind=kind;syncDetail=detail;updateSyncLabels();}
  function updateSyncLabels() {
    $$('.storage-label').forEach(el=>{el.textContent=isDemo?'Sample playground':!sync?'Saved on this device':syncText;});
    $$('.status-dot').forEach(el=>{el.className='status-dot'+(isDemo?' demo':syncKind==='warn'?' warn':syncKind==='busy'?' busy':'');});
    $$('[data-action="sync"]').forEach(el=>{el.title=isDemo?'Sample data is never synced':syncDetail||syncText;});
    $('settingsSyncLabel').textContent=isDemo?'Switch to your tracker before connecting.':sync?syncText:'Optional. Keep your devices in step.';
    if($('syncDialog').open)$('syncStatus').textContent=sync?syncText+(syncDetail?' \u00b7 '+syncDetail:''):'Your data is saved on this device. Connect your existing KakiBudget Apps Script to sync expenses and funds.';
  }
  function validSyncURL(value) {try{const u=new URL(value);return u.protocol==='https:'&&['script.google.com','script.googleusercontent.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port;}catch(err){return false;}}
  async function api(body,conf=sync) {
    if(!conf||!validSyncURL(conf.url))throw new Error('Use a valid HTTPS Google Apps Script web app link.');
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);
    try{
      const res=await fetch(conf.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...body,key:conf.key}),signal:controller.signal,credentials:'omit'});
      if(!res.ok)throw new Error(`The Sheet returned HTTP ${res.status}. Check your deployment.`);
      let out;try{out=await res.json();}catch(err){throw new Error('That link did not return tracker data. Check your Apps Script deployment and access settings.');}
      if(!out||out.ok!==true)throw new Error(out?.error||'The Sheet could not complete this request.');
      if(!Array.isArray(out.entries))throw new Error('The Sheet response is missing its expenses list.');
      return out;
    }catch(err){if(err.name==='AbortError')throw new Error('The connection timed out. Your local changes are still here.');throw err;}finally{clearTimeout(timer);}
  }
  function applyRemote(out) {
    const {entries,funds,skipped}=normalise(out,true);const incoming={entries,funds};
    localStorage.setItem(STORAGE_KEY,JSON.stringify(incoming));realData=incoming;
    setSync(skipped.length?`Synced \u00b7 ${skipped.length} row${skipped.length===1?'':'s'} skipped`:'Synced with Sheets',skipped.length?'warn':'ok',skipped.join('; '));render();
  }
  async function flush() {
    if(!sync||syncing||isDemo)return;
    if(!navigator.onLine){setSync(queue.length?`${queue.length} change${queue.length===1?'':'s'} waiting`:'Offline \u00b7 saved locally','warn');return;}
    const conf=sync;syncing=true;setSync('Syncing with Sheets','busy');
    try{
      for(;;){
        let out=null;
        while(queue.length){
          const operation=queue[0];out=await api(operation,conf);
          if(sync!==conf)return;
          if(queue[0]===operation){queue.shift();saveQueue();}
        }
        if(!out)out=await api({action:'list'},conf);
        if(sync!==conf)return;
        if(queue.length)continue;
        applyRemote(out);break;
      }
    }catch(err){if(sync===conf)setSync(queue.length?`${queue.length} change${queue.length===1?'':'s'} waiting`:'Sheet not reachable','warn',err.message);}
    finally{syncing=false;if(sync&&sync!==conf&&!isDemo)queueMicrotask(flush);}
  }
  async function openSync() {
    if(isDemo){if(!await ask('Connect your own story?','Sample data is never synced. Switch to your real tracker before connecting your Google Sheet.','Use my tracker'))return;useRealTracker();}
    $('sUrl').value=sync?.url||'';$('sKey').value=sync?.key||'';$('sChoice').hidden=true;$('sMsg').textContent='';pendingConnection=null;
    $('sDisconnect').hidden=!sync;$('sSyncNow').hidden=!sync;$('sConnect').disabled=false;$('sConnect').innerHTML=icon('cloud')+(sync?'Update connection':'Connect my Sheet');
    $('syncStatus').textContent=sync?syncText+(syncDetail?' \u00b7 '+syncDetail:''):'Your data is saved on this device. Connect your existing KakiBudget Apps Script to sync expenses and funds.';
    openDialog('syncDialog');
  }
  $('syncForm').addEventListener('submit',async event=>{
    event.preventDefault();if(isDemo)return;
    const conf={url:$('sUrl').value.trim(),key:$('sKey').value.trim()};
    if(!validSyncURL(conf.url)){$('sMsg').textContent='The link must be an HTTPS script.google.com or script.googleusercontent.com web app URL.';return;}
    if(!conf.key){$('sMsg').textContent='Enter your Sheet secret key.';return;}
    const attempt=++connectionAttempt;$('sMsg').textContent='Checking your connection...';$('sConnect').disabled=true;$('sChoice').hidden=true;pendingConnection=null;
    try{
      const remote=await api({action:'list'},conf);if(attempt!==connectionAttempt||!$('syncDialog').open)return;
      const checked=normalise(remote,true);const remoteCount=checked.entries.length+checked.funds.length;const localCount=realData.entries.length+realData.funds.length;
      if(remoteCount&&localCount){pendingConnection={conf,remote};$('sChoiceText').textContent=`Your Sheet has ${checked.entries.length} expenses and ${checked.funds.length} funds; this browser has ${realData.entries.length} expenses and ${realData.funds.length} funds. Choose one complete copy for both. The other copy will be replaced. Download a backup first if needed.`;$('sChoice').hidden=false;$('sMsg').textContent='';}
      else finishConnect(conf,remoteCount?'sheet':'browser',remote);
    }catch(err){if(attempt===connectionAttempt)$('sMsg').textContent='Could not connect: '+err.message;}
    finally{if(attempt===connectionAttempt)$('sConnect').disabled=false;}
  });
  function finishConnect(conf,keep,remote) {
    try{
      if(keep==='sheet'){
        const {entries,funds}=normalise(remote,true);
        localStorage.setItem(STORAGE_KEY,JSON.stringify({entries,funds}));
      }
      localStorage.setItem(SYNC_KEY,JSON.stringify(conf));sync=conf;queue=[];saveQueue();pendingConnection=null;
      closeDialog('syncDialog');
      if(keep==='sheet')applyRemote(remote);
      else queueOperation({action:'replace',entries:realData.entries,funds:realData.funds});
      notify('Your Sheet is connected. Budgets remain on this device.');
    }catch(err){$('sMsg').textContent='Could not save this connection: '+err.message;}
  }
  $('sUseSheet').addEventListener('click',async()=>{const pending=pendingConnection;if(!pending)return;if(await ask('Use the Sheet copy?','This replaces this browser\'s expenses and funds with the Google Sheet copy. Local budgets are kept.','Use Sheet data',true))finishConnect(pending.conf,'sheet',pending.remote);});
  $('sUseBrowser').addEventListener('click',async()=>{const pending=pendingConnection;if(!pending)return;if(await ask('Use this browser copy?','This replaces all expenses and funds in your Google Sheet with the copy on this device.','Replace Sheet data',true))finishConnect(pending.conf,'browser');});
  $('sSyncNow').addEventListener('click',()=>{closeDialog('syncDialog');flush();});
  $('sDisconnect').addEventListener('click',async()=>{
    if(!await ask('Keep things on this device?','Disconnecting stops sync. Both copies stay where they are. Any unsent changes remain in this browser but will no longer be queued.','Disconnect'))return;
    try{localStorage.removeItem(SYNC_KEY);localStorage.removeItem(QUEUE_KEY);sync=null;queue=[];setSync('Saved on this device','local');closeDialog('syncDialog');render();notify('Disconnected. Your local records are still here.');}catch(err){$('sMsg').textContent='Could not update browser storage.';}
  });
  ['sUrl','sKey'].forEach(id=>$(id).addEventListener('input',()=>{pendingConnection=null;$('sChoice').hidden=true;connectionAttempt++;$('sConnect').disabled=false;}));

  // One delegated interaction layer keeps the generated lists simple and accessible.
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;
    if(button.dataset.action){
      const action=button.dataset.action;
      if(action==='add')openEntry();else if(action==='budget')openBudget();else if(action==='fund')openFund();else if(action==='sync')openSync();else if(action==='pay')openPay();else if(action==='addQr')openQrForm();
      else if(action==='clearFilters'){$('search').value='';$('categoryFilter').value='';renderActivity();}
    }
    else if(button.dataset.edit)openEntry(button.dataset.edit);
    else if(button.dataset.deleteFund)deleteFund(button.dataset.deleteFund);
    else if(button.dataset.qrOpen)openQr(button.dataset.qrOpen);
    else if(button.dataset.qrEdit)openQrForm(button.dataset.qrEdit);
    else if(button.dataset.category){$('fCategory').value=button.dataset.category;updateQuickCategories();}
    else if(button.dataset.entryType)setEntryType(button.dataset.entryType);
    else if(button.dataset.chart){chartMode=button.dataset.chart;chartSelected=null;renderChart(monthEntries());}
    else if(button.dataset.chartKey){
      if(prefs.hideAmounts)return;
      const key=button.dataset.chartKey;
      if(chartMode==='monthly'){selected=key;chartSelected=key;render();}
      else{chartSelected=key;renderChart(monthEntries());document.querySelector(`[data-chart-key="${key}"]`)?.focus({preventScroll:true});}
    }
    else if(button.dataset.scope){activityScope=button.dataset.scope;activityLimit=40;renderActivity();}
    else if(button.classList.contains('close-dialog'))closeDialog(button.closest('dialog').id);
  });
  $$('dialog').forEach(dialog=>{
    const title=dialog.querySelector('h2');if(title&&!title.id)title.id=dialog.id+'Title';if(title)dialog.setAttribute('aria-labelledby',title.id);
    let startedOutside=false;
    dialog.addEventListener('pointerdown',event=>{const rect=dialog.getBoundingClientRect();startedOutside=event.target===dialog&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom);});
    dialog.addEventListener('click',event=>{if(startedOutside&&event.target===dialog){closeDialog(dialog.id);startedOutside=false;}});
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog.id);});
    dialog.addEventListener('close',()=>{
      document.body.classList.toggle('entry-open',$('entryDialog').open);
      document.body.classList.toggle('modal-open',Boolean(document.querySelector('dialog[open]')));
      if(dialog.id==='confirmDialog'&&confirmResolver){const resolve=confirmResolver;confirmResolver=null;resolve(false);}
      if(dialog.id==='syncDialog'){connectionAttempt++;pendingConnection=null;}
    });
  });
  $('confirmAccept').addEventListener('click',()=>resolveAsk(true));$('confirmCancel').addEventListener('click',()=>resolveAsk(false));
  $('deleteEntry').addEventListener('click',()=>deleteExpense($('editId').value));
  $('datePrecision').addEventListener('change',event=>setDatePrecision(event.target.value));
  $('fCategory').addEventListener('input',updateQuickCategories);
  $('prevMonth').addEventListener('click',()=>goMonth(shiftMonth(selected,-1)));$('nextMonth').addEventListener('click',()=>goMonth(shiftMonth(selected,1)));$('thisMonth').addEventListener('click',()=>goMonth(currentMonth));$('monthPicker').addEventListener('change',event=>goMonth(event.target.value));
  $('search').addEventListener('input',()=>{activityLimit=40;renderActivity();});$('categoryFilter').addEventListener('change',()=>{activityLimit=40;renderActivity();});$('sortOrder').addEventListener('change',()=>{activityLimit=40;renderActivity();});
  $('showMore').addEventListener('click',()=>{activityLimit+=40;renderActivity();});
  $('privacyToggle').addEventListener('click',()=>{prefs.hideAmounts=!prefs.hideAmounts;motion.stopNumbers();try{localStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}catch(err){/* Screen-only preference still works. */}renderHeader();renderChart(monthEntries());});
  $('accentSwatches').addEventListener('click',event=>{const b=event.target.closest('[data-accent]');if(b)setAccent(b.dataset.accent);});
  $('accentSwatches').addEventListener('change',event=>{if(event.target.id==='accentCustom')setAccent(event.target.value);});
  $('accentSwatches').addEventListener('input',event=>{if(event.target.id!=='accentCustom')return;const a=accentOf(event.target.value);if(a){const r=document.documentElement.style;r.setProperty('--accent-h',a.h);r.setProperty('--accent-c',a.c);}});
  $('testNotify').addEventListener('click',()=>{testNotification();});
  $('motionToggle').addEventListener('click',()=>{
    prefs.reduceMotion=!prefs.reduceMotion;
    try{localStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}catch(err){notify('Motion setting changed for this visit. Browser settings could not be saved.');}
    motion.syncPreference();renderSettings();
  });
  $('toastClose').addEventListener('click',()=>{$('toast').hidden=true;undoAction=null;clearTimeout(toastTimer);});
  $('toastUndo').addEventListener('click',()=>{const action=undoAction;undoAction=null;$('toast').hidden=true;clearTimeout(toastTimer);action?.();});
  // #pay is a shortcut link (e.g. a home-screen bookmark): it opens the QR codes over the Overview.
  window.addEventListener('hashchange',()=>{if(location.hash==='#pay'){history.replaceState(null,'','#home');setView('home');openPay();return;}setView(location.hash.slice(1));if(focusSearchOnRoute){focusSearchOnRoute=false;$('search').focus();}});
  window.addEventListener('online',flush);window.addEventListener('offline',()=>{if(sync)setSync(queue.length?`${queue.length} changes waiting`:'Offline \u00b7 saved locally','warn');});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')flush();});
  window.addEventListener('storage',event=>{
    if(event.key===STORAGE_KEY&&event.newValue){try{realData=cleanData(JSON.parse(event.newValue));if(!isDemo)render();}catch(err){notify('Another tab saved data this tab could not read.',null,true);}}
    if(event.key===PREFS_KEY&&event.newValue){try{prefs=cleanPrefs(JSON.parse(event.newValue));motion.syncPreference();render();}catch(err){notify('Another tab saved settings that could not be read.');}}
    if(event.key===SYNC_KEY){sync=readStorage(SYNC_KEY,null);queue=readStorage(QUEUE_KEY,[]);setSync(sync?'Connection ready':'Saved on this device',sync?'idle':'local');}
    if(event.key===QUEUE_KEY){queue=readStorage(QUEUE_KEY,[]);}
    if(event.key===QR_KEY){qrCodes=cleanQrCodes(readStorage(QR_KEY,[]));renderQr();hydrateIcons();}
  });
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||document.querySelector('dialog[open]')||/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName))return;
    if(event.key==='n'||event.key==='N'){event.preventDefault();openEntry();}
    if(event.key==='p'||event.key==='P'){event.preventDefault();openPay();}
    if(event.key==='/'){event.preventDefault();if(view!=='activity'){focusSearchOnRoute=true;navigate('activity');}else $('search').focus();}
  });

  render();
  if(location.hash==='#pay'){history.replaceState(null,'','#home');openPay();}
  if(storageIssue)notify(storageIssue,null,true);
  if(sync&&!isDemo)flush();
})();
