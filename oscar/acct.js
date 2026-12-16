// Oscar app v14: the accountant version (redesign Phases 10–14) and the owner's side of questions and documents.
// Loaded after books.js and uses its helpers (h, field, select, api, openPanel, closePanel, spinner, esc, saveFile, loadJ,
// saveJ, round2, today, shortDay, booksSignedOut) and the page's ($, store, call, toast, money, go, page, showPin, showForm,
// showWho, refreshInfo, flush, resizeToBase64 and the *_KEY names). Oscar's script v14 checks every request; hiding
// something here is only for a tidy screen.

const isAcct = () => !!store.get(ACCT_KEY);
const myClients = () => loadJ(CLIENTS_KEY, []);
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
let acctView = 'home', acctInfo = null, acctCats = null;
let dash = null, dashErr = '', dashBusy = false, dashFilter = '';
let acctQs = null, acctQsErr = '', qFilter = 'waiting', rules = null;
let ownerQs = null, ownerDocs = null;

// ---------- signing in (email + master PIN; 5 wrong tries lock it, an emailed link unlocks it) ----------
function showAcctSignIn(rejected) {
  $('acctCard').hidden = false;
  $('acctEmail').value = store.get(ACCT_KEY) || $('acctEmail').value;
  $('acctPin').value = '';
  $('acctError').hidden = !rejected;
  if (rejected) $('acctError').textContent = 'Your master PIN stopped working. Type it again.';
  $('ownerLink').hidden = !!store.get(PIN_KEY);
  ($('acctEmail').value ? $('acctPin') : $('acctEmail')).focus();
}
$('acctLink').addEventListener('click', () => { $('pinCard').style.display = 'none'; $('unlockBox').hidden = true; showAcctSignIn(false); });
$('ownerLink').addEventListener('click', () => { if (!store.get(PIN_KEY)) store.set(ACCT_KEY, null); $('acctCard').hidden = true; showPin(false); });
$('acctPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('acctSave').click(); });
$('acctSave').addEventListener('click', async () => {
  const email = $('acctEmail').value.trim().toLowerCase(), pin = $('acctPin').value.trim();
  if (!email || !pin) { $('acctError').textContent = 'Type your email and master PIN.'; $('acctError').hidden = false; return; }
  const btn = $('acctSave'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const r = await call({ action: 'acct', acct: email, pin });
    if (!r.ok) { $('acctError').textContent = r.error || 'That didn\'t work.'; $('acctError').hidden = false; $('unlockBox').hidden = !r.locked; return; }
    if (store.get(ACCT_KEY) !== email) store.set(CLIENT_KEY, null);
    store.set(ACCT_KEY, email); store.set(PIN_KEY, pin); keepAcct(r);
    $('acctError').hidden = true; $('unlockBox').hidden = true;
    showForm(); flush();
  } catch (e) {
    toast('No signal. Sign in once while you have signal.', true);
  } finally { btn.disabled = false; btn.textContent = 'Sign in'; }
});
$('unlockSend').addEventListener('click', async () => {
  try { const r = await call({ action: 'acctunlock', acct: $('acctEmail').value.trim().toLowerCase() }); toast(r.message || r.error); }
  catch (e) { toast('No signal. Try again when you have it.', true); }
});
// the emailed unlock link opens the app at #unlock=<code>; the code is used once, then cleared from the address bar
async function unlockFromLink(code) {
  location.hash = ''; // not history.replaceState: the page's own history() (scan history) hides window.history
  $('pinCard').style.display = 'none'; $('unlockBox').hidden = true; showAcctSignIn(false);
  try {
    const r = await call({ action: 'acctunlockcode', code });
    if (r.done && r.email) $('acctEmail').value = r.email;
    $('acctError').textContent = r.message || r.error; $('acctError').hidden = !!r.done;
    if (r.done) { toast(r.message); $('acctPin').focus(); } else $('unlockBox').hidden = false;
  } catch (e) { toast('No signal. Open the link again when you have it.', true); }
}

function keepAcct(r) {
  acctInfo = r.accountant || acctInfo; acctCats = r.categories || acctCats;
  if (r.clients) saveJ(CLIENTS_KEY, r.clients);
  if (acctInfo) { store.set(ACCT_NAME_KEY, acctInfo.name || ''); store.set(ACCT_FIRM_KEY, acctInfo.firm || ''); }
  if (document.body.classList.contains('acct-home')) acctBanner();
}
// her banner: firm, then her name; a blank one is hidden so nothing leaves a gap (Clark 2026-12-15)
function acctBanner() {
  $('bizName').textContent = store.get(ACCT_FIRM_KEY) || ''; $('personName').textContent = store.get(ACCT_NAME_KEY) || '';
}
async function refreshAcct() {
  if (!navigator.onLine || refreshAcct.busy) return;
  refreshAcct.busy = true;
  try { keepAcct(await api({ action: 'acct' })); fillPicker(); } catch (e) { /* the saved list stays */ }
  finally { refreshAcct.busy = false; }
  redraw();
}

// ---------- moving between her clients ----------
function acctEnter() {
  $('pinCard').style.display = 'none'; $('acctCard').hidden = true;
  document.body.classList.remove('nopin');
  const c = myClients().find((x) => x.tag === store.get(CLIENT_KEY));
  if (c) enterClient(c); else { store.set(CLIENT_KEY, null); goHome(); }
}
function goHome(view) {
  acctView = view || 'home';
  if (acctView !== 'settings') catsEditing = false; // leaving settings drops unsaved category edits
  document.body.classList.add('acct-home');
  $('clientBar').hidden = true;
  acctBanner();
  go('clients');
  $('settingsBtn').setAttribute('aria-pressed', String(acctView === 'settings'));
  if (!acctInfo) refreshAcct();
  if (acctView === 'home' && !dash) loadDash();
  if (acctView === 'questions' && !acctQs) loadQs();
}
function enterClient(c) {
  if (store.get(CLIENT_KEY) !== c.tag || store.get(CUSTOMER_KEY) !== c.customer) {
    // nothing from the last client may show for this one
    [CATS_KEY, SCANS_KEY, LISTS_KEY, BOOKS_KEY].forEach((k) => store.set(k, null));
    booksSignedOut();
  }
  store.set(CLIENT_KEY, c.tag); store.set(CUSTOMER_KEY, c.customer); store.set(ROLE_KEY, 'Admin'); store.set(PERSON_KEY, store.get(ACCT_NAME_KEY) || '');
  document.body.classList.remove('acct-home');
  fillPicker(); $('clientBar').hidden = false;
  showWho(); $('signedInTo').textContent = c.customer;
  go('dashboard'); refreshInfo();
}
function fillPicker() {
  $('clientPick').replaceChildren(...myClients().map((c) => new Option(c.customer, c.tag, false, c.tag === store.get(CLIENT_KEY))));
}
$('clientPick').addEventListener('change', (e) => { const c = myClients().find((x) => x.tag === e.target.value); if (c) { closePanel(); enterClient(c); } });
$('allClients').addEventListener('click', () => { closePanel(); store.set(CLIENT_KEY, null); booksSignedOut(); goHome(); });
// on her home screen the gear opens her own settings, not a business's
$('settingsBtn').addEventListener('click', (e) => {
  if (!isAcct() || store.get(CLIENT_KEY)) return;
  e.stopImmediatePropagation(); goHome(acctView === 'settings' ? 'home' : 'settings');
}, true);

function acctRedraw() {
  if (page !== 'clients' || !isAcct()) return;
  const el = $('acctHome');
  const tab = (v, t, n) => h('button', { type: 'button', 'aria-pressed': String(acctView === v), onclick: () => goHome(v) }, t, n ? ' ' : null, n ? h('span', { class: 'count', text: String(n) }) : null);
  const overdue = dash ? dash.clients.reduce((s, c) => s + (c.questions ? c.questions.overdue : 0), 0) : 0;
  const head = acctView === 'settings' ? [h('h2', { text: 'Your settings' })]
    : [h('div', { class: 'seg', role: 'group', 'aria-label': 'Accountant pages' }, tab('home', 'Clients'), tab('questions', 'Questions', overdue), tab('bulk', 'All at once'))];
  const body = acctView === 'questions' ? drawQs() : acctView === 'bulk' ? drawBulk() : acctView === 'settings' ? drawAcctSettings() : drawHome();
  el.replaceChildren(...head.concat(body).filter(Boolean));
}

// ---------- Phase 11: her dashboard ----------
async function loadDash(fresh) {
  if (dashBusy || !navigator.onLine) { if (!navigator.onLine) { dashErr = 'No signal. Your clients show once you\'re back online.'; redraw(); } return; }
  dashBusy = true; dashErr = ''; redraw();
  try { dash = await api(Object.assign({ action: 'acctdash' }, fresh ? { fresh: '1' } : {})); refreshAcct(); }
  catch (e) { dashErr = e.message; }
  finally { dashBusy = false; }
  redraw();
}
const lookMin = () => (acctInfo && acctInfo.look_min) || 5;
const needsAction = (c) => !c.error && (c.look.count >= lookMin() || c.questions.overdue > 0 || c.docs.overdue > 0);
const soon = (c) => c.deadline && c.deadline.date && c.deadline.date >= today() && c.deadline.date <= inDays(14) && c.deadline.status !== 'Filed';
function drawHome() {
  const out = [h('button', { type: 'button', class: 'btn', text: 'Add a client', onclick: addClient })];
  if (!dash) { out.push(dashErr ? h('div', { class: 'card' }, h('p', { class: 'msg error', text: dashErr }), h('button', { type: 'button', class: 'mini', text: 'Try again', onclick: () => loadDash() })) : spinner('Getting your clients… (a minute the first time with many clients)')); return out; }
  const cl = dash.clients;
  if (!cl.length) { out.push(h('div', { class: 'card soon' }, h('p', {}, h('b', { text: 'No clients yet' }), 'Tap Add a client. Set up your category list first, under the gear.'))); return out; }
  const ok = cl.filter((c) => !c.error);
  const clean = ok.reduce((s, c) => s + c.confidence.clean, 0), read = ok.reduce((s, c) => s + c.confidence.read, 0);
  const openQ = ok.reduce((s, c) => s + c.questions.open, 0), act = cl.filter(needsAction).length, dl = cl.filter(soon).length;
  const kpi = (label, value, alert, onclick) => h(onclick ? 'button' : 'div', { class: 'kpi' + (alert ? ' alert' : '') + (onclick ? ' tap' : ''), type: onclick ? 'button' : null, onclick },
    h('span', { text: label }), h('b', { text: String(value) }));
  out.push(h('div', { class: 'kpis four' }, kpi('Clients needing action', act, act > 0, () => { dashFilter = 'action'; redraw(); }),
    kpi('Deadlines in 14 days', dl, false, () => { dashFilter = 'deadline'; redraw(); }), kpi('Open questions', openQ, false, () => goHome('questions')),
    kpi('AI confidence', pct(clean, read))));
  const fb = (v, t) => h('button', { type: 'button', 'aria-pressed': String(dashFilter === v), text: t, onclick: () => { dashFilter = v; redraw(); } });
  out.push(h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, fb('', 'All'), fb('action', 'Needs action'), fb('deadline', 'Deadline soon')));
  const list = cl.filter((c) => dashFilter === 'action' ? needsAction(c) : dashFilter === 'deadline' ? soon(c) : true)
    .sort((a, b) => (b.error ? 0 : b.look.count) - (a.error ? 0 : a.look.count) || a.customer.localeCompare(b.customer));
  out.push(h('div', { class: 'matrix' }, list.length ? list.map(matrixRow) : h('p', { class: 'state', text: 'No clients match.' })));
  const alerts = [];
  cl.forEach((c) => (c.alerts || []).forEach((a) => alerts.push(Object.assign({ customer: c.customer }, a))));
  out.push(h('h2', { text: 'Alerts' }), alerts.length ? h('ul', { class: 'feed' }, alerts.map((a) => h('li', { class: 'k-' + a.kind }, h('span', { class: 'who', text: a.customer }), a.text)))
    : h('p', { class: 'muted', text: 'Nothing unusual: no recent duplicates or contractors near the 1099 line.' }));
  out.push(h('p', { class: 'muted', text: dashBusy ? 'Refreshing…' : 'Numbers from ' + new Date(dash.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '. They can be up to 10 minutes old.' }),
    h('button', { type: 'button', class: 'btn quiet', text: 'Refresh', disabled: dashBusy, onclick: () => loadDash(true) }));
  return out;
}
function matrixRow(c) {
  const open = () => { const x = myClients().find((y) => y.tag === c.tag); if (x) enterClient(x); else refreshAcct().then(() => { const y = myClients().find((z) => z.tag === c.tag); if (y) enterClient(y); }); };
  if (c.error) return h('div', { class: 'mrow' }, h('button', { type: 'button', class: 'open', text: c.customer, onclick: open }), h('span', { class: 'msg error', text: c.error }));
  const d = c.deadline, look = c.look.count ? c.look.count + ' to look at (' + money(c.look.amount) + ')' : 'Nothing to look at';
  const status = select(dash.statuses.map((s) => [s, s]), d ? d.status : 'Not Started', (v) => saveDeadline(c, Object.assign({}, d || {}, { status: v })));
  status.setAttribute('aria-label', 'Status for ' + c.customer);
  return h('div', { class: 'mrow' },
    h('button', { type: 'button', class: 'open', text: c.customer + ' →', onclick: open }),
    h('span', { class: 'sub', text: look }), h('span', { class: c.look.count ? 'tag' : 'tag soft', text: c.look.count ? 'Needs a look' : 'Clear' }),
    h('span', { class: 'sub', text: 'Questions: ' + c.questions.open + ' open' + (c.questions.overdue ? ', ' + c.questions.overdue + ' overdue' : '') }),
    h('span', { class: 'sub', text: 'Documents ' + c.docs.in + ' of ' + c.docs.asked }),
    c.docs.asked ? h('div', { class: 'bar', style: 'grid-column:1/-1', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.round(c.docs.in / c.docs.asked * 100) + '%' })) : null,
    h('span', { class: 'sub', text: d && d.date ? 'Next: ' + (d.what || 'deadline') + ', ' + shortDay(d.date) : 'No deadline set' }), status,
    h('button', { type: 'button', class: 'mini', style: 'grid-column:1/-1', text: 'Held receipts, deadline, documents', onclick: () => clientPanel(c) }));
}
async function saveDeadline(c, d) {
  try { const r = await api({ action: 'acctdeadline', client: c.tag, date: d.date || '', what: d.what || '', status: d.status || 'Not Started' });
    if (r.done === false) { toast(r.message, true); return false; } c.deadline = r.deadline; redraw(); toast('Saved.'); return true; }
  catch (e) { toast(e.message, true); return false; }
}

// one client's deadline, documents (Phase 13) and year-end handoff (Phase 14)
async function clientPanel(c, docs) {
  const d = c.deadline || {};
  const date = h('input', { type: 'date', value: d.date || '' }), what = h('input', { type: 'text', maxlength: 80, value: d.what || '', placeholder: 'Like Q4 941 or 1120-S' });
  const docList = h('div', {}, spinner('Getting the documents…')), held = h('div', {}, spinner('Getting held receipts…'));
  const year = select([new Date().getFullYear() - 1, new Date().getFullYear()].map((y) => [String(y), String(y)]), String(new Date().getFullYear() - 1), () => {});
  openPanel(c.customer, [
    h('div', { class: 'card' }, h('h3', { text: 'Held receipts' }),
      h('p', { class: 'muted', text: 'Receipts Oscar couldn\'t post. Fix it opens the same page the owner gets by email. Once either of you fixes one, both links close.' }), held),
    h('div', { class: 'card' }, h('h3', { text: 'Next deadline' }), field('Date', date), field('What it is', what),
      h('button', { type: 'button', class: 'mini', text: 'Save deadline', onclick: () => saveDeadline(c, { date: date.value, what: what.value, status: d.status }) })),
    h('div', { class: 'card' }, h('h3', { text: 'Documents' }), docList),
    h('div', { class: 'card' }, h('h3', { text: 'Year-end handoff' }), h('p', { class: 'muted', text: 'A PDF with the category totals, receipts still flagged, open questions and the 1099 list, plus a link to the sheet.' }),
      field('Year', year), h('button', { type: 'button', class: 'mini', text: 'Make the PDF', onclick: (e) => handoff(c, year.value, e.target) }))]);
  loadHeld(c, held);
  try { drawDocs(c, docList, docs || (await api({ action: 'acctdocs', client: c.tag })).docs); }
  catch (e) { docList.replaceChildren(h('p', { class: 'msg error', text: e.message })); }
}
// v14.3: her own list of a client's held receipts, so she never waits on the owner to fix them
async function loadHeld(c, el) {
  try { drawHeld(c, el, (await api({ action: 'acctheld', client: c.tag })).held || []); }
  catch (e) { el.replaceChildren(h('p', { class: 'msg error', text: e.message })); }
}
function drawHeld(c, el, held) {
  const again = h('button', { type: 'button', class: 'mini', text: 'Check again', onclick: () => { dash = null; el.replaceChildren(spinner('Getting held receipts…')); loadHeld(c, el); } });
  const open = (href, text) => h('a', { class: 'link', href: href, target: '_blank', rel: 'noopener', text: text });
  el.replaceChildren(held.length ? h('ul', { class: 'feed' }, held.map((x) => h('li', {},
    h('span', { class: 'who', text: [x.vendor || 'Unknown store', x.amount ? money(x.amount) : '', x.date ? shortDay(x.date) : ''].filter(Boolean).join(' · ') }),
    h('span', { text: x.reason }), h('div', { style: 'display:flex;flex-wrap:wrap;align-items:center;margin:.2rem 0 0 -.75rem' },
      x.fix ? open(x.fix, 'Fix it') : h('span', { class: 'muted', style: 'padding-left:.75rem', text: 'No Fix it link (unreadable, or over 30 days old). Use the sheet\'s Quarantine tab.' }),
      x.receipt ? open(x.receipt, 'Open the photo') : null)))) : h('p', { class: 'muted', text: 'Nothing held.' }), again);
}
function drawDocs(c, el, docs) {
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'Like December bank statement' }), due = h('input', { type: 'date' });
  const period = select([['Monthly', 'Monthly'], ['Year end', 'Year end']], 'Monthly', () => {});
  const kind = select([['File', 'A file they send'], ['W-9', 'A W-9 (just a tick, never stored)']], 'File', () => {});
  const set = async (fields) => {
    try { const r = await api(Object.assign({ action: 'acctdocset', client: c.tag }, fields)); if (r.done === false) { toast(r.message, true); return; } drawDocs(c, el, r.docs); dash = null; }
    catch (e) { toast(e.message, true); }
  };
  el.replaceChildren(
    docs.length ? h('ul', { class: 'bars' }, docs.map((x) => h('li', {},
      h('div', { class: 'bar-top' }, h('span', { text: x.name + (x.kind === 'W-9' ? ' (W-9)' : '') }), h('span', { text: x.status === 'In' ? 'In' : x.dueDay ? 'Due ' + shortDay(x.dueDay) : 'Waiting' })),
      h('div', { class: 'btn-row' }, x.kind === 'W-9' ? h('button', { type: 'button', class: 'mini', text: x.status === 'In' ? 'Untick' : 'Tick: on file', onclick: () => set({ op: 'tick', id: x.id }) })
        : x.file ? h('a', { class: 'link', href: x.file, target: '_blank', rel: 'noopener', text: 'Open the file' }) : null,
        h('button', { type: 'button', class: 'mini', text: 'Remove', onclick: () => set({ op: 'remove', id: x.id }) })))))
      : h('p', { class: 'muted', text: 'Nothing asked for yet.' }),
    field('What you need', name), h('div', { class: 'opts' }, field('How often', period), field('Due (optional)', due)), field('Kind', kind),
    h('button', { type: 'button', class: 'mini', text: 'Ask for it', onclick: () => set({ op: 'add', name: name.value, period: period.value, due: due.value, kind: kind.value }) }));
}
async function handoff(c, year, btn) {
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Making the PDF…';
  try {
    const r = await api({ action: 'accthandoff', client: c.tag, year });
    const rows = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => '<tr><td>' + esc(k === 'Tax' ? 'Sales tax' : k) + '</td><td class="n">' + esc(money(v)) + '</td></tr>').join('');
    const html = '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#111;font-size:12px}h1{font-size:20px}h2{font-size:15px;margin-top:18px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px;text-align:left}.n{text-align:right}</style></head><body>' +
      '<h1>' + esc(r.customer) + ': year-end handoff ' + esc(r.year) + '</h1><p>Prepared in Oscar ' + esc(today()) + '. Sheet: ' + esc(r.sheet) + '</p>' +
      '<h2>Profit and loss</h2><table><tr><th>Income</th><th class="n"></th></tr>' + rows(r.pl.income) + '<tr><th>Total income</th><th class="n">' + esc(money(r.pl.inc)) + '</th></tr>' +
      '<tr><th>Expenses</th><th class="n"></th></tr>' + rows(r.pl.expense) + '<tr><th>Total expenses</th><th class="n">' + esc(money(r.pl.exp)) + '</th></tr><tr><th>Net</th><th class="n">' + esc(money(r.pl.net)) + '</th></tr></table>' +
      '<h2>Receipts still flagged (' + r.flagged.length + ')</h2>' + (r.flagged.length ? '<table>' + r.flagged.map((f) => '<tr><td>' + esc(f.date) + '</td><td>' + esc(f.vendor) + '</td><td class="n">' + esc(money(f.amount)) + '</td><td>' + esc(f.reason) + '</td></tr>').join('') + '</table>' : '<p>None.</p>') +
      '<h2>Open questions (' + r.open_questions.length + ')</h2>' + (r.open_questions.length ? '<ul>' + r.open_questions.map((q) => '<li>' + esc(q) + '</li>').join('') + '</ul>' : '<p>None.</p>') +
      '<h2>Contractors and 1099s (line $' + esc(r.line) + ')</h2>' + (r.ten.length ? '<table><tr><th>Name</th><th class="n">Paid</th><th>W-9</th><th>Needs a 1099</th></tr>' + r.ten.map((k) => '<tr><td>' + esc(k.name) + '</td><td class="n">' + esc(money(k.total)) + '</td><td>' + (k.w9 ? 'Yes' : 'No') + '</td><td>' + (k.needs ? 'Yes' : 'No') + '</td></tr>').join('') + '</table>' : '<p>No contractors listed.</p>') +
      '<p>Oscar never files 1099s or anything else with the IRS. Card and payment-app payments are left out of the 1099 totals (Form 1099-K).</p></body></html>';
    const name = r.customer + ' year end ' + r.year;
    const p = await api({ action: 'pdf', client: c.tag, html, name });
    saveFile(new Blob([Uint8Array.from(atob(p.pdf), (ch) => ch.charCodeAt(0))], { type: 'application/pdf' }), p.name);
  } catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// Phase 10: add a client; the owner's PIN shows once here, and v14.2 also emails it to the owner (Clark 2026-12-15)
function addClient() {
  const biz = h('input', { type: 'text', maxlength: 80, autocomplete: 'off' }), type = h('input', { type: 'text', maxlength: 80, placeholder: 'Like pressure washing service' });
  const owner = h('input', { type: 'text', maxlength: 60, autocomplete: 'off' }), email = h('input', { type: 'text', inputmode: 'email', autocapitalize: 'off', maxlength: 120 });
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('Add a client', [h('p', { class: 'muted', text: 'Oscar makes their folders and sheet, starts them on your category list, shares it with the owner, and emails them the app link and their PIN. Takes about half a minute.' }),
    field('Business name', biz), field('What kind of business', type), field('Owner\'s name', owner), field('Owner\'s email', email), msg,
    h('button', { type: 'button', class: 'btn', text: 'Add the client', onclick: async (e) => {
      const btn = e.target; btn.disabled = true; btn.textContent = 'Setting it up…'; msg.hidden = true;
      try {
        const r = await api({ action: 'acctadd', business: biz.value, type: type.value, owner: owner.value, owner_email: email.value });
        if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
        saveJ(CLIENTS_KEY, r.clients); fillPicker(); dash = null;
        openPanel(r.customer + ' is set up', [h('p', { text: r.owner + '\'s PIN:' }), h('p', { class: 'pin-show', text: r.pin }),
          h('p', { class: 'note-1099', text: r.emailed ? 'Oscar emailed ' + r.owner + ' this PIN with the app link. It won\'t show here again, so write it down if you want a copy.'
            : 'Oscar couldn\'t email ' + r.owner + '. Tell them this PIN yourself, in person or by phone. It won\'t show again.' }),
          h('p', { class: 'muted', text: r.shared === false ? 'Oscar couldn\'t share the sheet with ' + r.owner + '. Ask Servo Labs to share it.' : 'Their sheet is shared with ' + r.owner + '; Google emails them the link.' }),
          h('button', { type: 'button', class: 'btn', text: 'Done', onclick: () => { closePanel(); loadDash(true); } })], () => { closePanel(); loadDash(true); });
      } catch (err) { msg.textContent = err.message; msg.hidden = false; }
      finally { btn.disabled = false; btn.textContent = 'Add the client'; }
    } })]);
}

// ---------- Phase 12: her questions across clients ----------
async function loadQs() {
  if (!navigator.onLine) { acctQsErr = 'No signal.'; redraw(); return; }
  acctQsErr = '';
  try { acctQs = (await api({ action: 'acctquestions' })).questions; } catch (e) { acctQsErr = e.message; }
  redraw();
}
function drawQs() {
  if (!acctQs) return [acctQsErr ? h('p', { class: 'msg error', text: acctQsErr }) : spinner('Getting your questions…')];
  const groups = { waiting: (q) => q.status === 'Open' && !q.overdue, overdue: (q) => q.overdue, answered: (q) => q.status === 'Answered' };
  const n = (k) => acctQs.filter(groups[k]).length;
  const fb = (v, t) => h('button', { type: 'button', 'aria-pressed': String(qFilter === v), text: t + ' ' + n(v), onclick: () => { qFilter = v; redraw(); } });
  const list = acctQs.filter(groups[qFilter]);
  return [h('div', { class: 'seg', role: 'group', 'aria-label': 'Questions' }, fb('waiting', 'Waiting'), fb('overdue', 'Overdue'), fb('answered', 'Answered')),
    h('p', { class: 'muted', text: 'Ask a question from any transaction inside a client. Overdue means no answer after ' + ((acctInfo && acctInfo.overdue_days) || 3) + ' days.' }),
    list.length ? h('div', { class: 'matrix' }, list.map((q) => h('div', { class: 'mrow' },
      h('b', { style: 'grid-column:1/-1', text: q.customer + ' · ' + q.about }),
      h('p', { class: 'qa', style: 'grid-column:1/-1', text: 'You asked ' + shortDay(new Date(q.asked).toISOString().slice(0, 10)) + ': ' + q.question }),
      q.answer || q.photo ? h('p', { class: 'qa', style: 'grid-column:1/-1', text: (q.answeredBy || 'Owner') + ': ' + (q.answer || '(a photo)') }) : null,
      q.photo ? h('a', { class: 'link', href: q.photo, target: '_blank', rel: 'noopener', text: 'Open the photo' }) : null,
      q.status === 'Answered' ? h('button', { type: 'button', class: 'mini', text: 'Done', onclick: async () => {
        try { await api({ action: 'acctqdone', client: q.tag, id: q.id }); acctQs = acctQs.filter((x) => x !== q); redraw(); } catch (e) { toast(e.message, true); } } }) : null)))
      : h('p', { class: 'state', text: 'None here.' }),
    h('button', { type: 'button', class: 'btn quiet', text: 'Refresh', onclick: () => { acctQs = null; redraw(); loadQs(); } })];
}
// inside a client: "Ask the owner about this" on a transaction
function askButton(t) {
  if (!isAcct() || !store.get(CLIENT_KEY)) return null;
  return h('button', { type: 'button', class: 'btn quiet', text: 'Ask the owner about this', onclick: () => {
    const q = h('textarea', { maxlength: 500, placeholder: 'Like: What was this charge for?' });
    const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
    openPanel('Ask the owner', [h('p', { class: 'muted', text: t.party + ' · ' + shortDay(t.date) + ' · ' + money(t.amount) }), field('Your question', q), msg,
      h('button', { type: 'button', class: 'btn', text: 'Send the question', onclick: async (e) => {
        e.target.disabled = true;
        try { const r = await api({ action: 'acctask', client: store.get(CLIENT_KEY), id: t.id, question: q.value });
          if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; } closePanel(); toast(r.message); acctQs = null; }
        catch (err) { msg.textContent = err.message; msg.hidden = false; }
        finally { e.target.disabled = false; }
      } })]);
  } });
}

// ---------- Phase 14: all clients at once ----------
function drawBulk() {
  const cl = myClients();
  const ticks = () => { const box = h('div', { class: 'picks' }, cl.map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, value: c.tag }), c.customer))); box.tags = () => [...box.querySelectorAll('input:checked')].map((i) => i.value); return box; };
  const ruleClients = ticks(), plClients = ticks();
  const vendor = h('input', { type: 'text', maxlength: 60, placeholder: 'Like Home Depot' });
  const cat = h('input', { type: 'text', maxlength: 60, list: 'acctCatList', placeholder: 'Like Repairs' });
  const from = h('input', { type: 'date', value: (new Date().getFullYear() - 1) + '-01-01' }), to = h('input', { type: 'date', value: (new Date().getFullYear() - 1) + '-12-31' });
  if (!rules && navigator.onLine && !drawBulk.busy) { drawBulk.busy = true; api({ action: 'acctrule', op: 'list' }).then((r) => { rules = r.rules; redraw(); }).catch(() => { rules = []; }).finally(() => { drawBulk.busy = false; }); }
  return [
    h('div', { class: 'card' }, h('h3', { text: 'Remind clients' }), h('p', { class: 'muted', text: 'One email to each client with overdue questions or documents. You see every email before anything is sent.' }),
      h('button', { type: 'button', class: 'mini', text: 'See who gets a reminder', onclick: remindPreview })),
    h('div', { class: 'card' }, h('h3', { text: 'Vendor rule' }), h('p', { class: 'muted', text: 'Send one vendor to one category for the clients you tick, for past receipts and new ones. You see the changes first, and you can undo it.' }),
      h('datalist', { id: 'acctCatList' }, (acctCats || []).map((x) => new Option(x.category))),
      field('Vendor name contains', vendor), field('Goes to category', cat), ruleClients,
      h('button', { type: 'button', class: 'mini', text: 'See what changes', onclick: () => rulePreview(vendor.value, cat.value, ruleClients.tags()) }),
      rules && rules.length ? h('ul', { class: 'bars' }, rules.map((r) => h('li', {}, h('div', { class: 'bar-top' }, h('span', { text: '"' + r.vendor + '" → ' + r.category }), h('span', { text: r.undone ? 'Undone' : r.changed + ' changed' })),
        r.undone ? null : h('button', { type: 'button', class: 'mini', text: 'Undo', onclick: () => undoRule(r) })))) : null),
    h('div', { class: 'card' }, h('h3', { text: 'Export' }),
      h('button', { type: 'button', class: 'mini', text: 'Status report, all clients (CSV)', onclick: statusCsv }),
      h('p', { class: 'muted', text: 'Profit and loss for the clients you tick:' }), h('div', { class: 'opts' }, field('From', from), field('To', to)), plClients,
      h('button', { type: 'button', class: 'mini', text: 'Download P&Ls (CSV)', onclick: (e) => plCsv(plClients.tags(), from.value, to.value, e.target) }))];
}
async function remindPreview() {
  openPanel('Reminders', [spinner('Checking every client…')]);
  try {
    const r = await api({ action: 'acctremind' });
    const list = r.reminders || [];
    const can = list.filter((m) => m.to).length;
    openPanel('Reminders', [list.length ? null : h('p', { class: 'state', text: 'Nothing is overdue. No reminders to send.' }),
      ...list.map((m) => h('div', { class: 'card' }, h('h3', { text: m.customer }), h('p', { class: m.to ? 'muted' : 'msg error', text: m.to ? 'To ' + m.to : 'No owner email on file: this one can\'t be sent.' }),
        h('p', { class: 'qa', text: m.subject + '\n\n' + m.body }))),
      can ? h('button', { type: 'button', class: 'btn', text: 'Send ' + can + (can === 1 ? ' reminder' : ' reminders'), onclick: async (e) => {
        e.target.disabled = true;
        try { const s = await api({ action: 'acctremind', send: '1' }); closePanel(); toast(s.message); } catch (err) { toast(err.message, true); e.target.disabled = false; }
      } }) : null]);
  } catch (e) { openPanel('Reminders', [h('p', { class: 'msg error', text: e.message })]); }
}
async function rulePreview(vendor, category, tags) {
  const fields = { action: 'acctrule', vendor, category, tags: JSON.stringify(tags) };
  openPanel('Vendor rule', [spinner('Counting what would change…')]);
  try {
    const r = await api(Object.assign({ op: 'preview' }, fields));
    if (r.done === false && r.message) { openPanel('Vendor rule', [h('p', { class: 'msg error', text: r.message })]); return; }
    const total = r.clients.reduce((s, c) => s + (c.change || 0), 0);
    openPanel('Vendor rule', [h('p', { text: '"' + vendor + '" goes to ' + category + '.' }),
      h('ul', { class: 'bars' }, r.clients.map((c) => h('li', {}, h('div', { class: 'bar-top' }, h('span', { text: c.customer }),
        h('span', { text: c.skipped ? 'Skipped: ' + c.skipped : c.change + (c.change === 1 ? ' change' : ' changes') + (c.split ? ', ' + c.split + ' split left alone' : '') }))))),
      h('button', { type: 'button', class: 'btn', text: total ? 'Apply: change ' + total + ' and keep the rule' : 'Keep the rule for new receipts', onclick: async (e) => {
        e.target.disabled = true;
        try { await api(Object.assign({ op: 'apply' }, fields)); closePanel(); rules = null; dash = null; toast('Done. You can undo it under Vendor rule.'); redraw(); }
        catch (err) { toast(err.message, true); e.target.disabled = false; }
      } })]);
  } catch (e) { openPanel('Vendor rule', [h('p', { class: 'msg error', text: e.message })]); }
}
async function undoRule(r) {
  if (!confirm('Undo "' + r.vendor + '" → ' + r.category + '? The ' + r.changed + ' transactions go back to their old categories.')) return;
  try { const x = await api({ action: 'acctrule', op: 'undo', rule: r.id }); toast(x.message, x.done === false); rules = null; redraw(); } catch (e) { toast(e.message, true); }
}
// csvCell is books.js's (it also stops a cell from running as a spreadsheet formula)
const csv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
function statusCsv() {
  if (!dash) { toast('Open Clients first so Oscar has the numbers.', true); return; }
  const rows = [['Client', 'To look at', 'Amount to look at', 'Open questions', 'Overdue questions', 'Documents in', 'Documents asked', 'Next deadline', 'What', 'Status', 'AI confidence']]
    .concat(dash.clients.map((c) => c.error ? [c.customer, c.error] : [c.customer, c.look.count, c.look.amount, c.questions.open, c.questions.overdue, c.docs.in, c.docs.asked,
      c.deadline ? c.deadline.date : '', c.deadline ? c.deadline.what : '', c.deadline ? c.deadline.status : '', pct(c.confidence.clean, c.confidence.read)]));
  saveFile(new Blob([csv(rows)], { type: 'text/csv' }), 'Oscar client status ' + today() + '.csv');
}
async function plCsv(tags, from, to, btn) {
  btn.disabled = true;
  try {
    const r = await api({ action: 'acctpl', tags: JSON.stringify(tags), from, to });
    if (r.done === false) { toast(r.message, true); return; }
    const rows = [['Profit and loss', from + ' to ' + to]];
    r.pls.forEach((x) => {
      rows.push([], [x.customer]);
      if (x.error) { rows.push([x.error]); return; }
      rows.push(['Income']); Object.entries(x.pl.income).forEach(([k, v]) => rows.push([k, v])); rows.push(['Total income', x.pl.inc]);
      rows.push(['Expenses']); Object.entries(x.pl.expense).forEach(([k, v]) => rows.push([k === 'Tax' ? 'Sales tax' : k, v])); rows.push(['Total expenses', x.pl.exp], ['Net', x.pl.net]);
    });
    saveFile(new Blob([csv(rows)], { type: 'text/csv' }), 'Oscar P&Ls ' + from + ' to ' + to + '.csv');
  } catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; }
}

// ---------- her settings: category list (each new client starts with it), overdue days and the needs-action count ----------
let catsEditing = false; // the list shows read-only until she taps Edit, so a stray tap can't remove a category
function drawCatsView() {
  const cats = acctCats || [];
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', { text: 'My categories' }),
      cats.length ? h('button', { type: 'button', class: 'mini', text: 'Edit', onclick: () => { catsEditing = true; redraw(); } }) : null),
    h('p', { class: 'muted', text: 'Every new client starts with this list. Each client\'s own list can be changed in their sheet\'s Setup tab.' }),
    h('ul', { class: 'cat-view' }, cats.map((x) => h('li', {},
      h('div', { class: 'cat-top' }, h('b', { text: x.category }), h('span', { class: 'tag soft', text: x.taxed ? 'Taxed' : 'Not taxed' })),
      x.what ? h('span', { class: 'muted', text: x.what }) : null))));
}
function drawAcctSettings() {
  if (acctCats && acctCats.length && !catsEditing) return drawAcctOther(drawCatsView());
  const list = (acctCats || []).map((x) => Object.assign({}, x));
  const ul = h('ul', { class: 'edit-list', style: 'flex-direction:column' });
  const row = (x) => {
    const li = h('li', { style: 'flex-wrap:wrap' }, h('input', { type: 'text', maxlength: 60, value: x.category, placeholder: 'Category', 'aria-label': 'Category', oninput: (e) => { x.category = e.target.value; } }),
      h('button', { type: 'button', class: 'del', 'aria-label': 'Remove ' + (x.category || 'this category'), title: 'Remove', text: '×', onclick: () => { list.splice(list.indexOf(x), 1); li.remove(); } }),
      h('input', { type: 'text', maxlength: 300, value: x.what, placeholder: 'What goes here', 'aria-label': 'What goes here', style: 'flex-basis:100%', oninput: (e) => { x.what = e.target.value; } }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: x.taxed, onchange: (e) => { x.taxed = e.target.checked; } }), 'Taxed'));
    ul.append(li);
  };
  list.forEach(row);
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  const hasSaved = !!(acctCats && acctCats.length);
  return drawAcctOther(h('div', { class: 'card' }, h('h3', { text: hasSaved ? 'Editing my categories' : 'My categories' }),
    h('p', { class: 'muted', text: hasSaved ? 'Tap × to remove a category. Nothing changes until you save.' : 'Every new client starts with this list. Each client\'s own list can be changed in their sheet\'s Setup tab.' }), ul,
    h('button', { type: 'button', class: 'add', text: '+ Add a category', onclick: () => { const x = { category: '', what: '', taxed: true }; list.push(x); row(x); } }), msg,
    h('button', { type: 'button', class: 'btn', text: 'Save my categories', onclick: async (e) => {
      e.target.disabled = true;
      try { const r = await api({ action: 'acctcatsset', value: JSON.stringify(list) }); if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
        acctCats = r.categories; catsEditing = false; toast('Saved.'); redraw(); }
      catch (err) { msg.textContent = err.message; msg.hidden = false; } finally { e.target.disabled = false; }
    } }),
    hasSaved ? h('button', { type: 'button', class: 'btn quiet', text: 'Cancel', onclick: () => { catsEditing = false; redraw(); } }) : null));
}
// the settings cards under the category card
function drawAcctOther(catsCard) {
  const days = h('input', { type: 'number', min: 1, max: 60, value: (acctInfo && acctInfo.overdue_days) || 3 }), look = h('input', { type: 'number', min: 1, max: 100, value: lookMin() });
  return [catsCard,
    h('div', { class: 'card' }, h('h3', { text: 'Alerts' }), h('div', { class: 'opts' }, field('Questions are overdue after (days)', days), field('A client needs action at (receipts to look at)', look)),
      h('button', { type: 'button', class: 'mini', text: 'Save', onclick: async () => {
        try { const r = await api({ action: 'acctsettings', overdue_days: days.value, look_min: look.value }); if (r.done === false) { toast(r.message, true); return; }
          acctInfo = Object.assign({}, acctInfo, { overdue_days: +days.value, look_min: +look.value }); dash = null; acctQs = null; toast('Saved.'); } catch (e) { toast(e.message, true); } } })),
    h('div', { class: 'card' }, h('div', { class: 'set-row' }, h('label', { for: 'acctLight', text: 'Light mode' }),
      h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: 'acctLight', checked: store.get('oscarTheme') === 'light', onchange: () => $('themeSwitch').click() })),
      h('div', { class: 'set-row' }, h('span', { text: 'Signed in as ' + (store.get(ACCT_KEY) || '') }), h('button', { type: 'button', class: 'mini', text: 'Sign out', onclick: () => $('signOut').click() })))];
}

// ---------- the owner's side: the accountant's questions (Dashboard) and documents (Settings), and the badge ----------
function ownerSignedOut() { ownerQs = null; ownerDocs = null; } // books.js calls this on sign-out and on a client switch
function showAttention(a) {
  if (isAcct() || !a) return;
  const n = (a.questions || 0) + (a.docs || 0);
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  if (ownerQs && a.questions !== ownerQs.filter((q) => q.status === 'Open').length) ownerQs = null; // something new: fetch again
}
async function loadOwner(kind) {
  if (!navigator.onLine || loadOwner[kind]) return;
  loadOwner[kind] = true;
  try {
    const r = await api({ action: kind });
    if (kind === 'questions') ownerQs = r.questions || []; else ownerDocs = r.docs || [];
  } catch (e) { if (kind === 'questions') ownerQs = []; else ownerDocs = []; }
  finally { loadOwner[kind] = false; }
  redraw();
}
function askCard() {
  if (isAcct() || !isMgr()) return null;
  if (!ownerQs) { loadOwner('questions'); return null; }
  const open = ownerQs.filter((q) => q.status === 'Open');
  if (!ownerQs.length) return null;
  return h('div', { class: 'card' }, h('h3', {}, 'Questions from your accountant ', open.length ? h('span', { class: 'count', text: String(open.length) }) : null),
    open.length ? h('ul', { class: 'bars' }, open.map((q) => h('li', {}, h('b', { text: q.about }), h('p', { class: 'qa', text: q.question }),
      h('button', { type: 'button', class: 'mini', text: 'Answer', onclick: () => answerPanel(q) }))))
      : h('p', { class: 'muted', text: 'All answered. Thanks.' }));
}
function answerPanel(q) {
  const ans = h('textarea', { maxlength: 1000, placeholder: 'Like: Gas for the work truck' });
  let photo = '';
  const pick = h('input', { type: 'file', accept: 'image/*', class: 'file-in', tabindex: '-1', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { photo = await resizeToBase64(f); picked.textContent = 'Photo added.'; } catch (err) { toast('That photo couldn\'t be opened.', true); }
  } });
  const picked = h('p', { class: 'muted', role: 'status' });
  const msg = h('p', { class: 'msg error', hidden: true, role: 'alert' });
  openPanel('Answer your accountant', [h('p', { class: 'muted', text: q.by + ' asked about ' + q.about + ':' }), h('p', { class: 'qa', text: q.question }),
    field('Your answer', ans), pick, h('button', { type: 'button', class: 'mini', text: 'Add a photo', onclick: () => pick.click() }), picked, msg,
    h('button', { type: 'button', class: 'btn', text: 'Send the answer', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api(Object.assign({ action: 'answer', id: q.id, answer: ans.value }, photo ? { image: photo, mime_type: 'image/jpeg' } : {}));
        if (r.done === false) { msg.textContent = r.message; msg.hidden = false; return; }
        q.status = 'Answered'; closePanel(); toast(r.message || 'Sent.'); redraw(); refreshInfo();
      } catch (err) { msg.textContent = err.message; msg.hidden = false; }
      finally { e.target.disabled = false; }
    } })]);
}
function docsCard() {
  if (isAcct() || !isMgr()) return '';
  if (!ownerDocs) { loadOwner('docs'); return ''; }
  if (!ownerDocs.length) return '';
  const waiting = ownerDocs.filter((x) => x.status !== 'In');
  return h('div', { class: 'card' }, h('h3', {}, 'Documents your accountant needs ', waiting.length ? h('span', { class: 'count', text: String(waiting.length) }) : null),
    h('ul', { class: 'bars' }, ownerDocs.map((x) => {
      const pick = h('input', { type: 'file', accept: 'image/*,application/pdf', class: 'file-in', tabindex: '-1', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendDoc(x, f, btn); } });
      const btn = h('button', { type: 'button', class: 'mini', text: x.status === 'In' ? 'Send a new copy' : 'Send it', onclick: () => pick.click() });
      return h('li', {}, h('div', { class: 'bar-top' }, h('span', { text: x.name }), h('span', { text: x.status === 'In' ? 'Sent ' + shortDay(x.uploaded) : x.dueDay ? 'Due ' + shortDay(x.dueDay) : 'Waiting' })), pick, btn);
    })));
}
async function sendDoc(x, f, btn) {
  if (f.size > 8 * 1024 * 1024 && f.type === 'application/pdf') { toast('That PDF is over 8 MB. Send a smaller one.', true); return; }
  btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const pdf = f.type === 'application/pdf';
    const file = pdf ? await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); }) : await resizeToBase64(f);
    const r = await api({ action: 'docup', id: x.id, file, mime_type: pdf ? 'application/pdf' : 'image/jpeg' });
    if (r.done === false) { toast(r.message, true); return; }
    ownerDocs = r.docs; toast(r.message || 'Sent.'); redraw(); refreshInfo();
  } catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; btn.textContent = 'Send it'; }
}

// ---------- start: an accountant who was signed in goes back to where she was ----------
const unlockCode = (location.hash.match(/^#unlock=([a-f0-9]{64})$/i) || [])[1];
if (unlockCode) unlockFromLink(unlockCode.toLowerCase());
else if (isAcct() && store.get(PIN_KEY)) acctEnter();
else if (isAcct()) showPin(false);
