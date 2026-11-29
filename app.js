/* KakiBudget: a static spending tracker app with no server and no database.
 * Data lives in this browser's localStorage; Back up / Import move it as a JSON file.
 * Optionally it syncs with a Google Sheet through the Apps Script in google-apps-script/Code.gs.
 * An entry's date may be "YYYY-MM-DD", "YYYY-MM" (month only) or "YYYY" (year only).
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'house-spending-tracker.v1';
  const SYNC_KEY = 'house-spending-tracker.sync';   // { url, key } of the Google Sheet web app
  const QUEUE_KEY = 'house-spending-tracker.queue'; // changes not yet sent to the sheet
  const DEFAULT_CATEGORIES = ['Electricity', 'Water', 'Internet (Unifi)', 'Astro', 'Coway', 'Phone (Hotlink)',
    'Grocery', 'Food ordering', '家用', 'Supplements', 'Medical', 'Transport', 'Other'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const $ = (id) => document.getElementById(id);
  const money = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rm = (n) => 'RM ' + money.format(n);
  const round2 = (n) => Math.round(n * 100) / 100;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  // ---------- state ----------
  let data = load();
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let selected = todayKey; // "YYYY-MM"

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (raw && Array.isArray(raw.entries)) return normalise(raw);
    } catch (e) { /* fall through to empty */ }
    return { entries: [], funds: [] };
  }
  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }

  // lenient = skip bad rows instead of failing (used for rows typed straight into the Google Sheet).
  function normalise(raw, lenient) {
    const list = Array.isArray(raw) ? raw : raw.entries;
    if (!Array.isArray(list)) throw new Error('No "entries" list found in the file.');
    const skipped = [];
    const entries = list.map((e) => {
      const date = String(e.date ?? '').trim();
      const amount = Number(e.amount);
      const bad = !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(date) ? `date "${date}"` : !Number.isFinite(amount) ? `amount "${e.amount}"` : '';
      if (bad) {
        if (lenient) { skipped.push(`${e.description || e.category || 'row'}: bad ${bad}`); return null; }
        throw new Error(`Bad ${bad} in file.`);
      }
      return {
        id: e.id || newId(), date, amount: round2(amount),
        category: String(e.category || 'Other').trim(),
        description: String(e.description || '').trim(),
        note: String(e.note || '').trim(),
      };
    }).filter(Boolean);
    const funds = (Array.isArray(raw.funds) ? raw.funds : []).map((f) => ({
      id: f.id || newId(), description: String(f.description || 'Funds'), amount: round2(Number(f.amount) || 0),
    }));
    if (lenient) normalise.skipped = skipped;
    return { entries, funds };
  }

  // ---------- Google Sheet sync ----------
  // Every change is applied locally first, then queued and sent to the sheet.
  // The sheet answers each request with its full data, which then replaces the local copy,
  // so edits made directly in the sheet show up here too.
  let sync = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
  let queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  let syncing = false;
  let syncState = { text: '', kind: '' };
  const saveQueue = () => localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));

  async function api(body, conf = sync) {
    const res = await fetch(conf.url, {
      method: 'POST',
      // text/plain keeps this a "simple" request, so the browser sends no CORS preflight (Apps Script can't answer one).
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key: conf.key }),
    });
    let out;
    try { out = await res.json(); } catch (e) { throw new Error('The link did not answer like the tracker script. Check the web app link and that access is set to "Anyone".'); }
    if (!out.ok) throw Object.assign(new Error(out.error || 'Sync failed'), { fatal: true });
    return out;
  }

  function queueOp(op) {
    if (!sync) return;
    if (op.action === 'replace') queue = []; // a full replace supersedes anything still waiting
    queue.push(op); saveQueue(); flush();
  }

  function applyRemote(out) {
    data = normalise(out, true); save();
    const skipped = normalise.skipped || [];
    setSync(skipped.length ? `Synced · ${skipped.length} sheet row(s) skipped` : `Synced ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      skipped.length ? 'warn' : 'ok', skipped.join('\n'));
    render();
  }

  async function flush() {
    if (!sync || syncing) return;
    syncing = true; setSync('Syncing…', 'busy');
    try {
      for (;;) {
        let out = null;
        while (queue.length) { out = await api(queue[0]); queue.shift(); saveQueue(); }
        if (!out) out = await api({ action: 'list' });
        if (queue.length) continue; // a change was made meanwhile: send it before trusting the sheet's copy
        applyRemote(out); break;
      }
    } catch (err) {
      setSync(queue.length ? `Not synced · ${queue.length} change(s) waiting` : 'Sheet not reachable', 'warn', err.message);
    } finally { syncing = false; }
  }

  function setSync(text, kind, detail) {
    syncState = { text, kind };
    const btn = $('syncBtn');
    btn.textContent = sync ? (kind === 'warn' ? '⚠ ' : '☁ ') + text : '☁ Connect Google Sheet';
    btn.className = 'ghost-btn sync-' + (sync ? kind : 'off');
    btn.title = detail || '';
    $('syncStatus').textContent = sync ? text + (detail ? ` (${detail})` : '') : 'Not connected. Data is kept in this browser only.';
  }

  // ---------- date helpers ----------
  const monthOf = (e) => (e.date.length >= 7 ? e.date.slice(0, 7) : null);
  const yearOf = (e) => e.date.slice(0, 4);
  const monthLabel = (key, long) => {
    const [y, m] = key.split('-').map(Number);
    return long ? new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }) : `${MONTHS[m - 1]} ${String(y).slice(2)}`;
  };
  const shiftMonth = (key, delta) => {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const displayDate = (e) => {
    if (e.date.length === 10) { const [, m, d] = e.date.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]}`; }
    if (e.date.length === 7) return monthLabel(e.date) + ' · no day';
    return e.date + ' · no month';
  };
  const sortByDateDesc = (a, b) => b.date.localeCompare(a.date) || b.amount - a.amount;
  const sum = (list) => round2(list.reduce((t, e) => t + e.amount, 0));

  // ---------- rendering ----------
  function render() {
    const entries = data.entries;
    $('emptyBanner').hidden = entries.length > 0;
    $('monthPicker').value = selected;

    const monthEntries = entries.filter((e) => monthOf(e) === selected).sort(sortByDateDesc);
    const monthTotal = sum(monthEntries);
    const prevKey = shiftMonth(selected, -1);
    const prevTotal = sum(entries.filter((e) => monthOf(e) === prevKey));
    const year = selected.slice(0, 4);
    const yearEntries = entries.filter((e) => yearOf(e) === year);
    const allTotal = sum(entries);

    // Summary cards
    const isCurrent = selected === todayKey;
    $('lblMonth').textContent = isCurrent ? `This month · ${monthLabel(selected, true)}` : monthLabel(selected, true);
    $('sumMonth').textContent = rm(monthTotal);
    if (prevTotal > 0) {
      const diff = round2(monthTotal - prevTotal);
      const pct = Math.round((diff / prevTotal) * 100);
      $('sumMonthDelta').textContent = `${diff >= 0 ? '▲' : '▼'} ${rm(Math.abs(diff))} (${Math.abs(pct)}%) vs ${monthLabel(prevKey, true)}`;
    } else {
      $('sumMonthDelta').textContent = `${monthEntries.length} expense${monthEntries.length === 1 ? '' : 's'}`;
    }
    $('lblYear').textContent = `${year} total`;
    $('sumYear').textContent = rm(sum(yearEntries));
    const undatedInYear = yearEntries.filter((e) => !monthOf(e));
    $('sumYearSub').textContent = `${yearEntries.length} expenses` + (undatedInYear.length ? ` · incl. ${rm(sum(undatedInYear))} without a month` : '');
    $('sumAll').textContent = rm(allTotal);
    const months = [...new Set(entries.map(monthOf).filter(Boolean))].sort();
    $('sumAllSub').textContent = entries.length ? `${entries.length} expenses since ${months[0] ? monthLabel(months[0], true) : yearOf(entries[0])}` : 'No expenses yet';
    // Average over every calendar month from the first recorded month up to now (empty months count as 0).
    if (months.length) {
      const last = months[months.length - 1] > todayKey ? months[months.length - 1] : todayKey;
      let span = 0; for (let k = months[0]; k <= last; k = shiftMonth(k, 1)) span++;
      const monthDated = sum(entries.filter(monthOf));
      $('sumAvg').textContent = rm(monthDated / span);
      $('sumAvgSub').textContent = `over ${span} months · excludes items without a month`;
    } else { $('sumAvg').textContent = rm(0); $('sumAvgSub').textContent = ''; }

    // Month table + category bars
    $('entriesTitle').textContent = `Expenses · ${monthLabel(selected, true)}`;
    $('catTitle').textContent = `By category · ${monthLabel(selected, true)}`;
    $('monthRows').innerHTML = monthEntries.length
      ? monthEntries.map((e) => rowHtml(e)).join('')
      : `<tr class="empty"><td colspan="5">Nothing recorded for ${esc(monthLabel(selected, true))} yet.</td></tr>`;
    $('monthFoot').textContent = rm(monthTotal);
    $('monthCats').innerHTML = barsHtml(groupBy(monthEntries, (e) => e.category), monthTotal) || '<p class="hint">No spending this month.</p>';

    renderTrend();

    // Totals by year
    const years = groupBy(entries, yearOf).sort((a, b) => b.key.localeCompare(a.key));
    $('yearRows').innerHTML = years.map(({ key, total, items }) => {
      const ms = new Set(items.map(monthOf).filter(Boolean)).size;
      const monthDated = sum(items.filter(monthOf));
      return `<tr><td>${esc(key)}</td><td class="num">${ms}</td><td class="num">${ms ? rm(monthDated / ms) : '–'}</td><td class="num">${rm(total)}</td></tr>`;
    }).join('') || '<tr class="empty"><td colspan="4">No data</td></tr>';
    $('yearFoot').textContent = rm(allTotal);

    $('allCats').innerHTML = barsHtml(groupBy(entries, (e) => e.category), allTotal) || '<p class="hint">No data yet.</p>';

    // Funds
    $('fundList').innerHTML = data.funds.map((f) => `<li><span>${esc(f.description)}</span><span>${rm(f.amount)}
      <span class="row-actions"><button data-del-fund="${esc(f.id)}" aria-label="Delete">✕</button></span></span></li>`).join('')
      || '<li class="hint">No funds recorded.</li>';
    $('fundTotal').textContent = rm(sum(data.funds));

    // Categories for the form and the filter
    const cats = [...new Set([...entries.map((e) => e.category), ...DEFAULT_CATEGORIES])].sort((a, b) => a.localeCompare(b));
    $('categoryList').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
    const filterVal = $('catFilter').value;
    $('catFilter').innerHTML = '<option value="">All categories</option>' +
      [...new Set(entries.map((e) => e.category))].sort().map((c) => `<option${c === filterVal ? ' selected' : ''}>${esc(c)}</option>`).join('');

    renderAll();
  }

  function rowHtml(e, withYear) {
    return `<tr>
      <td class="date">${esc(withYear ? fullDate(e) : displayDate(e))}</td>
      <td><span class="tag">${esc(e.category)}</span></td>
      <td>${esc(e.description)}${e.note ? `<span class="note">${esc(e.note)}</span>` : ''}</td>
      <td class="num">${rm(e.amount)}</td>
      <td class="row-actions"><button data-edit="${esc(e.id)}" aria-label="Edit">✎</button><button data-del="${esc(e.id)}" aria-label="Delete">✕</button></td>
    </tr>`;
  }

  function groupBy(list, keyFn) {
    const map = new Map();
    list.forEach((e) => { const k = keyFn(e); if (!map.has(k)) map.set(k, []); map.get(k).push(e); });
    return [...map].map(([key, items]) => ({ key, items, total: sum(items) })).sort((a, b) => b.total - a.total);
  }

  function barsHtml(groups, total) {
    if (!groups.length || total <= 0) return '';
    const max = groups[0].total;
    return groups.map((g) => `<div class="bar-row" title="${esc(g.key)}: ${rm(g.total)}">
      <span class="name">${esc(g.key)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(g.total / max) * 100}%;display:block"></span></span>
      <span class="amt">${rm(g.total)}<span class="pct">${Math.round((g.total / total) * 100)}%</span></span>
    </div>`).join('');
  }

  function renderTrend() {
    const keys = []; for (let i = 11; i >= 0; i--) keys.push(shiftMonth(selected, -i));
    const totals = keys.map((k) => sum(data.entries.filter((e) => monthOf(e) === k)));
    const max = Math.max(...totals, 1);
    $('trend').innerHTML = keys.map((k, i) => `<button class="col${k === selected ? ' active' : ''}" data-month="${k}" title="${monthLabel(k, true)}: ${rm(totals[i])}">
      <span class="bar" style="height:${(totals[i] / max) * 100}%">${totals[i] ? `<span class="val">${money.format(Math.round(totals[i]))}</span>` : ''}</span>
      <span class="lbl">${monthLabel(k)}</span></button>`).join('');
  }

  function renderAll() {
    const q = $('search').value.trim().toLowerCase();
    const cat = $('catFilter').value;
    const list = data.entries.filter((e) => (!cat || e.category === cat) &&
      (!q || `${e.description} ${e.note} ${e.category} ${e.date}`.toLowerCase().includes(q))).sort(sortByDateDesc);
    $('allRows').innerHTML = list.map((e) => rowHtml(e, true)).join('')
      || '<tr class="empty"><td colspan="5">No matching expenses.</td></tr>';
    $('searchSum').textContent = `${list.length} expenses · ${rm(sum(list))}`;
  }
  const fullDate = (e) => (e.date.length === 10 ? `${displayDate(e)} ${e.date.slice(0, 4)}` : displayDate(e));

  // ---------- form ----------
  function defaultDate() {
    if (selected === todayKey) return `${todayKey}-${String(now.getDate()).padStart(2, '0')}`;
    return `${selected}-01`;
  }
  function resetForm() {
    $('entryForm').reset();
    $('editId').value = '';
    $('fDate').value = defaultDate();
    $('fDate').required = true;
    $('saveBtn').textContent = 'Add expense';
    $('cancelEdit').hidden = true;
    $('dateHint').textContent = '';
  }
  function startEdit(id) {
    const e = data.entries.find((x) => x.id === id); if (!e) return;
    $('editId').value = e.id;
    $('fCategory').value = e.category;
    $('fDesc').value = e.description;
    $('fAmount').value = e.amount;
    $('fNote').value = e.note;
    if (e.date.length === 10) { $('fDate').value = e.date; $('fDate').required = true; $('dateHint').textContent = ''; }
    else { $('fDate').value = ''; $('fDate').required = false; $('dateHint').textContent = `Saved as "${displayDate(e)}". Leave the date blank to keep it.`; }
    $('saveBtn').textContent = 'Save changes';
    $('cancelEdit').hidden = false;
    $('entryForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('fAmount').focus();
  }

  $('entryForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const id = $('editId').value;
    const existing = id && data.entries.find((x) => x.id === id);
    const date = $('fDate').value || (existing ? existing.date : '');
    const amount = round2(Number($('fAmount').value));
    if (!date || !Number.isFinite(amount) || amount < 0) return;
    const entry = {
      id: id || newId(), date, amount,
      category: $('fCategory').value.trim() || 'Other',
      description: $('fDesc').value.trim(),
      note: $('fNote').value.trim(),
    };
    if (existing) Object.assign(existing, entry); else data.entries.push(entry);
    save(); queueOp({ action: 'put', entry });
    if (monthOf(entry) && monthOf(entry) !== selected) selected = monthOf(entry);
    resetForm(); render();
  });
  $('cancelEdit').addEventListener('click', resetForm);

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.edit) startEdit(t.dataset.edit);
    else if (t.dataset.del) {
      const e = data.entries.find((x) => x.id === t.dataset.del);
      if (e && confirm(`Delete "${e.description || e.category}" (${rm(e.amount)})?`)) {
        data.entries = data.entries.filter((x) => x !== e); save(); render();
        queueOp({ action: 'del', id: e.id });
      }
    } else if (t.dataset.delFund) {
      data.funds = data.funds.filter((f) => f.id !== t.dataset.delFund); save(); render();
      queueOp({ action: 'delFund', id: t.dataset.delFund });
    } else if (t.dataset.month) { selected = t.dataset.month; resetForm(); render(); }
  });

  $('fundForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fund = { id: newId(), description: $('fundDesc').value.trim(), amount: round2(Number($('fundAmount').value)) };
    data.funds.push(fund);
    save(); ev.target.reset(); render();
    queueOp({ action: 'putFund', fund });
  });

  // ---------- month navigation ----------
  const go = (key) => { if (key) { selected = key; resetForm(); render(); } };
  $('prevMonth').addEventListener('click', () => go(shiftMonth(selected, -1)));
  $('nextMonth').addEventListener('click', () => go(shiftMonth(selected, 1)));
  $('thisMonth').addEventListener('click', () => go(todayKey));
  $('monthPicker').addEventListener('change', (ev) => go(ev.target.value));
  $('search').addEventListener('input', renderAll);
  $('catFilter').addEventListener('change', renderAll);

  // ---------- import / export ----------
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);

  $('exportJson').addEventListener('click', () => {
    download(`kakibudget-backup-${stamp()}.json`,
      JSON.stringify({ app: 'kakibudget', version: 1, exported: new Date().toISOString(), ...data }, null, 1), 'application/json');
  });
  $('exportCsv').addEventListener('click', () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Date', 'Category', 'Description', 'Amount (RM)', 'Note'].map(q).join(',')]
      .concat([...data.entries].sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.category, e.description, e.amount.toFixed(2), e.note].map(q).join(',')));
    download(`kakibudget-${stamp()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  });
  $('importJson').addEventListener('change', async (ev) => {
    const file = ev.target.files[0]; ev.target.value = '';
    if (!file) return;
    try {
      const incoming = normalise(JSON.parse(await file.text()));
      const msg = data.entries.length
        ? `Replace your current ${data.entries.length} expenses with ${incoming.entries.length} from "${file.name}"?` +
          (sync ? '\n\nThis also replaces everything in your Google Sheet.' : '') +
          '\n\nTip: press Back up first if you want to keep the current data.'
        : `Load ${incoming.entries.length} expenses from "${file.name}"?`;
      if (!confirm(msg)) return;
      data = incoming; save(); resetForm(); render();
      queueOp({ action: 'replace', entries: data.entries, funds: data.funds });
    } catch (err) { alert('Could not import that file: ' + err.message); }
  });
  $('resetAll').addEventListener('click', () => {
    const where = sync ? 'in this browser AND in your Google Sheet' : 'stored in this browser';
    if (confirm(`Delete ALL expenses and funds ${where}? This cannot be undone unless you have a backup.`)) {
      data = { entries: [], funds: [] }; save(); resetForm(); render();
      queueOp({ action: 'replace', entries: [], funds: [] });
    }
  });

  // ---------- Google Sheet settings dialog ----------
  const dlg = $('syncDialog');
  function openSync() {
    $('sUrl').value = sync?.url || ''; $('sKey').value = sync?.key || '';
    $('sChoice').hidden = true; $('sMsg').textContent = '';
    $('sDisconnect').hidden = !sync; $('sSyncNow').hidden = !sync;
    dlg.showModal();
  }
  $('syncBtn').addEventListener('click', openSync);
  $('sClose').addEventListener('click', () => dlg.close());
  $('sSyncNow').addEventListener('click', () => { flush(); dlg.close(); });
  $('sDisconnect').addEventListener('click', () => {
    if (!confirm('Stop syncing with the Google Sheet? Your data stays in this browser and in the sheet.')) return;
    sync = null; queue = []; localStorage.removeItem(SYNC_KEY); saveQueue(); setSync(); dlg.close();
  });

  let pending = null; // { conf, remote } while asking which copy to keep
  $('syncForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const conf = { url: $('sUrl').value.trim(), key: $('sKey').value.trim() };
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(conf.url)) { $('sMsg').textContent = 'The link should start with https://script.google.com/'; return; }
    $('sMsg').textContent = 'Checking…';
    try {
      const remote = await api({ action: 'list' }, conf);
      const n = remote.entries.length, local = data.entries.length;
      if (n && local) {
        pending = { conf, remote };
        $('sChoiceText').textContent = `Connected. The Google Sheet has ${n} expenses and this browser has ${local}. Which copy should both use from now on?`;
        $('sChoice').hidden = false; $('sMsg').textContent = '';
        return;
      }
      finishConnect(conf, n ? 'sheet' : 'browser', remote);
    } catch (err) { $('sMsg').textContent = 'Could not connect: ' + err.message; }
  });
  $('sUseSheet').addEventListener('click', () => finishConnect(pending.conf, 'sheet', pending.remote));
  $('sUseBrowser').addEventListener('click', () => {
    if (confirm('Replace everything in the Google Sheet with the data in this browser?')) finishConnect(pending.conf, 'browser');
  });
  function finishConnect(conf, keep, remote) {
    sync = conf; localStorage.setItem(SYNC_KEY, JSON.stringify(sync));
    queue = []; saveQueue(); pending = null; dlg.close();
    if (keep === 'sheet') applyRemote(remote);
    else queueOp({ action: 'replace', entries: data.entries, funds: data.funds });
  }

  // Pull the sheet's latest when the page opens, comes back into view, or the network returns.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });
  window.addEventListener('online', flush);

  resetForm();
  render();
  setSync('Connecting…', 'busy');
  flush();
})();
