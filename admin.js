'use strict';

const $ = selector => document.querySelector(selector);
const gate = $('#gate'), form = $('form'), send = $('#send'), code = $('#code');
const content = $('#content'), search = $('input[type=search]'), badge = $('nav b');
const pages = {overview: 'Overview', shops: 'Shops', health: 'Health', audit: 'Audit'};
const kinds = {sales: 'Sales', entries: 'Ledger entries', movements: 'Money movements',
  payments: 'Payments', invoices: 'Invoices', closings: 'Day closes and reopens'};
const date = value => value ? new Date(value).toLocaleDateString('en-GB',
  {day:'numeric', month:'short', year:'numeric', timeZone:'Africa/Nairobi'}) : 'Not recorded';
const age = s => s == null ? 'Unknown' : s < 60 ? '< 1 min' : s < 3600 ? Math.floor(s/60)+' min'
  : s < 86400 ? Math.floor(s/3600)+' h' : Math.floor(s/86400)+' days';
let generation = 0, timer, expires = 0;
// The website calls the API address in config.js. Served by the API itself, the address is the same origin.
const apiBase = window.KWANJA_API || '';
const home = location.pathname.startsWith('/api/') ? 'https://kwanja.co.ke/' : './';
$('#back').href = home;
$('#signin').href = home+'#login';

function menu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#burger').setAttribute('aria-expanded', open);
  if (open) $('nav a.on')?.focus();
}
$('#burger').onclick = () => menu(!document.body.classList.contains('menu-open'));
$('#shade').onclick = () => menu(false);
$('nav').addEventListener('click', event => { if (event.target.closest('a')) menu(false); });
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) { menu(false); $('#burger').focus(); }
});
let today, maxPaidUntil;

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
const card = (title, ...children) => el('div', 'card', el('h2', '', title), ...children);
const note = text => el('p', 'note', text);
const stat = (title, value, hint) => el('div', 'card stat', el('span', '', title), el('b', '', value), el('em', '', hint));
const row = (label, value, tone = '') => el('li', 'row', el('div', '', label),
  el('b', tone ? 'tag '+tone : '', value));

function clearData() {
  closeAction();
  shopList = [];
  $('#result').textContent = '';
  ++generation;
  clearTimeout(timer);
  expires = 0;
  menu(false);
  $('#signin').hidden = true;
  send.hidden = false;
  search.value = code.value = '';
  search.oninput = null;
  content.replaceChildren();
  badge.hidden = $('main').hidden = $('nav').hidden = form.hidden = true;
  badge.textContent = '';
  gate.hidden = false;
  send.disabled = true;
  send.textContent = 'Email me a code';
  $('#message').textContent = '';
}

async function api(path, body) {
  const res = await fetch(apiBase+'/api/admin/'+path, {cache:'no-store', credentials:'include',
    ...(body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})});
  if (res.status === 409 && (await res.json()).detail === 'mpesa_code_used') {
    throw new Error('duplicate');
  }
  if (!res.ok) throw new Error(String(res.status));
  if (res.status !== 204) return res.json();
}

function fail(error) {
  const denied = error.message === '404';
  if (denied || expires) clearData();
  if (denied) { send.hidden = true; $('#signin').hidden = false; }
  $('#message').textContent = denied ? 'Log in to Kwanja with your admin email, then open this page again.'
    : error.message === '429' ? 'Too many attempts. Wait before trying again.'
    : error.message === '400' ? 'Incorrect or expired code. Try again or request a new code.'
    : 'Could not reach the dashboard. Reload to check access.';
}

send.onclick = async () => {
  const id = generation;
  send.disabled = true;
  try {
    await api('code', {});
    if (generation !== id) return;
    form.hidden = false;
    code.value = '';
    code.focus();
    send.textContent = 'Send a new code';
    $('#message').textContent = 'Check your inbox. The code works once for 10 minutes.';
  } catch (error) { if (generation === id) fail(error); }
  finally { if (generation === id) send.disabled = false; }
};
form.onsubmit = async event => {
  event.preventDefault();
  const id = generation;
  $('form button').disabled = true;
  try {
    await api('verify', {code:code.value});
    if (id === generation) await start();
  } catch (error) { if (generation === id) fail(error); }
  finally { $('form button').disabled = false; }
};
$('#lock').onclick = async () => {
  clearData();
  try { await api('lock', {}); await start(); }
  catch { $('#message').textContent = 'Lock could not be confirmed. Sign out of Kwanja.'; }
};

function showFailures(count) {
  badge.hidden = !count;
  badge.textContent = count;
  $('#burger i').hidden = !count;
  badge.setAttribute('aria-label', count+' failed emails');
}

const actions = {
  payment: ['Record a payment', 'Record a verified subscription payment. No money will be collected.', 'Coverage updated.'],
  correction: ['Correct date', 'Fix a mistaken date without recording a payment. The change and reason will appear in Audit.', 'Coverage date corrected.'],
  reset: ['Send password reset', 'Send a reset link and code to the owner above. Their password stays the same until they choose a new one.', 'Reset email accepted for sending.'],
  unblock: ['Unblock sign-in', 'Clear password and code request limits for this owner. Shared email and network limits remain in place.', 'Owner sign-in limits cleared.'],
  logout: ['Log out all devices', 'End every signed-in session for this owner, including this browser if this is your account. They can sign in again.', 'All owner sessions ended.']
};
const modal = $('dialog');

function closeAction() {
  modal.close();
  modal.replaceChildren();
  modal.oncancel = null;
}

function confirmAction(shop, key) {
  const id = generation;
  const [label, explanation, success] = actions[key];
  const title = el('h2','',label);
  title.id = 'action-title';
  const target = el('div','target',el('b','',shop.name),el('small','',shop.email));
  const cancel = el('button','btn','Cancel');
  cancel.type = 'button';
  cancel.onclick = () => openShop(shop);
  const confirmLabel = {payment:'Confirm payment', correction:'Confirm correction'}[key] || label;
  const confirm = el('button','btn main',confirmLabel);
  const problem = el('p','problem');
  problem.setAttribute('role','alert');
  const panel = el('form','',title,target,el('p','',explanation));
  const payload = {name:shop.name, email:shop.email, action:key, request_id:crypto.randomUUID()};
  panel.autocomplete = 'off';
  function field(name, label, attrs, tag = 'input') {
    const input = Object.assign(el(tag,''), {name, required:true}, attrs);
    panel.append(el('label','',label,input));
    return input;
  }
  let through, amount, receipt, reason;
  if (key === 'payment' || key === 'correction') {
    panel.append(note(shop.paid_until ? 'Paid through '+date(shop.paid_until) : 'No previous coverage date.'));
    through = field('paid_until','New paid-through date',{type:'date',max:maxPaidUntil});
    panel.append(note('Latest allowed date is '+date(maxPaidUntil)+' (13 months).'));
    if (key === 'payment') {
      through.min = shop.paid_until && shop.paid_until >= today
        ? new Date(Date.parse(shop.paid_until)+86400000).toISOString().slice(0,10) : today;
      amount = field('amount_kes','Amount in whole KES',{inputMode:'numeric',pattern:'[0-9]+',title:'Enter whole shillings using digits only.'});
      receipt = field('mpesa_code','M-Pesa transaction code',{autocapitalize:'characters',spellcheck:false,
        pattern:'[A-Za-z0-9]{10}',title:'Enter 10 letters or digits from the M-Pesa confirmation.'});
      receipt.onchange = () => { receipt.value = receipt.value.trim(); };
      amount.oninput = () => amount.setCustomValidity('');
    } else {
      through.oninput = () => through.setCustomValidity('');
      reason = field('reason','Reason for correction',{maxLength:120,rows:2},'textarea');
      reason.oninput = () => reason.setCustomValidity('');
      panel.append(note('Keep it brief. Leave out customer and payment details.'));
    }
  }
  const inputs = [...panel.querySelectorAll('input, textarea')];
  let busy = false;
  panel.append(problem,el('div','buttons',cancel,confirm));
  panel.onsubmit = async event => {
    event.preventDefault();
    if (busy || confirm.disabled || id !== generation) return;
    if (through) {
      payload.previous_until = shop.paid_until;
      payload.paid_until = through.value;
    }
    if (amount) {
      payload.amount_kes = Number(amount.value);
      if (!Number.isSafeInteger(payload.amount_kes) || payload.amount_kes < 1) {
        amount.setCustomValidity('Enter a positive whole amount in KES.');
        return amount.reportValidity();
      }
      payload.mpesa_code = receipt.value.toUpperCase();
    }
    if (reason) {
      if (through.value === shop.paid_until) {
        through.setCustomValidity('Choose a different date.');
        return through.reportValidity();
      }
      payload.reason = reason.value.trim();
      if (!payload.reason) {
        reason.setCustomValidity('Enter a short reason for this correction.');
        return reason.reportValidity();
      }
    }
    busy = confirm.disabled = cancel.disabled = true;
    problem.textContent = '';
    confirm.textContent = 'Saving…';
    for (const input of inputs) input.disabled = true;
    try {
      await api('actions', {...payload, confirmed:true});
      if (id !== generation) return;
      const fresh = await api('shops');
      await show();
      if (!expires) return;
      shopList = fresh;
      openShop(shopList.find(s => s.email === shop.email && s.name === shop.name) || shop, success);
    } catch (error) {
      if (id !== generation) return;
      if (error.message === '404') return fail(error);
      problem.textContent = ({
        400:'Check the details and date limits, then try again.',
        duplicate:'That M-Pesa code has already been recorded. Check Audit or enter another code.',
        409:'This request was already recorded or the shop changed. Refresh and check Audit.',
        429:'Too many requests. Wait before trying again.',
        503:'The reset email could not be sent. Check Audit before retrying.'
      })[error.message] || 'Could not confirm the result. Check Audit before trying again.';
      busy = cancel.disabled = false;
      confirm.disabled = !['400','duplicate'].includes(error.message);
      confirm.textContent = confirmLabel;
      for (const input of inputs) input.disabled = false;
      if (error.message === 'duplicate') receipt.focus();
    }
  };
  closeAction();
  modal.replaceChildren(panel);
  modal.dataset.kind = 'form';
  modal.oncancel = event => { event.preventDefault(); if (!busy) openShop(shop); };
  modal.showModal();
  (through || cancel).focus();
}

// Pop-ups. One dialog shows a shop, a list of shops or an explanation, and slides up on a phone.
const nairobiDay = value => new Date(value).toLocaleDateString('en-CA', {timeZone:'Africa/Nairobi'});
const planTag = s => el('span', 'tag '+{current:'good', expired:'bad', unknown:'flat'}[s.plan],
  {current:'Paid', expired:'Expired', unknown:'No plan date'}[s.plan]);
const recordsOf = s => Object.values(s.counts).reduce((a,b) => a+b, 0);
const isActive = s => !!s.last_record && Date.now()-Date.parse(s.last_record) <= 7*86400000;
let shopList = [];

function button(cls, label, onclick) {
  const node = el('button', cls, ...[label].flat());
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

function openSheet(title, ...children) {
  closeAction();
  const heading = el('h2', '', title);
  heading.id = 'action-title';
  const close = button('close', '×', closeAction);
  close.setAttribute('aria-label', 'Close');
  modal.replaceChildren(el('div', 'sheet-head', heading, close), ...children);
  modal.dataset.kind = 'sheet';
  modal.showModal();
}
modal.addEventListener('click', event => {
  if (event.target === modal && modal.dataset.kind === 'sheet') closeAction();
});

function shopRow(s, extra, back) {
  const count = recordsOf(s);
  const meta = extra || (s.last_record ? 'Last record '+date(s.last_record)+' · '+count+(count === 1 ? ' record' : ' records') : 'No records yet');
  return el('li', '', button('pick', [el('span', 'who', el('b','',s.name), el('small','',s.email || 'No owner linked'),
    el('small','',meta)), planTag(s), el('span','chev','›')], () => openShop(s, '', back)));
}

function openList(title, shops, empty, explanation) {
  const again = () => openList(title, shops, empty, explanation);
  openSheet(title, explanation ? note(explanation) : '',
    shops.length ? el('ul', 'picks', ...shops.map(s => shopRow(s, '', again))) : note(empty));
}

function openShop(s, success = '', back = null) {
  const facts = el('dl', '');
  const lines = [['Paid through', s.paid_until ? date(s.paid_until) : 'Not recorded'], ['Joined', s.joined ? (s.joined_exact ? '' : 'On or before ')+date(s.joined) : 'Not recorded'],
    ['Last record', s.last_record ? date(s.last_record) : 'None yet'],
    ...Object.entries(kinds).map(([key,label]) => [label, s.counts[key] || 0]), ['Receipts', s.receipts]];
  for (const [label,value] of lines) facts.append(el('dt','',label), el('dd','',value));
  const tiles = el('div', 'actions');
  if (s.email) {
    for (const [key,[label]] of Object.entries(actions)) {
      if (key === 'correction' && !s.paid_until) continue;
      if (key === 'payment' && s.paid_until >= maxPaidUntil) continue;
      tiles.append(button(key === 'payment' ? 'btn main' : 'btn', label, () => confirmAction(s, key)));
    }
    const mail = el('a', 'btn', 'Email the owner');
    mail.href = 'mailto:'+encodeURIComponent(s.email).replace('%40','@');
    tiles.append(mail);
  }
  const done = el('p', 'done', success);
  done.setAttribute('role', 'status');
  openSheet(s.name,
    back ? button('link', '‹ Back to the list', back) : '',
    success ? done : '',
    el('div', 'target', el('small','',s.email || 'No owner account is linked, so no actions are available.'), planTag(s)),
    tiles,
    s.paid_until >= maxPaidUntil ? note('Coverage already reaches the 13-month limit.') : '',
    facts,
    note('Counts and dates only. Customers, amounts and notes are never shown.'));
}

const tile = (title, value, hint, onclick) => button('card stat tap', [el('span','',title), el('b','',value), el('em','',hint)], onclick);

function attention(d) {
  const list = el('ul', 'picks');
  for (const a of d.alerts) {
    const s = shopList.find(item => item.email === a.email && item.name === a.name);
    if (!s) continue;
    const reasons = [];
    if (a.failed_emails) reasons.push('Failed emails ('+a.failed_emails+')');
    if (a.plan === 'expired') reasons.push('Expired '+date(a.paid_until));
    if (a.plan === 'current') reasons.push('Ends '+date(a.paid_until));
    if (!a.last_record) reasons.push('No records');
    if (!a.paid_until) reasons.push('No plan date');
    list.append(shopRow(s, reasons.join(' · ')));
  }
  return card('Needs you today', list.children.length ? list : note('No shops need attention today.'),
    note('Tap a shop to act on it. Includes plans ending within seven days.'));
}

function audit(data) {
  const list = el('ul','history');
  const outcomes = {pending:'Delivery unconfirmed', accepted:'Accepted by mail server', captured:'Captured locally',
    failed:'Email failed', done:'Completed'};
  for (const item of data) {
    const time = new Date(item.time).toLocaleTimeString('en-GB',{timeZone:'Africa/Nairobi'});
    const entry = el('div','',el('b','',actions[item.action][0]+' · '+item.name),
      el('small','',item.email || 'Owner unavailable'),
      el('small','',date(item.time)+' '+time+' · '+(item.admin_email || 'Administrator unavailable')));
    if (item.action === 'payment' || item.action === 'correction') {
      entry.append(el('small','',date(item.previous_until)+' → '+date(item.paid_until)));
    }
    if (item.action === 'payment') {
      entry.append(item.mpesa_code
        ? el('div','receipt','KES '+item.amount_kes.toLocaleString('en-KE')+' · M-Pesa ',el('code','',item.mpesa_code))
        : el('small','','Payment details were not recorded.'));
    }
    if (item.action === 'correction') entry.append(el('small','',item.reason));
    list.append(row(entry,outcomes[item.outcome],item.outcome === 'failed' ? 'bad' : item.outcome === 'pending' ? 'warn' : 'good'));
  }
  content.append(card('Latest 50 admin actions',data.length ? list : note('No actions recorded.'),
    note('Times in Nairobi. Email acceptance does not confirm delivery.')));
}

function overview(d) {
  const chart = el('div', 'bars');
  const peak = Math.max(1, ...d.weeks.map(w => w.count));
  for (const w of d.weeks) {
    const bar = el('i','');
    bar.style.height = Math.max(1, 96*w.count/peak)+'px';
    const label = date(w.start).split(' ').slice(0,2).join(' ');
    const end = new Date(Date.parse(w.start)+7*86400000).toISOString().slice(0,10);
    const column = button('column', [el('span','',w.count), bar, el('span','',label)], () => openList('Joined week of '+label,
      shopList.filter(s => s.joined && nairobiDay(s.joined) >= w.start && nairobiDay(s.joined) < end),
      'No shop joined that week.'));
    column.setAttribute('aria-label', w.count+' shops joined the week of '+label);
    chart.append(column);
  }
  showFailures(d.failed_emails);
  const some = (title, test, empty, why) => () => openList(title, shopList.filter(test), empty, why);
  content.append(el('div','stats',
    tile('Shops', d.shops, 'Tap to see them all', some('All shops', () => true, 'No shops yet.')),
    tile('Active in 7 days', d.active, 'Recorded something', some('Active in 7 days', isActive, 'No shop recorded anything this week.')),
    tile('Paid plans', d.current, 'Paid through today or later', some('Paid plans', s => s.plan === 'current', 'No shop has a paid plan yet.')),
    tile('Expired plans', d.expired, 'They can still use Kwanja', some('Expired plans', s => s.plan === 'expired', 'No plan has expired.'))),
    el('div','two',
      attention(d),
      card('New shops each week', chart, note('Tap a week to see who joined. '+(d.missing_dates ? d.missing_dates+' shops have nothing on record to date them.' : 'Older shops are placed by their first record.')))),
    card('What shops use', el('ul','picks', ...Object.entries(kinds).map(([key, name]) =>
      el('li','', button('pick', [el('span','who', el('b','',name), el('small','',d.usage[key]+' '+(d.usage[key] === 1 ? 'shop' : 'shops')+' in the last 30 days')), el('span','chev','›')],
        () => openList(name, shopList.filter(s => s.counts[key]), 'No shop has used this yet.', 'Every shop that has ever recorded one.')))))));
}

let shopFilter = 'all';
const filters = {all:['All', () => true], active:['Active', isActive], paid:['Paid', s => s.plan === 'current'],
  expired:['Expired', s => s.plan === 'expired'], empty:['No records', s => !s.last_record], undated:['No plan date', s => !s.paid_until]};

function shops(data) {
  const chips = el('div','chips');
  const list = el('ul','picks');
  const empty = note('');
  function draw() {
    const term = search.value.trim().toLowerCase();
    const found = data.filter(s => filters[shopFilter][1](s) && [s.name,s.email || ''].some(v => v.toLowerCase().includes(term)));
    list.replaceChildren(...found.map(s => shopRow(s)));
    empty.hidden = !!found.length;
    empty.textContent = data.length ? 'No shops match.' : 'No shops yet.';
  }
  for (const [key,[label,test]] of Object.entries(filters)) {
    const chip = button('chip', label+' '+data.filter(test).length, () => {
      shopFilter = key;
      for (const item of chips.children) item.setAttribute('aria-pressed', item === chip);
      draw();
    });
    chip.setAttribute('aria-pressed', key === shopFilter);
    chips.append(chip);
  }
  content.append(chips, el('div','card',list,empty));
  search.oninput = draw;
  draw();
}

function health(d) {
  const explain = (title, ...lines) => () => openSheet(title, ...lines.map(line => el('p','',line)));
  const version = d.version ? 'Version '+d.version : 'Version unavailable';
  const free = d.disk_total ? Math.round(100*d.disk_free/d.disk_total)+'%' : 'Unknown';
  const list = el('ul','picks');
  const item = (title, hint, tag, tone, onclick) => el('li','', button('pick', [el('span','who', el('b','',title), el('small','',hint)),
    el('span','tag '+tone,tag), el('span','chev','›')], onclick));
  list.append(item('Failed emails', 'Reports that could not be sent', d.failed_emails, d.failed_emails ? 'bad' : 'good',
    explain('Failed emails', d.failed_emails ? d.failed_emails+' report emails failed. The shops affected are listed under Needs you today on Overview.' : 'No report emails have failed.')));
  for (const e of d.errors) {
    const when = date(e.time)+' '+new Date(e.time).toLocaleTimeString('en-GB',{timeZone:'Africa/Nairobi'});
    list.append(item(e.method+' '+e.route, when+' · '+e.type, 'Error', 'bad', explain('App error',
      'What happened: '+e.type, 'Where: '+e.method+' '+e.route, 'When: '+when+' (Nairobi)',
      'No request contents or personal details are stored. Send these three lines to your developer.')));
  }
  showFailures(d.failed_emails);
  content.append(el('div','stats',
    tile('App','Running','Up '+age(d.uptime_seconds), explain('App', 'Kwanja has been running for '+age(d.uptime_seconds)+'.', version+'.')),
    tile('Database',(d.database_bytes/1048576).toFixed(1)+' MiB','All shops together', explain('Database', 'The size of the file holding every shop’s records.')),
    tile('Last backup',age(d.backup_seconds),d.backup_seconds == null ? 'No copy found' : 'Ago, on the server',
      explain('Backups', d.backup_seconds == null ? 'No backup file was found on the server.' : 'The newest copy on the server is '+age(d.backup_seconds)+' old.',
        'This does not check that the copy can be restored, or that any copy exists away from the server.')),
    tile('Disk free',free,'Server space', explain('Disk space', free+' of the server’s disk is free.'))),
    el('div','two',card('Problems to look at', list, note(d.errors.length ? 'Tap an error for details. Kept for 30 days.' : 'No app errors in the last 30 days.')),
    card('Sign-in · last 24 hours', el('ul','',row('Wrong passwords',d.password_failures)),
      note('A shop that cannot get in can be unblocked from its page under Shops.'))));
}

async function show(message = '') {
  closeAction();
  $('#result').hidden = typeof message !== 'string' || !message;
  $('#result').textContent = typeof message === 'string' ? message : '';
  if (!expires) return;
  const id = ++generation;
  window.scrollTo(0, 0);
  const key = Object.hasOwn(pages,location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  $('header h1').textContent = pages[key];
  for (const link of document.querySelectorAll('nav a[href^="#"]')) {
    const active = link.hash === '#'+key;
    link.classList.toggle('on',active);
    if (active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  search.hidden = key !== 'shops';
  search.value = '';
  search.oninput = null;
  $('#refresh').hidden = false;
  content.replaceChildren(note('Loading…'));
  try {
    const [data, list] = await Promise.all([api(key), key === 'overview' || key === 'shops' ? api('shops') : null]);
    if (generation !== id || Date.now() >= expires) return;
    if (list) shopList = list;
    draw(key, data);
  } catch (error) { if (id === generation) fail(error); }
}

const clock = () => new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Nairobi'});

function draw(key, data) {
  content.replaceChildren();
  ({overview, shops, health, audit})[key](data);
  content.append(el('p','updated','Updates every minute · last '+clock()));
}

// Fresh figures every minute, without moving the page or losing a search. Waits while a pop-up is open.
async function refresh() {
  const stamp = $('.updated');
  if (!expires || document.hidden || modal.open || !stamp) return;
  const id = generation;
  const key = Object.hasOwn(pages,location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  try {
    const [data, list] = await Promise.all([api(key), key === 'overview' || key === 'shops' ? api('shops') : null]);
    if (generation !== id || Date.now() >= expires || modal.open) return;
    const top = window.scrollY;
    if (list) shopList = list;
    draw(key, data);
    window.scrollTo(0, top);
  } catch (error) {
    if (generation !== id) return;
    if (error.message === '404') fail(error);
    else stamp.textContent = 'Could not update. Figures may be old.';
  }
}
setInterval(refresh, 60000);

async function start() {
  clearData();
  const id = generation;
  try {
    const began = Date.now();
    const session = await api('session');
    if (generation !== id) return;
    if (!session.expires_at) { send.disabled = false; return; }
    today = session.today;
    maxPaidUntil = session.max_paid_until;
    expires = began + (Date.parse(session.expires_at) - Date.parse(session.server_time));
    timer = setTimeout(() => {
      clearData();
      send.disabled = false;
      $('#message').textContent = 'Access expired. Request a fresh code.';
    }, Math.max(0,Math.min(1800000, expires-Date.now())));
    gate.hidden = true;
    $('main').hidden = $('nav').hidden = false;
    await show();
  } catch (error) { if (id === generation) fail(error); }
}
$('#refresh').onclick = show;
window.addEventListener('hashchange',show);
window.addEventListener('pagehide',clearData);
window.addEventListener('pageshow',event => { if (event.persisted) start(); });
document.addEventListener('visibilitychange',() => {
  if (document.hidden && expires) clearData();
  else if (!document.hidden && gate.hidden === false && send.disabled && form.hidden) start();
});
start();
