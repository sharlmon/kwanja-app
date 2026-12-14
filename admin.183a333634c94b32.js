'use strict';

const $ = selector => document.querySelector(selector);
const gate = $('#gate'), form = $('#gate form'), send = $('#send'), code = $('#code');
const content = $('#content'), search = $('input[type=search]');
const menu = $('#menu'), modal = $('#detail'), result = $('#result'), update = $('#refresh');
const pages = {overview: 'Overview', shops: 'Shops', health: 'Health', audit: 'Audit'};
const kinds = {sales: 'Sales', entries: 'Ledger entries', movements: 'Money movements',
  payments: 'Payments', invoices: 'Invoices', closings: 'Day closes and reopens'};
const zone = {timeZone:'Africa/Nairobi'};
const date = value => value ? new Date(value).toLocaleDateString('en-GB',
  {day:'numeric', month:'short', year:'numeric', ...zone}) : 'Not recorded';
const time = value => new Date(value).toLocaleTimeString('en-GB', zone);
const age = s => s == null ? 'Unknown' : s < 60 ? '< 1 min' : s < 3600 ? Math.floor(s/60)+' min'
  : s < 86400 ? Math.floor(s/3600)+' h' : s < 172800 ? '1 day' : Math.floor(s/86400)+' days';
const plural = (n, noun) => n+' '+noun+(n === 1 ? '' : 's');
const nextDay = (day, n = 1) => new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
let generation = 0, timer, expires = 0, serverOffset = 0, today, maxPaidUntil;
let shopList = [], shopFilter = 'all', followFilter = 'all', expanded = false;
let feedbackTimer;
// The website calls the API address in config.js. Served by the API itself, the address is the same origin.
const apiBase = window.KWANJA_API || '';
const home = location.pathname.startsWith('/api/') ? 'https://kwanja.co.ke/' : './';
$('#back').href = home;
$('#signin').href = home+'#login';

// Ends the whole Kwanja session, not just the dashboard, so another account can log in.
for (const out of document.querySelectorAll('.signout')) out.onclick = async () => {
  out.disabled = true;
  try {
    const res = await fetch(apiBase+'/api/auth/logout', {method:'POST', credentials:'include'});
    if (!res.ok) throw new Error();
    try { localStorage.removeItem('kwanja-signed-in'); } catch { /* private browsing */ }
    location.assign(home+'#login');
  } catch {
    out.disabled = false;
    out.textContent = 'Could not log out. Try again';
  }
};


function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
const card = (title, ...children) => el('section', 'card', el('h2', '', title), ...children);
const note = text => el('p', 'note', text);
const row = (label, value, tone = '') => el('li', 'row', el('div', '', label),
  el('b', tone ? 'tag '+tone : '', value));

function button(cls, label, onclick) {
  const node = el('button', cls, ...[label].flat());
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

const paths = {
  next:'m9 5 7 7-7 7', back:'m15 5-7 7 7 7', plus:'M12 5v14M5 12h14',
  mail:'M3 6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z M3 6l9 7 9-7',
  expired:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M10 13l4 5m0-5-4 5',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  unknown:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M9 15h6',
  arrow:'M5 19 18 6M7 6h11v11', flag:'M5 21V4q4-2 7 0t8 0v10q-4 2-8 0t-7 0'
};
function svg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function icon(name) {
  const art = name === 'storefront';
  const node = svg('svg', {class:art ? 'art' : 'icon', 'aria-hidden':true, viewBox:art ? '0 0 220 136' : '0 0 24 24'});
  node.append(paths[name] ? svg('path', {d:paths[name]}) : svg('use', {href:art ? '#storefront' : '#'+name+'-icon'}));
  return node;
}
const emptyState = (title, text, symbol = 'shops') =>
  el('div','empty',icon(symbol),el('b','',title),text ? note(text) : '');

for (const link of document.querySelectorAll('#tabs a')) {
  $('#menu nav').insertBefore(link.cloneNode(true), $('#back'));
}
$('#burger').onclick = () => {
  menu.showModal();
  $('#burger').setAttribute('aria-expanded','true');
  $('#menu [aria-current]')?.focus();
};
menu.onclose = () => $('#burger').setAttribute('aria-expanded','false');
function outside(event, dialog) {
  if (event.target !== dialog) return false;
  const box = dialog.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
}
menu.onclick = event => {
  if (outside(event,menu) || event.target.closest('a, button')) menu.close();
};
for (const nav of document.querySelectorAll('nav')) {
  nav.addEventListener('click',event => {
    if (event.target.closest('[aria-current]')) window.scrollTo(0,0);
  });
}

function clearData() {
  closeAction();
  menu.close();
  shopList = [];
  shopFilter = followFilter = 'all';
  expanded = false;
  result.textContent = $('#refresh span').textContent = '';
  ++generation;
  clearTimeout(feedbackTimer);
  clearTimeout(timer);
  expires = 0;
  $('#signin').hidden = $('#retry').hidden = true;
  send.hidden = false;
  search.value = code.value = '';
  search.oninput = null;
  content.replaceChildren();
  $('main').hidden = form.hidden = true;
  showFailures(0);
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
  if (!res.ok) {
    const error = new Error(String(res.status));
    // The server says how long to wait; its wording is safe to show.
    if (res.status === 429) error.wait = (await res.json().catch(() => null))?.detail;
    throw error;
  }
  if (res.status !== 204) return res.json();
}

function fail(error) {
  const denied = error.message === '404';
  if (denied || expires) clearData();
  if (denied) { send.hidden = true; $('#signin').hidden = false; }
  $('#message').textContent = denied ? 'Log in to Kwanja with your admin email, then open this page again.'
    : error.message === '429' ? error.wait || 'Too many attempts. Wait a minute and try again.'
    : error.message === '400' ? 'Incorrect or expired code. Try again or request a new code.'
    : 'Could not reach the dashboard. Check your connection and try again.';
}

async function challenge(verify) {
  const id = generation;
  const submit = $('form button');
  send.disabled = submit.disabled = true;
  $('#message').textContent = verify ? 'Checking code…' : 'Requesting code…';
  try {
    if (verify) {
      await api('verify', {code:code.value});
      if (id === generation) await start();
    } else {
      await api('code', {});
      if (generation !== id) return;
      form.hidden = false;
      code.value = '';
      code.focus();
      send.textContent = 'Send a new code';
      $('#message').textContent = 'Check your inbox. The code works once for 10 minutes.';
    }
  } catch (error) {
    if (generation === id) {
      // A code sent earlier may still be in the inbox: keep somewhere to type it.
      if (!verify && error.message === '429') form.hidden = false;
      fail(error);
    }
  } finally {
    if (generation === id) send.disabled = false;
    submit.disabled = false;
  }
}
send.onclick = () => challenge(false);
form.onsubmit = event => { event.preventDefault(); challenge(true); };
$('#lock').onclick = async () => {
  clearData();
  const id = generation;
  $('#message').textContent = 'Locking…';
  try {
    await api('lock', {});
    if (id !== generation) return;
    send.disabled = false;
    $('#message').textContent = 'Dashboard locked.';
    send.focus();
  } catch {
    if (id !== generation) return;
    $('#message').textContent = 'Lock could not be confirmed. Try again or sign out of Kwanja.';
    $('#retry').hidden = false;
    $('#retry').onclick = $('#lock').onclick;
  }
};

function showFailures(count) {
  for (const b of document.querySelectorAll('nav b')) {
    b.hidden = !count;
    b.textContent = count || '';
    b.setAttribute('aria-label', count+' failed emails');
  }
}

const actions = {
  payment: ['Record a payment', 'Record a verified subscription payment. No money will be collected.', 'Coverage updated.'],
  correction: ['Correct date', 'Fix a mistaken date without recording a payment. The change and reason will appear in Audit.', 'Coverage date corrected.'],
  reset: ['Send password reset', 'Send a reset link and code to the owner above. Their password stays the same until they choose a new one.', 'Reset email accepted for sending.'],
  unblock: ['Unblock sign-in', 'Clear password and code request limits for this owner. Shared email and network limits remain in place.', 'Owner sign-in limits cleared.'],
  logout: ['Log out all devices', 'End every signed-in session for this owner, including this browser if this is your account. They can sign in again.', 'All owner sessions ended.']
};


function closeAction() {
  modal.close();
  modal.replaceChildren();
  modal.oncancel = null;
}

function confirmAction(shop, key, returnToShop) {
  const id = generation;
  const [label, explanation, success] = actions[key];
  const title = el('h2','',label);
  title.id = 'action-title';
  const target = el('div','target',el('b','',shop.name),el('small','',shop.email));
  const cancel = el('button','btn','Cancel');
  cancel.type = 'button';
  cancel.onclick = returnToShop;
  const confirmLabel = {payment:'Confirm payment', correction:'Confirm correction'}[key] || label;
  const confirm = el('button','btn main',confirmLabel);
  if (key === 'logout') confirm.classList.add('danger');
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
        ? nextDay(shop.paid_until) : today;
      amount = field('amount_kes','Amount in whole KES',{inputMode:'numeric',pattern:'[0-9]+',title:'Enter whole shillings using digits only.'});
      receipt = field('mpesa_code','M-Pesa transaction code',{autocapitalize:'characters',spellcheck:false,
        pattern:'[A-Za-z0-9]{10}',title:'Enter 10 letters or digits from the M-Pesa confirmation.'});
      panel.append(note('Use only the 10 letters or digits. Never enter a PIN, phone number or SMS.'));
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
      // A confirmed write must never be offered again if the subsequent read fails.
      confirm.textContent = 'Updating…';
      try {
        const key = currentPage();
        const page = await getPage(key);
        if (generation !== id || !expires) return;
        render(key, page);
        const fresh = shopList.find(s => s.email === shop.email && s.name === shop.name);
        if (fresh) openShop(fresh, success);
        else openSheet(label, el('p', 'done', success));
      } catch (error) {
        if (generation !== id) return;
        if (error.message === '404') return fail(error);
        showError();
        openSheet(label, el('p','done',success), note('Refresh the dashboard to see the latest details.'));
      }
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
  modal.oncancel = event => { event.preventDefault(); if (!busy) returnToShop(); };
  modal.showModal();
  modal.scrollTop = 0;
  if (!through) cancel.focus({preventScroll:true});
}

// Pop-ups. One dialog shows a shop, a list of shops or an explanation, and slides up on a phone.
const nairobiDay = value => new Date(value).toLocaleDateString('sv-SE', zone);
const planTag = s => el('span', 'tag '+{current:'good', free:'flat', expired:'bad', unknown:'flat'}[s.plan],
  {current:'Paid', free:'Free month', expired:'Expired', unknown:'No plan date'}[s.plan]);
const recordsOf = s => Object.values(s.counts).reduce((a,b) => a+b, 0);
const isActive = s => !!s.last_record && Date.now()+serverOffset-Date.parse(s.last_record) <= 7*86400000;


function openSheet(title, ...children) {
  // Ignore a refresh that started before this sheet, even if it finishes after a save.
  if (update.hasAttribute('aria-busy')) {
    ++generation;
    update.removeAttribute('aria-busy');
    result.textContent = '';
  }
  closeAction();
  const heading = el('h2', '', title);
  heading.id = 'action-title';
  const close = button('close', '×', closeAction);
  close.setAttribute('aria-label', 'Close');
  modal.replaceChildren(el('div', 'sheet-head', heading, close), ...children);
  modal.dataset.kind = 'sheet';
  modal.showModal();
  modal.scrollTop = 0;
}
modal.addEventListener('click', event => {
  if (modal.dataset.kind === 'sheet' && outside(event,modal)) closeAction();
});

function shopRow(s, alert, back) {
  const count = recordsOf(s);
  const who = el('span','who',el('b','',s.name),el('small','',s.email || 'No owner linked'));
  let symbol = 'shops', tone = 'violet';
  if (alert) {
    const reasons = el('span','reasons');
    if (alert.failed_emails) {
      symbol = 'mail';
      tone = 'bad';
      reasons.append(el('span','tag bad',plural(alert.failed_emails,'failed email')));
    }
    if (s.plan === 'expired') {
      if (!alert.failed_emails) symbol = 'expired';
      tone = 'bad';
      reasons.append(el('span','tag bad','Expired '+date(s.paid_until)));
    } else if (!s.paid_until) {
      if (!alert.failed_emails) { symbol = 'unknown'; tone = 'warn'; }
      reasons.append(planTag(s));
    } else if (s.paid_until <= nextDay(today,7)) {
      if (!alert.failed_emails) { symbol = 'clock'; tone = 'warn'; }
      reasons.append(el('span','tag warn',s.paid_until === today ? 'Ends today' : 'Ends '+date(s.paid_until)));
    } else {
      reasons.append(planTag(s));
    }
    if (!s.last_record) reasons.append(el('span','tag flat','No records'));
    who.append(reasons);
  } else {
    who.append(el('small','',s.last_record ? 'Last '+date(s.last_record)+' · '+plural(count,'record') : 'No records yet'));
  }
  return el('li','',button('pick shop',[
    el('span','symbol '+tone,icon(symbol)),who,alert ? '' : planTag(s),icon('next')
  ], () => openShop(s,'',back,alert)));
}

function openList(title, shops, empty, explanation) {
  const again = () => openList(title, shops, empty, explanation);
  openSheet(title, explanation ? note(explanation) : '',
    shops.length ? el('ul', 'picks', ...shops.map(s => shopRow(s, null, again))) : emptyState(empty));
}

function openShop(s, success = '', back = null, alert = null) {
  const facts = el('dl', '');
  const lines = [['Joined', s.joined ? (s.joined_exact ? '' : 'On or before ')+date(s.joined) : 'Not recorded'],
    ['Last record', s.last_record ? date(s.last_record) : 'None yet'],
    ...Object.entries(kinds).map(([key,label]) => [label, s.counts[key] || 0]), ['Receipts', s.receipts]];
  for (const [label,value] of lines) facts.append(el('dt','',label), el('dd','',value));
  const tiles = el('div', 'actions');
  if (s.email) {
    for (const [key,[label]] of Object.entries(actions)) {
      if (key === 'correction' && !s.paid_until) continue;
      if (key === 'payment' && s.paid_until >= maxPaidUntil) continue;
      tiles.append(button(key === 'payment' ? 'btn main' : key === 'logout' ? 'btn logout' : 'btn',
        key === 'payment' ? [icon('plus'),label] : label, () => confirmAction(s, key, () => openShop(s,'',back,alert))));
    }
    const mail = el('a', 'btn', 'Email the owner');
    mail.href = 'mailto:'+encodeURIComponent(s.email).replace('%40','@');
    tiles.append(mail);
  }
  const done = el('p', 'done', success);
  done.setAttribute('role', 'status');
  openSheet(s.name,
    back ? button('link', [icon('back'),'Back to the list'], back) : '',
    success ? done : '',
    el('div', 'target', el('small','',s.email || 'No owner account is linked, so no actions are available.'), planTag(s)),
    alert?.failed_emails ? el('p','problem',plural(alert.failed_emails,'failed email')+' in the outbox.') : '',
    el('div','coverage',el('span','','Paid through'),el('b','',date(s.paid_until))),
    tiles,
    s.paid_until >= maxPaidUntil ? note('Coverage already reaches the 13-month limit.') : '',
    el('h3','','Shop activity'),facts,
    note('Counts and dates only. Customers, amounts and notes are never shown.'));
}

function tile(title, value, symbol, tone, onclick) {
  return button('stat', [el('span','symbol '+tone,icon(symbol)),icon('arrow'),el('b','',value),el('span','',title)], onclick);
}

function filterBar(options, active, onSelect, cls) {
  const bar = el('div',cls);
  for (const [key,[label, matches]] of Object.entries(options)) {
    const chip = button('chip', [label,el('b','',matches.length)], () => {
      for (const item of bar.children) item.setAttribute('aria-pressed', item === chip);
      onSelect(key);
    });
    chip.setAttribute('aria-pressed', key === active);
    bar.append(chip);
  }
  return bar;
}

function attention(d) {
  const alerts = d.alerts;
  const options = {
    all:['All',alerts],
    expired:['Expired',alerts.filter(a => a.plan === 'expired')],
    undated:['No date',alerts.filter(a => !a.paid_until)],
    failed:['Email',alerts.filter(a => a.failed_emails)]
  };
  const list = el('div','queue');
  const draw = () => {
    const found = options[followFilter][1];
    const rows = expanded ? found : found.slice(0,6);
    const items = el('ul','picks');
    for (const alert of rows) {
      const s = shopList.find(item => item.email === alert.email && item.name === alert.name);
      if (s) items.append(shopRow(s, alert));
      else items.append(el('li','unavailable',alert.name, note('Shop details changed. Refresh to review.')));
    }
    list.replaceChildren(found.length ? items : emptyState('No matching shops','Try another filter.','check'));
    if (rows.length < found.length) list.append(button('link more','Show all '+found.length+' shops', () => {
      expanded = true;
      draw();
      list.querySelectorAll('button')[rows.length]?.focus();
    }));
  };
  const title = !d.shops ? 'No shops yet' : alerts.length ? plural(alerts.length,'shop')+' to review' : 'All caught up';
  const banner = el('div','scene',el('div','',el('span','kicker',icon('flag'),'Follow-ups'),el('h2','',title)),icon('storefront'));
  const panel = el('section','card attention',banner);
  if (alerts.length) {
    panel.append(filterBar(options,followFilter,key => {
      followFilter = key;
      expanded = false;
      draw();
    },'segments'), list, note('Includes plans ending in the next 7 days and shops with no records. A missing date means payment status is unknown.'));
    draw();
  } else {
    panel.append(note(d.shops ? 'No shops need attention today.' : 'Shops will appear here when they need attention.'));
  }
  return panel;
}

function weekly(d) {
  const chart = el('div','bars');
  const peak = Math.max(1, ...d.weeks.map(w => w.count));
  for (const w of d.weeks) {
    const label = date(w.start).split(' ').slice(0,2).join(' ');
    const end = nextDay(w.start,7);
    const bar = svg('svg',{viewBox:'0 0 24 80','aria-hidden':true,preserveAspectRatio:'none'});
    const height = 80*w.count/peak;
    bar.append(svg('rect',{y:80-height,width:24,height,rx:5}));
    const column = button('column', [el('b','',w.count),bar,el('span','',label)], () => openList('Joined week of '+label,
      shopList.filter(s => s.joined && nairobiDay(s.joined) >= w.start && nairobiDay(s.joined) < end),
      'No shop joined that week.'));
    column.setAttribute('aria-label',plural(w.count,'shop')+' joined the week of '+label);
    chart.append(column);
  }
  return card('New shops by week', chart, note('Weeks start Monday in Nairobi. Older shops use their first known record.'+
    (d.missing_dates ? ' No date for '+plural(d.missing_dates,'shop')+'.' : '')));
}

function overview(d, status) {
  const issues = [];
  if (d.failed_emails) issues.push(plural(d.failed_emails,'failed email'));
  if (!status) issues.push('Health unavailable');
  else if (status.errors.length) issues.push(plural(status.errors.length,'logged error'));
  if (issues.length) {
    const link = el('a','issues',icon('health'),el('b','',issues.join(' · ')),icon('next'));
    link.href = '#health';
    content.append(link);
  }
  showFailures(d.failed_emails);
  const some = (title, test, empty, why) => () => openList(title, shopList.filter(test), empty, why);
  const summary = el('div','stats',
    tile('All shops',d.shops,'shops','violet',some('All shops', () => true, 'No shops yet.')),
    tile('Active in 7 days',d.active,'health','blue',some('Active in 7 days', isActive, 'No active shops.', 'Shops that added a record in the past 7 days.')),
    tile('Paid plans',d.current,'check','good',some('Paid plans', s => s.plan === 'current', 'No paid plans yet.', 'Paid through today or later.')),
    tile('Expired plans',d.expired,'expired','bad',some('Expired plans', s => s.plan === 'expired', 'No expired plans.', 'Shops can still use Kwanja after expiry.')));
  const usage = card('What shops use',note('Shops with new records in the past 30 days.'),
    el('ul','picks', ...Object.entries(kinds).map(([key, name]) =>
      el('li','',button('pick',[el('span','who',name),el('b','',d.usage[key]),icon('next')],
        () => openList(name, shopList.filter(s => s.counts[key]), 'No shop has used this yet.', 'Every shop that has ever recorded one.'))))));
  content.append(el('div','split',attention(d),el('div','stack',summary,weekly(d),usage)));
}

const filters = {all:['All', () => true], active:['Active', isActive], paid:['Paid', s => s.plan === 'current'], free:['Free month', s => s.plan === 'free'],
  expired:['Expired', s => s.plan === 'expired'], empty:['No records', s => !s.last_record], undated:['No plan date', s => !s.paid_until]};

function shops(data) {
  const options = Object.fromEntries(Object.entries(filters).map(([key,[label,test]]) => [key,[label,data.filter(test)]]));
  const list = el('div','card');
  const count = el('p','count');
  count.setAttribute('role','status');
  const chips = filterBar(options,shopFilter,key => { shopFilter = key; draw(); },'chips');
  function draw() {
    const term = search.value.trim().toLowerCase();
    const found = options[shopFilter][1].filter(s => [s.name,s.email || ''].some(v => v.toLowerCase().includes(term)));
    count.textContent = plural(found.length,'shop')+(shopFilter === 'active' ? ' active in the past 7 days' : '');
    if (found.length) {
      list.replaceChildren(el('ul','picks directory',...found.map(s => shopRow(s))));
    } else {
      list.replaceChildren(emptyState(data.length ? 'No shops match' : 'No shops yet',
        data.length ? 'Try a different name, email or filter.' : '', 'search'));
      if (data.length) list.append(button('link more','Clear search and filters', () => {
        search.value = '';
        chips.firstChild.click();
        search.focus();
      }));
    }
  }
  content.append(chips,count,list);
  search.oninput = draw;
  draw();
}

function audit(data) {
  const list = el('ul','history');
  const outcomes = {pending:'Delivery unconfirmed', accepted:'Accepted by mail server', captured:'Captured locally',
    failed:'Email failed', done:'Completed'};
  for (const item of data) {
    const entry = el('div','event',el('b','',item.name),el('span','event-name',actions[item.action][0]),
      el('small','',item.email || 'Owner unavailable'),
      el('small','',date(item.time)+' '+time(item.time)+' · '+(item.admin_email || 'Administrator unavailable')));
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
  content.append(card('Recent admin actions',data.length ? list : emptyState('No actions recorded.','','audit'),
    note('Latest 50 actions · Nairobi time. Email acceptance does not confirm delivery.')));
}

function health(d) {
  const explain = (title, ...lines) => () => openSheet(title, ...lines.map(line => el('p','',line)));
  const version = d.version ? 'Version '+d.version : 'Version unavailable';
  const free = d.disk_total ? Math.round(100*d.disk_free/d.disk_total)+'%' : 'Unknown';
  const list = el('ul','picks');
  const item = (title, hint, tag, tone, onclick) => el('li','', button('pick', [el('span','who', el('b','',title), el('small','',hint)),
    el('span','tag '+tone,tag), icon('next')], onclick));
  list.append(item('Failed emails', 'Messages in the failed outbox', d.failed_emails, d.failed_emails ? 'bad' : 'good',
    explain('Failed emails', d.failed_emails ? plural(d.failed_emails,'failed email')+' in the outbox. See affected shops under Follow-ups on Overview.' : 'No failed emails in the outbox.')));
  for (const e of d.errors) {
    const when = date(e.time)+' '+time(e.time);
    list.append(item(e.method+' '+e.route, when+' · '+e.type, 'Error', 'bad', explain('App error',
      'What happened: '+e.type, 'Where: '+e.method+' '+e.route, 'When: '+when+' (Nairobi)',
      'No request contents or personal details are stored. Send these three lines to your developer.')));
  }
  showFailures(d.failed_emails);
  const summary = el('div','stats',
    tile('App uptime',age(d.uptime_seconds),'health','good',explain('App', 'Kwanja has been running for '+age(d.uptime_seconds)+'.', version+'.')),
    tile('Database',(d.database_bytes/1048576).toFixed(1)+' MiB','shops','violet',explain('Database', 'The size of the file holding every shop’s records.')),
    tile('Last backup',age(d.backup_seconds),'clock',d.backup_seconds == null ? 'warn' : 'blue',
      explain('Backups', d.backup_seconds == null ? 'No backup file was found on the server.' : 'The newest copy on the server is '+age(d.backup_seconds)+' old.',
        'This does not check that the copy can be restored, or that any copy exists away from the server.')),
    tile('Disk free',free,'overview','violet',explain('Disk space', free === 'Unknown' ? 'Free space is unavailable.' : free+' of the server’s disk is free.')));
  content.append(el('div','split',
    card('Email & app errors', list, note(d.errors.length ? 'Up to 25 recent errors from the last 30 days.' : 'No app errors in the last 30 days.')),
    el('div','stack',summary,card('Sign-in · last 24 hours', el('ul','',row('Wrong passwords',d.password_failures)),
      note('Unblock an owner’s sign-in from their shop under Shops.')))));
}

function currentPage() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages,hash) ? hash : 'overview';
}

async function getPage(key) {
  if (key !== 'overview') return {data:await api(key)};
  // A health outage should not hide the shops that still need attention.
  const [data, list, health] = await Promise.all([api(key),api('shops'),api('health').catch(error => {
    if (error.message === '404') throw error;
    return null;
  })]);
  return {data,list,health};
}

function render(key, page) {
  const top = window.scrollY;
  const focused = content.contains(document.activeElement) ? document.activeElement : null;
  const index = focused ? [...content.querySelectorAll('button,a')].indexOf(focused) : -1;
  shopList = key === 'shops' ? page.data : page.list || [];
  content.replaceChildren();
  ({overview, shops, health, audit})[key](page.data,page.health);
  const stamp = time(Date.now()+serverOffset);
  $('#refresh span').textContent = 'Updated '+stamp.slice(0,5);
  content.append(el('p','updated','Updates every minute · Last updated '+stamp+' EAT'));
  result.textContent = '';
  if (index !== -1) {
    const match = content.querySelectorAll('button,a')[index];
    (match?.textContent === focused.textContent ? match : update).focus({preventScroll:true});
  }
  window.scrollTo(0,top);
}

function showError() {
  search.oninput = null;
  shopList = [];
  $('#refresh span').textContent = 'Retry';
  const error = emptyState('Couldn’t load this view','Check your connection and try again.','refresh');
  error.append(button('btn','Try again',() => refresh(true)));
  error.setAttribute('role','alert');
  content.replaceChildren(el('div','card',error));
}

function show() {
  if (!expires) return;
  closeAction();
  menu.close();
  ++generation;
  window.scrollTo(0,0);
  const key = currentPage();
  $('main h1').textContent = pages[key];
  for (const link of document.querySelectorAll('nav a[href^="#"]')) {
    if (link.hash === '#'+key) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('.search').hidden = key !== 'shops';
  search.value = '';
  search.oninput = null;
  result.textContent = '';
  $('#refresh span').textContent = '';
  const loading = el('p','loading','Loading '+pages[key].toLowerCase()+'…');
  loading.setAttribute('role','status');
  content.replaceChildren(loading);
  loadPage(false);
}

async function loadPage(refresh, manual = false) {
  const id = generation;
  const key = currentPage();
  update.setAttribute('aria-busy','true');
  clearTimeout(feedbackTimer);
  if (manual) result.textContent = 'Refreshing…';
  try {
    const page = await getPage(key);
    if (id !== generation || Date.now() >= expires) return;
    if (refresh && (modal.open || menu.open)) return;
    render(key,page);
    if (manual) {
      result.textContent = 'Updated at '+time(Date.now()+serverOffset)+' EAT';
      feedbackTimer = setTimeout(() => { result.textContent = ''; }, 2500);
    }
  } catch (error) {
    if (id !== generation) return;
    if (error.message === '404') fail(error);
    else if (refresh) {
      result.textContent = 'Couldn’t refresh. Figures may be out of date.';
      $('#refresh span').textContent = 'Retry';
      $('.updated').textContent = 'Refresh failed. Figures may be out of date.';
      feedbackTimer = setTimeout(() => { result.textContent = ''; }, 6000);
    } else showError();
  } finally {
    if (id === generation) {
      update.removeAttribute('aria-busy');
      if (result.textContent === 'Refreshing…') result.textContent = '';
    }
  }
}

// A sheet keeps the shop, dates and confirmation target stable until dismissal.
function refresh(manual = false) {
  if (!expires || document.hidden || modal.open || menu.open || update.hasAttribute('aria-busy')) return;
  loadPage(!!$('.updated'),manual);
}
setInterval(refresh,60000);
update.onclick = () => refresh(true);

async function start() {
  clearData();
  const id = generation;
  $('#message').textContent = 'Checking access…';
  try {
    const began = Date.now();
    const session = await api('session');
    if (generation !== id) return;
    if (!session.expires_at) {
      send.disabled = false;
      $('#message').textContent = '';
      return;
    }
    today = session.today;
    maxPaidUntil = session.max_paid_until;
    serverOffset = Date.parse(session.server_time) - began;
    expires = Date.parse(session.expires_at) - serverOffset;
    timer = setTimeout(() => {
      clearData();
      send.disabled = false;
      $('#message').textContent = 'Access expired. Request a fresh code.';
    }, Math.max(0,Math.min(1800000, expires-Date.now())));
    gate.hidden = true;
    $('main').hidden = false;
    show();
  } catch (error) {
    if (id !== generation) return;
    fail(error);
    if (error.message !== '404') {
      $('#retry').hidden = false;
      $('#retry').onclick = start;
    }
  }
}
window.addEventListener('hashchange',show);
window.addEventListener('pagehide',clearData);
window.addEventListener('pageshow',event => { if (event.persisted) start(); });
document.addEventListener('visibilitychange',() => {
  if (document.hidden && expires) clearData();
  else if (!document.hidden && !gate.hidden && send.disabled && form.hidden && !send.hidden && $('#retry').hidden) start();
});
start();
