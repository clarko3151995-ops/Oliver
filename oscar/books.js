// Oscar app: the books (redesign Phases 3–9, 2026-12-11). Loaded after the page's own script and uses its helpers:
// $, store, call, toast, money, num, go, page, cur, fill, sheetMode, closeSheet, lists, cats, showPin and the *_KEY names.
// Transactions (Phase 3), filters (4), Dashboard and budget (5), Reports (6), users (7), income and clients (8), 1099s (9).
// Oscar's script (v13) checks every request against the PIN's role; hiding things here is only for a tidy screen.

const NOF = { type: '', user: '', from: '', to: '', min: '', max: '', vendor: '', ecat: '', pay: '', icat: '', client: '', receipt: '', review: '', tax: '' };
const CARD_RE = /card|paypal|venmo|cash ?app|square|stripe|apple pay|google pay|payment app/i; // reported on Form 1099-K, not 1099-NEC
let books = null, booksAt = '', booksState = 'idle', booksErr = '', stale = true;
let settings = null, settingsErr = '', people = null;
let txAll = false, txQuery = '', txF = null;
let dashView = 'summary', dashFull = false, sumF = null;
let repOpen = null, repView = 'simple';
let tenYear = new Date().getFullYear() - (new Date().getMonth() === 0 ? 1 : 0); // in January the 1099s are for last year

const role = () => store.get(ROLE_KEY) || 'Owner';
const isMgr = () => role() !== 'User';
const me = () => (store.get(CUSTOMER_KEY) || '') + '|' + (store.get(PERSON_KEY) || '');
const loadJ = (k, d) => { try { const v = JSON.parse(store.get(k) || 'null'); return v === null ? d : v; } catch (e) { return d; } };
const saveJ = (k, v) => store.set(k, JSON.stringify(v));
const round2 = (n) => Math.round(n * 100) / 100;
const uniq = (a) => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));

// ---------- building the screen (textContent only, so nothing typed can inject HTML) ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'hidden', 'disabled', 'selected'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const spinner = (text) => h('p', { class: 'state', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), text);
const field = (label, input) => { const id = 'f' + Math.random().toString(36).slice(2, 9); input.id = id; return h('div', { class: 'field' }, h('label', { for: id, text: label }), input); };
function select(options, value, onchange) {
  const s = h('select', { onchange: () => onchange(s.value) });
  options.forEach(([v, t]) => s.append(new Option(t, v, false, v === value)));
  return s;
}
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- dates ----------
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => iso(new Date());
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const asDate = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) || 1);
const monthName = (ym) => asDate(ym + '-01').toLocaleDateString([], { month: 'long', year: 'numeric' });
const monthRange = (ym) => ({ from: ym + '-01', to: iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0)) });
const niceDay = (s) => s ? asDate(s).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: s.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }) : 'No date';
const shortDay = (s) => s ? asDate(s).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';

// ---------- talking to Oscar ----------
async function api(fields) {
  let r;
  try { r = await call(Object.assign({ pin: store.get(PIN_KEY) }, fields)); }
  catch (e) { throw new Error(navigator.onLine ? 'Couldn\'t reach Oscar. Try again in a minute.' : 'No signal. Try again when you have it.'); }
  if (r.pin === false) { store.set(PIN_KEY, null); showPin(true); throw new Error('Your PIN stopped working. Type it again.'); }
  if (!r.ok) throw new Error(r.error || 'Oscar couldn\'t do that just now.');
  return r;
}

function cachedBooks() {
  const c = loadJ(BOOKS_KEY, null);
  if (c && c.who === me()) { books = c.txns; booksAt = c.at; }
}
async function loadBooks() {
  if (booksState === 'loading' || !store.get(PIN_KEY)) return;
  if (!navigator.onLine) { booksState = books ? 'ready' : 'offline'; redraw(); return; }
  booksState = 'loading'; redraw();
  try {
    const r = await api({ action: 'list' });
    books = r.txns || []; booksAt = new Date().toISOString(); stale = false; booksState = 'ready';
    try { saveJ(BOOKS_KEY, { at: booksAt, who: me(), txns: books }); } catch (e) { /* too big for this device: it just won't show offline */ }
  } catch (e) {
    booksErr = e.message; booksState = books ? 'ready' : 'error';
    if (books) toast(e.message, true);
  }
  redraw();
}
async function loadSettings() {
  if (!isMgr() || !navigator.onLine || loadSettings.busy) return;
  loadSettings.busy = true; settingsErr = '';
  try { const r = await api({ action: 'settings' }); settings = r; keepLists(r); }
  catch (e) { settingsErr = e.message; }
  finally { loadSettings.busy = false; }
  redraw();
}
function keepLists(r) {
  const l = lists();
  ['payment_methods', 'income_categories', 'clients', 'nondeductible'].forEach((k) => { if (r[k]) l[k] = r[k]; });
  store.set(LISTS_KEY, JSON.stringify(l));
}
async function loadUsers() {
  if (loadUsers.busy) return;
  loadUsers.busy = true;
  try { people = (await api({ action: 'users' })).users; } catch (e) { people = { error: e.message }; }
  finally { loadUsers.busy = false; }
  redraw();
}

// hooks the page's own script calls
function booksChanged() { stale = true; if (['transactions', 'dashboard', 'reports'].includes(page)) loadBooks(); }
function booksSignedOut() { books = null; settings = null; people = null; txF = null; sumF = null; repOpen = null; stale = true; if (typeof ownerSignedOut === 'function') ownerSignedOut(); }
function onPage(name) {
  if (name !== 'reports') repOpen = null;
  if (name !== 'dashboard') dashFull = false;
  redraw();
  if (['transactions', 'dashboard', 'reports'].includes(name) && (stale || !books)) loadBooks();
  if (['settings', 'dashboard'].includes(name) && isMgr() && !settings) loadSettings();
  if (name === 'settings' && isMgr() && !people) loadUsers();
}
function redraw() {
  if (page === 'transactions') drawTx();
  else if (page === 'dashboard') drawDash();
  else if (page === 'reports') drawReports();
  else if (page === 'settings') drawSettings();
  if (typeof acctRedraw === 'function') acctRedraw(); // acct.js: the accountant's own pages
}

function stateLine() {
  if (!books) {
    if (booksState === 'error') return h('div', { class: 'card' }, h('p', { class: 'msg error', text: booksErr }), h('button', { type: 'button', class: 'mini', onclick: loadBooks, text: 'Try again' }));
    if (booksState === 'offline' || !navigator.onLine) return h('p', { class: 'state', text: 'No signal. Your transactions show once you\'re back online.' });
    return spinner('Getting your transactions…');
  }
  if (!navigator.onLine) return h('p', { class: 'state', text: 'No signal: showing what this device saw ' + new Date(booksAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.' });
  return null;
}

// ---------- filters (Phase 4): one panel for Transactions, See All Transactions, View Full Summary and Reports ----------
function matches(t, F, q) {
  if (F.type && t.type !== F.type) return false;
  if (F.user && t.user !== F.user) return false;
  if (F.from && t.date < F.from) return false;
  if (F.to && t.date > F.to) return false;
  if (F.min !== '' && F.min !== undefined && t.amount < Number(F.min)) return false;
  if (F.max !== '' && F.max !== undefined && t.amount > Number(F.max)) return false;
  if (F.vendor && !(t.type === 'Expense' && t.party === F.vendor)) return false;
  if (F.ecat && !(t.type === 'Expense' && t.cats && t.cats[F.ecat] !== undefined)) return false;
  if (F.pay && t.payment !== F.pay) return false;
  if (F.icat && !(t.type === 'Income' && t.category === F.icat)) return false;
  if (F.client && !(t.type === 'Income' && t.party === F.client)) return false;
  if (F.receipt && (F.receipt === 'has') !== !!t.receipt) return false;
  if (F.review && (F.review === 'yes') !== !!t.reviewed) return false;
  if (F.tax && (F.tax === 'yes' ? t.deductible !== true : t.deductible !== false)) return false;
  if (q) {
    const hay = [t.party, t.category, t.notes, t.payment, t.user, t.amount.toFixed(2), t.cats ? Object.keys(t.cats).join(' ') : ''].join(' ').toLowerCase();
    if (!q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}
const fCount = (F) => Object.keys(NOF).filter((k) => F[k] !== '' && F[k] !== undefined && F[k] !== null).length;
function fWords(F) {
  const w = [];
  if (F.type) w.push(F.type);
  if (F.from || F.to) w.push((F.from ? shortDay(F.from) : 'start') + ' – ' + (F.to ? shortDay(F.to) : 'today'));
  ['user', 'vendor', 'ecat', 'pay', 'icat', 'client'].forEach((k) => { if (F[k]) w.push(F[k] === 'Tax' ? 'Sales tax' : F[k]); });
  if (F.min !== '' || F.max !== '') w.push((F.min !== '' ? money(+F.min) : '$0') + ' to ' + (F.max !== '' ? money(+F.max) : 'any'));
  if (F.receipt) w.push(F.receipt === 'has' ? 'Has Receipt' : 'Missing Receipt');
  if (F.review) w.push(F.review === 'yes' ? 'Reviewed' : 'Not Reviewed');
  if (F.tax) w.push(F.tax === 'yes' ? 'Tax Deductible' : 'Non Deductible');
  return w.join(' · ');
}
const fKey = (k) => 'oscarFilter_' + k + '_' + me(); // shortcut: saved on this device for this login; move to the sheet if people switch devices
const defaultF = () => Object.assign({}, NOF, loadJ(fKey('default'), {}));

function openFilters(F0, onApply, title) {
  const F = Object.assign({}, NOF, F0);
  const data = books || [];
  const opt = (list, any) => [['', any || 'Any']].concat(list.map((x) => [x, x === 'Tax' ? 'Sales tax' : x]));
  const pick = (key, label, list, any) => field(label, select(opt(list, any), F[key], (v) => { F[key] = v; }));
  const box = (key, label, type) => field(label, h('input', { type, value: F[key], inputmode: type === 'text' ? 'decimal' : null, placeholder: type === 'text' ? 'Any' : null, oninput: (e) => { F[key] = e.target.value.trim(); } }));
  const saved = loadJ(fKey('custom'), []);
  const nameIn = h('input', { type: 'text', maxlength: 40, placeholder: 'Name (optional)' });
  const asDefault = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: 'fDefault', checked: JSON.stringify(defaultF()) === JSON.stringify(F) && fCount(F) > 0 });
  const users = uniq(data.map((t) => t.user));
  const out = [];
  if (saved.length) {
    out.push(h('div', { class: 'card' }, h('h3', { text: 'Custom Filters' }), h('div', { class: 'chips' }, saved.map((c, i) => h('span', { class: 'chip' },
      h('button', { type: 'button', text: c.name, onclick: () => openFilters(c.F, onApply, title) }),
      h('button', { type: 'button', text: '×', 'aria-label': 'Delete ' + c.name, onclick: () => { if (!confirm('Delete the filter ' + c.name + '?')) return; saved.splice(i, 1); saveJ(fKey('custom'), saved); openFilters(F, onApply, title); } }))))));
  }
  out.push(
    h('div', { class: 'card' }, h('h3', { text: 'General' }),
      isMgr() && users.length > 1 ? pick('user', 'Users', users, 'Everyone') : null,
      h('div', { class: 'opts' }, box('from', 'From', 'date'), box('to', 'To', 'date')),
      h('div', { class: 'opts' }, box('min', 'Amount from', 'text'), box('max', 'Amount to', 'text'))),
    h('div', { class: 'card' }, h('h3', { text: 'Expenses' }),
      pick('vendor', 'Vendor', uniq(data.filter((t) => t.type === 'Expense').map((t) => t.party))),
      pick('ecat', 'Expense Category', uniq(cats().concat(data.flatMap((t) => t.type === 'Expense' && t.cats ? Object.keys(t.cats) : [])))),
      pick('pay', 'Payment Method', uniq(lists().payment_methods.concat(data.map((t) => t.payment))))),
    h('div', { class: 'card' }, h('h3', { text: 'Income' }),
      pick('icat', 'Income Category', uniq(lists().income_categories.concat(data.filter((t) => t.type === 'Income').map((t) => t.category)))),
      pick('client', 'Client', uniq(lists().clients.concat(data.filter((t) => t.type === 'Income').map((t) => t.party))))),
    h('div', { class: 'card' }, h('h3', { text: 'Toggles' }),
      h('div', { class: 'opts' },
        field('Type', select([['', 'Both'], ['Income', 'Income'], ['Expense', 'Expense']], F.type, (v) => { F.type = v; })),
        field('Receipt', select([['', 'Any'], ['has', 'Has Receipt'], ['missing', 'Missing Receipt']], F.receipt, (v) => { F.receipt = v; })),
        field('Review', select([['', 'Any'], ['yes', 'Reviewed'], ['no', 'Not Reviewed']], F.review, (v) => { F.review = v; })),
        field('Tax Deductible', select([['', 'Any'], ['yes', 'Tax Deductible'], ['no', 'Non Deductible']], F.tax, (v) => { F.tax = v; })))),
    h('div', { class: 'card' },
      h('div', { class: 'set-row' }, h('label', { for: 'fDefault', text: 'Save as default' }), asDefault),
      field('Save these as a custom filter', nameIn),
      h('button', { type: 'button', class: 'mini', text: 'Custom Filters', onclick: () => {
        const name = nameIn.value.trim() || 'Custom ' + (saved.length + 1);
        const i = saved.findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
        if (i >= 0) saved[i] = { name, F: Object.assign({}, F) }; else saved.push({ name, F: Object.assign({}, F) });
        saveJ(fKey('custom'), saved); toast('Saved as ' + name + '. It\'s at the top of Filters.'); openFilters(F, onApply, title);
      } })),
    h('button', { type: 'button', class: 'btn', text: 'Apply', onclick: () => {
      if (asDefault.checked) saveJ(fKey('default'), F); else if (JSON.stringify(defaultF()) === JSON.stringify(F)) store.set(fKey('default'), null);
      closePanel(); onApply(F);
    } }),
    h('button', { type: 'button', class: 'btn quiet', text: 'Clear all', onclick: () => openFilters(NOF, onApply, title) }));
  openPanel(title || 'Filters', out);
}

// ---------- the panel ----------
function openPanel(title, kids, backTo) {
  $('panelIn').replaceChildren(
    h('button', { type: 'button', class: 'link back', text: '← Back', onclick: backTo || closePanel }),
    h('h2', { id: 'panelTitle', class: 'sheet-title', text: title }), ...kids.filter(Boolean));
  $('panel').hidden = false; $('panel').scrollTop = 0;
}
function closePanel() { $('panel').hidden = true; $('panelIn').replaceChildren(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('panel').hidden) closePanel(); });

// ---------- Transactions (Phase 3) ----------
function txRow(t) {
  const income = t.type === 'Income';
  const cat = t.category === 'Split' && t.cats ? Object.keys(t.cats).filter((c) => c !== 'Tax').join(', ') : t.category === 'Tax' ? 'Sales tax' : t.category;
  const sub = [cat, t.payment, isMgr() ? t.user : ''].filter(Boolean).join(' · ');
  return h('button', { type: 'button', class: 'tx', onclick: () => openTxn(t.id) },
    h('b', { text: t.party || (income ? 'Income' : 'Receipt') }),
    h('span', { class: 'amt' + (income ? ' in' : ''), text: (income ? '+' : '') + money(t.amount) }),
    h('span', { class: 'sub', text: sub || (income ? 'Income' : 'Expense') }),
    (!t.receipt || !t.reviewed) ? h('span', { class: 'tags' }, !t.receipt ? h('span', { class: 'tag', text: 'Missing receipt' }) : null,
      !t.reviewed ? h('span', { class: 'tag soft', text: 'Not reviewed' }) : null) : null);
}
const newest = (a, b) => b.date.localeCompare(a.date) || 0;
function txGroups(list) {
  const out = []; let day = null;
  list.forEach((t) => { if (t.date !== day) { day = t.date; out.push(h('p', { class: 'tx-day', text: niceDay(day) })); } out.push(txRow(t)); });
  return out;
}
function drawTx() {
  if (!txF) txF = defaultF();
  $('txTitle').textContent = txAll ? 'All Transactions' : 'Transactions';
  $('txBack').hidden = !txAll; $('txAll').hidden = txAll;
  const n = fCount(txF);
  $('txFilter').textContent = n ? 'Filter (' + n + ')' : 'Filter';
  $('txFnote').hidden = !n;
  if (n) $('txFnote').replaceChildren(h('span', { text: 'Filtered: ' + fWords(txF) }), h('button', { type: 'button', class: 'link', text: 'Clear', onclick: () => { txF = Object.assign({}, NOF); drawTx(); } }));
  const from = txAll ? '' : daysAgo(13);
  const list = (books || []).filter((t) => (!from || t.date >= from) && matches(t, txF, txQuery)).sort(newest);
  let body;
  if (!books) body = null;
  else if (!list.length) body = h('p', { class: 'state', text: txQuery || n ? 'Nothing matches. Try other words or clear the filter.' : txAll ? 'Nothing in the books yet. Tap Scan to add a receipt.' : 'Nothing in the last 2 weeks. Tap See All Transactions for older ones, or Scan to add a receipt.' });
  else body = h('div', { class: 'tx-list' }, txGroups(list));
  $('txList').replaceChildren(...[stateLine(), body].filter(Boolean));
}
$('txSearch').addEventListener('input', (e) => { txQuery = e.target.value.trim(); drawTx(); });
$('txFilter').addEventListener('click', () => openFilters(txF, (F) => { txF = F; drawTx(); }));
$('txAll').addEventListener('click', () => { txAll = true; drawTx(); window.scrollTo(0, 0); });
$('txBack').addEventListener('click', () => { txAll = false; drawTx(); window.scrollTo(0, 0); });

// one transaction: its receipt photo, its lines, Reviewed and Tax deductible, and Edit
async function openTxn(id) {
  const t = (books || []).find((x) => x.id === id);
  openPanel(t ? t.party || t.type : 'Transaction', [spinner('Opening it…')]);
  if (!navigator.onLine) { drawTxn({ txn: t, items: [], image: '' }, 'No signal: the photo and lines show once you\'re back online.'); return; }
  try { drawTxn(await api({ action: 'txn', id })); }
  catch (e) { openPanel(t ? t.party : 'Transaction', [h('p', { class: 'msg error', text: e.message }), h('button', { type: 'button', class: 'mini', text: 'Try again', onclick: () => openTxn(id) })]); }
}
function drawTxn(r, note) {
  const t = r.txn, income = t.type === 'Income';
  const kv = [['Type', t.type], ['Date', niceDay(t.date)], ['Amount', money(t.amount)], [income ? 'Client' : 'Vendor', t.party],
    ['Category', t.category === 'Split' ? 'Split: ' + uniq((r.items || []).map((i) => i.category === 'Tax' ? 'Sales tax' : i.category)).join(', ') : t.category === 'Tax' ? 'Sales tax' : t.category], ['Payment method', t.payment || 'Not set'], ['Added by', t.user || 'Not recorded'], ['Notes', t.notes || '–']];
  const pic = r.image ? h('div', { class: 'preview', role: 'button', tabindex: '0', 'aria-label': 'Make the receipt photo bigger or smaller', onclick: (e) => e.currentTarget.classList.toggle('big') },
    h('img', { src: 'data:' + (r.mime || 'image/jpeg') + ';base64,' + r.image, alt: 'The receipt' }))
    : h('p', { class: 'muted', text: t.receipt ? 'The receipt is a file (a PDF, say) that can\'t show here. It\'s in your Receipts folder.' : 'No receipt photo with this one.' });
  const sw = (label, on, key) => {
    const s = h('input', { type: 'checkbox', role: 'switch', class: 'switch', checked: on, onchange: () => quickEdit(t, { [key]: s.checked ? '1' : '0' }, s) });
    s.id = 'sw' + key;
    return h('div', { class: 'set-row' }, h('label', { for: s.id, text: label }), s);
  };
  openPanel(t.party || t.type, [
    note ? h('p', { class: 'state', text: note }) : null,
    pic,
    h('dl', { class: 'kv' }, kv.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
    (r.items || []).length ? h('div', { class: 'card' }, h('h3', { text: 'Lines' }), h('ul', { class: 'bars' }, r.items.map((it) => h('li', {},
      h('div', { class: 'bar-top' }, h('span', { text: it.name }), h('span', { text: money(it.line_total) })),
      h('span', { class: 'muted', text: (it.quantity !== 1 ? it.quantity + ' × ' + money(it.unit_price) + ' · ' : '') + (it.category === 'Tax' ? 'Sales tax' : it.category) }))))) : null,
    h('div', { class: 'card' }, sw('Reviewed', t.reviewed, 'reviewed'), income ? null : sw('Tax deductible', t.deductible !== false, 'deductible')),
    note ? null : h('button', { type: 'button', class: 'btn', text: 'Edit', onclick: () => editTxn(r) }),
    note || typeof askButton !== 'function' ? null : askButton(t), // acct.js: an accountant asks the owner about it
    h('button', { type: 'button', class: 'btn quiet', text: 'Close', onclick: closePanel })]);
}
async function quickEdit(t, fields, sw) {
  sw.disabled = true;
  try {
    const r = await api(Object.assign({ action: 'txnedit', id: t.id }, fields));
    Object.assign(t, r.txn); updateBook(r.txn);
  } catch (e) { sw.checked = !sw.checked; toast(e.message, true); }
  finally { sw.disabled = false; }
}
function updateBook(t) {
  const b = (books || []).find((x) => x.id === t.id);
  if (b) Object.assign(b, t, { cats: b.cats });
  redraw();
}
function editTxn(r) {
  const t = r.txn, income = t.type === 'Income';
  closePanel();
  cur = { id: t.id, kind: income ? 'txninc' : 'txn', image: r.image || '', more: [], show: 0 };
  fill({ type: t.type, vendor: t.party, date: t.date, total: t.amount, category: t.category, payment: t.payment, items: income ? [] : r.items, categories: r.categories }, t.notes);
  sheetMode(income ? 'hand' : 'edit');
}
// Save on an edit (called by the page's form): goes to Oscar at once; a saved transaction can't wait offline
async function saveEdit(id, edits) {
  const msg = (m) => { $('formMsg').textContent = m; $('formMsg').hidden = false; $('formMsg').focus(); };
  if (!navigator.onLine) { msg('No signal. Changes to a transaction in the books need signal. Try again when you have it.'); return; }
  $('saveBtn').disabled = true; $('saveBtn').textContent = 'Saving…';
  try {
    const r = await api(Object.assign({ action: 'txnedit', id }, edits));
    if (r.done === false) { msg(r.message); return; }
    closeSheet(); toast('✓ Saved: ' + r.txn.party + ' ' + money(r.txn.amount)); booksChanged();
  } catch (e) { msg(e.message); }
  finally { $('saveBtn').disabled = false; $('saveBtn').textContent = 'Save'; }
}

// ---------- adding up (Dashboard, Full Summary, Reports) ----------
function totals(list) {
  const o = { inc: 0, exp: 0, byCat: {}, byIncCat: {}, byClient: {} };
  list.forEach((t) => {
    if (t.type === 'Income') {
      o.inc += t.amount;
      o.byIncCat[t.category] = (o.byIncCat[t.category] || 0) + t.amount;
      o.byClient[t.party] = (o.byClient[t.party] || 0) + t.amount;
    } else {
      o.exp += t.amount;
      Object.entries(t.cats || { [t.category]: t.amount }).forEach(([c, v]) => { o.byCat[c] = (o.byCat[c] || 0) + v; });
    }
  });
  o.inc = round2(o.inc); o.exp = round2(o.exp); o.left = round2(o.inc - o.exp);
  return o;
}
const kpis = (o) => h('div', { class: 'kpis' },
  h('div', { class: 'kpi' }, h('span', { text: 'Income' }), h('b', { text: money(o.inc) })),
  h('div', { class: 'kpi' }, h('span', { text: 'Expenses' }), h('b', { text: money(o.exp) })),
  h('div', { class: 'kpi' }, h('span', { text: 'Left' }), h('b', { class: o.left < 0 ? 'neg' : '', text: money(o.left) })));
function barList(title, obj) {
  const rows = Object.entries(obj).map(([k, v]) => [k, round2(v)]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  const max = Math.max(...rows.map(([, v]) => Math.abs(v)));
  return h('div', { class: 'card' }, h('h3', { text: title }), h('ul', { class: 'bars' }, rows.map(([k, v]) => h('li', {},
    h('div', { class: 'bar-top' }, h('span', { text: k === 'Tax' ? 'Sales tax' : k || 'No category' }), h('span', { text: money(v) })),
    h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.max(2, Math.round(Math.abs(v) / max * 100)) + '%' }))))));
}
const notForUsers = (what) => h('div', { class: 'card soon' }, h('p', {}, h('b', { text: what + ' is for the owner and admins' }), 'Your login is for scanning and your own transactions.'));

// ---------- Dashboard: Summary and Budget (Phase 5) ----------
function drawDash() {
  const el = $('dash');
  if (!isMgr()) { el.replaceChildren(notForUsers('The Dashboard')); return; }
  if (dashFull) { drawFullSummary(); return; }
  const ym = today().slice(0, 7);
  const month = (books || []).filter((t) => t.date.slice(0, 7) === ym);
  const o = totals(month);
  const segBtn = (v, t) => h('button', { type: 'button', 'aria-pressed': String(dashView === v), text: t, onclick: () => { dashView = v; drawDash(); } });
  const out = [stateLine(), typeof askCard === 'function' ? askCard() : null, // acct.js: the accountant's questions for the owner
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Dashboard view' }, segBtn('summary', 'Summary'), segBtn('budget', 'Budget'))];
  if (new Date().getMonth() === 0 && settings && (settings.contractors || []).length) {
    out.push(h('p', { class: 'note-1099', text: '1099-NECs for ' + (new Date().getFullYear() - 1) + ' are due January 31. Your list is in Settings, under Contractors and 1099s.' }));
  }
  if (dashView === 'summary') {
    out.push(h('p', { class: 'muted', text: monthName(ym) + ' so far' }), books ? kpis(o) : null,
      books ? barList('Where the money went', o.byCat) : null,
      h('button', { type: 'button', class: 'btn quiet', text: 'View Full Summary', onclick: () => { dashFull = true; drawDash(); window.scrollTo(0, 0); } }));
  } else {
    out.push(h('p', { class: 'muted', text: monthName(ym) + ' against your monthly budget' }));
    if (!settings) out.push(settingsErr ? h('p', { class: 'msg error', text: settingsErr }) : spinner('Getting your budget…'));
    else {
      const budget = settings.budget || [];
      if (!budget.length) out.push(h('p', { class: 'state', text: 'No budget set yet. Set an amount a month for the categories you want to watch.' }));
      else {
        let spentAll = 0, budAll = 0;
        out.push(h('div', { class: 'card' }, h('ul', { class: 'bars' }, budget.map((b) => {
          const spent = round2(o.byCat[b.category] || 0); spentAll += spent; budAll += b.amount;
          const over = spent > b.amount;
          return h('li', {}, h('div', { class: 'bar-top' }, h('span', { text: b.category }), h('span', { text: money(spent) + ' of ' + money(b.amount) })),
            h('div', { class: 'bar' + (over ? ' over' : ''), 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.min(100, Math.round(spent / b.amount * 100)) + '%' })),
            over ? h('span', { class: 'msg error', text: 'Over by ' + money(round2(spent - b.amount)) }) : null);
        }))), h('dl', { class: 'kv' }, h('dt', { text: 'Budgeted categories' }), h('dd', { text: money(round2(spentAll)) + ' of ' + money(round2(budAll)) }),
          h('dt', { text: 'Not in the budget' }), h('dd', { text: money(round2(o.exp - spentAll)) })));
      }
      out.push(h('button', { type: 'button', class: 'btn quiet', text: 'Set Budget', onclick: setBudget }));
    }
  }
  el.replaceChildren(...out.filter(Boolean));
}
function drawFullSummary() {
  if (!sumF) sumF = Object.assign({}, NOF, monthRange(today().slice(0, 7)));
  const list = (books || []).filter((t) => matches(t, sumF, ''));
  const o = totals(list);
  $('dash').replaceChildren(...[
    h('button', { type: 'button', class: 'link back', text: '← Dashboard', onclick: () => { dashFull = false; drawDash(); } }),
    h('h3', { text: 'Full Summary' }),
    h('div', { class: 'tools' }, h('p', { class: 'fnote', text: fWords(sumF) || 'Everything' }),
      h('button', { type: 'button', class: 'mini', text: 'Filter', onclick: () => openFilters(sumF, (F) => { sumF = F; drawDash(); }) })),
    stateLine(), books ? kpis(o) : null,
    books && !list.length ? h('p', { class: 'state', text: 'Nothing in the books for these filters.' }) : null,
    barList('Expenses by category', o.byCat), barList('Income by category', o.byIncCat), barList('Income by client', o.byClient)].filter(Boolean));
}
function setBudget() {
  const have = {};
  (settings.budget || []).forEach((b) => { have[b.category] = b.amount; });
  const rows = uniq(cats().concat(Object.keys(have))).map((c) => ({ c, input: h('input', { type: 'text', inputmode: 'decimal', placeholder: '0.00', value: have[c] ? have[c].toFixed(2) : '', 'aria-label': c + ' a month' }) }));
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('Set Budget', [
    h('p', { class: 'muted', text: 'An amount a month for each category you want to watch. Leave the rest blank.' }),
    rows.length ? h('ul', { class: 'edit-list' }, rows.map((r) => h('li', {}, h('span', { class: 'lbl', text: r.c }), r.input))) : h('p', { class: 'state', text: 'Scan a receipt first, so Oscar can send your categories.' }),
    msg,
    h('button', { type: 'button', class: 'btn', text: 'Save', onclick: async (e) => {
      const bad = rows.find((r) => r.input.value.trim() && !(num(r.input.value) >= 0));
      if (bad) { msg.textContent = 'The amount for ' + bad.c + ' isn\'t a number.'; msg.hidden = false; return; }
      await saveList('budget', rows.filter((r) => num(r.input.value) > 0).map((r) => ({ category: r.c, amount: num(r.input.value) })), e.target, msg);
    } })]);
}
// setlist: one business setting saved to Oscar; the panel closes and the page redraws
async function saveList(name, value, btn, msg) {
  btn.disabled = true;
  try {
    const r = await api({ action: 'setlist', name, value: JSON.stringify(value) });
    if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
    settings = r; keepLists(r); closePanel(); toast('✓ Saved'); redraw();
  } catch (e) { msg.textContent = e.message; msg.hidden = false; }
  finally { btn.disabled = false; }
}

// ---------- Reports (Phase 6): monthly first, custom ones too; a simple view and a PDF view ----------
const rKey = () => 'oscarReports_' + me(); // shortcut: custom reports are kept on this device for this login
function drawReports() {
  const el = $('rep');
  if (!isMgr()) { el.replaceChildren(notForUsers('Reports')); return; }
  if (repOpen) { drawReport(repOpen); return; }
  const months = uniq((books || []).map((t) => t.date.slice(0, 7))).reverse();
  const custom = loadJ(rKey(), []);
  const row = (rep, right) => h('button', { type: 'button', class: 'rep-row', onclick: () => { repOpen = rep; repView = 'simple'; drawReports(); window.scrollTo(0, 0); } }, h('b', { text: rep.name }), h('span', { text: right }));
  el.replaceChildren(...[stateLine(),
    h('h3', { text: 'Monthly reports' }),
    books && !months.length ? h('p', { class: 'state', text: 'Your first monthly report shows up once something is in the books.' }) : null,
    h('div', {}, months.map((ym) => { const o = totals(books.filter((t) => t.date.slice(0, 7) === ym)); return row({ name: monthName(ym), F: Object.assign({}, NOF, monthRange(ym)) }, 'In ' + money(o.inc) + ' · Out ' + money(o.exp)); })),
    h('h3', { text: 'Custom reports' }),
    custom.length ? h('div', {}, custom.map((c) => row(c, fWords(c.F) || 'Everything'))) : h('p', { class: 'state', text: 'Tap Add Report to make one with your own dates and filters.' })].filter(Boolean));
}
function addReport(draft) {
  if (!isMgr()) { toast('Reports are for the owner and admins.', true); return; }
  const d = draft || { name: '', F: Object.assign({}, NOF, monthRange(today().slice(0, 7))) };
  const name = h('input', { type: 'text', maxlength: 60, value: d.name, placeholder: 'Custom ' + (loadJ(rKey(), []).length + 1), oninput: (e) => { d.name = e.target.value; } });
  const date = (k) => h('input', { type: 'date', value: d.F[k], oninput: (e) => { d.F[k] = e.target.value; } });
  openPanel('Add Report', [
    field('Name', name),
    h('div', { class: 'opts' }, field('From', date('from')), field('To', date('to'))),
    h('p', { class: 'fnote', text: 'Filters: ' + (fWords(Object.assign({}, d.F, { from: '', to: '' })) || 'none') }),
    h('button', { type: 'button', class: 'mini', text: 'Choose filters', onclick: () => openFilters(d.F, (F) => { d.F = F; addReport(d); }, 'Report filters') }),
    h('button', { type: 'button', class: 'btn', text: 'Save', onclick: () => {
      const list = loadJ(rKey(), []);
      const rep = { id: Date.now().toString(36), name: d.name.trim() || 'Custom ' + (list.length + 1), F: d.F };
      list.unshift(rep); saveJ(rKey(), list);
      closePanel(); repOpen = rep; repView = 'simple'; go('reports');
    } })]);
}
function drawReport(rep) {
  const list = (books || []).filter((t) => matches(t, rep.F, '')).sort(newest);
  const o = totals(list);
  const segBtn = (v, t) => h('button', { type: 'button', 'aria-pressed': String(repView === v), text: t, onclick: () => { repView = v; drawReports(); } });
  const out = [h('button', { type: 'button', class: 'link back', text: '← Reports', onclick: () => { repOpen = null; drawReports(); } }),
    h('h3', { text: rep.name }), h('p', { class: 'muted', text: fWords(rep.F) || 'Everything' }), stateLine(),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Report view' }, segBtn('simple', 'Simple'), segBtn('pdf', 'PDF view'))];
  if (repView === 'simple') {
    out.push(kpis(o), barList('Expenses by category', o.byCat), barList('Income by client', o.byClient),
      list.length ? h('div', { class: 'tx-list' }, txGroups(list)) : h('p', { class: 'state', text: 'Nothing in the books for this report.' }));
  } else {
    const paper = h('div', { class: 'paper' });
    paper.innerHTML = reportDoc(rep, list, o); // reportDoc escapes every value
    out.push(paper,
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', text: 'Share', onclick: (e) => pdfOut(rep, list, o, true, e.target) }),
        h('button', { type: 'button', class: 'btn quiet', text: 'Download PDF', onclick: (e) => pdfOut(rep, list, o, false, e.target) })),
      h('button', { type: 'button', class: 'btn quiet', text: 'Download CSV (Excel or Google Sheets)', onclick: () => saveFile(new Blob(['﻿' + reportCsv(list)], { type: 'text/csv' }), fileName(rep) + '.csv') }),
      h('p', { class: 'help', text: 'Share opens your device\'s menu, so you can email or text the PDF file. No link to your books is ever sent.' }));
  }
  if (rep.id) out.push(h('button', { type: 'button', class: 'link', text: 'Delete this report', onclick: () => {
    if (!confirm('Delete the report ' + rep.name + '? Your transactions stay as they are.')) return;
    saveJ(rKey(), loadJ(rKey(), []).filter((x) => x.id !== rep.id)); repOpen = null; drawReports();
  } }));
  $('rep').replaceChildren(...out.filter(Boolean));
}
const fileName = (rep) => (store.get(CUSTOMER_KEY) || 'Oscar') + ' ' + rep.name;
function reportDoc(rep, list, o) {
  const m = (n) => esc(money(n));
  const rows = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => '<tr><td>' + esc(k === 'Tax' ? 'Sales tax' : k) + '</td><td class="n">' + m(round2(v)) + '</td></tr>').join('');
  return '<style>.rp{font:13px/1.45 Helvetica,Arial,sans-serif;color:#111827}.rp h1{font-size:20px;margin:0 0 2px}.rp h2{font-size:15px;margin:18px 0 6px}' +
    '.rp p{margin:0;color:#4b5563}.rp table{width:100%;border-collapse:collapse}.rp td,.rp th{padding:5px 6px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top}' +
    '.rp th{font-size:12px;color:#4b5563}.rp .n{text-align:right;white-space:nowrap}.rp .tot td{font-weight:700}</style>' +
    '<div class="rp"><h1>' + esc(store.get(CUSTOMER_KEY) || 'Oscar') + '</h1><p>' + esc(rep.name) + ' · ' + esc(fWords(rep.F) || 'Everything') + '</p>' +
    '<h2>Summary</h2><table><tr><td>Income</td><td class="n">' + m(o.inc) + '</td></tr><tr><td>Expenses</td><td class="n">' + m(o.exp) + '</td></tr>' +
    '<tr class="tot"><td>Left after expenses</td><td class="n">' + m(o.left) + '</td></tr></table>' +
    (Object.keys(o.byCat).length ? '<h2>Expenses by category</h2><table>' + rows(o.byCat) + '</table>' : '') +
    (Object.keys(o.byIncCat).length ? '<h2>Income by category</h2><table>' + rows(o.byIncCat) + '</table>' : '') +
    '<h2>Transactions (' + list.length + ')</h2><table><tr><th>Date</th><th>Vendor or client</th><th>Category</th><th>Payment</th><th class="n">Amount</th></tr>' +
    list.map((t) => '<tr><td>' + esc(t.date) + '</td><td>' + esc(t.party) + '</td><td>' + esc(t.category === 'Tax' ? 'Sales tax' : t.category) + '</td><td>' + esc(t.payment) +
      '</td><td class="n">' + (t.type === 'Income' ? '+' : '') + m(t.amount) + '</td></tr>').join('') + '</table>' +
    '<p style="margin-top:14px;font-size:11px">Made by Oscar on ' + esc(shortDay(today())) + '.</p></div>';
}
// a cell starting with = + - @ would run as a formula in Excel or Sheets, so it gets a leading '
const csvCell = (v) => { let s = String(v === undefined || v === null ? '' : v); if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = '\'' + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function reportCsv(list) {
  const head = ['Date', 'Type', 'Vendor or Client', 'Category', 'Payment Method', 'Amount', 'User', 'Has Receipt', 'Reviewed', 'Tax Deductible', 'Notes'];
  return [head].concat(list.map((t) => [t.date, t.type, t.party, t.category === 'Tax' ? 'Sales tax' : t.category, t.payment, t.amount.toFixed(2), t.user,
    t.receipt ? 'Yes' : 'No', t.reviewed ? 'Yes' : 'No', t.deductible === null ? '' : t.deductible ? 'Yes' : 'No', t.notes])).map((r) => r.map(csvCell).join(',')).join('\r\n');
}
function saveFile(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|]/g, '') });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const pdfs = {}; // made once per report and view, so Share right after Download needs no second trip
async function pdfOut(rep, list, o, share, btn) {
  const key = JSON.stringify([rep.name, rep.F, list.length, o.inc, o.exp]);
  let file = pdfs[key];
  if (!file) {
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Making the PDF…';
    try {
      const r = await api({ action: 'pdf', name: fileName(rep), html: '<!doctype html><html><head><meta charset="utf-8"></head><body>' + reportDoc(rep, list, o) + '</body></html>' });
      const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
      file = pdfs[key] = new File([bytes], r.name, { type: 'application/pdf' });
    } catch (e) { toast(e.message, true); return; }
    finally { btn.disabled = false; btn.textContent = label; }
  }
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: rep.name }); }
    catch (e) { if (e.name === 'NotAllowedError') toast('The PDF is ready. Tap Share again.'); }
    return;
  }
  if (share) toast('This device can\'t share files from here, so the PDF was downloaded instead.');
  saveFile(file, file.name);
}

// ---------- Business settings (Phases 4, 5, 7, 8, 9) ----------
function setCard(title, text, btnText, onclick) {
  return h('div', { class: 'card' }, h('h3', { text: title }), text ? h('p', { class: 'muted', text }) : null,
    h('button', { type: 'button', class: 'mini', text: btnText, onclick }));
}
function drawSettings() {
  const el = $('bizSet');
  if (!isMgr()) { el.replaceChildren(h('div', { class: 'card soon' }, h('p', { text: 'The owner and admins manage the business settings.' }))); return; }
  if (!settings) {
    el.replaceChildren(settingsErr ? h('div', { class: 'card' }, h('p', { class: 'msg error', text: settingsErr }), h('button', { type: 'button', class: 'mini', text: 'Try again', onclick: loadSettings }))
      : navigator.onLine ? spinner('Getting your business settings…') : h('p', { class: 'state', text: 'No signal. Business settings show once you\'re back online.' }));
    return;
  }
  const s = settings, bud = s.budget || [];
  el.replaceChildren(
    typeof docsCard === 'function' ? docsCard() : '', // acct.js: documents the accountant needs
    usersCard(),
    setCard('Payment methods', s.payment_methods.join(', '), 'Change', () => editList('payment_methods', 'Payment methods', s.payment_methods, 'Like Cash or Company card')),
    setCard('Income categories', s.income_categories.join(', '), 'Change', () => editList('income_categories', 'Income categories', s.income_categories, 'Like Sales or Services')),
    setCard('Clients', s.clients.length ? s.clients.join(', ') : 'None saved yet. Saved clients come up when you add income.', 'Change', () => editList('clients', 'Clients', s.clients, 'A client\'s name')),
    setCard('Tax deductible', s.nondeductible.length ? 'Not tax deductible: ' + s.nondeductible.join(', ') + '. Each transaction can be changed by itself.' : 'Every expense category counts as tax deductible. Each transaction can be changed by itself.', 'Change', editNondeductible),
    setCard('Budget', bud.length ? bud.length + (bud.length === 1 ? ' category, ' : ' categories, ') + money(round2(bud.reduce((a, b) => a + b.amount, 0))) + ' a month' : 'No budget set yet.', 'Set Budget', setBudget),
    tenCard());
}
function editList(name, title, values, hint) {
  const ul = h('ul', { class: 'edit-list' });
  const add = (v) => { const li = h('li', {}, h('input', { type: 'text', maxlength: 60, value: v || '', placeholder: hint, 'aria-label': title }),
    h('button', { type: 'button', class: 'del', text: '×', 'aria-label': 'Remove', onclick: () => li.remove() })); ul.append(li); return li; };
  values.forEach(add);
  if (!values.length) add('');
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel(title, [ul, h('button', { type: 'button', class: 'add', text: '+ Add one', onclick: () => add('').querySelector('input').focus() }), msg,
    h('button', { type: 'button', class: 'btn', text: 'Save', onclick: (e) => saveList(name, [...ul.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean), e.target, msg) })]);
}
function editNondeductible() {
  const list = uniq(cats());
  const boxes = list.map((c) => h('input', { type: 'checkbox', checked: settings.nondeductible.includes(c), value: c }));
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('Tax deductible', [h('p', { class: 'muted', text: 'Tick the categories that are NOT tax deductible (personal spending, say). New transactions in them start as Non Deductible. Ask your accountant if you\'re not sure.' }),
    list.length ? h('div', {}, list.map((c, i) => h('label', { class: 'check' }, boxes[i], c))) : h('p', { class: 'state', text: 'Scan a receipt first, so Oscar can send your categories.' }),
    msg, h('button', { type: 'button', class: 'btn', text: 'Save', onclick: (e) => saveList('nondeductible', boxes.filter((b) => b.checked).map((b) => b.value), e.target, msg) })]);
}

// users and permissions (Phase 7): Owner, Admin, User; PINs live on the Pins tab and are shown once, when made
const ROLE_HELP = { Owner: 'Everything, including the business settings and users.', Admin: 'Everything except changing the Owner.', User: 'Scans and adds transactions, and sees only their own.' };
function usersCard() {
  const list = Array.isArray(people) ? people : [];
  return h('div', { class: 'card' }, h('h3', { text: 'Users and permissions' }),
    !people ? spinner('Getting the users…') : people.error ? h('p', { class: 'msg error', text: people.error }) : null,
    h('div', {}, list.map((u) => h('button', { type: 'button', class: 'rep-row', onclick: () => editUser(u) }, h('b', { text: u.person }), h('span', { text: u.role + (u.active ? '' : ' · Off') })))),
    h('button', { type: 'button', class: 'mini', text: 'Add a user', onclick: addUser }));
}
const roleOptions = () => (role() === 'Owner' ? ['User', 'Admin', 'Owner'] : ['User', 'Admin']).map((r) => [r, r]);
function addUser() {
  const d = { role: 'User' };
  const name = h('input', { type: 'text', maxlength: 60, autocomplete: 'off' });
  const help = h('p', { class: 'muted', text: ROLE_HELP.User });
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('Add a user', [field('Name', name), field('Role', select(roleOptions(), d.role, (v) => { d.role = v; help.textContent = ROLE_HELP[v]; })), help, msg,
    h('button', { type: 'button', class: 'btn', text: 'Save', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api({ action: 'useradd', person: name.value.trim(), role: d.role });
        if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
        people = r.users; redraw();
        openPanel('PIN for ' + name.value.trim(), [h('p', { text: 'Give ' + name.value.trim() + ' this PIN. They type it in once on their device.' }),
          h('p', { class: 'pin-show', text: r.pin }), h('p', { class: 'muted', text: 'Oscar won\'t show it again. If it\'s lost, turn this login off and add a new one.' }),
          h('button', { type: 'button', class: 'btn', text: 'Done', onclick: closePanel })]);
      } catch (x) { msg.textContent = x.message; msg.hidden = false; }
      finally { e.target.disabled = false; }
    } })]);
  name.focus();
}
function editUser(u) {
  const d = { role: u.role };
  const locked = role() !== 'Owner' && u.role === 'Owner';
  const active = h('input', { type: 'checkbox', role: 'switch', class: 'switch', checked: u.active, disabled: locked });
  active.id = 'uActive';
  const help = h('p', { class: 'muted', text: ROLE_HELP[u.role] });
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  const roleSel = select(locked ? [['Owner', 'Owner']] : roleOptions(), d.role, (v) => { d.role = v; help.textContent = ROLE_HELP[v]; });
  roleSel.disabled = locked;
  openPanel(u.person, [field('Role', roleSel), help, h('div', { class: 'set-row' }, h('label', { for: 'uActive', text: 'Can sign in' }), active),
    locked ? h('p', { class: 'muted', text: 'Only the Owner can change the Owner\'s login.' }) : null, msg,
    locked ? null : h('button', { type: 'button', class: 'btn', text: 'Save', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api({ action: 'userset', person: u.person, role: d.role, active: active.checked ? '1' : '0' });
        if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
        people = r.users; closePanel(); toast('✓ Saved'); redraw();
      } catch (x) { msg.textContent = x.message; msg.hidden = false; }
      finally { e.target.disabled = false; }
    } })]);
}

// contractors and 1099s (Phase 9): Oscar prepares the list; it never files anything with the IRS
const threshold = (y) => (settings && settings.thresholds && settings.thresholds[y]) || (y <= 2025 ? 600 : 2000);
function tenList(txs, ks, year, limit) {
  return ks.map((k) => {
    const name = k.name.trim().toLowerCase();
    const paid = txs.filter((t) => t.type === 'Expense' && t.date.slice(0, 4) === String(year) && t.party.trim().toLowerCase() === name);
    const total = round2(paid.filter((t) => !CARD_RE.test(t.payment || '')).reduce((a, t) => a + t.amount, 0));
    const corp = k.corporation && !k.attorney; // payments to corporations generally get no 1099-NEC; attorneys' fees do
    return { k, total, left: round2(paid.reduce((a, t) => a + t.amount, 0) - total), corp, flag: !corp && total >= limit };
  });
}
function tenCard() {
  const ks = settings.contractors || [], limit = threshold(tenYear), rows = tenList(books || [], ks, tenYear, limit);
  const years = [new Date().getFullYear(), new Date().getFullYear() - 1];
  return h('div', { class: 'card' }, h('h3', { text: 'Contractors and 1099s' }),
    field('Year', select(years.map((y) => [String(y), String(y)]), String(tenYear), (v) => { tenYear = +v; drawSettings(); })),
    h('div', { class: 'set-row' }, h('span', { text: '1099 line for ' + tenYear + ': ' + money(limit) + (tenYear > 2026 && !(settings.thresholds || {})[tenYear] ? ' (check the IRS amount)' : '') }),
      h('button', { type: 'button', class: 'mini', text: 'Change', onclick: editThreshold })),
    !books ? spinner('Adding up payments…') : null,
    ks.length ? h('div', {}, rows.map((r) => h('button', { type: 'button', class: 'tx', onclick: () => editContractor(r.k) },
      h('b', { text: r.k.name }), h('span', { class: 'amt', text: money(r.total) }),
      h('span', { class: 'sub wrap', text: (r.k.last4 ? 'Tax ID ending ' + r.k.last4 : 'No tax ID') + ' · ' + (r.k.w9 ? 'W-9 on file' : 'No W-9 yet') + (r.left ? ' · ' + money(r.left) + ' by card or app left out' : '') }),
      h('span', { class: 'tags' }, r.flag ? h('span', { class: 'tag', text: 'Needs a 1099' }) : null, r.corp ? h('span', { class: 'tag soft', text: 'Corporation: usually no 1099' }) : null,
        r.flag && !r.k.w9 ? h('span', { class: 'tag', text: 'Get a W-9' }) : null))))
      : h('p', { class: 'state', text: 'No contractors yet. Mark the people and businesses you pay for work.' }),
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'mini', text: 'Add a contractor', onclick: () => editContractor(null) }),
      ks.length ? h('button', { type: 'button', class: 'mini', text: 'Download 1099 list', onclick: () => saveFile(new Blob(['﻿' + tenCsv(rows)], { type: 'text/csv' }), (store.get(CUSTOMER_KEY) || 'Oscar') + ' 1099 list ' + tenYear + '.csv') }) : null),
    h('p', { class: 'note-1099', text: 'Oscar never files 1099s or anything else with the IRS. This list is for you or your accountant to file. Payments by card or a payment app (PayPal, Venmo) are left out: those are reported on Form 1099-K. 1099-NECs are due by January 31.' }));
}
function tenCsv(rows) {
  return [['Name', 'Payee Type', 'Tax ID Last 4', 'Year', 'Year Total', 'W-9 on File', 'Needs a 1099']].concat(rows.map((r) =>
    [r.k.name, r.k.payee + (r.k.corporation ? ' (corporation)' : ''), r.k.last4, tenYear, r.total.toFixed(2), r.k.w9 ? 'Yes' : 'No', r.flag ? 'Yes' : 'No']))
    .map((r) => r.map(csvCell).join(',')).join('\r\n');
}
function editContractor(k) {
  const d = Object.assign({ name: '', payee: 'Person', corporation: false, attorney: false, w9: false, last4: '' }, k);
  const vendors = uniq((books || []).filter((t) => t.type === 'Expense').map((t) => t.party));
  const dl = h('datalist', { id: 'vendorList' }, vendors.map((v) => new Option(v)));
  const name = h('input', { type: 'text', maxlength: 120, value: d.name, list: 'vendorList', autocomplete: 'off' });
  const last4 = h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, value: d.last4, autocomplete: 'off' });
  const tick = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d[key], onchange: (e) => { d[key] = e.target.checked; } }), label);
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  const others = (settings.contractors || []).filter((x) => x !== k);
  openPanel(k ? k.name : 'Add a contractor', [dl,
    field('Name, as it shows on your transactions', name),
    field('Payee type', select([['Person', 'Person'], ['Business', 'Business']], d.payee, (v) => { d.payee = v; })),
    tick('corporation', 'It\'s a corporation'), tick('attorney', 'It\'s a lawyer or law firm'), tick('w9', 'W-9 on file'),
    field('Last 4 digits of the tax ID (never the whole number)', last4), msg,
    h('button', { type: 'button', class: 'btn', text: 'Save', onclick: (e) => {
      d.name = name.value.trim(); d.last4 = last4.value.trim();
      if (!d.name) { msg.textContent = 'Type the name.'; msg.hidden = false; return; }
      if (d.last4 && !/^\d{4}$/.test(d.last4)) { msg.textContent = 'Type only the last 4 digits of the tax ID.'; msg.hidden = false; return; }
      saveList('contractors', others.concat([d]), e.target, msg);
    } }),
    k ? h('button', { type: 'button', class: 'link', text: 'Remove this contractor', onclick: (e) => { if (confirm('Remove ' + k.name + ' from contractors? Their payments stay in the books.')) saveList('contractors', others, e.target, msg); } }) : null]);
}
function editThreshold() {
  const amt = h('input', { type: 'text', inputmode: 'decimal', value: threshold(tenYear).toFixed(2) });
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('1099 line for ' + tenYear, [h('p', { class: 'muted', text: 'Contractors paid this much or more in the year get flagged. It\'s $2,000 for payments made in 2026 and changes with inflation after that; the IRS posts the new amount each year.' }),
    field('Amount', amt), msg, h('button', { type: 'button', class: 'btn', text: 'Save', onclick: (e) => saveList('threshold', { year: tenYear, amount: num(amt.value) }, e.target, msg) })]);
}

// ---------- start ----------
cachedBooks();
if (store.get(PIN_KEY) && !store.get(ACCT_KEY)) onPage(page); // an accountant starts in acct.js, which knows her client
