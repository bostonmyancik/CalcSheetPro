// HTML rendering. The `html` tag escapes every interpolated value unless it is
// itself the result of `html` (or an array of them).
import {
  FREQ_ALL, FILE_ACTIONS, INCOME_TYPES, ASSET_TYPES, UNIT_TYPES, BEDROOM_SIZES, UTILITIES, FUELS, optionLabel,
} from './schema.js';

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const render = (v) => (v === null || v === undefined || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(render).join('') : esc(v));
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += render(vals[i]); });
  return new Safe(out);
}

const usd = (x) => (x < 0 ? '-$' : '$') + Math.abs(Number(x ?? 0)).toLocaleString('en-US', { maximumFractionDigits: 0 });
const usd2 = (x) => '$' + Number(x ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mdY = (iso) => (iso ? `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}` : '');
const yesNo = (v) => (v ? 'Yes' : 'No');
const freq = (v) => optionLabel(FREQ_ALL, v);
const hours = (v) => (Number.isInteger(Number(v)) ? Number(v).toFixed(1) : String(v));

export function layout({ title, user, clientId, body }) {
  return '<!doctype html>' + html`
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - EOHLC Rent Calculator</title>
<link rel="stylesheet" href="/static/app.css">
</head><body>
<header class="top">
  <h1>EOHLC Rent Calculator - RCAP - ${title}</h1>
  ${user && html`<nav>
    <a href="/clients/new">Enter Client</a>
    <a href="/clients">Client List</a>
    <a href="/user">Update User Info</a>
    ${clientId && html`<a href="/clients/${clientId}">Return to Main Client Page</a>`}
    <span class="who">${user.displayName}</span>
    <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${user.csrf}"><button>Logout</button></form>
  </nav>`}
</header>
<main>${body}</main>
</body></html>`;
}

export function messagePage({ title, message, user }) {
  return layout({ title, user, body: html`<section class="panel"><h2>${title}</h2><p>${message}</p><p><a href="/clients">Client List</a></p></section>` });
}

export function loginPage({ error, userName }) {
  return layout({
    title: 'Login',
    body: html`<div class="login"><form class="record" method="post" action="/login"><fieldset>
      <legend>Sign in</legend>
      ${error && html`<div class="errorbox" role="alert">${error}</div>`}
      <div class="field"><label for="userName">Username</label><input type="text" id="userName" name="userName" value="${userName ?? ''}" autocomplete="username" autofocus></div>
      <div class="field"><label for="password">Password</label><input type="password" id="password" name="password" autocomplete="current-password"></div>
      <p class="buttons"><button class="primary">Log in</button></p>
    </fieldset></form></div>`,
  });
}

// ---------- generic record form ----------

function input(f, values, errors) {
  const v = values[f.name];
  const err = errors[f.name];
  const id = `f_${f.name}`;
  const describe = err ? `e_${f.name}` : f.help ? `h_${f.name}` : null;
  const tail = html`${f.help && html`<div class="help" id="h_${f.name}">${f.help}</div>`}${err && html`<div class="error" id="e_${f.name}">${err}</div>`}`;
  if (f.type === 'bool') {
    return html`<div class="field check wide ${err && 'bad'}"><label><input type="checkbox" name="${f.name}" value="1" ${v && v !== '0' ? 'checked' : ''}> <span>${f.label}</span></label>${tail}</div>`;
  }
  let control;
  if (f.type === 'enum') {
    control = html`<select id="${id}" name="${f.name}" aria-describedby="${describe}">
      ${!(f.required && f.default !== undefined) && html`<option value=""></option>`}
      ${f.options.map(([val, label]) => html`<option value="${val}" ${v !== null && v !== undefined && String(v) === String(val) ? 'selected' : ''}>${label}</option>`)}
    </select>`;
  } else if (f.type === 'textarea') {
    control = html`<textarea id="${id}" name="${f.name}" aria-describedby="${describe}">${v ?? ''}</textarea>`;
  } else {
    const kind = f.type === 'date' ? 'date' : 'text';
    const mode = f.type === 'int' ? 'numeric' : f.type === 'money' || f.type === 'decimal' ? 'decimal' : null;
    control = html`<input type="${kind}" id="${id}" name="${f.name}" value="${v ?? ''}" ${mode && html`inputmode="${mode}"`} aria-describedby="${describe}">`;
  }
  return html`<div class="field ${f.type === 'textarea' && 'wide'} ${err && 'bad'}"><label for="${id}">${f.label}${f.required && ' *'}</label>${control}${tail}</div>`;
}

export function formPage({ title, user, clientId, action, fields, values, errors = {}, cancel, extra, intro }) {
  const groups = [];
  for (const f of fields) {
    const name = f.group ?? '';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, fields: [] }));
    g.fields.push(f);
  }
  const count = Object.keys(errors).length;
  return layout({
    title, user, clientId,
    body: html`
    <div class="pagehead"><h2>${title}</h2></div>
    ${intro && html`<p class="muted">${intro}</p>`}
    ${count > 0 && html`<div class="errorbox" role="alert">Not saved. Please fix the ${count === 1 ? 'field' : `${count} fields`} marked below.</div>`}
    <form class="record" method="post" action="${action}">
      <input type="hidden" name="_csrf" value="${user.csrf}">
      ${groups.map((g) => html`<fieldset>${g.name && html`<legend>${g.name}</legend>`}
        <div class="grid ${g.name === 'Payments' && 'pairs'}">${g.fields.map((f) => input(f, values, errors))}</div></fieldset>`)}
      ${extra}
      <p class="buttons"><button class="primary">Save</button> <a href="${cancel}">Cancel</a></p>
    </form>`,
  });
}

export function utilitiesFieldset(selected, errors = {}) {
  return html`<fieldset><legend>Tenant-paid utilities</legend>
    ${UTILITIES.map((u) => {
      const sel = selected.find((s) => s.utility === u.id);
      const err = errors[`fuel_${u.id}`];
      return html`<div class="utilrow ${err && 'field bad'}">
        <label><input type="checkbox" name="util_${u.id}" value="1" ${sel ? 'checked' : ''}> ${u.label}</label>
        ${u.fuels.length > 0 && html`<div><select name="fuel_${u.id}" aria-label="${u.label} fuel">
          <option value="">Fuel…</option>
          ${u.fuels.map((fid) => html`<option value="${fid}" ${sel?.fuel === fid ? 'selected' : ''}>${FUELS[fid]}</option>`)}
        </select>${err && html`<div class="error">${err}</div>`}</div>`}
      </div>`;
    })}
  </fieldset>`;
}

export function confirmDeletePage({ user, clientId, title, description, action }) {
  return layout({
    title, user, clientId,
    body: html`<section class="panel"><h2>${title}</h2><p>${description}</p>
      <form method="post" action="${action}" class="buttons"><input type="hidden" name="_csrf" value="${user.csrf}">
      <button class="danger">Delete</button> <a href="/clients/${clientId}">Cancel</a></form></section>`,
  });
}

// ---------- client list ----------

export function clientListPage({ user, rows, total, page, pageSize, filters, staff, queryFor }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return layout({
    title: 'Client List', user,
    body: html`
    <div class="pagehead"><h2>Client List</h2><div class="actions"><a class="button" href="/clients/new">Enter Client</a></div></div>
    <section class="panel"><form class="filters" method="get" action="/clients">
      <div class="field"><label for="q_staff">Staff</label><select id="q_staff" name="staff"><option value="">All staff</option>
        ${staff.map((s) => html`<option value="${s.id}" ${String(filters.staff) === String(s.id) ? 'selected' : ''}>${s.displayName}</option>`)}</select></div>
      <div class="field"><label for="q_month">Effective month</label><select id="q_month" name="month"><option value=""></option>
        ${months.map((m, i) => html`<option value="${i + 1}" ${Number(filters.month) === i + 1 ? 'selected' : ''}>${m}</option>`)}</select></div>
      <div class="field"><label for="q_year">Effective year</label><input type="text" inputmode="numeric" id="q_year" name="year" value="${filters.year ?? ''}"></div>
      <div class="field"><label for="q_last">Last name</label><input type="text" id="q_last" name="lastName" value="${filters.lastName ?? ''}"></div>
      <div class="field"><label for="q_first">First name</label><input type="text" id="q_first" name="firstName" value="${filters.firstName ?? ''}"></div>
      <div class="field"><label for="q_cid">Client ID</label><input type="text" id="q_cid" name="clientId" value="${filters.clientId ?? ''}"></div>
      <div class="buttons"><button class="primary">Filter</button> <a href="/clients">Clear</a></div>
    </form></section>
    <section class="panel">
      ${rows.length === 0 ? html`<p class="empty">No clients match.</p>` : html`<table>
        <thead><tr><th>Client Id</th><th>Last Name</th><th>First Name</th><th>File Action</th><th>Date Entered</th><th>Effective Date of Action</th><th>Notes</th><th>Correction</th><th>Staff</th></tr></thead>
        <tbody>${rows.map((c) => html`<tr>
          <td><a href="/clients/${c.id}">${c.clientId}</a></td><td>${c.lastName}</td><td>${c.firstName}</td>
          <td>${optionLabel(FILE_ACTIONS, c.fileAction)}</td><td>${mdY(c.dateEntered)}</td><td>${mdY(c.effectiveDate)}</td>
          <td>${c.notes}</td><td>${c.correction ? 'Yes' : ''}</td><td>${c.staffName}</td></tr>`)}</tbody></table>`}
      <div class="pager">
        ${page > 1 && html`<a href="/clients?${queryFor(page - 1)}">← Previous</a>`}
        <span class="muted">Page ${page} of ${pages} (${total} ${total === 1 ? 'client' : 'clients'})</span>
        ${page < pages && html`<a href="/clients?${queryFor(page + 1)}">Next →</a>`}
      </div>
    </section>`,
  });
}

// ---------- client view ----------

function incomeDetail(row) {
  const r = row.record;
  const parts = [];
  if (r.notes) parts.push(r.notes);
  if (row.method === 'fixed') {
    parts.push(`${usd2(r.fixedAmount)}, ${freq(r.incomeFrequency)}`);
    if (r.cola) parts.push(`COLA=${r.cola}%`);
  } else if (row.method === 'hourly') {
    parts.push(`${usd2(r.rate)} per ${hours(r.hours)} hours, ${freq(r.hourlyFrequency)}`);
  } else if (row.method === 'paystubs') {
    parts.push(`${row.paystubs.map(usd2).join(', ')}, ${freq(r.paystubFrequency)} paystubs (avg:${usd2(row.average)})`);
  } else if (row.method === 'childSupport') {
    parts.push(`${row.payments.map(usd2).join(', ')} over ${r.childSupportMonths} Months (avg:${usd2(row.monthlyAverage)}/month)`);
  }
  if (row.overtime) parts.push(`${usd2(r.overTimeRate)} per ${hours(r.overTimeHours)} hours, ${freq(r.overTimeFrequency)} Overtime`);
  return (row.excluded ? 'Excluded income; ' : '') + parts.join('; ');
}

const rowActions = (base, id) => html`<td class="acts"><a href="${base}/${id}/edit">Edit</a> · <a href="${base}/${id}/delete">Delete</a></td>`;

export function clientViewPage({ user, ws, flash }) {
  const { client: c, unit, calc } = ws;
  const base = `/clients/${c.id}`;
  const r = calc.rent;
  const mixed = r.mixed;
  const rentRows = [
    ['Contract Rent', r.contractRent, ''],
    ['Utility Allowance', r.utilityAllowance, unit ? r.utilityNote : ''],
    ['Gross Rent', r.grossRent, ''],
    ['Payment Standard', r.paymentStandard, r.paymentStandardNote],
    ['Total Tenant Payment (TTP)', r.ttp, r.ttpNote],
    [mixed ? 'Mixed Family Total Family Share' : 'Total Family Share', r.familyShare, r.familyShareNote],
    ['Max Initial Rent Burden (40% of Adj Inc)', r.maxInitialRentBurden, ''],
    [mixed ? 'Prorated Total HAP' : 'Total HAP', r.totalHAP, r.hapNote],
    [mixed ? 'Prorated HAP to Owner' : 'HAP to Owner', r.hapToOwner, ''],
    [mixed ? 'Mixed Family UAP' : 'UAP', r.uap, ''],
    [mixed ? 'Mixed Family Tenant Rent to Owner' : 'Tenant Rent to Owner', r.tenantRentToOwner, '', true],
  ];
  const totals = (label, annual, monthly) => html`<table><thead><tr><th></th><th class="num">Annual</th><th class="num">Monthly</th></tr></thead>
    <tbody><tr class="key"><td>${label}</td><td class="num">${usd(annual)}</td><td class="num">${usd(monthly)}</td></tr></tbody></table>`;

  return layout({
    title: 'Client', user, clientId: c.id,
    body: html`
    <div class="pagehead">
      <h2>${c.clientId}${(c.firstName || c.lastName) && html` · ${c.firstName} ${c.lastName}`}</h2>
      <div class="actions"><form method="post" action="${base}/duplicate"><input type="hidden" name="_csrf" value="${user.csrf}"><button class="plain">Duplicate Client</button></form></div>
    </div>
    ${flash && html`<div class="flash" role="status">${flash}</div>`}
    ${calc.warnings.length > 0 && html`<div class="warnings" role="note"><h2>Check before relying on this worksheet</h2>
      <ul>${calc.warnings.map((w) => html`<li>${w}</li>`)}</ul></div>`}

    <section class="panel"><h2>File Details <span class="actions"><a href="${base}/edit">Edit</a></span></h2>
      <dl class="facts">
        <div><dt>File Action</dt><dd>${optionLabel(FILE_ACTIONS, c.fileAction) || '—'}</dd></div>
        <div><dt>Date Entered</dt><dd>${mdY(c.dateEntered) || '—'}</dd></div>
        <div><dt>Effective Date of Action</dt><dd>${mdY(c.effectiveDate) || '—'}</dd></div>
        <div><dt>Subsidy Type</dt><dd>${c.subsidyType || '—'}</dd></div>
        <div><dt>MTW</dt><dd>${yesNo(c.mtw)}</dd></div>
        <div><dt>Correction</dt><dd>${yesNo(c.correction)}</dd></div>
        <div><dt>Mixed Family</dt><dd>${c.mixedFamily ? `Yes (${c.numEligible ?? '?'} eligible, ${c.numIneligible ?? '?'} ineligible${c.mix10percent ? '; 10% calculation' : c.not10percent ? '; standard proration' : ''})` : 'No'}</dd></div>
        <div><dt>Staff</dt><dd>${c.staffName || '—'}</dd></div>
        ${c.notes && html`<div><dt>Notes</dt><dd>${c.notes}</dd></div>`}
      </dl>
    </section>

    <section class="panel"><h2>Income <span class="actions"><a href="${base}/incomes/new">Add income</a></span></h2>
      ${calc.incomes.length === 0 ? html`<p class="empty">No income entered.</p>` : html`<table>
        <thead><tr><th>HH #</th><th>Type</th><th>Detail</th><th class="num">Annual</th><th></th></tr></thead><tbody>
        ${calc.incomes.map((row) => html`<tr><td>${row.record.householdMember}</td><td>${optionLabel(INCOME_TYPES, row.record.incomeType)}</td>
          <td>${incomeDetail(row)}</td><td class="num">${usd(row.annual)}</td>${rowActions(`${base}/incomes`, row.record.id)}</tr>`)}
        <tr class="total"><td colspan="3">Income subtotal${calc.incomeNotes.map((n) => html`<br><span class="muted">${n}</span>`)}</td><td class="num">${usd(calc.incomeSubtotal)}</td><td></td></tr>
        </tbody></table>`}
    </section>

    <section class="panel"><h2>Assets <span class="actions"><a href="${base}/assets/new">Add asset</a></span></h2>
      ${ws.assets.length === 0 ? html`<p class="empty">No assets entered.</p>` : html`<table>
        <thead><tr><th>HH #</th><th>Type</th><th>Detail</th><th class="num">Value</th><th></th></tr></thead><tbody>
        ${ws.assets.map((a) => html`<tr><td>${a.householdMember}</td><td>${optionLabel(ASSET_TYPES, a.assetType)}</td>
          <td>${[a.notes, `Value:${usd2(a.assetValue)}`, a.annualAmount ? `Inc:${usd2(a.annualAmount)}` : null].filter(Boolean).join('; ')}</td>
          <td class="num">${usd2(a.assetValue)}</td>${rowActions(`${base}/assets`, a.id)}</tr>`)}
        <tr class="total"><td colspan="3">Asset income subtotal${calc.assets.imputed && html`<br><span class="muted">Used Imputed Asset Income</span>`}</td><td class="num">${usd(calc.assets.counted)}</td><td></td></tr>
        </tbody></table>`}
    </section>

    <section class="panel">${totals('Total Gross Income', calc.grossAnnual, calc.grossMonthly)}</section>

    <section class="panel"><h2>Deductions <span class="actions"><a href="${base}/deductions">Edit global deductions</a> · <a href="${base}/expenses/new">Add expense</a></span></h2>
      ${calc.deductions.lines.length === 0 ? html`<p class="empty">No deductions.</p>` : html`<table>
        <thead><tr><th>Deduction</th><th>Detail</th><th class="num">Annual</th><th></th></tr></thead><tbody>
        ${calc.deductions.lines.map((l) => html`<tr><td>${l.label}</td>
          <td>${l.kind === 'expense' && [l.record.notes, ...l.payments.map((p) => `${usd2(p.amount)}, ${freq(p.frequency)}`)].filter(Boolean).join('; ')}</td>
          <td class="num">${usd(l.amount)}</td>
          ${l.kind === 'expense' ? rowActions(`${base}/expenses`, l.id) : l.kind === 'global' ? html`<td class="acts"><a href="${base}/deductions">Edit</a></td>` : html`<td></td>`}</tr>`)}
        <tr class="total"><td colspan="2">Deduction subtotal</td><td class="num">${usd(calc.deductions.subtotal)}</td><td></td></tr>
        </tbody></table>`}
    </section>

    <section class="panel">${totals('Total Adjusted Income', calc.deductions.adjustedAnnual, calc.deductions.adjustedMonthly)}</section>

    <section class="panel"><h2>Unit Information &amp; Fees <span class="actions"><a href="${base}/unit">${unit ? 'Edit' : 'Enter unit'}</a></span></h2>
      ${!unit ? html`<p class="empty">No unit entered.</p>` : html`<dl class="facts">
        <div><dt>Zip Code</dt><dd>${unit.zipCode}</dd></div>
        <div><dt>Unit Type</dt><dd>${optionLabel(UNIT_TYPES, unit.unitType)}</dd></div>
        <div><dt>Bedroom Size</dt><dd>${optionLabel(BEDROOM_SIZES, unit.bedroomSize)}</dd></div>
        <div><dt>Voucher Size</dt><dd>${optionLabel(BEDROOM_SIZES, unit.voucherSize)}</dd></div>
      </dl>
      ${calc.utilityLines.length > 0 && html`<table><thead><tr><th>Utility</th><th class="num">Allowance</th></tr></thead><tbody>
        ${calc.utilityLines.map((u) => html`<tr><td>${u.label}</td><td class="num">${u.amount === null ? 'not in schedule' : usd(u.amount)}</td></tr>`)}
      </tbody></table>`}`}
    </section>

    <section class="panel"><h2>Rent Calculation</h2>
      <table><thead><tr><th></th><th class="num">Monthly</th><th>Note</th></tr></thead><tbody>
        ${rentRows.map(([label, amount, note, key]) => html`<tr class="${key && 'key'}"><td>${label}</td><td class="num">${usd(amount)}</td><td class="note">${note}</td></tr>`)}
      </tbody></table>
    </section>

    <footer class="updated">Last updated by: ${c.lastUpdatedByName ?? '—'}</footer>`,
  });
}

export function userPage({ user, values, errors = {}, flash }) {
  const field = (name, label, type = 'text', auto = 'off') => html`<div class="field ${errors[name] && 'bad'}"><label for="u_${name}">${label}</label>
    <input type="${type}" id="u_${name}" name="${name}" value="${type === 'password' ? '' : values[name] ?? ''}" autocomplete="${auto}">
    ${errors[name] && html`<div class="error">${errors[name]}</div>`}</div>`;
  return layout({
    title: 'User Info', user,
    body: html`<div class="pagehead"><h2>Update User Info</h2></div>
    ${flash && html`<div class="flash" role="status">${flash}</div>`}
    <form class="record" method="post" action="/user"><input type="hidden" name="_csrf" value="${user.csrf}">
      <fieldset><div class="grid">${field('displayName', 'Display name')}${field('userName', 'Username', 'text', 'username')}</div></fieldset>
      <fieldset><legend>Change password (leave blank to keep the current one)</legend>
        <div class="grid">${field('newPassword', 'New password', 'password', 'new-password')}${field('confirmPassword', 'Confirm new password', 'password', 'new-password')}</div></fieldset>
      <fieldset><div class="grid">${field('currentPassword', 'Current password (required to save)', 'password', 'current-password')}</div></fieldset>
      <p class="buttons"><button class="primary">Save</button></p>
    </form>`,
  });
}
