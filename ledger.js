'use strict';

const byId = (id) => document.getElementById(id);
// t fills {name} placeholders; html builds markup. Values are escaped by the caller.
const t = (message, values = {}) => (message ?? '').replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token);
const html = (chunks, ...values) => chunks.reduce((sum, chunk, index) => sum + chunk + (values[index] ?? ''), '');
const storageKey = 'kwanja-demo-ledger';
// config.js sets window.KWANJA_API: '' = same origin as the page, 'https://api.example.com' = a separate API origin, null = offline demo.
const apiBase = window.KWANJA_API === undefined ? '' : window.KWANJA_API;
const apiMode = apiBase !== null && (location.protocol === 'http:' || location.protocol === 'https:');
const pwaEnabled = window.KWANJA_PWA === true && 'serviceWorker' in navigator;
const demoBusiness = 'Westlands Device Repair';
const nairobiDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dateFormat = new Intl.DateTimeFormat('en-KE', { day: 'numeric', month: 'short' });
const numberFormat = new Intl.NumberFormat('en-KE');
const decimalFormat = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const directions = { receivable: 'Owed to you', payable: 'You owe' };
const entryKinds = { repair: 'Repair', device_sale: 'Device sale', parts: 'Parts', other: 'Other' };
const pageTitles = { overview: 'Overview', ledger: 'Debts', contacts: 'Contacts', insights: 'Insights', settings: 'Settings', history: 'Activity', closing: 'Close the day', notifications: 'Email reports' };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function ledgerDay() {
  const [day, month, year] = nairobiDate.format().split('/').map(Number);
  return new Date(year, month - 1, day);
}

function localDate(date = ledgerDay()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

function daysFromToday(days) {
  const date = ledgerDay();
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function displayDate(value) {
  return dateFormat.format(new Date(`${value}T00:00:00`));
}

function formatAmount(cents) {
  return (cents % 100 === 0 ? numberFormat : decimalFormat).format(cents / 100).replace(/^-/, '−');
}

const money = (cents) => `KES\u00a0${formatAmount(cents)}`;
const icon = (name) => html`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const paidTotal = (entry) => entry.payments.reduce((sum, payment) => sum + payment.cents, 0);
const outstanding = (entry) => entry.cents - paidTotal(entry);
const isOverdue = (entry) => Boolean(entry.due && entry.due < localDate() && outstanding(entry) > 0);
const followUpDay = (entry) => entry.promised_on || entry.due || entry.pickup_on || '';
const plural = (count, singular, pluralForm = `${singular}s`) => {
  return `${count} ${count === 1 ? singular : pluralForm}`;
};
const empty = (message) => html`<p class="empty">${t(message)}</p>`;
// The first screens of a new shop: a picture of what will be here, then the ways to start.
const startRow = (action, mark, title, hint, extra = '') => html`<button class="start-row" type="button" data-action="${action}"${extra}><span class="start-icon" aria-hidden="true">${icon(mark)}</span>
  <span class="start-copy"><b>${t(title)}</b><small>${t(hint)}</small></span>${icon('chevron')}</button>`;
const startPanel = (art, title, text) => html`<div class="start">
  <div class="start-hero"><div class="start-art" aria-hidden="true">${art}</div><strong>${t(title)}</strong><p>${t(text)}</p></div>
  <div class="start-rows">
    ${startRow('new', 'in', 'A customer owes you', 'Repair balance or a device sold on credit')}
    ${startRow('new', 'out', 'You owe a supplier', 'Parts or a stock bill', ' data-direction="payable"')}
    ${apiMode && workshopLedger ? startRow('import', 'download', 'Import a spreadsheet', 'Bring in your records from a CSV file') : ''}
  </div></div>`;
const emptyLedger = () => startPanel(icon('ledger'), 'No debts yet', 'Add a customer balance or a supplier bill to track payments here.');
const emptyContacts = () => startPanel(icon('people'), 'No contacts yet', 'Add a debt to start a contact’s payment history.');

function sampleRepair() {
  return {
    id: 'sample-repair', contact: 'Amina Mwangi', note: 'Laptop screen replacement', direction: 'receivable',
    kind: 'repair', job_reference: 'WS-014', cents: 820000, due: daysFromToday(-2), pickup_on: daysFromToday(-2),
    date: daysFromToday(-5), payments: [{ cents: 200000, date: daysFromToday(-5), is_deposit: true }],
  };
}

function seedLedger() {
  return [
    sampleRepair(),
    { id: 'metro', contact: 'Metro IT Services', note: 'Refurbished laptop', direction: 'receivable', kind: 'device_sale', job_reference: 'SALE-082', cents: 3040000, due: daysFromToday(7), date: daysFromToday(-7), payments: [{ cents: 500000, date: daysFromToday(-7), is_deposit: true }] },
    { id: 'parts', contact: 'City Parts Supply', note: 'Replacement screens and SSDs', direction: 'payable', kind: 'parts', cents: 1840000, due: daysFromToday(4), date: daysFromToday(-9), payments: [] },
    { id: 'brian', contact: 'Brian Otieno', note: 'Phone charging port replacement', direction: 'receivable', kind: 'repair', job_reference: 'WS-019', cents: 350000, due: localDate(), pickup_on: localDate(), date: daysFromToday(-1), payments: [] },
  ];
}

function readLedger() {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved ? JSON.parse(saved) : seedLedger();
  } catch {
    return seedLedger();
  }
}

let entries = apiMode ? [] : readLedger();
let workshopLedger = !apiMode;
let guidedRepair = sampleRepair();
let businessName = demoBusiness;
let apiReady = !apiMode;
let toastTimeout;
let activeEntry;
let returnFocus;
const dialog = byId('dialog');
const dialogContent = byId('dialog-content');

function notify(message, done = false) {
  clearTimeout(toastTimeout);
  byId('toast').classList.toggle('done', done);
  byId('toast').textContent = t(message);
  toastTimeout = setTimeout(() => { byId('toast').textContent = ''; }, 3400);
}

function saveLedger(nextEntries, message) {
  if (apiMode) {
    entries = nextEntries;
    render();
    notify(message);
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(nextEntries));
  } catch {
    message += ' Browser storage is unavailable.';
  }
  entries = nextEntries;
  render();
  notify(message);
}

let clerk = null;
let authMode = apiMode ? 'pending' : 'offline';
// Kwanja's own sign-in (the server's /api/auth). Clerk's code goes once every shop has moved.
let ownUser = null;
let isAdmin = false;

// Kwanja's own administrators get a way into the dashboard. The server decides who they are.
async function checkAdmin() {
  isAdmin = false;
  if (authMode !== 'own') return;
  try { isAdmin = (await fetch(`${apiBase}/api/admin/session`, { credentials: 'include', cache: 'no-store' })).ok; } catch { /* Offline: no admin entry. */ }
}
const realAccount = () => authMode === 'clerk' || authMode === 'own';
const hasSession = () => (authMode === 'own' ? !!ownUser : authMode === 'clerk' && !!clerk?.session);
const signedInId = () => (authMode === 'own' ? ownUser?.email : clerk?.user?.id);
const signedInEmail = () => (authMode === 'own' ? ownUser?.email : clerk?.user?.primaryEmailAddress?.emailAddress) || '';

async function authHeaders() {
  // Says whose books this tab shows, so the server can refuse if another tab logged in as someone else.
  if (authMode === 'own') return ownUser ? { 'X-Kwanja-Account': ownUser.email } : {};
  if (!clerk?.session) return {};
  const token = await clerk.session.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const rateMessage = 'Too many requests. Please wait a minute and try again.';

async function api(path, options = {}) {
  if (!navigator.onLine) throw new Error('You’re offline. Reconnect and try again.');
  // The session cookie travels only with our own sign-in; Clerk sends a header instead.
  const credentials = authMode === 'own' ? 'include' : 'same-origin';
  const response = await fetch(`${apiBase}/api${path}`, { ...options, credentials, headers: { ...options.headers, ...(await authHeaders()) }, cache: 'no-store' });
  if (response.status === 401 && hasSession() && !path.startsWith('/auth/')) {
    await leaveSession({ expired: true });
    throw new Error('Your session has ended. Sign in again.');
  }
  if (response.status === 412) {
    location.reload();
    throw new Error('Another account is logged in on this browser.');
  }
  // Sign-in limits explain themselves; the general one does not need to.
  if (response.status === 429 && !path.startsWith('/auth/')) throw new Error(rateMessage);
  if (response.status === 413) throw new Error('The selected file is too large.');
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Object.assign(new Error(typeof body.detail === 'string' ? body.detail : 'Kwanja could not complete this request.'), { status: response.status });
  }
  return response;
}

async function loadApiLedger() {
  const status = byId('connection-status');
  status.hidden = false;
  status.textContent = t('Loading ledger…');
  document.querySelectorAll('[data-action="new"], [data-action="export"]').forEach((button) => { button.disabled = true; });
  try {
    const [business, debts] = await Promise.all(['/business', '/entries'].map(async (path) => (await api(path)).json()));
    businessName = business.name;
    entries = debts;
    await loadProfile();
    apiReady = true;
    status.hidden = true;
    document.querySelectorAll('[data-action="new"], [data-action="export"]').forEach((button) => { button.disabled = false; });
  } catch {
    status.innerHTML = html`<span>Could not connect to the ledger.</span> <button class="button" type="button" data-action="retry">Try again</button>`;
  }
  render();
  if (status.hidden) offerWalkthrough();
}

async function submitToApi(form, path, payload, idempotent = true) {
  const data = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (idempotent) {
    if (form.dataset.unsure && form.dataset.unsure !== data) {
      delete form.dataset.unsure;
      showError(form, 'The last try may have been saved. Check Activity first. Tap Save again only if it is not there.');
      return null;
    }
    if (form.dataset.payload !== data) {
      form.dataset.payload = data;
      form.dataset.requestKey = crypto.randomUUID();
    }
    headers['Idempotency-Key'] = form.dataset.requestKey;
  }
  form.dataset.busy = 'true';
  const buttons = [...form.querySelectorAll('button:not(:disabled)'), dialog.querySelector('[data-action="close"]')];
  buttons.forEach((button) => { button.disabled = true; });
  form.inert = true;
  form.setAttribute('aria-busy', 'true');
  const pending = form.querySelector('button[type="submit"]');
  const label = pending?.textContent;
  if (pending) pending.textContent = /preview/.test(path) ? 'Checking…' : 'Saving…';
  try {
    const response = await api(path, { method: 'POST', headers, body: data });
    delete form.dataset.unsure;
    return response.status === 204 ? true : await response.json();
  } catch (error) {
    // No answer, or a server fault, leaves it unknown whether the record was made.
    if (idempotent && (error instanceof TypeError || error.status >= 500)) form.dataset.unsure = data;
    showError(form, error.message === 'Failed to fetch' ? 'Connection lost. Try again when you are back online.' : error.message);
    return null;
  } finally {
    delete form.dataset.busy;
    form.inert = false;
    form.removeAttribute('aria-busy');
    if (pending) pending.textContent = label;
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function avatar(name) {
  const initials = name.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
  const color = [...name].reduce((sum, char) => sum + char.codePointAt(0), 0) % 4;
  return html`<span class="contact-avatar avatar-${color}" aria-hidden="true">${escape(initials)}</span>`;
}

function entryStatus(entry) {
  if (!outstanding(entry)) return { text: t('Settled'), color: 'paid' };
  if (isOverdue(entry)) return { text: `${plural(Math.round((Date.parse(localDate()) - Date.parse(entry.due)) / 86400000), 'day')} late`, color: 'overdue' };
  if (entry.due) return { text: t('Due {date}', { date: displayDate(entry.due) }), color: '' };
  return { text: t('Open'), color: '' };
}

function entryDescription(entry) {
  return [t(entryKinds[entry.kind]), entry.job_reference, entry.note].filter(Boolean).join(' · ') || t(directions[entry.direction]);
}

const signed = (entry) => (!outstanding(entry) ? money(entry.cents) : `${entry.direction === 'payable' ? '\u2212' : '+'}${money(outstanding(entry))}`);

function entryRow(entry, compact = false) {
  const status = entryStatus(entry);
  const what = escape(compact === true ? `${t(directions[entry.direction])} · ${t('added')} ${displayDate(entry.date)}` : entryDescription(entry));
  const who = escape(compact === true ? entryDescription(entry) : entry.contact);
  return html`<button class="entry-row${signed(entry).length > 15 ? ' long' : ''}${compact === true ? ' compact' : ''}" type="button" data-action="detail" data-direction="${entry.direction}" data-settled="${!outstanding(entry)}" data-entry="${escape(entry.id)}">
    ${compact === true ? '' : html`<span class="row-face">${avatar(entry.contact)}<span class="row-badge ${entry.direction}" aria-hidden="true">${icon(entry.direction === 'receivable' ? 'in' : 'out')}</span></span>`}
    <span class="row-main"><small>${what}</small><strong>${who}</strong></span>
    <span class="row-side"><strong class="row-amount"><span class="sr-only">${t(directions[entry.direction])}, </span>${signed(entry)}</strong>
    <small class="row-status ${status.color}">${status.text}</small></span>
  </button>`;
}

function sortedEntries() {
  return [...entries].sort((left, right) => right.date.localeCompare(left.date));
}

function followUpQueue(receivables, today) {
  return receivables.filter((entry) => followUpDay(entry) && followUpDay(entry) <= today)
    .sort((a, b) => followUpDay(a).localeCompare(followUpDay(b)));
}

function renderFollowUp(due, today) {
  byId('follow-all').hidden = !due.length;
  byId('follow-all').textContent = due.length > 3 ? `View all ${due.length}` : 'View queue';
  return due.slice(0, 3).map((entry, index) => {
    // ISO calendar dates in Nairobi. Pickup and promised dates can differ from the debt due date.
    const days = Math.round((Date.parse(today) - Date.parse(followUpDay(entry))) / 86400000);
    const when = entry.promised_on || entry.due
      ? (days ? plural(days, 'day') + ' late' : 'Due today')
      : (days ? 'Pickup · ' + plural(days, 'day') + ' ago' : 'Pickup today');
    const balance = money(outstanding(entry));
    return html`<div class="follow-item">
      <button class="follow-record${balance.length > 13 ? ' long' : ''}" type="button" data-action="detail" data-entry="${escape(entry.id)}">
        <span class="order" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
        <span class="row-main"><strong>${escape(entry.contact)}</strong>
          <small><b class="${days ? 'late' : ''}">${when}</b> · ${escape(entryDescription(entry))}</small>
          ${entry.last_follow_up ? html`<small>Last contacted ${displayDate(entry.last_follow_up)}</small>` : ''}</span>
        <span class="row-amount">${balance}</span>
      </button>
      <button class="round" type="button" data-action="remind" data-entry="${escape(entry.id)}" aria-label="Remind ${escape(entry.contact)}">${icon('whatsapp')}</button>
    </div>`;
  }).join('') || empty(entries.length ? 'No customers to follow up today.' : 'No balances yet. Use + Sale to record your first sale.');
}

function renderOverview() {
  const open = entries.filter((entry) => outstanding(entry) > 0);
  const receivable = open.filter((entry) => entry.direction === 'receivable');
  const payable = open.filter((entry) => entry.direction === 'payable');
  const receiveTotal = receivable.reduce((sum, entry) => sum + outstanding(entry), 0);
  const payTotal = payable.reduce((sum, entry) => sum + outstanding(entry), 0);
  const overdue = receivable.filter(isOverdue).sort((a, b) => a.due.localeCompare(b.due));
  const overdueTotal = overdue.reduce((sum, entry) => sum + outstanding(entry), 0);
  const today = localDate();
  const queue = workshopLedger ? followUpQueue(receivable, today) : overdue;

  // Older installed pages can still request the legacy script URL during the update.
  const walletLayout = byId('net-amount').closest('.wallet-net');
  byId('net-amount').textContent = walletLayout ? money(receiveTotal - payTotal) : formatAmount(receiveTotal - payTotal);
  const overdueChip = byId('overdue-chip');
  overdueChip.hidden = !overdueTotal;
  overdueChip.innerHTML = overdueTotal ? t('{amount} overdue', { amount: `<b>${money(overdueTotal)}</b>` }) : '';
  byId('receivable-total').textContent = walletLayout ? formatAmount(receiveTotal) : money(receiveTotal);
  byId('receivable-total').parentElement.classList.toggle('long', formatAmount(receiveTotal).length > 9);
  byId('payable-total').textContent = walletLayout ? formatAmount(payTotal) : money(payTotal);
  byId('receivable-count').textContent = plural(receivable.length, 'open debt');
  // How much of the money on open debts has already come in.
  const billed = receivable.reduce((sum, entry) => sum + entry.cents, 0);
  const collected = billed - receiveTotal;
  byId('balance-progress').hidden = !billed;
  byId('balance-fill').style.width = billed ? `${Math.round((collected / billed) * 100)}%` : '0';
  byId('balance-collected').innerHTML = collected
    ? t('{paid} collected of {total}', { paid: `<b>${money(collected)}</b>`, total: `<b>${money(billed)}</b>` })
    : t('Nothing collected yet on {total}', { total: `<b>${money(billed)}</b>` });
  byId('payable-count').textContent = plural(payable.length, 'open bill');

  byId('follow-section').hidden = !entries.length && !financeReady;
  byId('recent-section').hidden = !entries.length;
  byId('legacy-follow-add').hidden = workshopLedger;
  const first = queue[0];
  const bannerTitle = workshopLedger ? plural(queue.length, 'balance to follow up', 'balances to follow up') : `${plural(overdue.length, 'debt')} · ${t('Overdue')}`;
  const bannerDetail = workshopLedger ? t('Start with {contact}.', { contact: first?.contact || '' }) : t('{amount} is past due. Start with {contact}.', { amount: money(overdueTotal), contact: first?.contact || '' });
  byId('banner').innerHTML = !entries.length
    ? html`<div class="banner-copy"><strong>Start your ledger</strong><p>Record a repair deposit, a device sale on credit, or a parts bill.</p></div><button class="coin" type="button" data-action="new" aria-label="Add your first debt">${icon('plus')}</button>`
    : first
    ? html`<div class="banner-copy"><strong>${bannerTitle}</strong><p>${escape(bannerDetail)}</p></div>
       <button class="coin" type="button" data-action="remind" data-entry="${escape(first.id)}" aria-label="${escape(t('Remind {contact}', { contact: first.contact }))}">${icon('whatsapp')}</button>`
    : html`<div class="banner-copy"><strong>All caught up</strong><p>${t(workshopLedger ? 'No customer balances need follow-up today.' : 'Nobody owes you past their due date.')}</p></div><span class="coin" aria-hidden="true">${icon('check')}</span>`;

  const chase = [...open].sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || (a.due || '9').localeCompare(b.due || '9')).slice(0, 8);
  const followList = byId('follow-list');
  followList.classList.toggle('chase-row', !workshopLedger);
  followList.classList.toggle('workshop-follow-list', workshopLedger);
  followList.innerHTML = workshopLedger ? renderFollowUp(queue, today) : chase.map((entry) => html`<button class="chase" type="button" data-action="detail" data-entry="${escape(entry.id)}" data-direction="${entry.direction}">
    <span class="chase-face">${avatar(entry.contact)}<span class="chase-badge ${entry.direction}" aria-hidden="true">${icon(entry.direction === 'receivable' ? 'in' : 'out')}</span></span>
    <span class="chase-name">${escape(entry.contact.split(/\s+/)[0])}</span></button>`).join('') || empty('Nothing open yet.');
  let day = '';
  byId('recent-list').innerHTML = sortedEntries().slice(0, 5).map((entry) => {
    const label = entry.date === today ? t('Today') : entry.date === daysFromToday(-1) ? t('Yesterday') : displayDate(entry.date);
    const head = label === day ? '' : html`<h3 class="day-head">${label}</h3>`;
    day = label;
    return head + entryRow(entry);
  }).join('') || empty('Nothing here yet.');
  byId('quick-remind').href = workshopLedger ? '#ledger/followup' : '#ledger/receivable';
}

// Today's business. Shown only when the server offers the finance records; all sums come from it.
let financeReady = false;
let emailReady = false;
let profileReady = false;
let invoicesReady = false;
let dayPeriod = 'today';
let dayRange = null;
let dayItems = [];
let dayTotals;
const txnIndex = new Map();
let dayRequest = 0;
const methodNames = { mpesa: 'M-Pesa', cash: 'Cash', bank: 'Bank', unknown: 'Method not noted' };
const purposeNames = { sale: 'Sale', debt: 'Debt paid', deposit: 'Deposit', expense: 'Expense', stock: 'Stock', supplier: 'Supplier paid', fee: 'Charges', withdrawal: 'Owner took money', refund: 'Refund', transfer: 'Moved money', credit: 'Sold on credit' };
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' });

function periodRange() {
  if (dayPeriod === 'dates' && dayRange) return dayRange;
  const end = localDate();
  if (dayPeriod === 'yesterday') return [daysFromToday(-1), daysFromToday(-1)];
  if (dayPeriod === 'week') return [daysFromToday(-((new Date(`${end}T00:00:00`).getDay() + 6) % 7)), end];
  if (dayPeriod === 'month') return [`${end.slice(0, 8)}01`, end];
  return [end, end];
}

const signedMoney = (cents) => `${cents > 0 ? '+' : cents < 0 ? '\u2212' : ''}${money(Math.abs(cents))}`;

// A sale paid partly in cash and partly by M-Pesa is saved as two rows made together. Show it once.
function groupRows(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = item.sale_id && item.flow === 'in' ? `${item.sale_id}|${item.created_at}|${item.purpose}|${item.reversed}` : item.id;
    groups.set(key, [...(groups.get(key) || []), item]);
  });
  return [...groups.values()].map((parts) => ({ ...parts[0], parts, cents: parts.reduce((total, part) => total + part.cents, 0) }));
}

const flowIcons = { in: ['green', 'in'], out: ['orange', 'out'], transfer: ['', 'repeat'], credit: ['blue', 'ledger'] };

function moneyRow(item) {
  const parts = item.parts || [item];
  parts.forEach((part) => txnIndex.set(part.id, part));
  const title = item.purpose === 'transfer' ? `Moved ${item.flow === 'out' ? 'from' : 'to'} ${methodNames[item.method]}` : item.description || item.category || purposeNames[item.purpose];
  const entry = item.entry_id && entries.find((other) => other.id === item.entry_id);
  const badge = item.reversed ? ['removed', t('Removed')] : item.purpose === 'credit' ? ['owed', t('On credit')]
    : item.purpose === 'deposit' ? ['held', t('Deposit')] : item.purpose === 'sale' && entry && outstanding(entry) > 0 ? ['owed', t('Part paid')] : null;
  const methods = [...new Set(parts.map((part) => methodNames[part.method]).filter(Boolean))].join(' + ');
  const detail = [badge ? '' : purposeNames[item.purpose], item.contact, methods, item.date === localDate() ? clockFormat.format(new Date(item.created_at)) : displayDate(item.date)]
    .filter((part, index, all) => part && part !== title && all.indexOf(part) === index).join(' · ');
  const amount = item.flow ? signedMoney(item.flow === 'in' ? item.cents : -item.cents) : money(item.cents);
  const [tone, name] = flowIcons[item.purpose === 'transfer' ? 'transfer' : item.flow || 'credit'];
  return html`<button type="button" data-action="txn" data-id="${item.id}" class="money-row" data-flow="${item.flow || 'credit'}" data-removed="${item.reversed}">
    <span class="tool-icon ${tone}" aria-hidden="true">${icon(name)}</span>
    <span class="row-main"><strong>${escape(title)}</strong><small>${badge ? `<i class="badge ${badge[0]}">${escape(badge[1])}</i> ` : ''}${escape(detail)}</small></span>
    <b class="day-money">${amount}</b></button>`;
}

const dayLists = {
  received: ['Money received', (item) => item.flow === 'in' && item.purpose !== 'transfer'],
  sales: ['Sales', (item) => item.purpose === 'credit' || item.purpose === 'sale'],
  spent: ['Money spent', (item) => ['expense', 'stock', 'supplier', 'fee'].includes(item.purpose)],
  all: ['All transactions', () => true],
};

function paintDay(totals) {
  const part = (list, label, cents) => `<button type="button" data-action="day-list" data-list="${list}"><span>${label}</span><strong class="day-money">${money(cents)}</strong></button>`;
  byId('day-figures').innerHTML = html`
    <div class="day-hero">
      <svg class="contour" aria-hidden="true" viewBox="0 0 240 200" preserveAspectRatio="none">
        ${Array.from({ length: 24 }, (_, i) => `<path d="M${65 + 6*i} -10 C320 44 ${-25 + i*10} 70 260 ${118 + i*4}"/>`).join('')}
      </svg>
      <button type="button" class="hero-main" data-action="day-list" data-list="received">
        <span class="sr-only">Money received and breakdown</span>
        <strong class="day-money${formatAmount(totals.received_cents).length > 10 ? ' long' : ''}"><small>KES</small> ${formatAmount(totals.received_cents)}</strong>
      </button>
      <div class="hero-pair${[totals.spent_cents, totals.sales_cents].some(value => money(value).length > 13) ? ' stacked' : ''}">${part('sales', 'Sales', totals.sales_cents)}${part('spent', 'Spent', totals.spent_cents)}</div>
    </div>`;
}

function breakdown(totals) {
  const split = (by) => Object.entries(methodNames).filter(([key]) => key !== 'unknown' || by[key]).map(([key, name]) => `<span>${name} <b class="day-money">${formatAmount(by[key])}</b></span>`).join('');
  const extras = [['Refunded', totals.refunded_cents], ['Owner took', totals.withdrawn_cents], ['New balances owed', totals.new_credit_cents], ['Old debts collected', totals.recovered_cents]].filter(([, cents]) => cents);
  const closeOn = periodRange()[1];
  const closeText = closeOn === localDate() ? 'Review today’s cash and sales.' : closeOn === daysFromToday(-1) ? 'Review yesterday’s cash and sales.' : `Review cash and sales for ${displayDate(closeOn)}.`;
  return html`<div class="breakdown">
    <button class="button money-tools" type="button" data-action="record-money">${icon('repeat')} Payments, expenses & more</button>
    <h3>${dateSpan(periodRange())}</h3>
    <div class="day-split">${split(totals.received_by)}</div>
    <div class="day-net"><span>Net cash flow <button type="button" class="info" data-action="net-info" aria-expanded="false" aria-controls="net-about" aria-label="What is net cash flow?"><i aria-hidden="true">i</i></button></span><b class="day-money">${signedMoney(totals.net_cents)}</b></div>
    <div id="net-about" hidden><p>Money that came in, less money that went out. It is not profit: stock you still have and money owed to you are not in it.</p>
      ${extras.length ? `<dl class="day-extras">${extras.map(([label, cents]) => `<div><dt>${label}</dt><dd class="day-money">${money(cents)}</dd></div>`).join('')}</dl>` : ''}</div>

    <a class="button" href="#history" data-action="see-all">View activity</a>
    <section class="end-day">${icon('calendar')}<span><strong>End of day</strong><small>${closeText}</small></span><a class="more" href="#closing" data-action="close-day" data-day="${closeOn}">Close day →</a></section></div>`;
}

async function showBreakdown() {
  const [start, end] = periodRange();
  showDialog('Money breakdown', '<p class="loading-breakdown" role="status">Loading…</p>');
  const loading = dialogContent.querySelector('.loading-breakdown');
  try {
    const totals = await (await api(`/overview?start=${start}&end=${end}`)).json();
    if (dialog.open && loading.isConnected) showDialog('Money breakdown', breakdown(totals));
  } catch (error) {
    loading.textContent = error.message;
  }
}

async function renderDay() {
  const [start, end] = periodRange();
  const request = ++dayRequest;
  byId('day-title').textContent = { today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'This month', dates: 'Chosen dates' }[dayPeriod];
  byId('day-date').textContent = start === end ? displayDate(start) : `${displayDate(start)} – ${displayDate(end)}`;
  const error = byId('day-error');
  try {
    const query = `?start=${start}&end=${end}`;
    const [totals, items] = await Promise.all(['/overview', '/transactions'].map(async (path) => (await api(path + query)).json()));
    if (request !== dayRequest) return;
    dayItems = items;
    dayTotals = totals;
    error.hidden = true;
    paintDay(totals);
  } catch (failure) {
    if (request !== dayRequest) return;
    byId('day-figures').innerHTML = '';
    error.textContent = failure.message;
    error.hidden = false;
  }
}

function showDayList(name) {
  const [title, keep] = dayLists[name];
  const rows = groupRows(dayItems.filter((item) => !item.correction && !item.reversed && keep(item)));
  showDialog(t(title), `${name === 'received' ? breakdown(dayTotals) : ''}<div class="money-list">${rows.map(moneyRow).join('') || empty('Nothing recorded in this period.')}</div>`, null, 'float');
}

function showDayPeriods() {
  const option = (period, label) => `<button type="button" data-action="day-period" data-period="${period}"${period === dayPeriod ? ' aria-current="true"' : ''}>${label}</button>`;
  showDialog(t('Show'), `<div class="period-list">${option('today', 'Today')}${option('yesterday', 'Yesterday')}${option('week', 'This week')}${option('month', 'This month')}<button type="button" data-action="day-dates"${dayPeriod === 'dates' ? ' aria-current="true"' : ''}>Custom dates</button></div>`, '[aria-current]');
}

function showDayDates() {
  const [start, end] = periodRange();
  showDialog(t('Choose dates'), html`<form id="day-dates-form" class="form">
    <label class="field"><span>From</span><input type="date" name="start" required value="${start}" max="${localDate()}"></label>
    <label class="field"><span>To</span><input type="date" name="end" required value="${end}" max="${localDate()}"></label>
    <button class="pill primary block" type="submit">Show</button></form>`);
  byId('day-dates-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = new FormData(event.target);
    dayRange = [values.get('start'), values.get('end')].sort();
    dayPeriod = 'dates';
    dialog.close();
    renderDay();
  });
}

function route() {
  const [page, filter] = location.hash.slice(1).split('/');
  const selectedFilter = ['receivable', 'payable', 'paid'].includes(filter) || (filter === 'followup' && workshopLedger) ? filter : 'all';
  const offered = Object.hasOwn(pageTitles, page) && byId(`${page}-view`) && (financeReady || !['history', 'closing', 'insights'].includes(page)) && (emailReady || page !== 'notifications');
  return { page: offered ? page : 'overview', filter: selectedFilter };
}

function isWorkspaceRoute() {
  return Object.hasOwn(pageTitles, location.hash.slice(1).split('/')[0]);
}

const searchText = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const searchReference = (value) => searchText(value).replace(/[\s./_-]+/g, '');

function matchesContact(entry, query) {
  if (!query || searchText(entry.contact).includes(query)) return true;
  const phoneDigits = /^[+\d\s().-]+$/.test(query) ? query.replace(/\D/g, '') : '';
  if (!phoneDigits || !entry.phone) return false;
  const mobile = kenyanMobile(entry.phone);
  const digits = (mobile || entry.phone).replace(/\D/g, '');
  return digits.includes(phoneDigits) || Boolean(mobile && `0${digits.slice(3)}`.includes(phoneDigits));
}

function ledgerResults(filter, query, source = sortedEntries()) {
  const reference = searchReference(query);
  const base = filter === 'followup'
    ? followUpQueue(source.filter((entry) => entry.direction === 'receivable' && outstanding(entry) > 0), localDate()) : source;
  return base.filter((entry) => {
    const matchesFilter = filter === 'all' || filter === 'followup' || (filter === 'paid' ? !outstanding(entry) : filter === entry.direction && outstanding(entry) > 0);
    return matchesFilter && (matchesContact(entry, query) || searchText(`${entry.contact} ${entryDescription(entry)}`).includes(query)
      || (reference && entry.job_reference && searchReference(entry.job_reference).includes(reference)));
  });
}

function balanceFor(items, direction) {
  return items.reduce((sum, entry) => sum + (entry.direction === direction ? outstanding(entry) : 0), 0);
}

function renderLedger() {
  const { filter } = route();
  const query = searchText(byId('search').value);
  // Both balance links reflect the search so users can switch sides without losing it.
  const matches = ledgerResults('all', query);
  const follow = ledgerResults('followup', '', matches);
  const rows = filter === 'all' ? matches : filter === 'followup' ? follow : ledgerResults(filter, '', matches);
  document.querySelectorAll('[data-filter]').forEach((link) => {
    if (link.dataset.filter === filter) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });

  const hidden = document.documentElement.classList.contains('hide-amounts');
  byId('ledger-in').textContent = hidden ? '••••' : money(balanceFor(matches, 'receivable'));
  byId('ledger-out').textContent = hidden ? '••••' : money(balanceFor(matches, 'payable'));
  byId('ledger-balances').classList.toggle('wide-values',
    [byId('ledger-in'), byId('ledger-out')].some(item => item.textContent.length > 13));
  byId('ledger-people').textContent = new Set(entries.map((entry) => searchText(entry.contact))).size || '';
  byId('follow-count').textContent = follow.length || '';
  const heading = { all: 'Latest entries', followup: 'Follow-up due', paid: 'Settled', ...directions }[filter];
  const count = query ? plural(rows.length, 'match', 'matches') : plural(rows.length, 'entry', 'entries');
  byId('ledger-sub').innerHTML = html`<h2>${heading}</h2><span>${count}</span>`;
  byId('ledger-add').dataset.direction = filter;
  ['ledger-add', 'ledger-sub', 'ledger-balances', 'ledger-search', 'filters', 'ledger-tools'].forEach((id) => { byId(id).hidden = !entries.length; });
  byId('ledger-list').innerHTML = rows.length ? html`<div class="search-results">${rows.map((entry) => entryRow(entry)).join('')}</div>` : (entries.length
    ? empty(query ? (filter === 'all' ? 'No entries match your search.' : 'No matches in this filter. Choose All entries to search the full ledger.') : 'No entries in this view.')
    : emptyLedger());
}

function showLedgerFiles() {
  showDialog('CSV files', html`<div class="set-list">
    ${apiMode && workshopLedger ? html`<button class="set-row" type="button" data-action="import" id="import-entry"><span class="set-icon">${icon('download')}</span><span class="set-copy"><b>Import CSV</b><small>Preview spreadsheet rows before adding them</small></span>${icon('chevron')}</button>` : ''}
    <button class="set-row" type="button" data-action="export"><span class="set-icon">${icon('send')}</span><span class="set-copy"><b>Export CSV</b><small>Download the full ledger or current results</small></span>${icon('chevron')}</button>
  </div>`);
}

function contactCard(items, expanded) {
  const first = items[0];
  const incoming = balanceFor(items, 'receivable');
  const outgoing = balanceFor(items, 'payable');
  const open = items.filter(entry => outstanding(entry)).length;
  const description = items.length === 1 ? entryDescription(first) : open ? plural(open, 'open entry', 'open entries') : plural(items.length, 'entry', 'entries');
  const amount = (label, value, tone) => value ? html`<span class="contact-balance ${tone}"><small>${label}</small><strong class="cg-net">${money(value)}</strong></span>` : '';
  const summary = html`${avatar(first.contact)}
    <span class="contact-name"><strong>${escape(first.contact)}</strong><small>${escape(description)}</small></span>
    <span class="contact-totals">${amount('Owes you', incoming, 'receivable')}${amount('You owe', outgoing, 'payable')}${open ? '' : 'Settled'}</span>
    ${icon('chevron')}`;
  return html`<details data-contact="${escape(first.contact)}"${expanded ? ' open' : ''}>
    <summary class="contact-summary">${summary}</summary>
    <div class="contact-history">${items.map((entry) => entryRow(entry, true)).join('')}</div>
  </details>`;
}

function renderContacts() {
  const list = byId('contacts-list');
  const expanded = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.contact));
  const groups = new Map();
  for (const entry of sortedEntries()) {
    const name = entry.contact.toLocaleLowerCase();
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
  }
  const query = searchText(byId('contact-query').value);
  const filter = byId('contact-filters').querySelector('[aria-pressed=true]').dataset.contactFilter;
  const contacts = [...groups.values()].filter(items => {
    const open = items.some(entry => outstanding(entry) > 0);
    return (filter === 'all' || (filter === 'open' ? open : !open)) && items.some(entry => matchesContact(entry, query));
  }).sort((a, b) => a[0].contact.localeCompare(b[0].contact));
  ['contact-search', 'contact-filters', 'contacts-sub'].forEach(id => { byId(id).hidden = !groups.size; });
  byId('contacts-sub').innerHTML = html`<h2>${query ? 'Search results' : 'A–Z'}</h2><span>${plural(contacts.length, 'contact')}</span>`;
  list.innerHTML = !groups.size ? emptyContacts() : contacts.length
    ? html`<div class="contact-directory">${contacts.map(items => contactCard(items, expanded.has(items[0].contact))).join('')}</div>`
    : empty(query ? 'No contacts match your search.' : 'No contacts in this view.');
}

function render() {
  const { page } = route();
  for (const name of Object.keys(pageTitles)) {
    const view = byId(`${name}-view`);
    if (view) view.hidden = !apiReady || name !== page;
  }
  const overviewPrivacy = byId('overview-privacy');
  if (overviewPrivacy) overviewPrivacy.hidden = !apiReady || page !== 'overview';
  const sale = document.querySelector('.fab');
  sale.dataset.action = financeReady ? 'new-sale' : 'new';
  sale.querySelector('span').textContent = financeReady ? 'Sale' : 'Add debt';
  sale.disabled = !apiReady;
  document.querySelector('.day-top').hidden = !financeReady || !apiReady || page !== 'overview';
  document.querySelectorAll('[data-nav]').forEach((link) => {
    // Contacts is one of the tabs under Debts.
    if (link.dataset.nav === (page === 'contacts' ? 'ledger' : page)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  byId('account').hidden = !hasSession();
  byId('account-email').textContent = byId('account').hidden ? t('Demo workspace') : signedInEmail();
  byId('shop-name').textContent = businessName || 'Kwanja';
  byId('settings-shop').textContent = businessName || 'Kwanja';
  byId('settings-initials').textContent = (businessName || 'Kwanja').trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase();
  byId('settings-import').hidden = !apiMode || !workshopLedger;
  byId('account').querySelector('[data-action="account-security"]').hidden = !passwordAuthEnabled();
  byId('follow-filter').hidden = !workshopLedger;
  byId('closing-date').max = byId('history-start').max = byId('history-end').max = localDate();
  byId('page-title').textContent = t(pageTitles[page]);
  byId('page-context').textContent = page === 'overview' && !realAccount() ? `${businessName} · ${t('Demo workspace')}` : businessName;
  if (page === 'overview') renderOverview();
  const dayOn = financeReady && apiReady;
  byId('day').hidden = !dayOn;
  byId('overview-view').classList.toggle('has-day', dayOn);
  if (overviewPrivacy && dayOn) overviewPrivacy.hidden = true;
  if (dayOn && page === 'overview') renderDay();
  if (page === 'ledger') renderLedger();
  if (page === 'contacts') renderContacts();
  if (page === 'insights' && apiReady) renderInsights();
  if (page === 'history' && apiReady) renderHistory();
  if (page === 'closing' && apiReady) renderClosing();
  if (page === 'notifications' && apiReady) renderNotifications();
}

function showDialog(title, content, focusSelector, kind = 'float') {
  discardNext = null;
  if (!dialog.open) {
    returnFocus = document.activeElement;
    if (isWorkspaceRoute() && !history.state?.shopDialog) history.pushState({ shopDialog: true }, '');
  }
  dialog.className = kind;
  dialog.querySelector('.discard-bar')?.remove();
  byId('dialog-title').textContent = title;
  dialogContent.innerHTML = content;
  if (!dialog.open) dialog.showModal();
  const target = focusSelector && dialogContent.querySelector(focusSelector);
  if (target) target.focus();
  else byId('dialog-title').focus();
  dialog.scrollTop = 0;
}

// Only what this server can do is shown.
function walkthroughSteps() {
  return [
    ['Record your money', 'plus', financeReady
      ? 'Tap + Sale for a sale. Open Menu for payments, invoices, expenses and other records.'
      : 'Tap + to add a debt. For a repair, you can include the job reference, deposit and pickup date.'],
    ['Print a receipt', 'files', financeReady
      ? 'After saving a sale, tap Generate receipt. Share it on WhatsApp or download it as a PDF.'
      : 'Open a customer’s balance and choose Receipt. Share it on WhatsApp or download it as a PDF.'],
    ['Make receipts yours', 'settings', 'Open Menu, My shop, then Business profile, to add your logo, contacts, till number and warranty.'],
    financeReady && ['See the whole story', 'wallet', 'Tap a transaction to see what is paid, what is owed and its payment history. Take a payment or correct a mistake from there.'],
    ['Follow up on a balance', 'whatsapp', workshopLedger
      ? 'Open Menu, Shop records, then Follow-ups, to see who to chase. Check the WhatsApp message before you send it.'
      : 'Open a customer’s unpaid entry and choose WhatsApp reminder. Check the message before you send it.'],
    financeReady && ['Close the day', 'check', 'Open Menu, Reports, then Close the day, to compare the cash you count with what your records expect.'],
  ].filter(Boolean);
}
const seenWalkthroughs = new Set();

function walkthroughKey() {
  if (realAccount()) return signedInId() ? `kwanja-walkthrough:${signedInId()}` : '';
  return 'kwanja-walkthrough:demo';
}

function offerWalkthrough() {
  if (dialog.open || !welcome.hidden || (realAccount() && entries.length)) return;
  const key = walkthroughKey();
  if (!key || seenWalkthroughs.has(key)) return;
  try { if (localStorage.getItem(key)) return; } catch { /* storage unavailable */ }
  if (!byId('main').contains(document.activeElement)) byId('main').focus({ preventScroll: true });
  showWalkthrough();
}

function showWalkthrough(index = 0) {
  const steps = walkthroughSteps();
  const [title, symbol, copy] = steps[index];
  const last = index === steps.length - 1;
  showDialog(t(title), html`<div class="walkthrough" data-walkthrough-step="${index}">
    <div class="walkthrough-card">
      <span class="walkthrough-icon">${icon(symbol)}</span>
      <div><p class="walkthrough-count">${t('Step {step} of {total}', { step: index + 1, total: steps.length })}</p><p>${t(copy)}</p></div>
    </div>
    <div class="walkthrough-actions">
      <button class="link" type="button" data-action="close">${t(last ? 'Done' : 'Skip walkthrough')}</button>
      <div>
        ${index ? html`<button class="button" type="button" data-action="walkthrough-back">Back</button>` : ''}
        <button class="button primary" type="button" data-action="${last ? 'walkthrough-add' : 'walkthrough-next'}">${t(last ? (financeReady ? 'Record a sale' : 'Add a debt') : 'Next')}</button>
      </div>
    </div>
  </div>`);
}

function rememberWalkthrough() {
  const key = walkthroughKey();
  if (!key) return;
  seenWalkthroughs.add(key);
  try { localStorage.setItem(key, '1'); } catch { /* storage unavailable */ }
}

function field(label, control, help = '') {
  return html`<label class="field"><span>${t(label)}</span>${control}${help ? html`<small>${t(help)}</small>` : ''}</label>`;
}

function dateField(label, name, value = '', help = '') {
  return field(label, html`<input type="date" name="${name}" value="${escape(value)}">`, help);
}

// The phone's own contact picker, where the browser has one. Only the person chosen is shared with the page.
const canPickContacts = () => Boolean(navigator.contacts?.select && window.ContactsManager);
const pickButton = () => (canPickContacts()
  ? html`<button class="button pick-contact" type="button" data-action="phone-contacts">${icon('people')}Choose from phone contacts</button>` : '');

async function chooseFromPhone() {
  const form = dialogContent.querySelector('form');
  let person;
  try {
    [person] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
  } catch {
    return; // closed without choosing
  }
  if (!person || !form.isConnected) return;
  const { contact, phone } = form.elements;
  const name = person.name?.[0]?.trim();
  if (contact && !contact.readOnly && name) {
    contact.value = name.slice(0, 80);
    contact.dispatchEvent(new Event('input', { bubbles: true }));
    contact.blur();
  }
  const numbers = person.tel || [];
  const number = numbers.map(kenyanMobile).find(Boolean) || numbers[0];
  if (phone && number) phone.value = number.slice(0, 24);
  if (phone && !number) showError(form, 'That contact has no phone number. Type it in if you have it.');
}

// Choosing someone already in the ledger brings their saved number along.
dialogContent.addEventListener('input', (event) => {
  const { form, name, value } = event.target;
  if (form?.dataset.form !== 'new' || !form.elements.phone) return;
  const phone = form.elements.phone;
  if (name === 'phone') { delete phone.dataset.filled; return; }
  if (name !== 'contact' || (phone.value && !phone.dataset.filled)) return;
  const saved = entries.find((entry) => entry.phone && entry.contact.toLowerCase() === value.trim().toLowerCase());
  phone.value = saved ? saved.phone : '';
  if (saved) phone.dataset.filled = '1';
  else delete phone.dataset.filled;
});

function showNew(previous = null) {
  const names = [...new Set(entries.map((entry) => entry.contact))];
  const payable = previous?.direction === 'payable';
  showDialog(t('Add debt'), html`<form class="form" data-form="new">
    <div class="segment" role="radiogroup" aria-label="Direction">
      <label><input type="radio" name="direction" value="receivable"${payable ? '' : ' checked'}><span>Owed to you</span></label>
      <label><input type="radio" name="direction" value="payable"${payable ? ' checked' : ''}><span>You owe</span></label>
    </div>
    ${field('Contact', previous
      ? html`<input name="contact" value="${escape(previous.contact)}" readonly>`
      : html`<input name="contact" maxlength="80" list="contact-names" placeholder="Customer or supplier name" required>`)}
    <datalist id="contact-names">${names.map((name) => html`<option value="${escape(name)}"></option>`).join('')}</datalist>
    ${previous ? '' : pickButton()}
    ${field('Total amount (KES)', html`<input class="big" name="amount" type="number" inputmode="decimal" min="0.01" max="1000000000" step="0.01" placeholder="0" required>`)}
    ${workshopLedger ? html`<div class="field-grid">
      ${field('Job or sale type', html`<select name="kind"><option value="">Choose a type</option>${Object.entries(entryKinds).map(([key, label]) => html`<option value="${key}">${t(label)}</option>`).join('')}</select>`)}
      ${field('Reference (optional)', html`<input name="job_reference" maxlength="40" placeholder="e.g. WS-014">`)}
    </div>
    <label class="field"${payable ? ' hidden' : ''}><span>Customer deposit already paid (optional)</span><input name="deposit" type="number" min="0" max="1000000000" step="0.01" inputmode="decimal" placeholder="KES"${payable ? ' disabled' : ''}></label>
    ${dateField('Pickup date (optional)', 'pickup_on')}
    ${field('Contact’s mobile number (optional)', html`<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" placeholder="07XX XXX XXX" value="${escape(previous?.phone || '')}">`)}` : ''}
    ${dateField('Payment due date (optional)', 'due')}
    ${field('Note (optional)', html`<input name="note" maxlength="120" placeholder="e.g. Screen replacement">`)}
    <div class="form-foot"><p class="form-error" role="alert" hidden></p><button class="button primary" type="submit">Save debt</button></div>
  </form>`, previous ? '[name=amount]' : '[name=contact]');
}

function showDetail(entry) {
  activeEntry = entry;
  const balance = outstanding(entry);
  const status = entryStatus(entry);
  const history = [...entry.payments].reverse().map((payment) => html`<li>
    <span>${displayDate(payment.date)}${payment.is_deposit ? ` · ${t('Deposit')}` : ''}${payment.reference ? ` · ${escape(payment.reference)}` : ''}</span><strong>${money(payment.cents)}</strong>
  </li>`).join('');
  const deposit = entry.payments.find((payment) => payment.is_deposit);
  const paid = paidTotal(entry);
  const details = [
    isOverdue(entry) && ['Payment due', displayDate(entry.due)],
    entry.pickup_on && ['Pickup', displayDate(entry.pickup_on)],
    entry.promised_on && ['Promised payment', displayDate(entry.promised_on)],
    entry.last_follow_up && ['Last contacted', displayDate(entry.last_follow_up)],
  ].filter(Boolean);
  const tile = (action, name, label) => html`<button type="button" data-action="${action}">${icon(name)}<span>${t(label)}</span></button>`;
  showDialog(entry.direction === 'receivable' ? 'Customer' : 'Supplier', html`<div class="person">
    ${avatar(entry.contact)}<h3>${escape(entry.contact)}</h3>
    ${entry.phone ? html`<a href="tel:${escape(kenyanMobile(entry.phone) || entry.phone)}">${icon('phone')} ${escape(entry.phone)}</a>` : ''}
    </div>
    <div class="detail-top">
      <p>${t(directions[entry.direction])}<span class="${status.color}">${status.text}</span></p>
      <strong class="detail-amount${formatAmount(balance).length > 9 ? ' long' : ''}">${money(balance)}</strong>
    </div>
    <div class="claim-card">
      <p class="claim-job">${escape(entryDescription(entry))}</p>
      <div class="claim-foot"><span>${t('Original amount')} ${money(entry.cents)}</span><span>${displayDate(entry.date)}</span></div>
    </div>
    <div class="tiles">
      ${balance > 0 && entry.direction === 'receivable' ? tile('reminder', 'send', 'Remind') : ''}
      ${workshopLedger ? tile('follow-up', 'edit', 'Details') : ''}
      ${entry.direction === 'receivable' ? tile('entry-receipt', 'files', 'Receipt') : ''}
      ${tile('repeat-entry', 'repeat', 'New entry')}
    </div>
    <section class="detail-history"><h3>${t('Payment history')}</h3><p class="history-total">${t('{amount} paid', { amount: money(paid) })}${deposit ? ` · ${t('Deposit')} ${money(deposit.cents)}` : ''}</p>${history ? html`<ul>${history}</ul>` : html`<p class="help">${t('No payments recorded yet.')}</p>`}</section>
    ${details.length ? html`<dl class="workshop-meta">${details.map(([label, value]) => html`<div><dt>${t(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>` : ''}
    ${balance > 0 ? html`<div class="form-foot"><button class="button primary block-pay" type="button" data-action="payment">${icon('down')}<span>${t('Record payment')}</span></button></div>` : ''}`);
}

// Show what the typed amount leaves owing, and warn as soon as it is too much.
function updatePay(form) {
  const value = plainAmount(form.elements.amount.value);
  const over = amountToCents(value) > outstanding(activeEntry);
  const note = form.querySelector('.pay-left');
  note.textContent = leftAfter(value);
  note.classList.toggle('over', over);
  form.elements.amount.setAttribute('aria-invalid', String(over));
  form.querySelector('.form-error').hidden = true;
}

function setPayAmount(value) {
  const form = dialogContent.querySelector('[data-form=payment]');
  if (!form) return;
  form.elements.amount.value = value;
  form.dataset.dirty = 'true';
  updatePay(form);
}

const leftAfter = (value) => (amountToCents(value) > outstanding(activeEntry)
  ? t('More than the balance')
  : t('Leaves {amount}', { amount: money(outstanding(activeEntry) - amountToCents(value)) }));

const mpesaLogo = '<img class="mpesa-logo" src="brands/mpesa.svg" alt="" width="30" height="16">';

function showPayment(amount = '', reference = '') {
  const entry = activeEntry;
  const remaining = outstanding(entry);
  showDialog(t('Record payment'), html`<form class="form pay" data-form="payment">
    <div class="pay-to">${avatar(entry.contact)}<span><strong>${escape(entry.contact)}</strong><small>${escape(entry.job_reference || t(directions[entry.direction]))}</small></span></div>
    ${amountField(String(amount))}
    <p class="pay-left${amountToCents(String(amount)) > remaining ? ' over' : ''}" aria-live="polite">${leftAfter(amount)}</p>
    <div class="pay-balance"><span class="pay-balance-icon">${icon('wallet')}</span><span><strong>${t('Balance')}</strong><small>${money(remaining)}</small></span>${document.documentElement.classList.contains('hide-amounts')
      ? html`<button type="button" data-action="pay-reveal" data-amount="${remaining / 100}">Show amounts</button>`
      : html`<button type="button" data-action="chip" data-amount="${remaining / 100}">${t('Pay full')}</button>`}</div>
    ${financeReady ? choices('Payment method', 'method', payMethods, reference ? 'mpesa' : '') : ''}
    <div class="pay-links"><button type="button" data-action="sms">${mpesaLogo}${t('Paste M-Pesa SMS')}</button><button type="button" data-action="back">${t('Back')}</button></div>
    <details class="ref"><summary>${t('Add M-Pesa reference')}</summary>${field('Reference', html`<input name="reference" maxlength="40" value="${escape(reference)}" placeholder="e.g. confirmation code">`)}</details>
    <div class="form-foot"><p class="form-error" role="alert" hidden></p><button class="button primary" type="submit">${t('Record payment')}</button></div>
  </form>`, '[name=amount]', 'float');
  if (amount) dialogContent.querySelector('form').dataset.dirty = 'true';
}

function showSms() {
  showDialog(t('Paste M-Pesa SMS'), html`<form class="form" data-form="sms">
    <p class="mpesa-head">${mpesaLogo}</p>
    ${field('Confirmation message', html`<textarea name="sms" rows="4" maxlength="1500" required></textarea>`, 'Review the amount before saving. Kwanja saves the payment details only.')}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="button primary" type="submit">Review payment</button>
    <button class="button" type="button" data-action="payment">Back</button></div>
  </form>`, '[name=sms]');
}

function reminderMessage(entry, business) {
  const date = entry.promised_on || entry.due;
  const job = entry.job_reference ? ` for ${entry.kind === 'repair' ? 'repair ' : ''}${entry.job_reference}` : '';
  const due = date ? ` Payment ${date < localDate() ? 'was' : 'is'} due ${displayDate(date)}.` : '';
  return `Hi ${entry.contact}, your balance${job} with ${business} is ${money(outstanding(entry))}.${due} Please let us know when you can pay. Thank you!`;
}

function showReminder() {
  if (document.documentElement.classList.contains('hide-amounts')) {
    showDialog(t('Send a reminder'), html`<p class="help">Amounts are hidden. Show them to check the message before you send it.</p>
      <button class="button primary" type="button" data-action="remind-reveal">Show amounts</button>
      <button class="link" type="button" data-action="back">Back</button>`, null, 'float');
    return;
  }
  const entry = activeEntry;
  const message = reminderMessage(entry, businessName);
  showDialog(t('Send a reminder'), html`<form class="form" data-form="reminder">
    ${field('Kenyan mobile number', html`<input type="tel" name="phone" autocomplete="tel" placeholder="e.g. 07XX XXX XXX" maxlength="24" value="${escape(entry.phone || '')}" required>`, 'Call them, or open a WhatsApp draft to review and send.')}
    ${pickButton()}
    ${field('Message', html`<textarea name="message" rows="5" maxlength="700" required>${escape(message)}</textarea>`)}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><div class="remind-ways">
      <button class="button way" type="button" data-action="call">${icon('phone')}Call</button>
      <button class="button way" type="submit">${icon('whatsapp')}WhatsApp</button>
    </div>
    <button class="button" type="button" data-action="copy">Copy message</button>
    ${workshopLedger ? html`<button class="button" type="button" data-action="follow-up">Follow-up details</button>` : ''}
    <button class="button" type="button" data-action="back">Back</button></div>
  </form>`, '[name=phone]');
}

function showFollowUp() {
  const entry = activeEntry;
  const customer = entry.direction === 'receivable';
  showDialog(t(customer ? 'Follow-up details' : 'Contact number'), html`<form class="form" data-form="follow-up">
    ${field('Saved mobile number', html`<input name="phone" type="tel" autocomplete="tel" maxlength="24" placeholder="07XX XXX XXX" value="${escape(entry.phone || '')}">`, 'Used in future WhatsApp drafts for this contact.')}
    ${pickButton()}
    ${customer ? `${dateField('Promised payment date', 'promised_on', entry.promised_on || '', 'A promise date schedules the next follow-up. The original payment due date stays on the entry.')}
    <label class="workshop-check"><input name="contacted" type="checkbox">I contacted this customer today</label>` : ''}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="button primary" type="submit">Save details</button><button class="button" type="button" data-action="back">Back</button></div>
  </form>`, '[name=phone]');
}

function unsavedForm() {
  return dialog.classList.contains('float') && Boolean(dialogContent.querySelector('form[data-dirty]'));
}

let discardNext = null;

function leaveDraft(next) {
  if (unsavedForm()) askDiscard(next);
  else next();
}

function askDiscard(next = null) {
  discardNext = next;
  if (!dialog.querySelector('.discard-bar')) {
    const form = dialogContent.querySelector('form[data-dirty]').dataset.form;
    const what = { new: 'debt', 'follow-up': 'change', 'import-save': 'import', sms: 'message', 'money-sms': 'message', reminder: 'message', profile: 'change', txn: 'change' }[form] || form;
    dialog.querySelector('.dialog-heading').insertAdjacentHTML('beforeend', `<div class="discard-bar" role="alert"><b>Discard this ${what}?</b><button type="button" data-action="keep-editing">Keep editing</button><button type="button" data-action="discard">Discard</button></div>`);
  }
  dialog.scrollTop = 0;
  dialog.querySelector('[data-action="keep-editing"]').focus();
}

function requestClose() {
  if (dialog.querySelector('form[data-busy]')) return;
  if (unsavedForm()) askDiscard();
  else dialog.close();
}

// Keep the browser's constraints, but put feedback beside the visible control.
function clearFieldError(form) {
  form.querySelector('.field-error')?.remove();
  form.querySelectorAll('[aria-describedby="field-error"]').forEach(control => {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  });
}

function fieldError(form, name, message) {
  clearFieldError(form);
  const input = form.querySelector(`[name="${name}"]`);
  const control = input.closest('.dd')?.querySelector('.dd-button') || input;
  const group = control.closest('.split-inputs') || control.closest('.field, .amount-field, .choice, .sale-type') || control.parentElement;
  const details = group.closest('details');
  if (details) details.open = true;
  const note = document.createElement('small');
  note.className = note.id = 'field-error';
  note.setAttribute('role', 'alert');
  note.textContent = message;
  const suggestions = input.closest('.dd-suggest');
  if (suggestions) suggestions.before(note);
  else group.append(note);
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', note.id);
  control.focus({ preventScroll: true });
  group.scrollIntoView({ block: 'nearest' });
}

function showError(form, message) {
  const error = form.querySelector('.form-error');
  error.dataset.message = message || '';
  error.textContent = t(message);
  error.classList.remove('success');
  error.hidden = false;
  if (message) error.scrollIntoView({ block: 'nearest' });
}

function amountToCents(amount) {
  return /^\d+(?:\.\d{0,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
}

function kenyanMobile(value) {
  const digits = (value || '').replace(/[\s()+-]/g, '');
  const phone = digits.replace(/^0(?=[17])/, '254').replace(/^(?=[17]\d{8}$)/, '254');
  return /^254[17]\d{8}$/.test(phone) ? `+${phone}` : '';
}

function contactKey(entry) {
  return entry.contact_id || entry.contact.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function saveEntryView(saved, message) {
  const key = contactKey(saved);
  const updated = entries.map((entry) => {
    if (entry.id === saved.id) return saved;
    return contactKey(entry) === key ? { ...entry, phone: saved.phone } : entry;
  });
  saveLedger(updated.some((entry) => entry.id === saved.id) ? updated : [saved, ...updated], message);
}

async function submitNew(form, values) {
  const cents = amountToCents(values.amount);
  const contact = values.contact.trim();
  if (!contact) return fieldError(form, 'contact', 'Enter the customer or supplier name.');
  if (!cents) return fieldError(form, 'amount', amountHint(values.amount));
  const phone = kenyanMobile(values.phone);
  const deposit = amountToCents(values.deposit || '0');
  if (values.phone?.trim() && !phone) {
    showError(form, 'Enter a Kenyan mobile number beginning with 07, 01 or +254.');
    return;
  }
  if (deposit > cents || (deposit && values.direction !== 'receivable')) {
    showError(form, 'Enter a customer deposit no greater than the total amount, or leave it blank.');
    return;
  }
  const ledgerFields = { contact, direction: values.direction, cents, due: values.due || null, note: values.note.trim() };
  const workshopFields = { phone: phone || null, kind: values.kind || null, job_reference: values.job_reference?.trim() || '', pickup_on: values.pickup_on || null };
  if (apiMode) {
    const payload = workshopLedger ? { ...ledgerFields, ...workshopFields, deposit_cents: deposit } : ledgerFields;
    const saved = await submitToApi(form, '/entries', payload);
    if (!saved) return;
    saveEntryView(saved, 'Debt added.');
    dialog.close();
    return;
  }
  const existing = entries.find((entry) => contactKey(entry) === contactKey({ contact }));
  if (phone && existing?.phone && existing.phone !== phone) {
    showError(form, 'This contact already has a different number. Update their number in the follow-up form.');
    return;
  }
  const id = globalThis.crypto?.randomUUID?.() ?? `debt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const payments = deposit ? [{ cents: deposit, date: localDate(), is_deposit: true }] : [];
  saveEntryView({ ...ledgerFields, ...workshopFields, id, contact: existing?.contact || contact, phone: phone || existing?.phone || null, date: localDate(), payments }, 'Debt added.');
  dialog.close();
}

async function submitFollowUp(form, values) {
  const entry = activeEntry;
  const phone = kenyanMobile(values.phone);
  if (values.phone.trim() && !phone) {
    showError(form, 'Enter a Kenyan mobile number beginning with 07, 01 or +254.');
    return;
  }
  const payload = { phone: phone || null };
  if (entry.direction === 'receivable') {
    payload.promised_on = values.promised_on || null;
    payload.contacted = values.contacted === 'on';
  }
  const updated = apiMode
    ? await submitToApi(form, `/entries/${entry.id}/follow-up`, payload, false)
    : { ...entry, ...payload, last_follow_up: payload.contacted ? localDate() : entry.last_follow_up };
  if (!updated) return;
  saveEntryView(updated, 'Details saved.');
  showDetail(updated);
}

async function submitPayment(form, values) {
  const entry = activeEntry;
  const cents = typedCents(values.amount);
  if (!cents || cents > outstanding(entry)) {
    showError(form, 'Enter an amount up to the remaining balance, with up to two decimal places.');
    return;
  }
  const reference = values.reference.trim();
  if (apiMode) {
    if (financeReady && !values.method) return showError(form, 'Choose how it was paid.');
    const money = financeReady ? { method: values.method, source: reference && values.method === 'mpesa' ? 'sms' : 'manual' } : {};
    const updated = await submitToApi(form, `/entries/${entry.id}/payments`, { cents, reference, ...money });
    if (!updated) return;
    saveLedger(entries.map((item) => item.id === entry.id ? updated : item), outstanding(updated) ? 'Payment recorded.' : 'Debt settled.');
    dialog.close();
    return;
  }
  if (reference && entries.some((item) => item.payments.some((payment) => payment.reference?.toUpperCase() === reference.toUpperCase()))) {
    showError(form, 'That payment reference is already in your ledger.');
    return;
  }
  const updated = { ...entry, payments: [...entry.payments, { cents, date: localDate(), reference }] };
  saveLedger(entries.map((item) => item.id === entry.id ? updated : item), outstanding(updated) ? 'Payment recorded.' : 'Debt settled.');
  dialog.close();
}

async function submitSms(form, values) {
  if (apiMode) {
    const suggested = await submitToApi(form, '/mpesa/preview', { message: values.sms }, false);
    if (!suggested) return;
    if (suggested.direction !== activeEntry.direction) {
      showError(form, 'This M-Pesa payment goes in the opposite direction to this debt.');
      return;
    }
    showPayment(suggested.cents / 100, suggested.reference);
    return;
  }
  // Mirror the API preview in the offline demo. A balance line is not a payment.
  const match = values.sms.match(/^\s*([A-Z0-9]{10})\s+confirmed\.?\s+(?:you have received\s+)?(?:KES|KSH\.?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s+(from|sent\s+to|paid\s+to)\b/i);
  if (!match) return showError(form, 'Use a confirmed M-Pesa payment message or enter the amount manually.');
  const direction = match[3].toLowerCase() === 'from' ? 'receivable' : 'payable';
  if (direction !== activeEntry.direction) return showError(form, 'This M-Pesa payment goes in the opposite direction to this debt.');
  const amount = match[2].replaceAll(',', '');
  if (!amountToCents(amount) || amountToCents(amount) > 100_000_000_000) {
    return showError(form, 'The payment amount is outside the supported range.');
  }
  showPayment(amount, match[1].toUpperCase());
}

function submitReminder(form, values) {
  const phone = kenyanMobile(values.phone);
  if (!phone) {
    showError(form, 'Enter a Kenyan mobile number beginning with 07, 01 or +254.');
    return;
  }
  window.open(`https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(values.message)}`, '_blank', 'noopener,noreferrer');
}

// Hands the number to the phone's dialler; the person still places the call.
function callContact() {
  const form = dialogContent.querySelector('[data-form="reminder"]');
  const phone = kenyanMobile(form.elements.phone.value);
  if (!phone) {
    showError(form, 'Enter a Kenyan mobile number beginning with 07, 01 or +254.');
    form.elements.phone.focus();
    return;
  }
  location.href = `tel:${phone}`;
}

function renderRepairDemo() {
  const paid = guidedRepair.payments.length > 1;
  const payment = document.querySelector('[data-action="repair-demo-payment"]');
  const reminder = document.querySelector('[data-action="repair-demo-reminder"]');
  const expanded = !byId('repair-demo-reminder').hidden;
  byId('demo-payment-row').hidden = !paid;
  byId('repair-demo-balance').textContent = money(outstanding(guidedRepair));
  payment.disabled = paid;
  payment.textContent = paid ? 'KES 2,000 recorded' : 'Record KES 2,000 payment';
  reminder.setAttribute('aria-expanded', String(expanded));
  reminder.querySelector('span').textContent = expanded ? 'Hide reminder' : 'Preview reminder';
  document.querySelector('[data-action="repair-demo-reset"]').hidden = !paid && !expanded;
  byId('repair-demo-message').textContent = reminderMessage(guidedRepair, demoBusiness);
}

function showImport(csv = '') {
  showDialog(t('Import CSV'), html`<form class="form" data-form="import-preview">
    <p class="help">Preview up to 200 rows. Kwanja flags invalid amounts, dates and possible duplicates before adding entries.</p>
    <button class="link" type="button" data-action="import-template">Download the CSV template</button>
    ${field('CSV file', html`<input name="file" type="file" accept=".csv,text/csv">`)}
    ${field('Or paste CSV rows', html`<textarea name="csv" rows="6" maxlength="120000" placeholder="contact,direction,amount_kes">${escape(csv)}</textarea>`)}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="button primary" type="submit">Preview entries</button></div>
  </form>`);
}

let stagedImport = '';

async function previewImport(form, values) {
  let csv = values.csv.trim();
  if (values.file?.size) {
    if (csv || values.file.size > 480000) {
      showError(form, csv ? 'Choose a file or paste rows. Clear the other input.' : 'The selected file is too large.');
      return;
    }
    try { csv = (await values.file.text()).trim(); } catch {
      showError(form, 'Could not read this file. Paste the CSV rows instead.');
      return;
    }
    if (!form.isConnected || !dialog.open) return;
  }
  if (!csv || csv.length > 120000) {
    showError(form, 'Choose or paste a CSV with up to 200 rows.');
    return;
  }
  const preview = await submitToApi(form, '/import/preview', { csv }, false);
  if (!preview) return;
  stagedImport = csv;
  const ready = preview.rows.filter((row) => row.status === 'ready').length;
  const skipped = preview.rows.length - ready;
  const rows = preview.rows.map((row) => html`<li><strong>${t('Row {number}', { number: row.row })}${row.contact ? ` · ${escape(row.contact)}` : ''}</strong>
    <span>${row.status === 'ready' ? `${money(row.cents)} · ${t('Ready')}` : escape(t(row.issue))}</span></li>`).join('');
  showDialog(t('Review CSV import'), html`<form class="form" data-form="import-save">
    <p class="help">${t('{ready} ready to import · {skipped} to skip.', { ready, skipped })}</p>
    <ul class="import-rows">${rows}</ul>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="button primary" type="submit" ${ready ? '' : 'disabled'}>${t('Import {count}', { count: plural(ready, 'entry', 'entries') })}</button>
    <button class="button" type="button" data-action="import-edit">Edit CSV</button></div>
  </form>`);
}

async function saveImport(form) {
  const result = await submitToApi(form, '/import', { csv: stagedImport }, false);
  if (!result) return;
  stagedImport = '';
  dialog.close();
  await loadApiLedger();
  notify(`${plural(result.imported, 'entry', 'entries')} imported · ${result.rows.length - result.imported} skipped.`);
}

function downloadImportTemplate() {
  const text = 'contact,direction,amount_kes,note,due,pickup_on,kind,job_reference,phone,deposit_kes\r\n';
  downloadCsv(new Blob([text], { type: 'text/csv;charset=utf-8' }), 'kwanja-import-template.csv', 'Template downloaded.');
}

function showExport() {
  const { filter } = route();
  const query = searchText(byId('search').value);
  const count = ledgerResults(filter, query).length;
  const preferCurrent = count > 0 && (query || filter !== 'all' || (apiMode && !navigator.onLine));
  const narrowed = Boolean(query) || filter !== 'all';
  showDialog(t('Export CSV'), html`<form class="form" data-form="export">
    <fieldset class="export-options">
      <legend class="sr-only">Which entries to export</legend>
      <label class="export-option">
        <input type="radio" name="scope" value="full"${preferCurrent || (narrowed && !count) ? '' : ' checked'}>
        <span><strong>Full ledger</strong><small>${t('Every entry in your shop ledger.')}${apiMode ? ' ' + t('Requires a connection.') : ''}</small></span>
      </label>
      <label class="export-option">
        <input type="radio" name="scope" value="current"${preferCurrent ? ' checked' : ''}${count ? '' : ' disabled'}>
        <span><strong>Current results</strong><small>${count ? t('{count} in your current view.', { count: plural(count, 'entry', 'entries') }) : t('No entries match your current view.')}</small></span>
      </label>
    </fieldset>
    <p class="form-error" role="alert" hidden></p>
    <button class="button primary" type="submit">Download CSV</button>
  </form>`);
}

function ledgerCsv(entriesToExport) {
  const csvCell = (value) => {
    const text = String(value);
    const safeText = typeof value === 'string' && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  };
  const rows = [['Contact', 'Direction', 'Note', 'Date added', 'Due date', 'Original (KES)', 'Paid (KES)', 'Outstanding (KES)']];
  for (const entry of entriesToExport) {
    rows.push([
      entry.contact, directions[entry.direction], entry.note || '', entry.date, entry.due || '',
      (entry.cents / 100).toFixed(2), (paidTotal(entry) / 100).toFixed(2), (outstanding(entry) / 100).toFixed(2),
    ]);
  }
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return new Blob([csv], { type: 'text/csv;charset=utf-8' });
}

async function exportLedger(form, values) {
  if (!values.scope) return showError(form, 'Choose what to export.');
  if (values.scope === 'current') {
    const rows = ledgerResults(route().filter, searchText(byId('search').value));
    if (!rows.length) {
      showError(form, 'No entries match your current view.');
      return;
    }
    downloadCsv(ledgerCsv(rows), `kwanja-results-${localDate()}.csv`, t('{count} exported.', { count: plural(rows.length, 'entry', 'entries') }));
    dialog.close();
    return;
  }
  if (apiMode && !navigator.onLine) {
    showError(form, 'You’re offline. Reconnect to export the full ledger.');
    return;
  }
  const buttons = [form.querySelector('[type="submit"]'), dialog.querySelector('[data-action="close"]')];
  form.dataset.busy = 'true';
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const blob = apiMode ? await (await api('/export.csv')).blob() : ledgerCsv(sortedEntries());
    downloadCsv(blob);
    dialog.close();
  } catch (error) {
    showError(form, error.message === rateMessage
      ? error.message : 'Could not export the full ledger. Try again.');
  } finally {
    delete form.dataset.busy;
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function downloadCsv(blob, filename = `kwanja-ledger-${localDate()}.csv`, message = 'Ledger exported.') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  notify(message);
}

async function copyReminder() {
  const field = dialogContent.querySelector('[name=message]');
  try {
    await navigator.clipboard.writeText(field.value);
    showError(field.form, 'Message copied.');
    field.form.querySelector('.form-error').classList.add('success');
  } catch {
    field.select();
    showError(field.form, 'Message selected. Use your device’s Copy command.');
  }
}

function showShopMenu() {
  const { page, filter } = route();
  const here = filter === 'followup' ? '#ledger/followup' : `#${page}`;
  const item = (iconName, label, target) => {
    const content = `${icon(iconName)}<span>${label}</span>`;
    return target.startsWith('#') ? `<a href="${target}" data-action="close"${target === here ? ' aria-current="page"' : ''}>${content}</a>`
      : `<button type="button" data-action="${target}">${content}</button>`;
  };
  const group = (name, title, hint, items) => `<details name="shop-sections">
    <summary>${icon(name)}<span>${title}<small>${hint}</small></span>${icon('chevron')}</summary>
    <div>${items.filter(Boolean).join('')}</div></details>`;
  const canImport = apiMode && workshopLedger;
  const email = realAccount() ? signedInEmail() : 'Demo workspace';
  const initials = (businessName || 'Kwanja').trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase();
  showDialog('Menu', html`<nav class="drawer-menu" aria-label="Menu">
    <div class="drawer-who"><span aria-hidden="true">${escape(initials)}</span><p><strong>${escape(businessName || 'Kwanja')}</strong><small>${escape(email)}</small></p></div>
    ${group('wallet', 'Record money', financeReady ? 'Sale, payment, expense, transfer' : 'Debts and payments', [
      financeReady && item('plus', 'New sale', 'new-sale'),
      item('in', 'Customer payment', 'receive-debt'),
      item('out', 'Pay supplier', 'pay-supplier'),
      financeReady && item('out', 'Add expense', 'new-expense'),
      financeReady && item('repeat', 'Move money', 'new-transfer'),
      item('ledger', 'Add existing debt', 'new'),
      item('phone', 'Paste M-Pesa SMS', financeReady ? 'money-sms' : 'pick-payment'),
    ])}
    ${group('files', 'Shop records', financeReady ? 'Activity, invoices, contacts' : 'Contacts and exports', [
      financeReady && item('repeat', 'Activity', '#history'),
      invoicesReady && item('files', 'Invoices', 'invoices'),
      item('people', 'Contacts', '#contacts'),
      workshopLedger && item('whatsapp', 'Follow-ups', '#ledger/followup'),
      canImport && item('download', 'Import records', 'import'),
      item('send', 'Export records', 'export'),
    ])}
    ${financeReady ? group('chart', 'Reports', 'Money breakdown, insights, closing the day', [
      item('wallet', 'Money breakdown', 'breakdown'),
      item('chart', 'Insights', '#insights'),
      item('check', 'Close the day', '#closing'),
      emailReady && item('send', 'Email reports', '#notifications'),
    ]) : ''}
    ${group('settings', 'My shop', 'Profile, settings and help', [
      isAdmin && item('lock', 'Admin dashboard', 'admin'),
      item('wallet', 'Business profile', 'business'),
      realAccount() && item('lock', 'Account and security', 'account-security'),
      item('settings', 'Settings', '#settings'),
      item('play', 'Quick tour', 'walkthrough'),
    ])}
    ${realAccount() ? item('signout', 'Sign out', 'signout') : ''}
  </nav>`, null, 'drawer');
}

// Recording money. These screens need the finance records on the server.
// Four everyday choices up front; the rest sit behind More.
const saleCategories = [['Repairs', 'Accessories', 'Devices', 'Services'], ['Spare parts', 'Software', 'Other']];
const expenseCategories = [['Stock', 'Transport', 'Rent', 'Electricity'], ['Internet', 'Salaries', 'M-Pesa charges', 'Business permits', 'Shop supplies', 'Owner took money', 'Other']];
const expensePurpose = { Stock: 'stock', 'M-Pesa charges': 'fee', 'Owner took money': 'withdrawal' };
const payMethods = [['mpesa', 'M-Pesa'], ['cash', 'Cash'], ['bank', 'Bank']];

const choices = (legend, name, options, selected = '') => html`<fieldset class="choice"><legend>${legend}</legend><div>${options.map(([value, label]) => html`<label><input type="radio" name="${name}" value="${escape(value)}"${value === selected ? ' checked' : ''}><span>${escape(label)}</span></label>`).join('')}</div></fieldset>`;
const amountField = (value = '') => html`<label class="amount-field"><span>Amount in KES</span><input name="amount" inputmode="decimal" autocomplete="off" required value="${escape(value)}" placeholder="0"></label>`;
const textInput = (name, label, value = '', extra = 'maxlength="80"') => field(label, `<input name="${name}" autocomplete="off" value="${escape(value)}" ${extra}>`);
const categoryField = (legend, [main, more]) => html`<div class="categories">
    ${choices(legend, 'category', main.map((name) => [name, name])).replace('</div></fieldset>', '<button class="more-choice" type="button" data-action="more-categories" aria-expanded="false">More</button></div></fieldset>')}
    <div data-more hidden>${choices('More categories', 'category', more.map((name) => [name, name]))}</div>
    <div data-show="category=Other" hidden>${textInput('custom', 'Your category', '', 'maxlength="40"')}</div>
  </div>`;
const formEnd = (label) => html`<p class="form-error" role="alert" hidden></p><button class="button primary" type="submit">${label}</button>`;
// "1,500" is fifteen hundred. "1,50" is a typing mistake, never one hundred and fifty.
const plainAmount = (value) => {
  const text = String(value || '').trim();
  return /^\d{1,3}([,\s]\d{3})+(\.\d*)?$/.test(text) ? text.replace(/[,\s]/g, '') : text;
};
const typedCents = (value) => amountToCents(plainAmount(value));
const amountHint = (value) => (String(value || '').trim() ? 'Check the amount. Type it like 1500 or 1,500.50.' : 'Enter the amount.');

function choosePayment(direction) {
  if (!apiReady) return;
  const open = sortedEntries().filter(entry => outstanding(entry) > 0 && (!direction || entry.direction === direction));
  const title = direction === 'receivable' ? 'Customer payment' : direction ? 'Pay supplier' : 'Choose a balance';
  showDialog(title, open.length ? html`<div class="search-results">${open.map(entry => entryRow(entry).replace('data-action="detail"', 'data-action="pay-entry"')).join('')}</div>`
    : empty('No open balances.') + '<button class="button" type="button" data-action="new">Add an existing debt</button>');
}

function showQuickAdd() {
  if (!apiReady) return;
  const option = (action, tone, name, title) => html`<button type="button" data-action="${action}"><span class="tool-icon ${tone}">${icon(name)}</span><strong>${title}</strong></button>`;
  const fab = document.querySelector('.dock .fab').getBoundingClientRect();
  showDialog('Record', html`<div class="quick-add">
    <div class="quick-main">
      ${option('new-sale', 'blue', 'plus', 'Record sale')}
      ${option('new-expense', 'orange', 'out', 'Add expense')}
      ${option('pick-payment', 'green', 'in', 'Debt payment')}
      ${invoicesReady ? option('new-invoice', 'blue', 'files', 'Create invoice') : option('new', '', 'ledger', 'Add debt')}
    </div>
    <div class="quick-more">
      ${option('money-sms', 'green', 'phone', 'Paste M-Pesa SMS')}
      ${invoicesReady ? option('new', '', 'ledger', 'Add existing debt') : ''}
      ${option('new-transfer', '', 'repeat', 'Move money')}
    </div>
  </div><button type="button" class="quick-close" data-action="close" aria-label="Close">${icon('plus')}</button>`, '[data-action="new-sale"]', 'plus-menu');
  dialog.style.setProperty('--fab-bottom', `${Math.max(Math.round(innerHeight - fab.bottom), 12)}px`);
  dialog.style.setProperty('--fab-middle', `${Math.round(fab.left + fab.width / 2)}px`);
}

function showSale(preset = {}) {
  showDialog('New sale', html`<form class="form record" data-form="sale" data-source="${preset.reference ? 'sms' : 'manual'}">
    ${amountField(preset.amount)}
    <div class="sale-type">
      <select name="category" aria-label="What did you sell?">
        <option value="">What did you sell?</option>
        ${saleCategories.flat().map(name => `<option>${escape(name)}</option>`).join('')}
      </select>
      <div data-show="category=Other" hidden>${textInput('custom', 'Your category', '', 'maxlength="40"')}</div>
    </div>
    ${choices('Payment status', 'paid', [['all', 'Paid in full'], ['part', 'Partial'], ['later', 'On credit']], 'all')}
    <div data-show="paid=part" hidden>${textInput('part', 'Amount paid now', '', 'inputmode="decimal"')}</div>
    <dl class="live-sum" data-show="paid=part,later" hidden aria-live="polite"></dl>
    <div data-slot="repair"></div>
    <div data-status>${choices('Repair status', 'done', [['no', 'In progress'], ['yes', 'Completed']], 'yes')}</div>
    <div data-slot="needed"></div>
    <div data-show="paid=all,part">${choices('Payment method', 'method', [...payMethods, ['mixed', 'Mixed']], preset.reference ? 'mpesa' : '')}</div>
    <div data-show="method=mixed" data-also="paid=all,part" hidden><div class="split-inputs">${payMethods.map(([key, name]) => textInput(`split_${key}`, name, '', 'inputmode="decimal"')).join('')}</div><p class="allocate" role="status"></p></div>
    <details class="ref"><summary>Customer &amp; details</summary>
      <div data-slot="optional"><div data-customer>
        ${textInput('contact', 'Customer name')}
        ${textInput('phone', 'Customer phone', '', 'type="tel" maxlength="24"')}
        <div data-show="paid=part,later" hidden>${textInput('due', 'Balance due on', '', 'type="date"')}</div>
      </div></div>
      ${textInput('description', 'What was sold or repaired', '', 'maxlength="120"')}
      <div data-slot="status"></div>
      ${textInput('reference', 'M-Pesa code', preset.reference || '', 'maxlength="40"')}
      ${textInput('date', 'Date of sale', localDate(), `type="date" max="${localDate()}"`)}
    </details>
    <div class="form-foot">${formEnd('Save sale')}</div></form>`, '[name=amount]', 'float');
  syncRecordForm(dialogContent.querySelector('form'));
  if (preset.amount) dialogContent.querySelector('form').dataset.dirty = 'true';
}

function showExpense(preset = {}) {
  showDialog('New expense', html`<form class="form record" data-form="expense" data-source="${preset.reference ? 'sms' : 'manual'}">
    ${amountField(preset.amount)}
    ${categoryField('What for?', expenseCategories)}
    ${choices('Payment method', 'method', payMethods, preset.reference ? 'mpesa' : '')}
    <details class="ref"><summary>Add details</summary>
      ${textInput('supplier', 'Paid to')}
      ${textInput('description', 'Note', '', 'maxlength="120"')}
      ${textInput('reference', 'M-Pesa code', preset.reference || '', 'maxlength="40"')}
      ${textInput('date', 'Date paid', localDate(), `type="date" max="${localDate()}"`)}
    </details>
    <div class="form-foot">${formEnd('Save expense')}</div></form>`, '[name=amount]', 'float');
  if (preset.amount) dialogContent.querySelector('form').dataset.dirty = 'true';
}

function showTransfer() {
  showDialog('Move money', html`<form class="form record" data-form="transfer">
    ${amountField()}
    ${choices('From', 'source', payMethods)}
    ${choices('To', 'target', payMethods)}
    ${textInput('charge', 'Charge for moving it (if any)', '', 'inputmode="decimal"')}
    <p class="help">This is not a sale or an expense. Only the charge counts as spending.</p>
    ${formEnd('Move money')}</form>`, '[name=amount]');
}

async function submitTransfer(form, values) {
  const cents = typedCents(values.amount);
  const charge = (values.charge || '').trim() ? typedCents(values.charge) : 0;
  if (!cents) return showError(form, amountHint(values.amount));
  if (!values.source || !values.target) return showError(form, 'Choose where it came from and where it went.');
  if (values.source === values.target) return showError(form, 'Choose two different places.');
  if ((values.charge || '').trim() && !charge) return showError(form, 'Check the charge.');
  const saved = await submitToApi(form, '/transfers', { cents, source_method: values.source, target_method: values.target, charge_cents: charge });
  if (saved) await refreshAfterMoney('Money moved.');
}

function showMoneySms() {
  showDialog('Paste M-Pesa SMS', html`<form class="form record" data-form="money-sms">
    <p class="mpesa-head">${mpesaLogo}</p>
    ${field('Confirmation message', '<textarea name="sms" rows="4" maxlength="1500" required></textarea>', 'Kwanja keeps the amount and code only.')}
    ${formEnd('Read message')}</form>`, '[name=sms]');
}

async function submitMoneySms(form, values) {
  const found = await submitToApi(form, '/mpesa/preview', { message: values.sms }, false);
  if (!found) return;
  const preset = { amount: String(found.cents / 100), reference: found.reference };
  const incoming = found.direction === 'receivable';
  showDialog('What was this?', html`<p class="sms-found"><strong class="day-money">${money(found.cents)}</strong> ${incoming ? 'received' : 'paid out'} · ${escape(found.reference)}</p>
    <div class="quick-add">
      <button type="button" data-action="sms-record"><span class="tool-icon blue">${icon('plus')}</span><span><strong>${incoming ? 'A new sale' : 'An expense'}</strong><small>${incoming ? 'Work or goods paid for now' : 'Something the shop paid for'}</small></span></button>
      <button type="button" data-action="sms-debt"><span class="tool-icon green">${icon('ledger')}</span><span><strong>${incoming ? 'A customer paying a debt' : 'Paying a supplier debt'}</strong><small>Choose the balance</small></span></button>
    </div>`);
  dialogContent.querySelector('[data-action="sms-record"]').dataset.incoming = incoming ? '1' : '';
  smsPreset = { ...preset, direction: found.direction };
}
let smsPreset = null;

function pickSmsDebt() {
  const open = sortedEntries().filter((entry) => entry.direction === smsPreset.direction && outstanding(entry) >= typedCents(smsPreset.amount));
  showDialog('Which balance?', open.length ? html`<div class="search-results">${open.map((entry) => entryRow(entry).replace('data-action="detail"', 'data-action="sms-pay"')).join('')}</div>` : empty('No open balance is large enough for this payment.'));
}

let staleMoney = '';

async function reloadMoney(message) {
  const status = byId('connection-status');
  try {
    saveLedger(await (await api('/entries')).json(), message);
    byId('toast').classList.add('done');
    if (staleMoney) status.hidden = true;
    staleMoney = '';
  } catch {
    staleMoney = message;
    status.innerHTML = '<span>Saved, but these totals are out of date.</span> <button class="button" type="button" data-action="refresh-money">Update</button>';
    status.hidden = false;
  }
}

async function refreshAfterMoney(message) {
  dialog.close();
  await reloadMoney(message);
}

async function submitSale(form, values) {
  const cents = typedCents(values.amount);
  if (!cents) return fieldError(form, 'amount', amountHint(values.amount));
  const category = values.category === 'Other' ? (values.custom || '').trim() || 'Other' : values.category;
  if (!values.category) return fieldError(form, 'category', 'Choose what you sold.');
  const paid = values.paid === 'later' ? 0 : values.paid === 'part' ? typedCents(values.part) : cents;
  if (values.paid === 'part' && (!paid || paid >= cents)) return fieldError(form, 'part', values.part.trim() ? 'Enter a part smaller than the total.' : 'Enter the amount paid now.');
  let payments = [];
  const code = (values.reference || '').trim();
  const source = form.dataset.source;
  if (paid) {
    if (!values.method) return fieldError(form, 'method', 'Choose how it was paid.');
    if (values.method === 'mixed') {
      const unread = payMethods.find(([method]) => {
        const typed = (values[`split_${method}`] || '').trim();
        return typed && !typedCents(typed) && !/^0+(\.0{0,2})?$/.test(typed);
      });
      if (unread) return fieldError(form, `split_${unread[0]}`, `Check the ${unread[1]} amount.`);
      payments = payMethods.map(([method]) => ({ method, cents: typedCents(values[`split_${method}`]) })).filter((part) => part.cents);
      if (payments.reduce((sum, part) => sum + part.cents, 0) !== paid) return fieldError(form, `split_${payMethods[0][0]}`, `The parts must add up to ${money(paid)}.`);
    } else {
      payments = [{ method: values.method, cents: paid }];
    }
    const mpesa = payments.find((part) => part.method === 'mpesa');
    if (code && !mpesa) return showError(form, 'An M-Pesa code needs an M-Pesa payment.');
    if (code) Object.assign(mpesa, { reference: code, source });
  } else if (code) {
    return showError(form, 'Nothing is paid yet, so clear the M-Pesa code.');
  }
  if (paid < cents && !values.contact.trim()) return fieldError(form, 'contact', 'Add the customer’s name for the unpaid balance.');
  const saved = await submitToApi(form, '/sales', {
    cents, category, payments, contact: values.contact.trim(), description: values.description.trim(),
    done: values.done === 'yes', phone: values.phone.trim() || null,
    due: (paid < cents && values.due) || null, date: values.date && values.date !== localDate() ? values.date : null,
  });
  if (!saved) return;
  await refreshAfterMoney('Sale saved.');
  showSaleDone(saved, payments, values.phone.trim(), paid);
}

async function submitExpense(form, values) {
  const cents = typedCents(values.amount);
  if (!cents) return showError(form, amountHint(values.amount));
  const category = values.category === 'Other' ? (values.custom || '').trim() || 'Other' : values.category;
  if (!values.category) return showError(form, 'Choose what it was for.');
  if (!values.method) return showError(form, 'Choose how it was paid.');
  const saved = await submitToApi(form, '/expenses', {
    cents, category, method: values.method, purpose: expensePurpose[category] || 'expense',
    supplier: values.supplier.trim(), description: values.description.trim(), reference: values.reference.trim(),
    source: form.dataset.source, date: values.date && values.date !== localDate() ? values.date : null,
  });
  if (saved) await refreshAfterMoney('Expense saved.');
}

// ---- The customer's copy of a receipt ----
// Drawn once on a canvas, so the preview, the picture and the PDF are the same thing.
let slip = null;
// Numbered by the server, one series for each shop. Without it, taken from the record itself.
const receiptNumber = () => (slip.invoice ? `INV-${String(slip.invoice.number).padStart(5, '0')}` : slip.number ? `RCT-${String(slip.number).padStart(5, '0')}` : `KJ-${String(slip.id).replace(/-/g, '').slice(-6).toUpperCase()}`);
const plainKes = (cents) => `KES ${formatAmount(cents)}`;
// Real figures: the customer's copy is only drawn while amounts are visible.
const kesAlways = plainKes;
// A receipt is kept, so its date carries the year.
const slipDate = (value) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00`));

function slipFromTxn() {
  const item = openTxn;
  const entry = linkedEntry(item);
  const parts = paidTogether(item);
  const now = item.flow === 'in' ? parts.reduce((sum, part) => sum + part.cents, 0) : 0;
  const total = openSale ? openSale.cents : entry ? entry.cents : now;
  const paid = openSale ? openSale.paid_cents : entry ? paidTotal(entry) : now;
  const balance = openSale ? openSale.outstanding_cents : entry ? outstanding(entry) : 0;
  const latest = entry?.payments.at(-1);
  const isLatest = !entry || (latest && latest.date === item.date);
  return {
    // Money taken as the sale was made belongs to the sale's own receipt.
    id: item.sale_id && (!now || item.purpose === 'sale' || item.purpose === 'deposit') ? item.sale_id : item.id,
    customer: item.contact || entry?.contact || '',
    phone: entry?.phone || '',
    service: openSale?.description || openSale?.category || item.description || item.category || '',
    method: parts.filter((part) => part.method).map((part) => (parts.length > 1 ? `${methodNames[part.method]} ${kesAlways(part.cents)}` : methodNames[part.method])).join(', '),
    date: item.date,
    total, now, paid, balance, isLatest,
  };
}

function slipFromEntry(entry) {
  const last = entry.payments.at(-1);
  return {
    id: entry.id, customer: entry.contact, phone: entry.phone || '', service: entry.note || entry.job_reference || '', method: '',
    date: last?.date || entry.date, total: entry.cents, now: 0, paid: paidTotal(entry), balance: outstanding(entry), isLatest: true,
  };
}

function slipRows() {
  const { total, now, paid, balance, isLatest } = slip;
  const rows = [['Total', total]];
  if (now && paid - now > 0) rows.push([isLatest ? 'Paid before' : 'Other payments', paid - now]);
  if (now) rows.push([slip.date === localDate() ? 'Paid today' : 'This payment', now]);
  else rows.push(['Paid so far', paid]);
  return { rows, balance };
}

function slipText() {
  const { rows, balance } = slipRows();
  return [`${businessName} — ${slip.invoice ? 'invoice' : 'receipt'} ${receiptNumber()}`, shop.location, shop.phone, slip.customer && `Customer: ${slip.customer}`, slip.service && `For: ${slip.service}`,
    ...(slip.invoice?.lines || []).map((line) => `${line.name} × ${line.qty}: ${kesAlways(line.qty * line.cents)}`),
    `Date: ${slipDate(slip.date)}`, slip.invoice?.due && `Due: ${slipDate(slip.invoice.due)}`, ...rows.map(([label, cents]) => `${label}: ${kesAlways(cents)}`),
    balance ? `Balance due: ${kesAlways(balance)}` : 'Fully paid', balance && shop.pay_to && `How to pay: ${shop.pay_to}`, shop.terms, 'Thank you for your business.'].filter(Boolean).join('\n');
}

// Drawn as the duplicate book on a shop counter: printed in blue, filled in black, numbered and stamped in red.
const slipSlab = 'Rockwell, "Zilla Slab", "Roboto Slab", Georgia, serif';
const slipTyped = '"Courier Prime", "Courier New", Courier, monospace';

function drawSlip(canvas) {
  const width = 720;
  const left = 34;
  const right = width - 34;
  const blue = '#1f3a7a';
  const red = '#b3261e';
  const ink = '#15161a';
  const faint = '#9fb0d8';
  const paperColour = '#fdfcf7';
  const { rows, balance } = slipRows();
  const number = receiptNumber().replace(/^(INV|RCT)-/, '');
  // Qty, particulars, price of one, shillings, cents.
  const cols = [left, left + 54, left + 356, left + 484, right - 46, right];
  const items = slip.invoice
    ? slip.invoice.lines.map((line) => ({ name: line.name, qty: line.qty, each: line.cents, cents: line.qty * line.cents }))
    : slip.service ? [{ name: slip.service, cents: slip.total }] : [];
  const shillings = (cents) => formatAmount(cents - (cents % 100));
  const cents = (value) => String(value % 100).padStart(2, '0');
  let context = canvas.getContext('2d');
  // Two passes: the first measures the height, the second draws.
  const paint = (draw) => {
    let y = 40;
    const font = (size, weight, family) => { context.font = `${weight} ${size}px ${family}`; };
    const measure = (value, size, weight = 400, family = slipSlab) => { font(size, weight, family); return context.measureText(value).width; };
    const text = (value, x, at, size, weight, family, colour, align = 'left', max = undefined) => {
      if (!draw) return;
      font(size, weight, family);
      context.fillStyle = colour;
      context.textAlign = align;
      context.fillText(value, x, at, max);
    };
    const wrap = (value, maxWidth, size, weight = 400, family = slipSlab) => {
      font(size, weight, family);
      const lines = [''];
      for (const word of String(value).split(/\s+/)) {
        const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
        if (context.measureText(next).width <= maxWidth) lines[lines.length - 1] = next;
        else {
          let rest = word;
          if (lines.at(-1)) lines.push('');
          while (context.measureText(rest).width > maxWidth) {
            let cut = rest.length - 1;
            while (cut > 1 && context.measureText(rest.slice(0, cut)).width > maxWidth) cut -= 1;
            lines[lines.length - 1] = rest.slice(0, cut);
            lines.push('');
            rest = rest.slice(cut);
          }
          lines[lines.length - 1] = rest;
        }
      }
      return lines;
    };
    const rule = (x1, y1, x2, y2, colour = blue, weight = 2, dash = []) => {
      if (!draw) return;
      context.strokeStyle = colour;
      context.lineWidth = weight;
      context.setLineDash(dash);
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
      context.setLineDash([]);
    };
    const centred = (value, size, weight, gap = 8) => {
      for (const part of wrap(value, right - left, size, weight)) {
        y += size;
        text(part, width / 2, y, size, weight, slipSlab, blue, 'center');
        y += gap;
      }
    };
    // A printed label with its entry on a dotted line, wrapping onto more lines when it has to.
    const filled = (label, value, from, to) => {
      text(label, from, y, 21, 400, slipSlab, blue);
      const start = from + measure(label, 21) + 10;
      wrap(value || '', to - start - 12, 26, 700, slipTyped).forEach((part, index) => {
        if (index) y += 36;
        rule(start, y + 7, to, y + 7, blue, 1.5, [2, 5]);
        text(part, start + 8, y, 26, 700, slipTyped, ink);
      });
    };
    // The torn edge of the book.
    if (draw) {
      context.fillStyle = '#d9dce3';
      for (let x = 16; x < width; x += 26) { context.beginPath(); context.arc(x, 0, 6, 0, Math.PI * 2); context.fill(); }
    }
    // The shop.
    if (shopLogo) {
      // Never cropped: scaled to fit whole, whether square, wide or tall.
      const scale = Math.min(260 / shopLogo.width, 110 / shopLogo.height);
      const logoWidth = shopLogo.width * scale;
      const logoHeight = shopLogo.height * scale;
      if (draw) context.drawImage(shopLogo, width / 2 - logoWidth / 2, y, logoWidth, logoHeight);
      y += logoHeight + 6;
    }
    centred(businessName.toUpperCase(), 44, 700);
    y += 4;
    if (shop.tagline) centred(shop.tagline, 23, 400);
    if (shop.location) centred(shop.location, 22, 400);
    const contacts = [shop.phone && `Tel: ${shop.phone}`, shop.email].filter(Boolean).join('   ');
    if (contacts) centred(contacts, 22, 400);
    if (shop.kra_pin) centred(`KRA PIN ${shop.kra_pin}`, 20, 400);
    y += 12;
    rule(left, y, right, y, blue, 4);
    rule(left, y + 7, right, y + 7, blue, 1.5);
    // What it is, and its number.
    y += 58;
    text(slip.invoice ? 'INVOICE' : 'RECEIPT', left, y, 34, 700, slipSlab, blue);
    text(number, right, y, 36, 700, slipTyped, red, 'right');
    text('No.', right - measure(number, 36, 700, slipTyped) - 12, y, 24, 700, slipSlab, blue, 'right');
    y += 52;
    filled('M/s', slip.customer, left, right);
    y += 46;
    const second = slip.invoice
      ? slip.invoice.due && ['Pay by', slipDate(slip.invoice.due)]
      : slip.method && ['Paid by', slip.method];
    if (second && measure(second[1], 26, 700, slipTyped) < right - 402 - measure(second[0], 21) - 22) {
      filled('Date', slipDate(slip.date), left, 390);
      filled(second[0], second[1], 402, right);
    } else {
      filled('Date', slipDate(slip.date), left, second ? right : 390);
      if (second) { y += 46; filled(second[0], second[1], left, right); }
    }
    // The ruled table.
    y += 30;
    const top = y;
    if (draw) { context.fillStyle = '#e9edf8'; context.fillRect(left, y, right - left, 42); }
    ['Qty', 'Particulars', '@', 'KSh', 'cts'].forEach((label, index) => text(label, (cols[index] + cols[index + 1]) / 2, y + 29, 21, 700, slipSlab, blue, 'center'));
    y += 42;
    // Short bills still look like a page from the book, with room for the stamp.
    for (let index = 0; index < Math.max(items.length + 3, 6); index += 1) {
      rule(left, y, right, y, faint, 1.5);
      const item = items[index];
      const names = item ? wrap(item.name, cols[2] - cols[1] - 16, 23, 700, slipTyped) : [];
      if (item) {
        if (item.qty) text(String(item.qty), (cols[0] + cols[1]) / 2, y + 34, 25, 700, slipTyped, ink, 'center', cols[1] - cols[0] - 8);
        names.forEach((part, at) => text(part, cols[1] + 8, y + 33 + at * 30, 23, 700, slipTyped, ink));
        if (item.each !== undefined) text(formatAmount(item.each), cols[3] - 8, y + 34, 24, 700, slipTyped, ink, 'right', cols[3] - cols[2] - 14);
        text(shillings(item.cents), cols[4] - 8, y + 34, 25, 700, slipTyped, ink, 'right', cols[4] - cols[3] - 14);
        text(cents(item.cents), (cols[4] + cols[5]) / 2, y + 34, 21, 700, slipTyped, ink, 'center');
      }
      y += 50 + Math.max(names.length - 1, 0) * 30;
    }
    const foot = y;
    [...rows, ['Balance', balance]].forEach(([label, value]) => {
      rule(cols[1], y, right, y, blue, 2);
      const colour = label === 'Balance' && value ? red : ink;
      text(label.toUpperCase(), cols[3] - 12, y + 35, 21, 700, slipSlab, blue, 'right', cols[3] - cols[1] - 20);
      text(shillings(value), cols[4] - 8, y + 36, 28, 700, slipTyped, colour, 'right', cols[4] - cols[3] - 12);
      text(cents(value), (cols[4] + cols[5]) / 2, y + 36, 21, 700, slipTyped, colour, 'center');
      y += 52;
    });
    rule(cols[1], y, right, y, blue, 4);
    rule(left, top, right, top);
    rule(left, foot, right, foot);
    rule(cols[0], top, cols[0], foot);
    rule(cols[1], top, cols[1], y);
    rule(cols[2], top, cols[2], foot);
    rule(cols[3], top, cols[3], y);
    rule(cols[4], top, cols[4], y);
    rule(cols[5], top, cols[5], y);
    // The rubber stamp says only what the ledger says.
    if (draw) {
      const title = balance ? 'BALANCE DUE' : 'PAID';
      const under = balance ? `KSh ${formatAmount(balance)}` : slipDate(slip.date).toUpperCase();
      const colour = balance ? red : '#1d6b45';
      const half = Math.max(measure(title, 38, 700) / 2 + 26, measure(under, 18, 700) / 2 + 24, 112);
      context.save();
      context.translate(cols[1] + 160, foot - 66);
      context.rotate(-0.12);
      context.globalAlpha = 0.82;
      context.strokeStyle = colour;
      context.lineWidth = 5;
      context.strokeRect(-half, -44, half * 2, 88);
      context.lineWidth = 2;
      context.strokeRect(-half + 8, -36, half * 2 - 16, 72);
      text(title, 0, 6, 38, 700, slipSlab, colour, 'center');
      text(under, 0, 29, 18, 700, slipSlab, colour, 'center');
      context.restore();
    }
    y += 24;
    if (balance && shop.pay_to) {
      y += 22;
      text('Pay to', left, y, 21, 400, slipSlab, blue);
      const start = left + measure('Pay to', 21) + 14;
      wrap(shop.pay_to, right - start, 28, 700, slipTyped).forEach((part, index) => {
        if (index) y += 36;
        text(part, start, y, 28, 700, slipTyped, ink);
      });
      y += 16;
    }
    if (shop.terms) {
      y += 6;
      for (const part of wrap(shop.terms, right - left, 19)) { y += 27; text(part, left, y, 19, 400, slipSlab, blue); }
    }
    y += 40;
    text('E. & O.E.', left, y, 18, 400, slipSlab, blue);
    if (slip.powered) text('Made with Kwanja · kwanja.co.ke', right, y, 18, 400, slipSlab, '#7b86aa', 'right');
    return y + 30;
  };
  canvas.width = width;
  canvas.height = 10;
  const height = paint(false);
  canvas.height = height;
  context = canvas.getContext('2d');
  context.fillStyle = paperColour;
  context.fillRect(0, 0, width, height);
  paint(true);
  canvas.setAttribute('aria-label', slipText());
}

// A one-page PDF holding the picture. Small enough to write by hand.
function slipPdf(canvas) {
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), (char) => char.charCodeAt(0));
  const width = 360;
  const height = Math.round(canvas.height / 2);
  const draw = `q ${width} 0 0 ${height} 0 0 cm /I Do Q`;
  const objects = [
    ['<</Type/Catalog/Pages 2 0 R>>'],
    ['<</Type/Pages/Kids[3 0 R]/Count 1>>'],
    [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`],
    [`<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`, jpeg, '\nendstream'],
    [`<</Length ${draw.length}>>\nstream\n${draw}\nendstream`],
  ];
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  push('%PDF-1.4\n');
  objects.forEach((parts, index) => {
    offsets.push(length);
    push(`${index + 1} 0 obj\n`);
    parts.forEach(push);
    push('\nendobj\n');
  });
  const table = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}

let slipPicture = null;
let slipDraw = 0;
let slipReturn = null;

const slipButtons = () => dialogContent.querySelectorAll('[data-action="slip-share"], [data-action="slip-download"]');

function holdSlip() {
  slipPicture = null;
  slipButtons().forEach((button) => { button.disabled = true; });
  return (slipDraw += 1);
}

async function refreshSlip() {
  const canvas = dialogContent.querySelector('.slip-canvas');
  if (!canvas) return;
  const draw = holdSlip();
  await Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 30px "DM Sans"`)));
  if (draw !== slipDraw) return;
  drawSlip(canvas);
  if (slip.waiting) return;
  // Made ahead of time: sharing must start straight from the tap.
  canvas.toBlob((blob) => {
    if (draw !== slipDraw || !blob) return;
    slipPicture = blob;
    slipButtons().forEach((button) => { button.disabled = false; });
  }, 'image/png');
}

async function prepareSlip(print) {
  const mine = slip;
  if (profileReady && !mine.number && !mine.invoice) {
    try {
      const response = await api('/receipts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ record_id: mine.id }) });
      mine.number = (await response.json()).number;
    } catch { /* Offline: the receipt keeps the number taken from the record. */ }
  }
  shopLogo = null;
  if (shop.logo) {
    const picture = new Image();
    picture.src = shop.logo;
    await picture.decode().then(() => { shopLogo = picture; }, () => {});
  }
  if (slip !== mine) return;
  mine.waiting = false;
  await refreshSlip();
  const printer = dialogContent.querySelector('.printer-wrap');
  if (!printer) return;
  printer.classList.remove('waiting');
  if (!print || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const paper = printer.querySelector('.slip-canvas');
  const finish = () => printer.classList.remove('printing');
  printer.classList.add('printing');
  paper.addEventListener('animationend', finish, { once: true });
  paper.addEventListener('click', finish, { once: true });
}

function showSlip(data, goBack, print = false) {
  slip = data;
  slip.waiting = true;
  holdSlip();
  slipReturn = goBack;
  slip.powered = readSetting('kwanja-receipt-powered') !== 'no';
  const back = '<button class="link" type="button" data-action="slip-back">Back</button>';
  const balance = slip.balance;
  if (document.documentElement.classList.contains('hide-amounts')) {
    showDialog(slip.invoice ? 'Invoice' : 'Customer receipt', html`<p class="help">Amounts are hidden. Show them to check the receipt before you share it.</p>
      <button class="button primary" type="button" data-action="slip-reveal">Show amounts</button>${back}`, null, 'float');
    return;
  }
  showDialog(slip.invoice ? 'Invoice' : 'Customer receipt', html`<div class="slip-preview">
    <div class="printer-wrap waiting"><div class="printer" aria-hidden="true"><i></i></div><div class="feed"><canvas class="slip-canvas" role="img"></canvas></div></div>
    <p class="help">This is exactly what your customer gets.</p>
    ${slip.invoice ? (balance ? '<button class="button" type="button" data-action="invoice-pay">Record payment</button>' : '') : html`<label class="field"><span>What it was for</span><input id="slip-service" maxlength="80" value="${escape(slip.service)}"></label>`}
    <button class="button" type="button" data-action="slip-business">${shop.saved ? 'Edit business profile' : 'Add your business profile'}</button>
    <label class="check"><input type="checkbox" id="slip-powered"${slip.powered ? ' checked' : ''}><span>Show “Powered by Kwanja”</span></label>
    <div class="form-foot"><button class="button primary" type="button" data-action="slip-share" disabled>${icon('whatsapp')}Share on WhatsApp</button>
      <button class="button" type="button" data-action="slip-download" disabled>Download PDF</button>${back}</div>
  </div>`, null, 'float');
  prepareSlip(print);
}

let lastSale = null;

function showSaleDone(sale, payments, phone, paid) {
  lastSale = {
    id: sale.id, customer: sale.contact || '', phone,
    service: sale.description || sale.category || '',
    method: payments.map((part) => (payments.length > 1 ? `${methodNames[part.method]} ${kesAlways(part.cents)}` : methodNames[part.method])).join(', '),
    date: sale.date, total: sale.cents, now: paid, paid: sale.paid_cents, balance: sale.outstanding_cents, isLatest: true,
  };
  showDialog('Sale recorded', html`<div class="sale-done">
    <span class="sale-tick" aria-hidden="true">${icon('check')}</span>
    <strong class="day-money">${money(sale.cents)}</strong>
    <dl class="live-sum">
      <div><dt>Paid now</dt><dd class="day-money">${money(paid)}</dd></div>
      <div><dt>Balance due</dt><dd class="day-money">${money(sale.outstanding_cents)}</dd></div>
    </dl>
    <p>${escape([paid ? '' : 'On credit', sale.description || sale.category, sale.contact].filter(Boolean).join(' · '))}</p>
    <button class="button primary" type="button" data-action="sale-receipt">Generate receipt</button>
    <button class="button" type="button" data-action="close">Done</button>
  </div>`, null, 'float');
}

// ---- Invoices ----
let invoices = [];
let invoiceDraftId = '';

const invoiceState = (item) => (item.status === 'draft' ? 'Draft' : item.voided ? 'Cancelled' : !item.outstanding_cents ? 'Paid' : item.paid_cents ? 'Part paid' : 'Unpaid');

async function showInvoices() {
  showDialog('Invoices', html`<p class="help">Loading…</p>`, null, 'float');
  try {
    invoices = await (await api('/invoices')).json();
  } catch {
    showDialog('Invoices', html`<p class="help">Could not load your invoices. Check your connection and try again.</p>`, null, 'float');
    return;
  }
  const row = (item) => html`<button class="set-row" type="button" data-action="invoice-open" data-id="${item.id}"><span class="set-copy"><b>${escape(item.contact || 'No name yet')}</b><small>${escape([item.number && `INV-${String(item.number).padStart(5, '0')}`, invoiceState(item)].filter(Boolean).join(' · '))}</small></span><span class="day-money">${money(item.cents)}</span></button>`;
  showDialog('Invoices', html`<div class="invoice-list">
    <button class="button primary" type="button" data-action="new-invoice">New invoice</button>
    ${invoices.length ? html`<div class="set-list">${invoices.map(row).join('')}</div>` : '<p class="help">No invoices yet. Your drafts and invoices will be listed here.</p>'}
  </div>`, null, 'float');
}

const invoiceLine = (line = {}) => html`<div class="line">
  <input name="item" maxlength="80" autocomplete="off" placeholder="Item or service" aria-label="Item" value="${escape(line.name || '')}">
  <button type="button" class="remove-line" data-action="remove-line" aria-label="Remove item">${icon('close')}</button>
  <input name="qty" inputmode="numeric" autocomplete="off" aria-label="Quantity" value="${line.qty || 1}">
  <input name="price" inputmode="decimal" autocomplete="off" placeholder="Price" aria-label="Price of one" value="${line.cents ? line.cents / 100 : ''}">
</div>`;

function invoiceLines(form) {
  return [...form.querySelectorAll('.line')].map((row) => {
    const [name, qty, price] = [...row.querySelectorAll('input')].map((input) => input.value.trim());
    return { name, qty: Number(qty), cents: typedCents(price), price };
  }).filter((line) => line.name || line.price);
}

function updateLineButton(form) {
  const add = form.querySelector('[data-action="invoice-line"]');
  add.disabled = form.querySelectorAll('.line').length >= 20;
  add.textContent = add.disabled ? 'Maximum 20 items' : '+ Add another item';
}

function showInvoiceForm(item = null) {
  invoiceDraftId = item?.id || crypto.randomUUID();
  const lines = item?.lines.length ? item.lines : [{}];
  const inAWeek = new Date(ledgerDay());
  inAWeek.setDate(inAWeek.getDate() + 7);
  showDialog(item ? 'Draft invoice' : 'New invoice', html`<form class="form record" data-form="invoice">
    ${textInput('contact', 'Customer name', item?.contact || '')}
    ${textInput('phone', 'Customer phone', item?.phone || '', 'type="tel" maxlength="24"')}
    <fieldset class="invoice-items"><legend>Items (name, quantity, price of one)</legend><div class="lines">${lines.map(invoiceLine).join('')}</div>
      <button class="link" type="button" data-action="invoice-line">+ Add another item</button></fieldset>
    ${field('Kind of work', html`<select name="category">${saleCategories.flat().map((name) => `<option${name === item?.category ? ' selected' : ''}>${escape(name)}</option>`).join('')}</select>`)}
    ${textInput('due', 'Pay by', item?.due || localDate(inAWeek), 'type="date"')}
    <p class="invoice-total"><span>Total</span><strong>${money(item?.cents || 0)}</strong></p>
    <p class="help">Creating it adds this amount to what the customer owes. A draft records nothing.</p>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-foot"><button class="button primary" type="submit">Create invoice</button><button class="button" type="button" data-action="invoice-draft">Save draft</button>
      ${item ? html`<button class="link" type="button" data-action="invoice-discard" data-id="${item.id}">Delete draft</button>` : ''}</div>
  </form>`, null, 'float');
  updateLineButton(dialogContent.querySelector('form'));
}

async function saveInvoice(form, create) {
  const values = Object.fromEntries(new FormData(form));
  const lines = invoiceLines(form);
  const fail = (message) => { showError(form, message); form.querySelector('.form-error').hidden = false; };
  if (!lines.length || lines.some((line) => !line.name || !line.cents || !Number.isInteger(line.qty) || line.qty < 1)) return fail('Each item needs a name, a quantity and a price.');
  if (create && !values.contact.trim()) return fail('Add the customer’s name.');
  if (create && values.due && values.due < localDate()) return fail('The due date has passed. Choose today or later.');
  form.querySelector('.form-error').hidden = true;
  const saved = await submitToApi(form, '/invoices', {
    id: invoiceDraftId, contact: values.contact.trim(), phone: values.phone.trim() || null, category: values.category,
    due: values.due || null, lines: lines.map(({ name, qty, cents }) => ({ name, qty, cents })),
  }, false);
  const problem = () => { form.querySelector('.form-error').hidden = false; };
  if (!saved) return problem();
  delete form.dataset.dirty;
  if (!create) {
    await showInvoices();
    return notify('Draft saved.');
  }
  const issued = await submitToApi(form, `/invoices/${invoiceDraftId}/issue`, {}, false);
  if (!issued) return problem();
  await reloadMoney('Invoice created.');
  showInvoice(issued, true);
}

async function submitInvoice(form) {
  await saveInvoice(form, true);
}

function showInvoice(item, print = false) {
  showSlip({
    id: item.sale_id, customer: item.contact, phone: item.phone, service: '', method: '', date: item.date,
    total: item.cents, now: 0, paid: item.paid_cents, balance: item.outstanding_cents, isLatest: true,
    invoice: { number: item.number, due: item.due, lines: item.lines, entry_id: item.entry_id },
  }, showInvoices, print);
}

function openInvoice(id) {
  const item = invoices.find((row) => row.id === id);
  if (!item) return;
  if (item.status === 'draft') showInvoiceForm(item);
  else if (item.voided) notify('This invoice was cancelled.');
  else showInvoice(item);
}

async function discardInvoice(id) {
  try {
    await api(`/invoices/${id}/discard`, { method: 'POST' });
    await showInvoices();
    notify('Draft deleted.');
  } catch {
    notify('Could not delete the draft. Try again.');
  }
}

// ---- What the receipts say about the business ----
let shop = {};
let shopLogo = null;
const shopKey = () => `kwanja-shop:${signedInId() || 'demo'}`;
const shopFields = ['tagline', 'location', 'phone', 'email', 'pay_to', 'kra_pin', 'terms', 'logo'];

async function loadProfile() {
  shop = {};
  try {
    // A server that cannot keep these yet leaves them on this device.
    const onDevice = JSON.parse(readSetting(shopKey()) || '{}');
    shop = profileReady ? await (await api('/profile')).json() : onDevice;
    // Typed before the server could keep them: offer them until they are saved there.
    if (profileReady && !shop.saved) shopFields.forEach((key) => { shop[key] ||= onDevice[key] || ''; });
  } catch { /* Receipts still carry the business name. */ }
}

function paintLogo(form) {
  const logo = form.dataset.logo;
  form.querySelector('.logo-preview').innerHTML = logo ? html`<img src="${escape(logo)}" alt="Your logo">` : icon('plus');
  form.querySelector('.logo-copy b').textContent = logo ? 'Change logo' : 'Add your logo';
  form.querySelector('[data-action="logo-remove"]').hidden = !logo;
}

// A logo is shrunk in the browser until it is small enough to keep with the record.
async function readLogo(file) {
  const picture = await createImageBitmap(file);
  for (const size of [240, 160, 110]) {
    const scale = Math.min(1, size / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/png');
    if (data.length <= 60_000) return data;
  }
  throw new Error('too detailed');
}

let shopReturn = null;

function showBusiness(goBack) {
  shopReturn = goBack;
  const input = (name, label, extra) => textInput(name, label, shop[name] || '', extra);
  showDialog('Business profile', html`<form class="form record" data-form="profile">
    <p class="help">${profileReady ? 'Shown on every receipt. Leave a box empty to leave it off.' : 'Shown on every receipt. Saved on this phone only for now.'}</p>
    <div class="logo-field"><label class="logo-pick"><input type="file" id="shop-logo" class="sr-only" accept="image/png,image/jpeg,image/webp"><span class="logo-preview"></span><span class="logo-copy"><b></b><small>Optional. Shown on your receipts and invoices.</small></span></label>
      <button class="link" type="button" data-action="logo-remove" hidden>Remove logo</button></div>
    ${textInput('name', 'Business name', businessName, 'maxlength="100" required')}
    ${input('tagline', 'What you do', 'maxlength="80" placeholder="Phones, laptops, repairs"')}
    ${input('location', 'Location', 'maxlength="120" placeholder="Building, street, town"')}
    ${input('phone', 'Business phone', 'maxlength="24" inputmode="tel"')}
    ${input('email', 'Business email', 'maxlength="120" inputmode="email"')}
    ${input('pay_to', 'How customers pay you', 'maxlength="80" placeholder="M-Pesa Till or Paybill number"')}
    ${input('kra_pin', 'KRA PIN (optional)', 'maxlength="20"')}
    ${input('terms', 'Warranty or terms', 'maxlength="200" placeholder="30-day warranty on parts we fit"')}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-foot"><button class="button primary" type="submit">Save details</button>${goBack ? '<button class="link" type="button" data-action="close">Cancel</button>' : ''}</div>
  </form>`, null, 'float');
  const form = dialogContent.querySelector('[data-form="profile"]');
  form.dataset.logo = shop.logo || '';
  // The business name can only be changed where the server keeps it.
  if (!profileReady) form.elements.name.readOnly = true;
  paintLogo(form);
}

async function submitProfile(form, values) {
  const details = { name: values.name.trim() };
  for (const key of shopFields) details[key] = key === 'logo' ? form.dataset.logo : (values[key] || '').trim();
  if (!details.name) return showError(form, 'Add your business name.');
  if (profileReady) {
    const saved = await submitToApi(form, '/profile', details, false);
    if (!saved) return;
    shop = saved;
    businessName = saved.name;
  } else {
    shop = { ...details, saved: true };
    keepSetting(shopKey(), JSON.stringify(shop));
  }
  delete form.dataset.dirty;
  render();
  byId('shop-name').textContent = businessName || 'Kwanja';
  if (shopReturn) shopReturn(); else dialog.close();
  notify('Business profile saved.');
}

function readSetting(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function keepSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private browsing */ }
}

async function shareSlip() {
  if (!slipPicture) return notify('The receipt is still being prepared.');
  const file = new File([slipPicture], `${receiptNumber()}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') notify('Could not share. Use Download PDF instead.');
    }
    return;
  }
  const phone = kenyanMobile(slip.phone || '');
  window.open(`https://wa.me/${phone ? phone.slice(1) : ''}?text=${encodeURIComponent(slipText())}`, '_blank', 'noopener,noreferrer');
  notify('WhatsApp opened with the details as text.');
}

// Looking at one transaction, and putting it right.
let openTxn = null;
let openSale = null;

async function showTxn(id) {
  openTxn = txnIndex.get(id);
  openSale = null;
  if (openTxn.sale_id) {
    try {
      openSale = await (await api(`/sales/${openTxn.sale_id}`)).json();
    } catch (error) {
      return notify(error.message);
    }
  }
  paintTxn();
}

const clock = (value) => clockFormat.format(new Date(value));
// One payment split between M-Pesa and cash is saved as two rows made together.
const paidTogether = (item) => (item.sale_id && item.flow === 'in'
  ? [...txnIndex.values()].filter((other) => other.sale_id === item.sale_id && other.flow === 'in' && !other.reversed && Math.abs(new Date(other.created_at) - new Date(item.created_at)) < 5000)
  : [item]);
const linkedEntry = (item) => entries.find((entry) => entry.id === (item.entry_id || openSale?.entry_id));
const canReceipt = (item) => !item.reversed && !openSale?.voided && ['sale', 'deposit', 'debt', 'credit'].includes(item.purpose)
  && linkedEntry(item)?.direction !== 'payable';

function factList(rows) {
  return `<dl class="txn-facts">${rows.filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd${/KES/.test(value) ? ' class="day-money"' : ''}>${escape(value)}</dd></div>`).join('')}</dl>`;
}

function paintTxn() {
  const item = openTxn;
  const entry = linkedEntry(item);
  const parts = paidTogether(item);
  const cents = parts.reduce((sum, part) => sum + part.cents, 0);
  const owed = openSale ? openSale.outstanding_cents : entry ? outstanding(entry) : 0;
  const total = openSale ? openSale.cents : entry?.cents;
  const paid = openSale ? openSale.paid_cents : entry ? paidTotal(entry) : null;
  const spent = ['expense', 'stock', 'supplier', 'fee', 'withdrawal', 'refund'].includes(item.purpose);
  const [tone, status] = item.reversed || openSale?.voided ? ['gone', 'Removed']
    : owed ? ['owing', paid ? 'Partly paid' : 'Not paid']
      : item.purpose === 'transfer' ? ['sale', 'Moved'] : spent ? ['spent', item.purpose === 'refund' ? 'Refunded' : 'Paid'] : ['settled', 'Received'];
  const glyph = item.purpose === 'transfer' ? 'repeat' : spent ? 'out' : item.purpose === 'credit' ? 'ledger' : 'in';
  const method = parts.length > 1 ? parts.map((part) => `${methodNames[part.method]} ${money(part.cents)}`).join(' + ') : methodNames[item.method];
  const rows = [
    [spent ? 'Paid to' : 'Customer', item.contact],
    ['Type', [purposeNames[item.purpose], item.category !== purposeNames[item.purpose] && item.category].filter(Boolean).join(' · ')],
    ['Paid by', method],
    ['Date', `${displayDate(item.date)}, ${clock(item.created_at)}`],
    ['Job reference', entry?.job_reference],
    ...(total ? [['Original amount', money(total)], ['Amount paid', money(paid)], ['Outstanding', money(owed)]] : []),
    ['Work', openSale && !openSale.earned_on ? 'Not finished' : ''],
    ['Recorded from', item.source === 'sms' ? 'M-Pesa SMS' : item.source === 'statement' ? 'Statement' : ''],
    ['Removed', item.reversed ? (item.corrected_at ? `${displayDate(item.corrected_at.slice(0, 10))}, ${clock(item.corrected_at)}` : 'Yes') : ''],
  ];
  const history = entry ? [...entry.payments].reverse().map((payment) => `<li><span>${displayDate(payment.date)}${payment.is_deposit ? ' · Deposit' : ''}${payment.reference ? ` · ${escape(payment.reference)}` : ''}</span><strong class="day-money">${money(payment.cents)}</strong></li>`).join('') : '';

  const button = (name, label, tone2 = '') => `<button class="button ${tone2}" type="button" data-action="txn-do" data-do="${name}">${label}</button>`;
  const plain = (action, label, tone2 = '') => `<button class="button ${tone2}" type="button" data-action="${action}">${label}</button>`;
  const main = [];
  const more = [];
  const risky = [];
  const live = !item.reversed && !openSale?.voided;
  if (live && openSale && !openSale.earned_on) main.push(button('done', 'Mark work finished', 'primary'));
  if (live && entry && owed > 0) main.push(plain('receipt-pay', 'Record payment', main.length ? '' : 'primary'));
  if (canReceipt(item)) (main.length ? more : main).push(plain('receipt-share', 'Share receipt', main.length ? '' : 'primary'));
  if (live && entry && owed > 0 && entry.direction === 'receivable') more.push(plain('receipt-remind', 'Send reminder'));
  if (entry) more.push(plain('txn-ledger', entry.job_reference ? 'View linked job' : 'View balance'));
  if (live && openSale) {
    if (!openSale.earned_on) risky.push(button('cancel', 'Cancel the job'));
    else if (!openSale.outstanding_cents && openSale.paid_cents) risky.push(button('refund', 'Issue refund'));
    risky.push(button('undo', 'Sale recorded by mistake'));
  }
  if (!item.reversed && !['sale', 'refund', 'credit'].includes(item.purpose)) risky.push(button('reverse', item.purpose === 'transfer' ? 'Moved by mistake' : 'Payment recorded by mistake'));

  const title = item.description || item.category || purposeNames[item.purpose];
  showDialog('Receipt', html`<div class="slip">
    <div class="slip-top ${tone}">
      <span class="slip-badge">${icon(glyph)}</span>
      <strong class="slip-amount day-money${formatAmount(cents).length > 9 ? ' long' : ''}">${item.flow ? signedMoney(item.flow === 'in' ? cents : -cents) : money(cents)}</strong>
      <span class="slip-state">${status}</span>
      <p>${escape(title)}</p>
    </div>
    <div class="slip-tear" aria-hidden="true"></div>
    ${factList(rows)}
    ${item.reference ? `<button type="button" class="slip-ref" data-action="copy-code" data-code="${escape(item.reference)}"><span><small>M-Pesa code</small><strong>${escape(item.reference)}</strong></span><em>Copy</em></button>` : ''}
    ${history ? `<details class="slip-history"><summary>Payment history (${entry.payments.length})</summary><ul>${history}</ul></details>` : ''}
    ${more.length ? `<div class="slip-actions"><div>${more.join('')}</div></div>` : ''}
    ${risky.length ? `<div class="slip-risky">${risky.join('')}</div>` : ''}
    ${main.length ? `<div class="form-foot">${main.join('')}</div>` : ''}
  </div>`, null, 'float');
}

function showTxnConfirm(action) {
  const sale = openSale;
  const copy = {
    done: ['Mark work finished?', 'The sale counts from today.', 'Mark finished'],
    cancel: ['Cancel this job?', sale?.paid_cents ? `${money(sale.paid_cents)} is returned to the customer today and the balance is removed.` : 'The balance is removed.', 'Cancel the job'],
    refund: ['Give a refund', 'Money going back to the customer today.', 'Record refund'],
    undo: ['Remove this sale?', 'Its money and balance are taken out of your figures. The history keeps a note of it.', 'Remove sale'],
    reverse: ['Remove this entry?', 'It is taken out of your figures. The history keeps a note of it.', 'Remove'],
  }[action];
  showDialog(copy[0], html`<form class="form record" data-form="txn" data-do="${action}">
    <p class="help">${copy[1]}</p>
    ${action === 'refund' ? amountField(String(sale.paid_cents / 100)) : ''}
    ${action === 'refund' || (action === 'cancel' && sale.paid_cents) ? choices('Returned by', 'method', payMethods) : ''}
    <div class="form-foot">${formEnd(copy[2])}<button class="link" type="button" data-action="receipt-back">Back to receipt</button></div></form>`, null, 'float');
}

async function submitTxn(form, values) {
  const action = form.dataset.do;
  const needsMethod = action === 'refund' || (action === 'cancel' && openSale.paid_cents);
  if (needsMethod && !values.method) return showError(form, 'Choose how the money went back.');
  const cents = action === 'refund' ? typedCents(values.amount) : 0;
  if (action === 'refund' && !cents) return showError(form, 'Enter the amount.');
  const sale = `/sales/${openTxn.sale_id}`;
  const [path, body] = {
    done: [`${sale}/done`, {}],
    cancel: [`${sale}/cancel`, { method: values.method || 'cash' }],
    refund: [`${sale}/refunds`, { cents, method: values.method }],
    undo: [`${sale}/undo`, {}],
    reverse: [`/transactions/${openTxn.id}/reverse`, {}],
  }[action];
  const saved = await submitToApi(form, path, body);
  if (saved) await refreshAfterMoney({ done: 'Marked finished.', cancel: 'Job cancelled.', refund: 'Refund recorded.', undo: 'Sale removed.', reverse: 'Entry removed.' }[action]);
}

// Show the parts of a record form that the current choices call for.
function syncRecordForm(form) {
  const matches = (rule) => {
    const [name, values] = rule.split('=');
    return values.split(',').includes(form.elements[name]?.value);
  };
  form.querySelectorAll('[data-show]').forEach((part) => {
    part.hidden = !(matches(part.dataset.show) && (!part.dataset.also || matches(part.dataset.also)));
  });
  const status = form.querySelector('[data-status]');
  if (status) {
    // A repair asks up front, because it decides whether the money is a sale or a deposit.
    const repair = form.elements.category.value === 'Repairs';
    const place = form.querySelector(`[data-slot="${repair ? 'repair' : 'status'}"]`);
    if (status.parentElement !== place) place.append(status);
    status.querySelector('legend').textContent = repair ? 'Repair status' : 'Handed over to the customer?';
    const [no, yes] = status.querySelectorAll('span');
    no.textContent = repair ? 'In progress' : 'Not yet';
    yes.textContent = repair ? 'Completed' : 'Yes';
  }
  const customer = form.querySelector('[data-customer]');
  if (!customer) return;
  const paid = form.elements.paid.value;
  const slot = form.querySelector(`[data-slot="${paid === 'all' ? 'optional' : 'needed'}"]`);
  if (customer.parentElement !== slot) slot.append(customer);
  updateSaleSums(form);
}

function updateSaleSums(form) {
  const total = typedCents(form.elements.amount.value);
  const paid = form.elements.paid.value === 'later' ? 0 : form.elements.paid.value === 'part' ? typedCents(form.elements.part.value) : total;
  form.querySelector('.live-sum').innerHTML = [['Total sale', total], ['Paid now', paid], ['Balance remaining', Math.max(total - paid, 0)]]
    .map(([label, cents]) => `<div><dt>${label}</dt><dd>${money(cents)}</dd></div>`).join('')
    + (total && paid > total ? `<div class="over"><dt>Paid now is ${money(paid - total)} more than the sale.</dt></div>` : '');
  const given = payMethods.reduce((sum, [key]) => sum + typedCents(form.elements[`split_${key}`].value), 0);
  const left = paid - given;
  const note = form.querySelector('.allocate');
  note.textContent = left > 0 ? `${money(left)} left to allocate` : left < 0 ? `${money(-left)} more than the payment` : paid ? 'All allocated' : '';
  note.dataset.done = String(Boolean(paid) && !left);
}

// Transaction history: fetched for the chosen dates, then narrowed on the phone.
const historyPurposes = { sales: ['sale', 'credit'], expenses: ['expense', 'stock', 'fee', 'supplier', 'withdrawal'], deposits: ['deposit'], repayments: ['debt', 'supplier'], refunds: ['refund'], transfers: ['transfer'] };
const txnHistory = { start: '', end: '', kind: 'all', method: 'all', query: '', removed: false, items: [], request: 0 };

function historyRange(name) {
  const today = localDate();
  const first = `${today.slice(0, 8)}01`;
  const monday = daysFromToday(-((new Date(`${today}T00:00:00`).getDay() + 6) % 7));
  const lastEnd = new Date(`${first}T00:00:00`);
  lastEnd.setDate(0);
  return { today: [today, today], yesterday: [daysFromToday(-1), daysFromToday(-1)], week: [monday, today], month: [first, today],
    last: [localDate(new Date(lastEnd.getFullYear(), lastEnd.getMonth(), 1)), localDate(lastEnd)] }[name];
}

function paintHistoryBar() {
  const names = { today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'This month', last: 'Last month' };
  const chosen = Object.keys(names).find((name) => historyRange(name).join() === `${txnHistory.start},${txnHistory.end}`);
  byId('history-range').textContent = chosen ? names[chosen] : txnHistory.start === txnHistory.end ? displayDate(txnHistory.start) : `${displayDate(txnHistory.start)} – ${displayDate(txnHistory.end)}`;
  document.querySelectorAll('[data-range]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.range === chosen)));
  const active = [txnHistory.kind !== 'all', txnHistory.method !== 'all', txnHistory.removed].filter(Boolean).length;
  byId('history-filter-label').textContent = active ? `Filters (${active})` : 'Filters';
}

function historyMatches(withRemoved = txnHistory.removed) {
  const query = searchText(txnHistory.query);
  const digits = query.replace(/[,\s]/g, '');
  const wanted = /^\d+(\.\d+)?$/.test(digits) ? amountToCents(digits) : 0;
  const all = txnHistory.items.filter((item) => !item.correction);
  const found = new Set(!query ? all : groupRows(all).filter((group) => {
    const total = group.entry_id && entries.find((entry) => entry.id === group.entry_id)?.cents;
    return group.parts.some((part) => searchText(`${part.description} ${part.category} ${part.contact} ${part.reference}`).includes(query))
      || (wanted && [group.cents, total, ...group.parts.map((part) => part.cents)].includes(wanted));
  }).flatMap((group) => group.parts));
  return all.filter((item) => found.has(item) && (withRemoved || !item.reversed)
    && (txnHistory.kind === 'all' || historyPurposes[txnHistory.kind].includes(item.purpose))
    && (txnHistory.method === 'all' || item.method === txnHistory.method));
}

function paintHistory() {
  const items = groupRows(historyMatches());
  const days = new Map();
  items.forEach((item) => days.set(item.date, [...(days.get(item.date) || []), item]));
  const sum = (list, flow) => list.filter((item) => item.flow === flow && !item.reversed && item.purpose !== 'transfer').reduce((total, item) => total + item.cents, 0);
  byId('history-count').textContent = plural(items.length, 'transaction');
  byId('history-list').innerHTML = [...days].map(([date, list]) => html`<section class="history-day">
    <h2><span>${date === localDate() ? 'Today' : date === daysFromToday(-1) ? 'Yesterday' : displayDate(date)}</span><small class="day-money"><b class="in">In ${formatAmount(sum(list, 'in'))}</b><b class="out">Out ${formatAmount(sum(list, 'out'))}</b></small></h2>
    <div class="money-list">${list.map(moneyRow).join('')}</div></section>`).join('') || empty(txnHistory.items.length ? 'No transactions match.' : 'No transactions in these dates.');
}

async function renderHistory() {
  if (!txnHistory.start) Object.assign(txnHistory, { start: `${localDate().slice(0, 8)}01`, end: localDate() });
  byId('history-start').value = txnHistory.start;
  byId('history-end').value = txnHistory.end;
  byId('history-kind').value = txnHistory.kind;
  byId('history-method').value = txnHistory.method;
  byId('history-query').value = txnHistory.query;
  byId('history-removed').checked = txnHistory.removed;
  paintHistoryBar();
  const request = ++txnHistory.request;
  try {
    const items = await (await api(`/transactions?start=${txnHistory.start}&end=${txnHistory.end}`)).json();
    if (request !== txnHistory.request) return;
    txnHistory.items = items;
    paintHistory();
  } catch (error) {
    if (request === txnHistory.request) byId('history-list').innerHTML = empty(error.message);
  }
}

function exportHistory() {
  const items = historyMatches(true);
  if (!items.length) return notify('There is nothing to export.');
  const cell = (value) => {
    const text = String(value);
    return `"${(/^\s*[=+\-@]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  };
  const amount = (cents) => (cents / 100).toFixed(2);
  const rows = items.map((item) => [item.date, clockFormat.format(new Date(item.created_at)), purposeNames[item.purpose], item.description, item.category, item.contact,
    item.method ? methodNames[item.method] : '', item.flow === 'in' ? amount(item.cents) : '', item.flow === 'out' ? amount(item.cents) : '', item.flow ? '' : amount(item.cents), item.reference, item.reversed ? 'Removed' : '']);
  const header = ['Date', 'Time', 'Type', 'Description', 'Category', 'Name', 'Method', 'Money in', 'Money out', 'Sold on credit', 'M-Pesa code', 'Status'];
  downloadCsv(new Blob([[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `kwanja-transactions-${txnHistory.start}-to-${txnHistory.end}.csv`, 'Transactions exported.');
}

// Insights: how the business is doing against the period before.
let insightPeriod = 'week';
let insightRequest = 0;

function insightRanges() {
  const today = localDate();
  if (insightPeriod === 'today') return { now: [today, today], before: [daysFromToday(-1), daysFromToday(-1)], chart: [daysFromToday(-6), today] };
  if (insightPeriod === 'week') {
    const back = (new Date(`${today}T00:00:00`).getDay() + 6) % 7;
    return { now: [daysFromToday(-back), today], before: [daysFromToday(-back - 7), daysFromToday(-7)], chart: [daysFromToday(-back), today] };
  }
  const first = `${today.slice(0, 8)}01`;
  const last = new Date(`${first}T00:00:00`);
  last.setDate(0);
  const sameDay = new Date(last.getFullYear(), last.getMonth(), Math.min(Number(today.slice(8)), last.getDate()));
  return { now: [first, today], before: [localDate(new Date(last.getFullYear(), last.getMonth(), 1)), localDate(sameDay)], chart: [first, today] };
}

function insightChange(now, before, goodWhenUp) {
  if (now === before) return '<em>No change</em>';
  if (before <= 0) return '<em>Nothing to compare</em>';
  const up = now > before;
  return `<em class="${up === goodWhenUp ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.round(Math.abs(now - before) / before * 100)}%</em>`;
}

const dateSpan = ([start, end]) => (start === end ? displayDate(start) : `${displayDate(start)} – ${displayDate(end)}`);

// One colour, one measure: the bar shows size, the words beside it carry the value.
const barRows = (rows, blank) => {
  const most = Math.max(...rows.map(([, cents]) => cents), 0);
  return most ? `<ul class="bars">${rows.map(([name, cents]) => `<li><span>${escape(name)}</span><b class="day-money">${money(cents)}</b><i><i style="width:${Math.max(cents / most * 100, cents ? 2 : 0)}%"></i></i></li>`).join('')}</ul>` : empty(blank);
};

function paintInsights(now, before, items, ranges) {
  const live = items.filter((item) => !item.correction && !item.reversed && item.flow && !['transfer', 'opening'].includes(item.purpose));
  const days = [];
  for (let day = new Date(`${ranges.chart[0]}T00:00:00`); localDate(day) <= ranges.chart[1]; day.setDate(day.getDate() + 1)) days.push(localDate(day));
  const perDay = days.map((day) => [day, live.filter((item) => item.flow === 'in' && item.date === day).reduce((sum, item) => sum + item.cents, 0)]);
  const most = Math.max(...perDay.map(([, cents]) => cents), 0);
  const weekday = (day) => new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(new Date(`${day}T00:00:00`));
  const chartLabel = (day, cents) => escape(`${weekday(day)} ${displayDate(day)}: ${money(cents)}`);
  const spent = new Map();
  live.filter((item) => item.flow === 'out' && ['expense', 'stock', 'supplier', 'fee'].includes(item.purpose) && item.date >= ranges.now[0])
    .forEach((item) => { const name = item.category || purposeNames[item.purpose]; spent.set(name, (spent.get(name) || 0) + item.cents); });
  const fact = (label, cents, previous, goodWhenUp) => `<div><dt>${label}</dt><dd><b class="day-money">${money(cents)}</b>${insightChange(cents, previous, goodWhenUp)}</dd></div>`;
  byId('insights-body').innerHTML = html`
    <section class="chart-card" aria-labelledby="chart-title">
      <h2 id="chart-title">Money received</h2>
      <p class="chart-figure"><strong class="day-money">${money(now.received_cents)}</strong>${insightChange(now.received_cents, before.received_cents, true)}</p>
      <p class="chart-dates">${dateSpan(ranges.now)} compared with ${dateSpan(ranges.before)}</p>
      ${document.documentElement.classList.contains('hide-amounts') ? '<p class="chart-note">Amounts are hidden.</p>'
        : most ? `<div class="columns">${perDay.map(([day, cents]) => `<button type="button" data-action="chart-day" aria-label="${chartLabel(day, cents)}"><i style="height:${cents ? Math.max(cents / most * 100, 3) : 0}%"></i><small>${perDay.length > 10 ? displayDate(day) : weekday(day)}</small></button>`).join('')}</div>
        <p class="chart-note" id="chart-note" role="status">${insightPeriod === 'today' ? 'Last 7 days. ' : ''}Tap a bar to see that day.</p>` : '<p class="chart-note">No money received yet.</p>'}
    </section>
    <dl class="facts">${fact('Sales', now.sales_cents, before.sales_cents, true)}${fact('Money spent', now.spent_cents, before.spent_cents, false)}${fact('Net cash flow', now.net_cents, before.net_cents, true)}</dl>
    <section class="insight"><h2>How you were paid</h2>${barRows(payMethods.map(([key, name]) => [name, now.received_by[key]]), 'No payments received.')}</section>
    <section class="insight"><h2>Where the money went</h2>${barRows([...spent].sort((a, b) => b[1] - a[1]), 'No expenses recorded.')}</section>
    <section class="insight"><h2>Debt recovery</h2><dl class="facts">${fact('Old debts collected', now.recovered_cents, before.recovered_cents, true)}${fact('New credit given', now.new_credit_cents, before.new_credit_cents, false)}</dl>
      ${sumRows([['Owed to you now', money(now.receivable_cents)], ['You owe now', money(now.payable_cents)]])}
      <a class="more" href="#ledger/receivable">See debts</a></section>`;
  const columns = byId('insights-body').querySelector('.columns');
  if (columns) columns.scrollLeft = columns.scrollWidth;
}

async function renderInsights() {
  const ranges = insightRanges();
  const request = ++insightRequest;
  byId('insight-periods').querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.insight === insightPeriod)));
  const get = async (path, [start, end]) => (await api(`${path}?start=${start}&end=${end}`)).json();
  try {
    const [now, before, items] = await Promise.all([get('/overview', ranges.now), get('/overview', ranges.before), get('/transactions', ranges.chart)]);
    if (request === insightRequest) paintInsights(now, before, items, ranges);
  } catch (error) {
    if (request === insightRequest) byId('insights-body').innerHTML = empty(error.message);
  }
}

byId('insight-periods').addEventListener('click', (event) => {
  const button = event.target.closest('[data-insight]');
  if (!button) return;
  insightPeriod = button.dataset.insight;
  renderInsights();
});

// Closing the day: count the till and compare it with the records.
let closingDay = '';
let closingData = null;
let closingRequest = 0;

function tillVerdict(difference) {
  if (difference === 0) return ['good', 'The till balances.', 'The cash you counted matches your records.'];
  if (difference < 0) return ['short', `${money(-difference)} short`, 'There is less cash than the records say. Check for an expense or a refund that was not recorded, or wrong change given.'];
  return ['over', `${money(difference)} over`, 'There is more cash than the records say. Check for a sale or a payment that was not recorded.'];
}

function verdictHtml(difference) {
  const [tone, title, why] = tillVerdict(difference);
  return `<div class="verdict ${tone}"><strong>${title}</strong><p>${why}</p></div>`;
}

const sumRows = (rows) => `<dl class="close-rows">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd class="day-money">${value}</dd></div>`).join('')}</dl>`;

function updateTill() {
  const form = byId('closing-form');
  if (!form) return;
  const { cash } = closingData.day;
  const opening = form.elements.opening.value.trim();
  const counted = form.elements.counted.value.trim();
  const expected = typedCents(opening) + cash.in_cents - cash.out_cents;
  byId('till-expected').textContent = opening ? money(expected) : 'Enter opening cash';
  byId('till-result').innerHTML = opening && counted ? verdictHtml(typedCents(counted) - expected) : '';
}

function paintClosing() {
  const { day, status, suggested_opening_cents: suggested, expected_at_close_cents: atClose, history: trail } = closingData;
  const { cash } = day;
  const closed = status === 'closed';
  const moved = [['Cash received', money(cash.in_cents)], ['Cash paid out', money(cash.out_cents)]];
  const changed = closed && atClose !== cash.expected_cents;
  const till = closed
    ? html`${sumRows([['Opening cash', money(cash.opening_cents)], ...moved, ['Expected closing cash', money(cash.expected_cents)], ['Cash counted', money(cash.counted_cents)]])}
      ${verdictHtml(cash.counted_cents - cash.expected_cents)}
      ${changed ? `<p class="close-note" role="status">Records changed after you closed. The till was expected to hold ${money(atClose)}; it is now ${money(cash.expected_cents)}.</p>` : ''}
      <button class="button" type="button" data-action="reopen-day">Reopen day</button>`
    : html`<form class="form" id="closing-form" data-suggested="${suggested ?? ''}">
      ${textInput('opening', 'Opening cash', suggested === null ? '' : suggested / 100, 'inputmode="decimal" required')}
      ${sumRows(moved)}
      <div class="till-expected"><span>Expected closing cash</span><strong id="till-expected" class="day-money"></strong></div>
      ${textInput('counted', 'Cash you counted', '', 'inputmode="decimal" required')}
      <div id="till-result" aria-live="polite"></div>
      <p class="form-error" role="alert" hidden></p>
      <button class="button primary" type="submit">Close day</button></form>`;
  const unknown = day.moved_in.unknown || day.moved_out.unknown;
  byId('closing-body').innerHTML = html`
    <p class="close-status" data-status="${status}">${{ open: 'Not closed yet', closed: 'Closed', reopened: 'Reopened, count again' }[status]}</p>
    <section class="close-card"><h2>Cash in the till</h2>${till}</section>
    ${unknown ? `<p class="close-note">Payments with no method noted (${money(day.moved_in.unknown)} in, ${money(day.moved_out.unknown)} out) are not counted as cash.</p>` : ''}
    <section class="close-card"><h2>The day</h2>${sumRows([['Sales', money(day.sales_cents)], ['Expenses', money(day.spent_cents)], ['Debt recovered', money(day.recovered_cents)], ['New balances owed', money(day.new_credit_cents)], ['Refunds', money(day.refunded_cents)], ['Owner took', money(day.withdrawn_cents)], ['Net cash flow', signedMoney(day.net_cents)]])}</section>
    <section class="close-card"><h2>M-Pesa and bank</h2>${sumRows([['M-Pesa received', money(day.moved_in.mpesa)], ['M-Pesa paid out', money(day.moved_out.mpesa)], ['Bank received', money(day.moved_in.bank)], ['Bank paid out', money(day.moved_out.bank)]])}</section>
    ${trail.length ? html`<section class="close-card"><h2>History of this day</h2>${sumRows(trail.map((event) => [`${event.action === 'closed' ? 'Closed' : 'Reopened'} ${displayDate(event.at.slice(0, 10))}, ${clockFormat.format(new Date(event.at))}`, event.action === 'closed' ? (event.difference_cents ? `${money(Math.abs(event.difference_cents))} ${event.difference_cents < 0 ? 'short' : 'over'}` : 'Balanced') : '']))}</section>` : ''}`;
  updateTill();
}

async function renderClosing() {
  closingDay ||= localDate();
  byId('closing-date').value = closingDay;
  const request = ++closingRequest;
  try {
    const data = await (await api(`/day-close?day=${closingDay}`)).json();
    if (request !== closingRequest) return;
    closingData = data;
    paintClosing();
  } catch (error) {
    if (request === closingRequest) byId('closing-body').innerHTML = empty(error.message);
  }
}

async function submitClosing(form) {
  const opening = form.elements.opening.value.trim();
  const counted = form.elements.counted.value.trim();
  const valid = (value) => typedCents(value) > 0 || /^0(\.0{1,2})?$/.test(value);
  if (!valid(opening) || !valid(counted)) return showError(form, 'Enter the opening cash and the cash you counted. Use 0 if there is none.');
  if (!navigator.onLine) return showError(form, 'You’re offline. Try again when you reconnect.');
  const saved = await submitToApi(form, '/day-close', { date: closingDay, opening_cents: typedCents(opening), counted_cents: typedCents(counted) });
  if (saved) await renderClosing();
}

async function reopenDay(button) {
  button.disabled = true;
  try {
    await api('/day-close/reopen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: closingDay }) });
    await renderClosing();
  } catch (error) {
    button.disabled = false;
    notify(error.message);
  }
}

byId('history-view').addEventListener('input', (event) => {
  if (event.target.id === 'history-query') { txnHistory.query = event.target.value; paintHistory(); }
});
byId('history-view').addEventListener('change', (event) => {
  const { id, value } = event.target;
  if (id === 'history-method') { txnHistory.method = value; paintHistoryBar(); paintHistory(); }
  if (id === 'history-kind') { txnHistory.kind = value; paintHistoryBar(); paintHistory(); }
  if (id === 'history-removed') { txnHistory.removed = event.target.checked; paintHistoryBar(); paintHistory(); }
  if ((id === 'history-start' || id === 'history-end') && value) {
    txnHistory[id === 'history-start' ? 'start' : 'end'] = value;
    if (txnHistory.start > txnHistory.end) txnHistory[id === 'history-start' ? 'end' : 'start'] = value;
    renderHistory();
  }
});
// Email reports. Each change saves at once; the server decides the address.
const reportKinds = [['daily', 'Daily summary', 'Each evening'], ['weekly', 'Weekly summary', 'Monday morning'], ['monthly', 'Monthly summary', 'On the 1st'], ['overdue', 'Overdue balances', 'Monday morning, only if any']];
const reportChoices = [['show_amounts', 'Show amounts in emails', 'Off: the email only says a report is ready'], ['quiet_days', 'Send on days with no activity', 'Daily summary']];
let reportSettings = null;

const toggleRow = ([key, label, hint]) => html`<button class="set-row" type="button" data-action="report-toggle" data-key="${key}" aria-pressed="${String(reportSettings[key])}"><span class="set-copy"><b>${label}</b><small>${hint}</small></span><span class="set-switch" aria-hidden="true"></span></button>`;

function paintNotifications(focusKey) {
  const body = byId('notifications-body');
  const { email, days, send_time: time } = reportSettings;
  body.innerHTML = html`<p class="report-to">${email ? html`Sent to <b>${escape(email)}</b>` : 'Sign out and in again so Kwanja can confirm your email address.'}</p>
    <div class="set-group"><h2>Reports</h2><div class="set-list">${reportKinds.map(toggleRow).join('')}</div></div>
    ${reportSettings.daily ? html`<div class="set-group"><h2>Daily summary</h2>
      <label class="report-time">Send at<input type="time" id="report-time" value="${escape(time)}" required></label>
      <fieldset class="choice report-days"><legend>On these days</legend><div>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, index) => html`<label><input type="checkbox" name="report-day" value="${index}"${days[index] === '1' ? ' checked' : ''}><span>${name}</span></label>`).join('')}</div></fieldset>
    </div>` : ''}
    <div class="set-group"><h2>Privacy</h2><div class="set-list">${reportChoices.map(toggleRow).join('')}</div></div>
    <p class="report-note">Times are Nairobi time. Every report has a link to stop it.</p>`;
  if (focusKey) body.querySelector(`[data-key="${focusKey}"]`)?.focus();
}

async function renderNotifications() {
  const body = byId('notifications-body');
  if (!reportSettings) body.innerHTML = empty('Loading…');
  try {
    reportSettings = await (await api('/notifications')).json();
    paintNotifications();
  } catch (error) {
    reportSettings = null;
    body.innerHTML = html`<p class="empty">${escape(error.message)}</p>`;
  }
}

async function saveNotifications(changes, focusKey) {
  const before = reportSettings;
  const { email, ...values } = { ...before, ...changes };
  reportSettings = { email, ...values };
  paintNotifications(focusKey);
  try {
    reportSettings = await (await api('/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })).json();
    notify('Saved.');
  } catch (error) {
    reportSettings = before;
    paintNotifications(focusKey);
    notify(error.message);
  }
}

byId('notifications-view').addEventListener('change', (event) => {
  if (event.target.id === 'report-time' && event.target.value) saveNotifications({ send_time: event.target.value });
  if (event.target.name === 'report-day') {
    const picked = new Set([...byId('notifications-view').querySelectorAll('[name="report-day"]:checked')].map((input) => input.value));
    saveNotifications({ days: Array.from({ length: 7 }, (_, day) => (picked.has(String(day)) ? '1' : '0')).join('') });
  }
});

byId('closing-view').addEventListener('input', updateTill);
byId('closing-view').addEventListener('change', (event) => {
  if (event.target.id === 'closing-date' && event.target.value) { closingDay = event.target.value; renderClosing(); }
});
byId('closing-view').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!event.target.dataset.busy) submitClosing(event.target);
});

const clickActions = {
  'history-panel': (button) => {
    const panel = byId(button.dataset.panel);
    const open = panel.hidden;
    document.querySelectorAll('.history-panel').forEach((other) => { other.hidden = true; });
    document.querySelectorAll('[data-panel]').forEach((other) => other.setAttribute('aria-expanded', 'false'));
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  },
  'history-range': (button) => {
    const [start, end] = historyRange(button.dataset.range);
    Object.assign(txnHistory, { start, end });
    byId('history-dates').hidden = true;
    document.querySelector('[data-panel="history-dates"]').setAttribute('aria-expanded', 'false');
    renderHistory();
  },
  'chart-day': (button) => {
    button.parentElement.querySelectorAll('button').forEach((other) => other.classList.toggle('picked', other === button));
    if (!document.documentElement.classList.contains('hide-amounts')) byId('chart-note').textContent = button.getAttribute('aria-label');
  },
  'close-day': (button) => { closingDay = button.dataset.day; },
  'see-all': () => { const [start, end] = periodRange(); Object.assign(txnHistory, { start, end, kind: 'all', method: 'all', query: '', removed: false }); },
  'history-export': exportHistory,
  'report-toggle': (button) => saveNotifications({ [button.dataset.key]: !reportSettings[button.dataset.key] }, button.dataset.key),
  'reopen-day': reopenDay,
  breakdown: showBreakdown,
  'record-money': showQuickAdd,
  'new-sale': () => showSale(),
  'new-expense': () => showExpense(),
  'new-transfer': () => showTransfer(),
  'more-categories': (button) => {
    button.setAttribute('aria-expanded', 'true');
    button.hidden = true;
    button.closest('.categories').querySelector('[data-more]').hidden = false;
  },
  'money-sms': showMoneySms,
  'sms-record': (button) => (button.dataset.incoming ? showSale(smsPreset) : showExpense(smsPreset)),
  'sms-debt': pickSmsDebt,
  'sms-pay': (button) => {
    activeEntry = entries.find((entry) => String(entry.id) === button.dataset.entry);
    if (activeEntry) showPayment(smsPreset.amount, smsPreset.reference);
  },
  txn: (button) => showTxn(button.dataset.id),
  'txn-do': (button) => showTxnConfirm(button.dataset.do),
  'txn-ledger': () => showDetail(linkedEntry(openTxn)),
  'receipt-back': paintTxn,
  'receipt-pay': () => { activeEntry = linkedEntry(openTxn); showPayment(); },
  'receipt-remind': () => { activeEntry = linkedEntry(openTxn); showReminder(); },
  'receipt-share': () => showSlip(slipFromTxn(), paintTxn),
  'entry-receipt': () => { const entry = activeEntry; showSlip(slipFromEntry(entry), () => showDetail(entry)); },
  'slip-back': () => slipReturn(),
  business: () => showBusiness(null),
  admin: () => location.assign('admin.html'),
  'slip-business': () => { const [data, goBack] = [slip, slipReturn]; showBusiness(() => showSlip(data, goBack)); },
  'logo-remove': () => { const form = dialogContent.querySelector('[data-form="profile"]'); form.dataset.logo = ''; form.dataset.dirty = 'true'; paintLogo(form); },
  'sale-receipt': () => showSlip(lastSale, () => dialog.close(), true),
  invoices: showInvoices,
  'new-invoice': () => showInvoiceForm(),
  'invoice-open': (button) => openInvoice(button.dataset.id),
  'invoice-line': (button) => {
    const list = button.form.querySelector('.lines');
    if (list.children.length >= 20) return;
    list.insertAdjacentHTML('beforeend', invoiceLine());
    markDirty(button.form);
    updateLineButton(button.form);
    list.lastElementChild.querySelector('input').focus();
  },
  'remove-line': (button) => {
    const form = button.form;
    const row = button.closest('.line');
    const focus = row.nextElementSibling || row.previousElementSibling;
    if (!focus) return;
    row.remove();
    updateLineButton(form);
    const input = focus.querySelector('input');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  },
  'invoice-draft': (button) => saveInvoice(button.closest('form'), false),
  'invoice-discard': (button) => discardInvoice(button.dataset.id),
  'invoice-pay': () => { activeEntry = entries.find((entry) => entry.id === slip.invoice.entry_id); if (activeEntry) showPayment(); },
  'slip-reveal': () => { togglePrivacy(); showSlip(slip, slipReturn); },
  'slip-share': shareSlip,
  'slip-download': () => {
    if (!slipPicture) return notify('The receipt is still being prepared.');
    const canvas = dialogContent.querySelector('.slip-canvas');
    downloadCsv(slipPdf(canvas), `${receiptNumber()}.pdf`, 'Receipt downloaded.');
  },
  'copy-code': async (button) => {
    try {
      await navigator.clipboard.writeText(button.dataset.code);
      button.classList.add('copied');
      button.querySelector('em').textContent = 'Copied';
      setTimeout(() => { button.classList.remove('copied'); button.querySelector('em').textContent = 'Copy'; }, 1800);
    } catch {
      notify('Could not copy. The code is shown on the receipt.');
    }
  },
  'shop-menu': showShopMenu,
  'day-period': (button) => { dayPeriod = button.dataset.period; dialog.close(); renderDay(); },
  'day-periods': () => showDayPeriods(),
  'net-info': (button) => {
    const about = byId('net-about');
    about.hidden = !about.hidden;
    button.setAttribute('aria-expanded', String(!about.hidden));
  },
  'day-dates': () => showDayDates(),
  'day-list': (button) => showDayList(button.dataset.list),
  new: (button) => {
    showNew();
    if (button?.dataset.direction !== 'payable') return;
    const radio = dialog.querySelector('[name="direction"][value="payable"]');
    if (!radio) return;
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
  },
  'pick-payment': () => choosePayment(),
  'receive-debt': () => choosePayment('receivable'),
  'pay-supplier': () => choosePayment('payable'),
  'pay-entry': (button) => {
    activeEntry = entries.find((entry) => String(entry.id) === button.dataset.entry);
    if (activeEntry) showPayment();
  },
  'repeat-entry': () => showNew(activeEntry),
  retry: loadApiLedger,
  'ledger-files': showLedgerFiles,
  export: showExport,
  import: () => showImport(),
  'install-app': installApp,
  'install-later': closeInstallCard,
  walkthrough: () => showWalkthrough(),
  'walkthrough-next': (button) => showWalkthrough(Number(button.closest('.walkthrough').dataset.walkthroughStep) + 1),
  'walkthrough-back': (button) => showWalkthrough(Number(button.closest('.walkthrough').dataset.walkthroughStep) - 1),
  'walkthrough-add': () => {
    rememberWalkthrough();
    if (financeReady) showSale(); else showNew();
  },
  'import-template': downloadImportTemplate,
  'import-edit': () => showImport(stagedImport),
  'repair-demo-payment': (button) => {
    if (button.disabled) return;
    guidedRepair.payments.push({ cents: 200000 });
    renderRepairDemo();
  },
  'repair-demo-reminder': () => { const draft = byId('repair-demo-reminder'); draft.hidden = !draft.hidden; renderRepairDemo(); },
  'repair-demo-reset': () => { guidedRepair = sampleRepair(); byId('repair-demo-reminder').hidden = true; renderRepairDemo(); },
  close: requestClose,
  discard: () => discardNext ? discardNext() : dialog.close(),
  'keep-editing': () => {
    discardNext = null;
    dialog.querySelector('.discard-bar').remove();
    (dialogContent.querySelector('[name="amount"]:not([type="hidden"])') || byId('dialog-title')).focus();
  },
  detail: (button) => showDetail(entries.find((entry) => entry.id === button.dataset.entry)),
  payment: () => leaveDraft(() => showPayment()),
  reminder: showReminder,
  'follow-up': () => leaveDraft(showFollowUp),
  sms: () => leaveDraft(showSms),
  back: () => leaveDraft(() => showDetail(activeEntry)),
  copy: copyReminder,
  privacy: togglePrivacy,
  chip: (button) => setPayAmount(button.dataset.amount),
  'pay-reveal': (button) => { togglePrivacy(); button.dataset.action = 'chip'; button.textContent = t('Pay full'); },
  'remind-reveal': () => { togglePrivacy(); showReminder(); },
  'refresh-money': () => reloadMoney(staleMoney || 'Up to date.'),
  call: callContact,
  'phone-contacts': chooseFromPhone,
  remind: (button) => { activeEntry = entries.find((entry) => entry.id === button.dataset.entry); showReminder(); },
};
const submitActions = {
  password: async (form, values) => {
    form.dataset.busy = 'true';
    try {
      await authPost('/password', values);
      dialog.close();
      notify('Your password is changed.', true);
    } catch (error) {
      showError(form, error.message);
    } finally {
      delete form.dataset.busy;
    }
  },
  new: submitNew, payment: submitPayment, sms: submitSms, reminder: submitReminder,
  'follow-up': submitFollowUp, sale: submitSale, invoice: submitInvoice, profile: submitProfile, expense: submitExpense, 'money-sms': submitMoneySms, transfer: submitTransfer, txn: submitTxn, 'import-preview': previewImport, 'import-save': saveImport, export: exportLedger,
};

let installPrompt;
const standalone = window.matchMedia('(display-mode: standalone)');

// A reminder to install, from the second day of use. Closing it waits two weeks; after three times it stops.
const installKey = 'kwanja-install';
const readInstall = () => { try { return JSON.parse(readSetting(installKey)) || {}; } catch { return {}; } };

function offerInstall() {
  if (!pwaEnabled || standalone.matches || navigator.standalone === true) return;
  const state = readInstall();
  const day = new Date().toDateString();
  if (state.day !== day) Object.assign(state, { day, days: (state.days || 0) + 1 });
  keepSetting(installKey, JSON.stringify(state));
  if (state.days < 2 || (state.closed || 0) >= 3 || Date.now() - (state.at || 0) < 14 * 864e5) return;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
  byId('install-hint').textContent = apple ? 'In Safari, tap Share, then Add to Home Screen.' : 'Open it like any other app.';
  byId('install-card').querySelector('[data-action="install-app"]').textContent = installPrompt && !apple ? 'Install' : 'Show me how';
  byId('install-card').hidden = false;
}

function closeInstallCard() {
  const state = readInstall();
  keepSetting(installKey, JSON.stringify({ ...state, closed: (state.closed || 0) + 1, at: Date.now() }));
  byId('install-card').hidden = true;
}

function showInstallButtons(installed = false) {
  if (installed) byId('install-card').hidden = true;
  document.querySelectorAll('[data-action="install-app"]').forEach((button) => {
    button.hidden = !pwaEnabled || installed || standalone.matches || navigator.standalone === true;
  });
}

async function installApp() {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') showInstallButtons(true);
      return;
    } catch { /* Fall back to the browser's install steps. */ }
  }
  showDialog(t('Install Kwanja'), html`<ul class="install-guide">
    <li><strong>Android</strong><p>In Chrome, open the menu and choose Install app or Add to Home screen.</p></li>
    <li><strong>iPhone or iPad</strong><p>In Safari, open Share and choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</p></li>
    <li><strong>Computer</strong><p>In Chrome or Edge, look for Install in the address bar or browser menu. In Safari on Mac, choose File → Add to Dock.</p></li>
  </ul>`);
}

function updateOfflineStatus() {
  const offline = apiMode && !navigator.onLine;
  byId('public-offline').hidden = !offline;
  byId('workspace-offline').hidden = !offline || !apiReady;
}

/* The public website and account setup use the same entry point as the ledger. */
const onboardedKey = 'kwanja-onboarded';
const welcome = byId('welcome');
const invoiceFilm = byId('invoice-film');
const invoiceVideo = invoiceFilm.querySelector('video');
document.querySelector('.hero-play').addEventListener('click', () => {
  invoiceFilm.showModal();
  byId('film-error').hidden = true;
  if (invoiceVideo.error) invoiceVideo.load();
  invoiceVideo.currentTime = 0;
  invoiceVideo.play().catch(() => { /* Native controls remain available. */ });
});
invoiceVideo.addEventListener('error', () => { byId('film-error').hidden = false; });
invoiceFilm.querySelector('button').addEventListener('click', () => invoiceFilm.close());
invoiceFilm.addEventListener('close', () => invoiceVideo.pause());

const shopPreview = document.querySelector('.shop-preview');
shopPreview.addEventListener('click', (event) => {
  const selected = event.target.closest('[data-sample]');
  if (!selected) return;
  shopPreview.querySelectorAll('.phone-dock button').forEach(button => {
    button.setAttribute('aria-pressed', String(button === selected || (button.dataset.sample === 'menu' && !selected.closest('.phone-dock'))));
  });
  shopPreview.querySelectorAll('[data-sample-page]').forEach(page => {
    page.hidden = page.dataset.samplePage !== selected.dataset.sample;
    if (!page.hidden) {
      page.tabIndex = -1;
      page.focus({ preventScroll: true });
      page.scrollIntoView({ block: 'nearest' });
    }
  });
});

const publicHashes = new Set(['#home', '#welcome', '#repair-demo', '#how-it-works', '#features', '#about', '#pricing', '#questions']);
const oauthCallback = new URLSearchParams(location.search).has('clerk_oauth');
// Only the emailed link supplies this ticket. Strip it before drawing the sign-in screen.
let supportTicket = null;
function takeResetLink() {
  const link = /^#reset\/([A-Za-z0-9_-]{32})$/.exec(location.hash);
  if (link) {
    supportTicket = link[1];
    history.replaceState(null, '', '#recover');
  } else if (location.hash !== '#recover') {
    supportTicket = null;
  }
}
takeResetLink();
let authIntent = 'signup';
let loginMethod = 'password';
let challenge = null;
let pendingEmail = '';
let configuredProviders = [];
let resendUntil = 0;
let resendTimer;
let resending = false;
let verifying = false;

const authMessage = (error) => {
  const first = error?.errors?.[0];
  if (first?.code === 'form_identifier_not_found') return 'No account uses that email. Create one instead.';
  if (first?.code === 'form_identifier_exists') return 'That email already has an account. Log in instead.';
  if (['form_code_incorrect', 'verification_failed'].includes(first?.code)) return 'That code is incorrect. Try again.';
  if (first?.code === 'verification_expired') return 'That code has expired. Request a new one.';
  if (first?.code === 'dev_email_provider_blocked') return 'This email provider could not receive a code. Try another email address.';
  if (['dev_daily_email_recipient_limit_exceeded', 'dev_monthly_email_limit_exceeded', 'transactional_email_paused', 'transactional_email_blocked'].includes(first?.code)) {
    return 'Email codes are temporarily unavailable. Try again later.';
  }
  if (error?.status === 429 || first?.code === 'transactional_email_rate_limited') return 'Too many code requests. Wait a moment before trying again.';
  return first?.longMessage || error?.message || 'Something went wrong. Try again.';
};

function showStep(step, focus = true) {
  welcome.querySelectorAll('[data-step]').forEach((section) => { section.hidden = section.dataset.step !== step; });
  byId('auth-layout').hidden = step === 'intro';
  if (step !== 'intro' && focus) {
    window.scrollTo(0, 0);
    welcome.querySelector(`[data-step="${step}"] h1`)?.focus({ preventScroll: true });
  }
}

function openWelcome(step = 'intro', focus = true) {
  welcome.dataset.mode = authMode;
  welcome.hidden = false;
  document.body.classList.add('is-welcome');
  welcome.querySelector('[data-action="skip"]').hidden = !['offline', 'demo'].includes(authMode);
  showStep(step, focus);
}

function hideWelcome() {
  welcome.hidden = true;
  window.scrollTo(0, 0);
  document.body.classList.remove('is-welcome');
  if (!location.hash || publicHashes.has(location.hash) || ['#login', '#signup', '#recover'].includes(location.hash)) {
    history.replaceState(null, '', '#overview');
  }
}

async function finishDemo() {
  if (authMode === 'demo') {
    hideWelcome();
    await loadApiLedger();
    return;
  }
  try { localStorage.setItem(onboardedKey, '1'); } catch { /* storage unavailable */ }
  hideWelcome();
  render();
  offerWalkthrough();
}

function stepError(step, message) {
  const error = welcome.querySelector(`[data-step="${step}"] .form-error`);
  error.dataset.message = message || '';
  error.textContent = t(message);
  error.hidden = !message;
}

function passwordAuthEnabled() {
  return authMode === 'own' || (authMode === 'clerk' && window.KWANJA_PASSWORD_AUTH === true);
}

function showPassword(show) {
  byId('auth-password').type = show ? 'text' : 'password';
  const toggle = welcome.querySelector('[data-action="toggle-password"]');
  toggle.textContent = show ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(show));
}

function updateEmailScreen(copyOnly = false) {
  const login = authIntent === 'login';
  // Show the password box while sign-in is still loading, so it doesn't swap in under the person's fingers.
  const passwords = passwordAuthEnabled() || (['pending', 'unavailable'].includes(authMode) && window.KWANJA_PASSWORD_AUTH === true);
  const passwordLogin = login && passwords && loginMethod === 'password';
  byId('auth-heading').textContent = t(login ? 'Welcome back' : 'Create your account');
  byId('auth-description').textContent = t(passwordLogin ? 'Enter your email and password.'
    : login ? 'Use your account email to get a fresh sign-in code.' : 'We’ll send a six-digit code to verify your email.');
  welcome.querySelectorAll('.auth-tabs a').forEach((tab) => {
    if (tab.dataset.auth === authIntent) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  const form = welcome.querySelector('[data-form="email"]');
  const submit = form.querySelector('[type="submit"]');
  submit.textContent = t(passwordLogin ? 'Log in' : 'Send code');
  if (authIntent === 'reset') {
    byId('auth-heading').textContent = 'Reset your password';
    byId('auth-description').textContent = 'Enter the email address that received your reset link. You’ll use the code in that email next.';
    submit.textContent = 'Continue';
  }
  byId('password-options').querySelector('[data-action="switch-login-method"]').textContent = t(passwordLogin ? 'Use an email code' : 'Use a password');
  if (copyOnly) return;
  submit.disabled = ['pending', 'unavailable'].includes(authMode) || (apiMode && !navigator.onLine);
  const password = form.elements.password;
  byId('auth-password-field').hidden = !passwordLogin;
  password.disabled = !passwordLogin;
  password.required = passwordLogin;
  if (!passwordLogin) password.value = ''; // keep what was typed while sign-in loaded
  showPassword(false);
  welcome.querySelector('[data-action="password-recovery"]').disabled = !realAccount();
  // Our own sign-in has no emailed-code login: a code is only for a new account or a new password.
  byId('password-options').hidden = !login || !passwords || authMode === 'own';
  const providers = byId('auth-providers');
  providers.hidden = authMode !== 'clerk' || !configuredProviders.length;
  providers.querySelectorAll('[data-provider]').forEach((button) => { button.hidden = !configuredProviders.includes(button.dataset.provider); });
  stepError('email', apiMode && !navigator.onLine ? 'Reconnect to sign in or create an account.'
    : authMode === 'unavailable' ? 'Sign-in could not load. Try refreshing this page.' : '');
}

function publicRoute(focus = true) {
  const hash = location.hash;
  if (hash === '#recover' && authMode === 'own' && !hasSession()) {
    if (!supportTicket) {
      history.replaceState(null, '', '#login');
      publicRoute(focus);
      return stepError('email', 'Reopen the reset link in your email or choose Forgot password.');
    }
    authIntent = 'reset';
    challenge = null;
    updateEmailScreen();
    return openWelcome('email', focus);
  }
  if (hash === '#signup' || hash === '#login') {
    if (hasSession()) return afterSignIn();
    authIntent = hash === '#login' ? 'login' : 'signup';
    loginMethod = 'password';
    challenge = null;
    updateEmailScreen();
    return openWelcome('email', focus);
  }
  byId('auth-password').value = '';
  const wasAwayFromPublicPage = welcome.hidden || !byId('auth-layout').hidden;
  openWelcome('intro', false);
  if (wasAwayFromPublicPage && focus && publicHashes.has(hash)) {
    requestAnimationFrame(() => {
      const section = byId(hash.slice(1));
      section?.scrollIntoView();
      if (hash === '#home') byId('public-title').focus({ preventScroll: true });
    });
  }
}

function clerkDomain(key) {
  try {
    const domain = atob(key.split('_').slice(2).join('_')).replace(/\$$/, '');
    return /^[a-z0-9.-]+$/i.test(domain) ? domain : '';
  } catch { return ''; }
}

function loadClerkScript(src, key) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    if (key) script.dataset.clerkPublishableKey = key;
    script.crossOrigin = 'anonymous';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load sign-in. Try again.'));
    document.head.append(script);
  });
}

async function startClerk(key) {
  const domain = clerkDomain(key);
  if (!domain) throw new Error('Sign-in is not configured correctly.');
  const sdk = !window.Clerk && loadClerkScript(`https://${domain}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, key);
  const ui = window.KWANJA_PASSWORD_AUTH === true && !window.__internal_ClerkUICtor
    && loadClerkScript(`https://${domain}/npm/@clerk/ui@1/dist/ui.browser.js`).catch(() => {});
  await Promise.all([sdk, ui]);
  clerk = window.Clerk;
  const ClerkUI = window.__internal_ClerkUICtor;
  await clerk.load({ afterSignOutUrl: signOutUrl().href, ...(ClerkUI ? { ui: { ClerkUI } } : {}) });
}

function oauthUrl() {
  return new URL(location.pathname, location.origin);
}

function signOutUrl() {
  const destination = oauthUrl();
  destination.hash = '#home';
  return destination;
}

async function completeOAuth() {
  openWelcome('callback', false);
  const destination = oauthUrl();
  destination.hash = '#overview';
  try {
    await clerk.handleRedirectCallback({
      signInFallbackRedirectUrl: destination.href,
      signUpFallbackRedirectUrl: destination.href,
    });
  } catch (error) {
    stepError('callback', authMessage(error));
  }
}

async function startOAuth(button) {
  const provider = button.dataset.provider;
  if (authMode !== 'clerk' || !configuredProviders.includes(provider)) return;
  const callback = oauthUrl();
  callback.searchParams.set('clerk_oauth', '1');
  const destination = oauthUrl();
  destination.hash = '#overview';
  const flow = authIntent === 'login' ? clerk.client.signIn : clerk.client.signUp;
  button.disabled = true;
  stepError('email', '');
  try {
    await flow.authenticateWithRedirect({
      strategy: `oauth_${provider}`, redirectUrl: callback.href, redirectUrlComplete: destination.href,
    });
  } catch (error) {
    stepError('email', authMessage(error));
    button.disabled = false;
  }
}

const doneBooting = () => document.documentElement.classList.remove('booting');

async function bootApi() {
  try {
    const config = await (await api('/config')).json();
    workshopLedger = config.workshop_ledger === true;
    financeReady = config.finance === true;
    emailReady = config.email === true;
    profileReady = config.profile === true;
    invoicesReady = config.invoices === true;
    if (config.auth === 'demo') {
      authMode = 'demo';
      if (isWorkspaceRoute()) return finishDemo();
      return publicRoute(false);
    }
    if (config.auth === 'own') {
      const response = await fetch(`${apiBase}/api/auth/session`, { credentials: 'include', cache: 'no-store' });
      if (!response.ok && response.status !== 401) throw new Error('Sign-in could not load.');
      ownUser = response.ok ? await response.json() : null;
      authMode = 'own';
    } else {
      if (config.auth !== 'clerk') throw new Error('Sign-in is not configured.');
      await startClerk(config.clerk_publishable_key);
      authMode = 'clerk';
      configuredProviders = Array.isArray(config.social_providers) ? config.social_providers : [];
    }
  } catch {
    authMode = 'unavailable';
    return publicRoute(false);
  }
  if (oauthCallback) return completeOAuth();
  if (!hasSession()) keepSetting('kwanja-signed-in', '');
  if (hasSession() && supportTicket) {
    supportTicket = null;
    notify('You’re signed in. Open the reset email in a signed-out browser.');
  }
  if (hasSession() && !publicHashes.has(location.hash)) return afterSignIn();
  if (readSetting('kwanja-expired')) { keepSetting('kwanja-expired', ''); notify('Your session has ended. Log in again.'); }
  return publicRoute(false);
}

async function afterSignIn() {
  const status = byId('connection-status');
  try {
    const me = await (await api('/me')).json();
    const admin = checkAdmin();
    if (!me.business) {
      // An admin account without a shop has nothing to set up: go straight to the dashboard.
      await admin;
      if (isAdmin) { location.replace('admin.html'); return; }
      openWelcome('business');
      return;
    }
    keepSetting('kwanja-signed-in', '1');
    hideWelcome();
    await loadApiLedger();
    offerInstall();
  } catch (error) {
    if (!hasSession()) return;
    hideWelcome();
    status.hidden = false;
    status.innerHTML = html`<span>${escape(t(error.message))}</span> <button class="button" type="button" data-action="retry-auth">Try again</button>`;
  }
}

async function leaveSession({ expired = false } = {}) {
  keepSetting('kwanja-signed-in', '');
  const destination = signOutUrl().href;
  if (authMode === 'own') {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      if (!expired) { notify('Could not sign out. Check your connection and try again.'); return; }
    }
    ownUser = null;
    if (expired) keepSetting('kwanja-expired', '1');
    // A fresh page, so nothing of this shop stays in memory for the next person.
    history.replaceState(null, '', destination);
    location.reload();
    return;
  }
  try {
    await clerk?.signOut({ redirectUrl: destination });
  } catch {
    if (!expired) {
      notify('Could not sign out. Check your connection and try again.');
      return;
    }
  }
  entries = [];
  shop = {};
  reportSettings = null;
  apiReady = false;
  if (dialog.open) dialog.close();
  byId('search').value = '';
  byId('contact-query').value = '';
  setContactFilter('all');
  byId('connection-status').hidden = true;
  updateOfflineStatus();
  history.replaceState(null, '', destination);
  render();
  openWelcome('intro');
  if (expired) notify('Your session has ended. Log in again.');
}

function sendCode({ resource, emailAddressId, secondFactor }) {
  if (secondFactor) {
    return resource.prepareSecondFactor({ strategy: 'email_code', emailAddressId });
  }
  if (emailAddressId) return resource.prepareFirstFactor({ strategy: 'email_code', emailAddressId });
  return resource.prepareEmailAddressVerification({ strategy: 'email_code' });
}

const needsSignUpCheck = (resource) => resource?.missingFields?.includes('protect_check');

async function continueClerkSignUp() {
  notify('One more security check. Taking you to Clerk to finish.');
  const destination = oauthUrl();
  destination.hash = '#overview';
  await clerk.redirectToSignUp({ signUpFallbackRedirectUrl: destination.href, signInFallbackRedirectUrl: destination.href });
}

const authPost = async (path, body) => {
  const response = await api(`/auth${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return response.status === 204 ? null : response.json();
};

async function requestOwnCode(email, purpose) {
  const { ticket } = await authPost('/code', { email, purpose });
  return { purpose, ticket };
}

async function beginEmail(email, intent, stillOnForm) {
  let nextChallenge;
  if (intent === 'login') {
    const resource = await clerk.client.signIn.create({ identifier: email });
    const factor = resource.supportedFirstFactors?.find((item) => item.strategy === 'email_code');
    if (!factor?.emailAddressId) throw new Error('This account cannot log in with an email code.');
    nextChallenge = { resource, emailAddressId: factor.emailAddressId };
  } else {
    try {
      const resource = await clerk.client.signUp.create({ emailAddress: email });
      if (!stillOnForm()) return null;
      const prepared = needsSignUpCheck(resource) ? resource : await sendCode({ resource }) || resource;
      if (!stillOnForm()) return null;
      if (needsSignUpCheck(prepared)) {
        await continueClerkSignUp();
        return null;
      }
      return { resource: prepared };
    } catch (error) {
      if (stillOnForm() && error?.errors?.[0]?.code === 'protect_check_script_load_failed') {
        await continueClerkSignUp();
        return null;
      }
      throw error;
    }
  }
  if (!stillOnForm()) return null;
  const prepared = await sendCode(nextChallenge);
  return { ...nextChallenge, resource: prepared || nextChallenge.resource };
}

async function openClerkSignIn(email) {
  const destination = oauthUrl();
  destination.hash = '#overview';
  try {
    if (window.__internal_ClerkUICtor) {
      clerk.openSignIn({ forceRedirectUrl: destination.href, initialValues: { emailAddress: email } });
    } else {
      await clerk.redirectToSignIn({ signInFallbackRedirectUrl: destination.href });
    }
  } catch {
    stepError('email', 'Could not open Clerk sign-in. Use an email code or try again.');
  }
}

// Six-digit code entry: a real input sits invisibly over six slots, so typing, pasting and backspace all work,
// and an on-screen pad serves phones. The sixth digit submits.
const otpInput = () => welcome.querySelector('#otp-input');
let otpTimer;

function renderOtpSlots() {
  const input = otpInput();
  if (!input) return;
  const value = input.value;
  byId('otp-slots').innerHTML = Array.from({ length: 6 }, (_, index) => `<span class="${index < value.length ? 'filled' : ''}${index === value.length && document.activeElement === input ? ' current' : ''}">${index < value.length ? value[index] : ''}</span>`).join('');
}

function otpChanged() {
  const input = otpInput();
  const clean = input.value.replace(/\D/g, '').slice(0, 6);
  if (clean !== input.value) input.value = clean;
  renderOtpSlots();
  clearTimeout(otpTimer);
  if (clean.length === 6 && authMode === 'own') {
    byId('new-password').focus();
  } else if (clean.length === 6) {
    otpTimer = setTimeout(() => {
      if (!verifying && !resending && codeStepActive() && input.value.length === 6) input.form.requestSubmit();
    }, 150);
  }
}

function resetOtp(focus = true) {
  const input = otpInput();
  clearTimeout(otpTimer);
  input.value = '';
  renderOtpSlots();
  if (focus) {
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'nearest' });
  }
}

welcome.addEventListener('paste', (event) => {
  if (event.target.id !== 'otp-input' || event.target.readOnly) return;
  const digits = event.clipboardData?.getData('text').replace(/\D/g, '');
  if (digits?.length !== 6) return;
  event.preventDefault();
  event.target.value = digits;
  otpChanged();
});
welcome.addEventListener('input', (event) => { if (event.target.id === 'otp-input') otpChanged(); });
welcome.addEventListener('focusin', (event) => { if (event.target.id === 'otp-input') renderOtpSlots(); });
welcome.addEventListener('click', (event) => { if (event.target.id === 'otp-input') event.target.setSelectionRange(6, 6); });
welcome.addEventListener('focusout', (event) => { if (event.target.id === 'otp-input') renderOtpSlots(); });

// With our own sign-in the code and the chosen password are sent together.
function paintCodeStep() {
  const own = authMode === 'own';
  const reset = challenge?.purpose === 'reset';
  const field = byId('new-password-field');
  const input = byId('new-password');
  field.hidden = !own;
  field.querySelector('label').textContent = t(reset ? 'New password' : 'Choose a password');
  input.disabled = !own;
  input.required = own;
  input.value = '';
  input.type = 'password';
  const toggle = welcome.querySelector('[data-action="toggle-new-password"]');
  toggle.textContent = 'Show';
  toggle.setAttribute('aria-pressed', 'false');
  welcome.querySelector('[data-form="code"] [type="submit"]').textContent = t(!own ? 'Verify code' : reset ? 'Set password' : 'Create account');
  byId('otp-help').textContent = t(!own ? 'Check spam or junk if the email hasn’t arrived. If you resend, use the latest code.'
    : reset ? 'No email? Check spam. A code is only sent if that address has an account.'
      : 'No code? Check spam. If you already have an account, choose Log in, then Forgot password.');
}

function showCodeStep(email, nextChallenge) {
  challenge = nextChallenge;
  pendingEmail = email;
  byId('otp-email').textContent = email;
  if (byId('otp-help')) byId('otp-help').hidden = !realAccount();
  byId('auth-code-heading').textContent = t(challenge?.purpose === 'reset' ? 'Set a new password' : challenge?.secondFactor ? 'Verify this sign-in' : 'Check your email');
  paintCodeStep();
  stepError('code', '');
  markCodeSent();
  showStep('code');
  resetOtp();
}

async function loginWithPassword(email, password, stillOnForm) {
  const resource = await clerk.client.signIn.create({ identifier: email, password });
  if (!stillOnForm()) return;
  if (resource.status === 'complete') {
    await activateSession(resource);
    return;
  }
  if (resource.status === 'needs_second_factor') {
    const factor = resource.supportedSecondFactors?.find((item) => item.strategy === 'email_code');
    if (factor?.emailAddressId) {
      const nextChallenge = { resource, emailAddressId: factor.emailAddressId, secondFactor: true };
      const prepared = await sendCode(nextChallenge);
      if (stillOnForm()) showCodeStep(email, { ...nextChallenge, resource: prepared || resource });
      return;
    }
  }
  await openClerkSignIn(email);
}

const codeStepActive = () => !welcome.hidden && !welcome.querySelector('[data-step="code"]').hidden;

function renderResend() {
  clearTimeout(resendTimer);
  const button = welcome.querySelector('[data-action="resend"]');
  const seconds = Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000));
  button.disabled = seconds > 0 || resending || verifying;
  welcome.querySelector('[data-action="change-email"]').disabled = resending || verifying;
  button.textContent = resending ? t('Requesting code…') : seconds ? t('Resend in {seconds}s', { seconds }) : t('Resend code');
  if (seconds) resendTimer = setTimeout(renderResend, 1000);
}

function markCodeSent() {
  // Our server allows one code a minute to an address.
  resendUntil = realAccount() ? Date.now() + (authMode === 'own' ? 60000 : 30000) : 0;
  renderResend();
}

async function resendCode() {
  if (!realAccount()) { notify('Demo mode. No email is sent.'); return; }
  if (!challenge || resending || verifying || Date.now() < resendUntil) return;
  const active = challenge;
  const stillOnCode = () => codeStepActive() && challenge === active;
  resending = true;
  renderResend();
  stepError('code', '');
  try {
    const prepared = authMode === 'own' ? await requestOwnCode(pendingEmail, active.purpose) : await sendCode(active);
    if (!stillOnCode()) return;
    if (!active.emailAddressId && needsSignUpCheck(prepared)) {
      await continueClerkSignUp();
      return;
    }
    if (authMode === 'own') active.ticket = prepared.ticket;
    else if (prepared) active.resource = prepared;
    resetOtp();
    markCodeSent();
    notify('New code requested.');
  } catch (error) {
    if (stillOnCode()) stepError('code', authMessage(error));
  } finally {
    resending = false;
    renderResend();
  }
}

async function verifyCode(code) {
  const active = challenge;
  if (!active) throw new Error('Request a new code to continue.');
  const { resource, emailAddressId, secondFactor } = active;
  let result;
  if (secondFactor) {
    result = await resource.attemptSecondFactor({ strategy: 'email_code', code });
  } else if (emailAddressId) {
    result = await resource.attemptFirstFactor({ strategy: 'email_code', code });
  } else {
    result = await resource.attemptEmailAddressVerification({ code });
  }
  if (!codeStepActive() || challenge !== active) return;
  if (result.status !== 'complete') {
    if (!emailAddressId && needsSignUpCheck(result)) {
      await continueClerkSignUp();
      return;
    }
    if (emailAddressId && !secondFactor && result.status === 'needs_second_factor') {
      const factor = result.supportedSecondFactors?.find((item) => item.strategy === 'email_code');
      if (!factor?.emailAddressId) return openClerkSignIn(pendingEmail);
      const next = { resource: result, emailAddressId: factor.emailAddressId, secondFactor: true };
      const prepared = await sendCode(next);
      if (codeStepActive() && challenge === active) showCodeStep(pendingEmail, { ...next, resource: prepared || result });
      return;
    }
    throw new Error('Could not finish logging in. Try again.');
  }
  await activateSession(result);
}

async function activateSession(result) {
  if (!result.createdSessionId) throw new Error('Could not finish logging in. Try again.');
  await clerk.setActive({ session: result.createdSessionId });
  await afterSignIn();
}

async function recoverPassword() {
  const field = welcome.querySelector('[data-form="email"]').elements.email;
  const email = field.value.trim();
  if (authMode !== 'own') return openClerkSignIn(email);
  if (!email || !field.validity.valid) { stepError('email', 'Enter your email address first.'); field.focus(); return; }
  stepError('email', '');
  const screen = location.hash;
  try {
    const next = await requestOwnCode(email, 'reset');
    if (screen === location.hash) showCodeStep(email, next);
  } catch (error) {
    stepError('email', error.message);
  }
}

async function openNewLedger() {
  hideWelcome();
  await loadApiLedger();
  if (apiReady) notify('Your ledger is ready.');
}

async function managePassword() {
  if (authMode === 'own') {
    showDialog('Change password', html`<form class="form record" data-form="password">
      <label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" maxlength="200" required></label>
      <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required></label>
      <p class="close-note">At least 10 characters. Other phones and computers will be logged out.</p>
      <p class="form-error" role="alert" hidden></p>
      <button class="button primary" type="submit">Change password</button>
    </form>`, '[name="current"]');
    return;
  }
  // The menu sits above everything on the page, including the account window.
  if (dialog.open) dialog.close();
  try {
    if (window.__internal_ClerkUICtor) clerk.openUserProfile();
    else await clerk.redirectToUserProfile();
  } catch {
    notify('Could not open account settings. Try again.');
  }
}

Object.assign(clickActions, {
  skip: finishDemo,
  'retry-auth': afterSignIn,
  signout: () => leaveSession(),
  provider: startOAuth,
  'toggle-password': () => showPassword(byId('auth-password').type === 'password'),
  'account-security': managePassword,
  'open-ledger': openNewLedger,
  'switch-login-method': () => {
    loginMethod = loginMethod === 'password' ? 'code' : 'password';
    updateEmailScreen();
  },
  'password-recovery': recoverPassword,
  'toggle-new-password': (button) => {
    const show = byId('new-password').type === 'password';
    byId('new-password').type = show ? 'text' : 'password';
    button.textContent = show ? 'Hide' : 'Show';
    button.setAttribute('aria-pressed', String(show));
  },
  'change-email': () => {
    if (verifying || resending) return;
    challenge = null;
    welcome.querySelector('[data-form="email"] [name="email"]').value = pendingEmail;
    updateEmailScreen();
    showStep('email');
  },
  resend: resendCode,
});

welcome.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const step = form.dataset.form;
  const values = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type=submit]');
  if (submit.disabled || (step === 'code' && resending)) return;
  if (apiMode && !navigator.onLine) {
    stepError(step, 'You’re offline. Reconnect and try again.');
    return;
  }
  submit.disabled = true;
  const submittedChallenge = challenge;
  if (step === 'code') {
    verifying = true;
    otpInput().readOnly = true;
    renderResend();
  }
  stepError(step, '');
  try {
    if (step === 'email') {
      const email = values.email.trim();
      const screen = location.hash;
      const method = loginMethod;
      const stillOnForm = () => screen === location.hash && method === loginMethod && !form.closest('[data-step]').hidden;
      form.elements.password.value = '';
      if (authMode === 'own') {
        if (authIntent === 'reset') {
          showCodeStep(email, { purpose: 'reset', ticket: supportTicket });
        } else if (authIntent === 'login') {
          ownUser = await authPost('/login', { email, password: values.password });
          await afterSignIn();
        } else {
          const next = await requestOwnCode(email, 'signup');
          if (stillOnForm()) showCodeStep(email, next);
        }
      } else if (passwordAuthEnabled() && authIntent === 'login' && method === 'password') {
        await loginWithPassword(email, values.password, stillOnForm);
      } else {
        const requestedCode = authMode === 'clerk' ? await beginEmail(email, authIntent, stillOnForm) : null;
        if (stillOnForm() && (requestedCode || authMode !== 'clerk')) showCodeStep(email, requestedCode);
      }
    } else if (step === 'code') {
      if (authMode === 'clerk') await verifyCode(values.code);
      else if (authMode === 'own') {
        const path = challenge?.purpose === 'reset' ? '/reset' : '/signup';
        ownUser = await authPost(path, { email: pendingEmail, ticket: challenge?.ticket, code: values.code, password: values.password });
        supportTicket = null;
        byId('new-password').value = '';
        await afterSignIn();
      } else await finishDemo();
    } else {
      const name = values.business.trim();
      if (!name) throw new Error('Enter your business name.');
      await api('/business', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      if (authMode === 'clerk' && passwordAuthEnabled() && !clerk.user?.passwordEnabled) showStep('password-setup');
      else await openNewLedger();
    }
  } catch (error) {
    if (step !== 'code' || (codeStepActive() && challenge === submittedChallenge)) {
      // Our server writes its sign-in messages for people; show them as they are.
      stepError(step, authMode === 'own' ? error.message : authMessage(error));
      // A refused password should not cost the person the code they typed.
      if (step === 'code' && (authMode !== 'own' || /code/i.test(error.message))) resetOtp();
    }
  } finally {
    submit.disabled = false;
    if (step === 'code') {
      verifying = false;
      otpInput().readOnly = false;
      renderResend();
    }
  }
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  // The dialog already occupies a history entry. Replace it with the chosen page.
  if (button?.matches('.drawer-menu a[href^="#"], .breakdown a[href^="#"]') && history.state?.shopDialog && button.hash !== location.hash
      && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
    event.preventDefault();
    if (button.dataset.action !== 'close') clickActions[button.dataset.action](button);
    dialog.close();
    history.replaceState(null, '');
    location.replace(button.hash);
    return;
  }
  if (button) clickActions[button.dataset.action](button);
  if (button?.matches('.breakdown a')) dialog.close();
});

dialog.addEventListener('input', (event) => {
  const form = event.target.closest('form[data-form="invoice"]');
  if (form) form.querySelector('.invoice-total strong').textContent = money(invoiceLines(form).reduce((sum, line) => sum + (line.cents || 0) * (Number.isInteger(line.qty) ? line.qty : 0), 0));
});

dialog.addEventListener('change', async (event) => {
  if (event.target.id !== 'shop-logo' || !event.target.files[0]) return;
  const form = event.target.closest('form');
  try {
    form.dataset.logo = await readLogo(event.target.files[0]);
    form.dataset.dirty = 'true';
    paintLogo(form);
    showError(form, '');
    form.querySelector('.form-error').hidden = true;
  } catch {
    showError(form, 'That picture could not be used. Try a smaller PNG or JPEG.');
    form.querySelector('.form-error').hidden = false;
  }
});

function dismissFieldError(event) {
  const form = event.target.form;
  if (form?.querySelector('.field-error')) clearFieldError(form);
}

dialog.addEventListener('input', dismissFieldError);
dialog.addEventListener('change', dismissFieldError);
dialog.addEventListener('invalid', (event) => {
  const input = event.target;
  const form = input.form;
  if (!form?.matches('[data-form="sale"], [data-form="new"]')) return;
  event.preventDefault();
  if (input !== form.querySelector('input:invalid, select:invalid, textarea:invalid')) return;
  let message = 'Check this field.';
  if (input.name === 'contact') message = 'Enter the customer or supplier name.';
  else if (input.type === 'date') message = input.validity.rangeOverflow ? 'Choose today or an earlier date.' : 'Enter a valid date.';
  else if (input.validity.badInput) message = 'Enter a number.';
  else if (input.validity.valueMissing) message = 'Enter the amount.';
  else if (input.validity.rangeUnderflow) message = input.name === 'deposit' ? 'Enter zero or more.' : 'Enter at least KES 0.01.';
  else if (input.validity.rangeOverflow) message = `Enter no more than KES ${input.max}.`;
  else if (input.validity.stepMismatch) message = 'Use up to two decimal places.';
  fieldError(form, input.name, message);
}, true);

dialog.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.busy || !form.dataset.form) return;
  clearFieldError(form);
  dialog.querySelector('.discard-bar')?.remove();
  discardNext = null;
  if (apiMode && !navigator.onLine && form.dataset.form !== 'export') {
    showError(form, 'You’re offline. Leave this form open and try again when you reconnect.');
    return;
  }
  submitActions[form.dataset.form](form, Object.fromEntries(new FormData(form)));
});

// Leaving a half-filled card asks first. Choosing what to export or which file to read loses nothing.
function markDirty(form) {
  if (dialog.classList.contains('float') && form?.dataset.form && !['export', 'import-preview'].includes(form.dataset.form)) form.dataset.dirty = 'true';
}

dialog.addEventListener('input', (event) => {
  if (event.target.name === 'amount') event.target.classList.toggle('long', event.target.value.length > 10);
  if (event.target.name === 'amount' && event.target.form?.dataset.form === 'payment') updatePay(event.target.form);
  if (event.target.id === 'slip-service') { slip.service = event.target.value.trim(); refreshSlip(); }
  if (event.target.id === 'slip-powered') { slip.powered = event.target.checked; keepSetting('kwanja-receipt-powered', slip.powered ? 'yes' : 'no'); refreshSlip(); }
  markDirty(event.target.form);
  const form = event.target.closest('form[data-form="sale"]');
  if (form) updateSaleSums(form);
});

dialog.addEventListener('change', (event) => {
  const recordForm = event.target.closest('form.record');
  markDirty(event.target.form);
  if (recordForm) syncRecordForm(recordForm);
  if (event.target.closest('.choice')) { const note = event.target.form.querySelector('.form-error'); if (note) note.hidden = true; }
  const direction = event.target;
  if (direction.name !== 'direction' || direction.form.dataset.form !== 'new') return;
  const deposit = direction.form.elements.deposit;
  if (deposit) {
    deposit.disabled = direction.value === 'payable';
    deposit.closest('.field').hidden = deposit.disabled;
  }
});

dialog.addEventListener('cancel', (event) => {
  if (dialog.querySelector('form[data-busy]')) event.preventDefault();
  else if (unsavedForm()) {
    event.preventDefault();
    askDiscard();
  }
});

// A tap outside closes the floating card and the + menu.
dialog.addEventListener('click', (event) => {
  if (dialog.classList.contains('plus-menu')) {
    if (!event.target.closest('button')) dialog.close();
    return;
  }
  if (!dialog.matches('.float, .drawer') || event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) requestClose();
});

// Browser Back should follow the same rules as the close button, even during a save.
window.addEventListener('popstate', () => {
  if (!dialog.open || history.state?.shopDialog || !isWorkspaceRoute()) return;
  requestClose();
  if (dialog.open) history.pushState({ shopDialog: true }, '');
});

dialog.addEventListener('close', () => {
  // Close events arrive on a later frame. Do not steal focus from a new action.
  if (dialog.open) return;
  if (history.state?.shopDialog) history.back();
  discardNext = null;
  stagedImport = '';
  if (dialogContent.querySelector('.walkthrough')) rememberWalkthrough();
  if (document.activeElement !== document.body && !dialog.contains(document.activeElement)) return;
  const entryId = returnFocus?.dataset.entry;
  const replacement = entryId && [...byId(`${route().page}-view`).querySelectorAll('[data-entry]')].find((element) => element.dataset.entry === entryId);
  (returnFocus?.isConnected ? returnFocus : replacement || byId('main')).focus();
});

function renderPrivacy() {
  const hidden = document.documentElement.classList.contains('hide-amounts');
  const label = t(hidden ? 'Show amounts' : 'Hide amounts');
  document.querySelectorAll('[data-action="privacy"]').forEach((button) => {
    button.setAttribute('aria-pressed', String(hidden));
    // The settings row keeps its own name; its switch shows the state.
    if (button.classList.contains('set-row')) return;
    button.setAttribute('aria-label', label);
    const icon = button.querySelector('use');
    if (icon) icon.setAttribute('href', hidden ? '#i-eyeoff' : '#i-eye');
    else button.textContent = label;
  });
}

function togglePrivacy() {
  const hidden = document.documentElement.classList.toggle('hide-amounts');
  renderPrivacy();
  if (route().page === 'ledger') renderLedger();
  try { localStorage.setItem('kwanja-hide-amounts', hidden ? '1' : '0'); } catch { /* storage unavailable */ }
}

try {
  document.documentElement.classList.toggle('hide-amounts', localStorage.getItem('kwanja-hide-amounts') === '1');
} catch { /* storage unavailable */ }
renderPrivacy();

document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  const target = welcome.hidden ? byId('main') : byId('public-main');
  if (!target.closest('[hidden]')) {
    target.focus();
    target.scrollIntoView();
  } else {
    welcome.querySelector('[data-step]:not([hidden]) h1')?.focus();
  }
});
function setContactFilter(value) {
  byId('contact-filters').querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.contactFilter === value));
  });
}
byId('contact-filters').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  setContactFilter(button.dataset.contactFilter);
  renderContacts();
});
byId('contact-query').addEventListener('input', renderContacts);
byId('contact-search').addEventListener('submit', event => {
  event.preventDefault();
  const matches = byId('contacts-list').querySelectorAll('.contact-summary');
  if (matches.length === 1) matches[0].click();
});
byId('search').addEventListener('input', renderLedger);
byId('ledger-search').addEventListener('submit', (event) => {
  event.preventDefault();
  const matches = byId('ledger-list').querySelectorAll('.search-results [data-entry]');
  if (matches.length === 1) matches[0].click();
});
// An iPhone keyboard covers the page without shrinking it, so a dialog has to be moved into what is still visible,
// and the box being typed in kept in the middle of it.
function revealField() {
  const box = document.activeElement;
  if (!document.documentElement.classList.contains('typing') || !dialog.contains(box) || !box.matches('input, select, textarea')) return;
  const field = box.getBoundingClientRect();
  const card = dialog.getBoundingClientRect();
  dialog.scrollTop += field.top + field.height / 2 - (card.top + card.height / 2);
}
function fitKeyboard() {
  const view = window.visualViewport;
  const page = document.documentElement;
  page.style.setProperty('--visible-height', `${view.height}px`);
  page.style.setProperty('--visible-top', `${view.offsetTop}px`);
  // Pinch-zooming also shrinks the visible area, and is not a keyboard.
  page.classList.toggle('typing', view.scale < 1.05 && page.clientHeight - view.height > 150);
}
window.visualViewport?.addEventListener('resize', () => { fitKeyboard(); requestAnimationFrame(revealField); });
window.visualViewport?.addEventListener('scroll', fitKeyboard);

// On a phone the keyboard's action key moves to the next box, and only the last one sends the form.
const boxes = (form) => [...form.querySelectorAll('input:not([type="hidden"], [type="radio"], [type="checkbox"], [type="file"], [type="submit"]), select, textarea')]
  .filter((box) => !box.disabled && box.getClientRects().length);
dialog.addEventListener('focusin', (event) => {
  const box = event.target;
  if (!box.matches('input, select, textarea')) return;
  if (box.form && box.matches('input') && matchMedia('(pointer: coarse)').matches) box.enterKeyHint = boxes(box.form).at(-1) === box ? 'done' : 'next';
  requestAnimationFrame(revealField);
});
dialog.addEventListener('keydown', (event) => {
  const box = event.target;
  if (event.key !== 'Enter' || event.isComposing || !box.form || box.enterKeyHint !== 'next') return;
  const all = boxes(box.form);
  const next = all[all.indexOf(box) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
});
window.addEventListener('hashchange', () => {
  takeResetLink();
  byId('main').scrollTop = 0;
  // Leaving the close-day screen forgets the chosen day, so it opens on today next time.
  if (!location.hash.startsWith('#closing')) closingDay = '';
  if (publicHashes.has(location.hash) || ['#signup', '#login'].includes(location.hash) || !welcome.hidden) {
    publicRoute();
    return;
  }
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('storage', (event) => {
  if (apiMode || event.key !== storageKey) return;
  if (dialog.open) dialog.close();
  entries = readLedger();
  render();
});

if (pwaEnabled) {
  const workerUrl = new URL('service-worker.js', document.currentScript.src);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    showInstallButtons();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    showInstallButtons(true);
  });
  showInstallButtons();
  if (navigator.onLine) navigator.serviceWorker.register(workerUrl, { updateViaCache: 'none' }).catch(() => {});
}
window.addEventListener('offline', updateOfflineStatus);
window.addEventListener('online', () => {
  updateOfflineStatus();
  if (apiMode && authMode === 'unavailable') bootApi();
  else if (staleMoney) reloadMoney(staleMoney);
});
const launchUrl = new URL(location.href);
if (pwaEnabled && navigator.onLine && !byId('settings-view') && launchUrl.searchParams.get('kwanja-refresh') !== 'preferences') {
  // Give a stale installed page one fresh navigation without losing its route.
  launchUrl.searchParams.set('kwanja-refresh', 'preferences');
  location.replace(launchUrl);
} else {
  updateOfflineStatus();
  render();
  publicRoute(false);
  if (apiMode) {
    bootApi().finally(doneBooting);
  } else if (isWorkspaceRoute()) {
    try { if (localStorage.getItem(onboardedKey)) finishDemo(); } catch { /* storage unavailable */ }
  }
  if (!apiMode) doneBooting();
}

/* Themed dropdowns. A button and listbox replace the browser's native select popup in every browser, and a suggestion list
   replaces the native datalist. The real <select> stays in the DOM, hidden and kept in sync, so forms and handlers are unchanged. */
(() => {
  let uid = 0;
  let current = null;

  const closeMenu = (restoreFocus = false) => {
    if (!current) return;
    const { root, button, list } = current;
    list.hidden = true;
    root.classList.remove('open', 'up');
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-activedescendant');
    if (restoreFocus) button.focus({ preventScroll: true });
    current = null;
  };

  function enhanceSelect(select) {
    if (select.dataset.dd) return;
    select.dataset.dd = '1';
    const id = `dd${++uid}`;
    const labelText = select.closest('label')?.querySelector(':scope > span')?.textContent?.trim() || select.getAttribute('aria-label') || '';
    const root = document.createElement('div');
    root.className = 'dd';
    select.before(root);
    root.append(select);
    select.classList.add('dd-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.id = `${id}-label`;
    label.className = 'sr-only';
    label.textContent = labelText;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dd-button';
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `${id}-list`);
    button.setAttribute('aria-labelledby', `${id}-label ${id}-value`);
    button.innerHTML = `<span class="dd-value" id="${id}-value"></span><svg class="icon dd-chevron" aria-hidden="true"><use href="#i-chevron"/></svg>`;
    const list = document.createElement('ul');
    list.className = 'dd-list';
    list.id = `${id}-list`;
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    list.hidden = true;
    root.append(label, button, list);

    let active = -1;
    let typed = '';
    let typedTimer;
    const options = () => [...select.options];

    const build = () => {
      list.replaceChildren(...options().map((option, index) => {
        const item = document.createElement('li');
        item.className = 'dd-option';
        item.id = `${id}-o${index}`;
        item.setAttribute('role', 'option');
        item.dataset.index = String(index);
        if (option.disabled) item.setAttribute('aria-disabled', 'true');
        if (option.lang) item.lang = option.lang;
        item.innerHTML = '<span></span><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>';
        item.firstChild.textContent = option.textContent;
        return item;
      }));
    };
    const sync = () => {
      const chosen = select.options[select.selectedIndex];
      button.querySelector('.dd-value').textContent = chosen ? chosen.textContent : '';
      root.dataset.empty = String(!chosen || chosen.value === '');
      button.disabled = select.disabled;
      [...list.children].forEach((item, index) => item.setAttribute('aria-selected', String(index === select.selectedIndex)));
    };
    const setActive = (index) => {
      const items = [...list.children];
      if (!items.length) return;
      active = Math.max(0, Math.min(items.length - 1, index));
      items.forEach((item, position) => item.classList.toggle('active', position === active));
      button.setAttribute('aria-activedescendant', items[active].id);
      items[active].scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
      if (select.disabled || current?.list === list) return;
      closeMenu();
      list.hidden = false;
      const rect = button.getBoundingClientRect();
      const room = window.innerHeight - rect.bottom;
      root.classList.toggle('up', room < 240 && rect.top > room);
      root.classList.add('open');
      button.setAttribute('aria-expanded', 'true');
      current = { root, button, list };
      setActive(select.selectedIndex);
    };
    const choose = (index) => {
      const option = select.options[index];
      if (!option || option.disabled) return;
      select.selectedIndex = index;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
      closeMenu(true);
    };

    build();
    sync();
    button.addEventListener('click', () => (current?.list === list ? closeMenu() : open()));
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => { const item = event.target.closest('.dd-option'); if (item) choose(Number(item.dataset.index)); });
    list.addEventListener('mousemove', (event) => { const item = event.target.closest('.dd-option'); if (item && Number(item.dataset.index) !== active) setActive(Number(item.dataset.index)); });
    button.addEventListener('keydown', (event) => {
      const isOpen = current?.list === list;
      const key = event.key;
      if (key === 'Tab') { closeMenu(); return; }
      if (key === 'Escape') { if (isOpen) { event.preventDefault(); event.stopPropagation(); closeMenu(true); } return; }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        if (!isOpen) { open(); return; }
        if (key === 'ArrowDown') setActive(active + 1);
        else if (key === 'ArrowUp') setActive(active - 1);
        else if (key === 'Home') setActive(0);
        else if (key === 'End') setActive(list.children.length - 1);
        else choose(active);
        return;
      }
      if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
        typed += key.toLowerCase();
        clearTimeout(typedTimer);
        typedTimer = setTimeout(() => { typed = ''; }, 600);
        const found = options().findIndex((option) => option.textContent.trim().toLowerCase().startsWith(typed));
        if (found >= 0) { if (!isOpen) open(); setActive(found); }
      }
    });
    select.addEventListener('change', sync);
  }

  function enhanceSuggestions(input) {
    if (input.dataset.dd) return;
    const source = document.getElementById(input.getAttribute('list'));
    if (!source) return;
    input.dataset.dd = '1';
    const names = [...source.options].map((option) => option.value).filter(Boolean);
    input.removeAttribute('list');
    const id = `dd${++uid}`;
    const root = document.createElement('div');
    root.className = 'dd dd-suggest';
    input.before(root);
    root.append(input);
    const list = document.createElement('ul');
    list.className = 'dd-list';
    list.id = `${id}-list`;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    root.append(list);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', list.id);
    input.autocomplete = 'off';
    let active = -1;
    const hide = () => { list.hidden = true; root.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
    const highlight = (index) => {
      const items = [...list.children];
      active = items.length ? (index + items.length) % items.length : -1;
      items.forEach((item, position) => item.classList.toggle('active', position === active));
      if (active >= 0) { input.setAttribute('aria-activedescendant', items[active].id); items[active].scrollIntoView({ block: 'nearest' }); }
    };
    const show = () => {
      const query = input.value.trim().toLowerCase();
      const matches = names.filter((name) => name.toLowerCase().includes(query) && name.toLowerCase() !== query).slice(0, 6);
      if (!matches.length) { hide(); return; }
      list.replaceChildren(...matches.map((name, index) => {
        const item = document.createElement('li');
        item.className = 'dd-option';
        item.id = `${id}-o${index}`;
        item.setAttribute('role', 'option');
        item.textContent = name;
        return item;
      }));
      list.hidden = false;
      root.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
      active = -1;
    };
    const pick = (name) => { input.value = name; input.dispatchEvent(new Event('input', { bubbles: true })); hide(); input.focus({ preventScroll: true }); };
    input.addEventListener('input', show);
    input.addEventListener('focus', () => { if (!input.hasAttribute('aria-invalid')) show(); });
    input.addEventListener('blur', () => setTimeout(hide, 120));
    input.addEventListener('keydown', (event) => {
      if (list.hidden) { if (event.key === 'ArrowDown') { show(); event.preventDefault(); } return; }
      if (event.key === 'ArrowDown') { event.preventDefault(); highlight(active + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(active - 1); }
      else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); pick(list.children[active].textContent); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(); }
    });
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => { const item = event.target.closest('.dd-option'); if (item) pick(item.textContent); });
  }

  const enhance = (root) => {
    root.querySelectorAll?.('select:not([data-dd])').forEach(enhanceSelect);
    root.querySelectorAll?.('input[list]:not([data-dd])').forEach(enhanceSuggestions);
  };
  enhance(document);
  new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => { if (node.nodeType === 1) enhance(node.matches?.('select, input[list]') ? node.parentNode : node); }))).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('pointerdown', (event) => { if (current && !current.root.contains(event.target)) closeMenu(); });
  document.addEventListener('scroll', (event) => { if (current && event.target.contains(current.root)) closeMenu(); }, true);
  document.addEventListener('close', (event) => { if (event.target.tagName === 'DIALOG') closeMenu(); }, true);
})();
