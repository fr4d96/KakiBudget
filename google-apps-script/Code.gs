/**
 * KakiBudget: Google Sheet sync.
 *
 * Paste this whole file into Extensions → Apps Script of your Google Sheet, then
 * Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Every request must carry the secret key: see the "KakiBudget" menu in the sheet.
 *
 * The sheet keeps two tabs: "Expenses" and "Funds". You can edit them directly;
 * the app picks up the changes the next time it syncs.
 */

var ENTRY_TAB = 'Expenses';
var FUND_TAB = 'Funds';
var ENTRY_HEADERS = ['id', 'date', 'category', 'description', 'amount', 'note'];
var FUND_HEADERS = ['id', 'description', 'amount'];
var KEY_PROP = 'SECRET_KEY';

// ---------- menu in the sheet ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('KakiBudget')
    .addItem('Show secret key', 'showSecretKey')
    .addItem('Make a new secret key', 'makeNewSecretKey')
    .addToUi();
}

function showSecretKey() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty(KEY_PROP);
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty(KEY_PROP, key);
  }
  readTable_(ENTRY_TAB, ENTRY_HEADERS); // creates the tabs on first run
  readTable_(FUND_TAB, FUND_HEADERS);
  SpreadsheetApp.getUi().alert('KakiBudget secret key',
    'Paste this into the app\'s "Google Sheet" settings:\n\n' + key +
    '\n\nKeep it private: anyone with this key and the web app link can read and change your data.',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

function makeNewSecretKey() {
  PropertiesService.getScriptProperties().deleteProperty(KEY_PROP);
  showSecretKey();
}

// ---------- web app ----------
function doGet() {
  return ContentService.createTextOutput('KakiBudget sync is running. The app talks to this link with POST requests.');
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }

  var key = PropertiesService.getScriptProperties().getProperty(KEY_PROP);
  if (!key) return json_({ ok: false, error: 'No secret key yet. In the sheet, open KakiBudget → Show secret key.' });
  if (req.key !== key) return json_({ ok: false, error: 'Wrong secret key' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var entries = readTable_(ENTRY_TAB, ENTRY_HEADERS);
    var funds = readTable_(FUND_TAB, FUND_HEADERS);
    var changedEntries = false, changedFunds = false;

    switch (req.action) {
      case 'list':
        break;
      case 'put':
        upsert_(entries, cleanEntry_(req.entry)); changedEntries = true; break;
      case 'del':
        entries = entries.filter(function (r) { return r.id !== req.id; }); changedEntries = true; break;
      case 'putFund':
        upsert_(funds, cleanFund_(req.fund)); changedFunds = true; break;
      case 'delFund':
        funds = funds.filter(function (r) { return r.id !== req.id; }); changedFunds = true; break;
      case 'replace':
        entries = (req.entries || []).map(cleanEntry_);
        funds = (req.funds || []).map(cleanFund_);
        changedEntries = changedFunds = true; break;
      default:
        return json_({ ok: false, error: 'Unknown action: ' + req.action });
    }
    if (changedEntries) writeTable_(ENTRY_TAB, ENTRY_HEADERS, entries);
    if (changedFunds) writeTable_(FUND_TAB, FUND_HEADERS, funds);
    return json_({ ok: true, entries: entries, funds: funds });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ---------- helpers ----------
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function upsert_(list, row) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === row.id) { list[i] = row; return; }
  }
  list.push(row);
}

function cleanEntry_(e) {
  e = e || {};
  return {
    id: String(e.id || Utilities.getUuid()),
    date: cleanDate_(e.date),
    category: String(e.category || 'Other').trim(),
    description: String(e.description || '').trim(),
    amount: cleanAmount_(e.amount),
    note: String(e.note || '').trim()
  };
}

function cleanFund_(f) {
  f = f || {};
  return { id: String(f.id || Utilities.getUuid()), description: String(f.description || 'Funds').trim(), amount: cleanAmount_(f.amount) };
}

function cleanAmount_(v) {
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  var n = Number(String(v || '').replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/** Dates are kept as text: "YYYY-MM-DD", "YYYY-MM" (month only) or "YYYY" (year only). */
function cleanDate_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(v == null ? '' : v).trim();
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // 29/11/2026 typed by hand (day first)
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s;
}

/** Reads a tab into objects. Creates the tab if missing, and gives an id to rows typed in by hand. */
function readTable_(name, headers) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    writeTable_(name, headers, []);
    return [];
  }
  var values = sheet.getDataRange().getValues();
  if (values.length < 1) return [];
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var rows = [], missingId = false;
  for (var r = 1; r < values.length; r++) {
    var obj = {}, blank = true;
    headers.forEach(function (h) {
      var c = head.indexOf(h);
      var v = c >= 0 ? values[r][c] : '';
      if (v !== '' && v !== null) blank = false;
      obj[h] = v;
    });
    if (blank) continue;
    if (!obj.id) { obj.id = Utilities.getUuid(); missingId = true; }
    rows.push(headers === ENTRY_HEADERS ? cleanEntry_(obj) : cleanFund_(obj));
  }
  if (missingId) writeTable_(name, headers, rows);
  return rows;
}

function writeTable_(name, headers, rows) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(name);
  sheet.clearContents();
  var height = Math.max(rows.length + 1, 2);
  // Text format first, so "2025-08" or "2025" are not turned into dates or numbers.
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), height), headers.length).setNumberFormat('@');
  var amountCol = headers.indexOf('amount') + 1;
  sheet.getRange(2, amountCol, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('#,##0.00');
  var out = [headers].concat(rows.map(function (r) { return headers.map(function (h) { return r[h] == null ? '' : r[h]; }); }));
  sheet.getRange(1, 1, out.length, headers.length).setValues(out);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}
