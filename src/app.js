// The page itself: which screen is showing, what happens when a form is saved,
// and opening and saving the data file. Screens are addressed by the part of
// the address after "#", so the browser's Back button works.
/* global BUILD, SCHEDULE_DATA */
import {
  CLIENT_FIELDS, DEDUCTION_FIELDS, UNIT_FIELDS,
  defaults, parseFields, parseUtilities, validateClient, validateIncome, validateExpense, validateUnit,
} from './schema.js';
import { makeSchedules } from './schedules.js';
import { emptyStore, newId, parseStore, serializeStore, findClient, touch, addClient, duplicateClient, worksheetFor, RECORD_FIELDS } from './store.js';
import { html, headerView, messagePage, userPage, formPage, utilitiesFieldset, confirmDeletePage, clientListPage, clientViewPage, aboutPage } from './views.js';
import { reportPage } from './report.js';

const PAGE_SIZE = 25;
const USER_KEY = 'calcsheetpro.user';
const FILE_TYPES = [{ description: 'Rent calculator data', accept: { 'application/json': ['.json'] } }];
const KINDS = {
  incomes: { validate: validateIncome, title: 'Income', noun: 'income record' },
  assets: { validate: () => {}, title: 'Asset', noun: 'asset' },
  expenses: { validate: validateExpense, title: 'Deduction', noun: 'expense deduction' },
};

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const schedules = makeSchedules(SCHEDULE_DATA);
const $header = document.querySelector('header.top');
const $main = document.querySelector('main');
const $filePick = document.querySelector('#filePick');

function recallUser() { try { return localStorage.getItem(USER_KEY) || null; } catch { return null; } }
function rememberUser(name) { try { localStorage.setItem(USER_KEY, name); } catch { /* asked again next time */ } }

const state = {
  store: emptyStore(),
  user: recallUser(),
  file: { name: null, handle: null, dirty: false },
  flash: null, // { text, error } shown once at the top of the next screen
};

const clientLabel = (c) => [c.clientId, c.firstName, c.lastName].filter(Boolean).join(' ');
const clientPath = (c) => `/clients/${c.id}`;
const changed = (client) => { if (client) touch(client, state.user); state.file.dirty = true; };
const notFound = () => messagePage({ title: 'Not found', message: 'That page or record does not exist in the open data file.' });

// ---------- screens ----------
// Each route has `view(ctx)` returning a page, and optionally `submit(ctx, body)`
// returning either the address to go to next or a page to show (the form again, with errors).
const routes = [];
const route = (pattern, handlers) => routes.push({
  re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>\\d+)').replace(/\{kind\}/, '(?<kind>incomes|assets|expenses)') + '$'), ...handlers,
});

route('/clients', {
  view({ query: q }) {
    const has = (value, part) => String(value ?? '').toLowerCase().includes(part.toLowerCase());
    const rows = state.store.clients.filter((c) =>
      (!q.staff || c.staffName === q.staff)
      && (!/^\d{1,2}$/.test(q.month ?? '') || c.effectiveDate?.slice(5, 7) === q.month.padStart(2, '0'))
      && (!/^\d{4}$/.test(q.year ?? '') || c.effectiveDate?.slice(0, 4) === q.year)
      && (!q.lastName || has(c.lastName, q.lastName)) && (!q.firstName || has(c.firstName, q.firstName)) && (!q.clientId || has(c.clientId, q.clientId)),
    ).sort((a, b) => b.id - a.id);
    const page = Math.min(Math.max(1, Number(q.page) || 1), Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
    return clientListPage({
      rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length, all: state.store.clients.length,
      page, pageSize: PAGE_SIZE, filters: q, queryFor: (p) => filterQuery(q, p),
      staff: [...new Set(state.store.clients.map((c) => c.staffName).filter(Boolean))].sort(),
    });
  },
});

function filterQuery(q, page) {
  const sp = new URLSearchParams();
  for (const k of ['staff', 'month', 'year', 'lastName', 'firstName', 'clientId']) if (q[k]) sp.set(k, q[k]);
  if (page) sp.set('page', page);
  return sp.toString();
}

const clientForm = (client, values, errors) => formPage({
  title: client ? 'Edit Client - File Details' : 'Enter Client - File Details', clientId: client?.id,
  fields: CLIENT_FIELDS, values, errors, cancel: client ? `#${clientPath(client)}` : '#/clients',
});
function saveClient(client, body) {
  const { values, errors } = parseFields(CLIENT_FIELDS, body);
  validateClient(values, errors);
  if (Object.keys(errors).length) return clientForm(client, body, errors);
  if (client) Object.assign(client, values);
  else client = addClient(state.store, { ...defaults(DEDUCTION_FIELDS), ...values }, state.user);
  changed(client);
  return clientPath(client);
}
route('/clients/new', {
  view: () => clientForm(null, { dateEntered: today(), subsidyType: 'Tenant Based' }),
  submit: (ctx, body) => saveClient(null, body),
});
route('/clients/:id', { view: ({ client }) => clientViewPage({ ws: worksheetFor(client, schedules) }) });
route('/clients/:id/edit', {
  view: ({ client }) => clientForm(client, client),
  submit: ({ client }, body) => saveClient(client, body),
});
route('/clients/:id/delete', {
  view: ({ client }) => confirmDeletePage({
    clientId: client.id, title: 'Delete Client',
    description: `Delete ${clientLabel(client)} and all of its income, asset, deduction and unit records from this data file? This cannot be undone.`,
  }),
  submit({ client }) {
    state.store.clients = state.store.clients.filter((c) => c !== client);
    changed();
    state.flash = { text: `${clientLabel(client)} was deleted.` };
    return '/clients';
  },
});
route('/clients/:id/report', {
  view: ({ client }) => reportPage({ ws: worksheetFor(client, schedules), user: state.user, build: BUILD, today: today() }),
});

const deductionsForm = (client, values, errors) => formPage({
  title: 'Global Deductions', clientId: client.id, fields: DEDUCTION_FIELDS, values, errors, cancel: `#${clientPath(client)}`, intro: clientLabel(client),
});
route('/clients/:id/deductions', {
  view: ({ client }) => deductionsForm(client, client),
  submit({ client }, body) {
    const { values, errors } = parseFields(DEDUCTION_FIELDS, body);
    if (Object.keys(errors).length) return deductionsForm(client, body, errors);
    Object.assign(client, values);
    changed(client);
    return clientPath(client);
  },
});

const unitForm = (client, values, utilities, errors) => formPage({
  title: 'Unit Information & Fees', clientId: client.id, fields: UNIT_FIELDS, values, errors,
  cancel: `#${clientPath(client)}`, intro: clientLabel(client), extra: utilitiesFieldset(utilities, errors ?? {}),
});
route('/clients/:id/unit', {
  view: ({ client }) => unitForm(client, client.unit ?? {}, client.unit?.utilities ?? []),
  submit({ client }, body) {
    const { values, errors } = parseFields(UNIT_FIELDS, body);
    validateUnit(values, errors);
    const utilities = parseUtilities(body, errors);
    if (Object.keys(errors).length) return unitForm(client, body, utilities, errors);
    client.unit = { ...values, utilities };
    changed(client);
    return clientPath(client);
  },
});

const recordForm = (ctx, record, values, errors) => formPage({
  title: `${record ? 'Edit' : 'Add'} ${KINDS[ctx.params.kind].title}`, clientId: ctx.client.id,
  fields: RECORD_FIELDS[ctx.params.kind], values, errors, cancel: `#${clientPath(ctx.client)}`, intro: clientLabel(ctx.client),
});
const getRecord = (ctx) => ctx.client[ctx.params.kind].find((r) => r.id === ctx.params.rid);
function saveRecord(ctx, record, body) {
  const { kind } = ctx.params;
  const { values, errors } = parseFields(RECORD_FIELDS[kind], body);
  KINDS[kind].validate(values, errors);
  if (Object.keys(errors).length) return recordForm(ctx, record, body, errors);
  if (record) Object.assign(record, values);
  else ctx.client[kind].push({ id: newId(state.store), ...values });
  changed(ctx.client);
  return clientPath(ctx.client);
}
route('/clients/:id/{kind}/new', {
  view: (ctx) => recordForm(ctx, null, defaults(RECORD_FIELDS[ctx.params.kind])),
  submit: (ctx, body) => saveRecord(ctx, null, body),
});
route('/clients/:id/{kind}/:rid/edit', {
  view: (ctx) => { const record = getRecord(ctx); return record ? recordForm(ctx, record, record) : notFound(); },
  submit: (ctx, body) => { const record = getRecord(ctx); return record ? saveRecord(ctx, record, body) : notFound(); },
});
route('/clients/:id/{kind}/:rid/delete', {
  view(ctx) {
    if (!getRecord(ctx)) return notFound();
    const kind = KINDS[ctx.params.kind];
    return confirmDeletePage({ clientId: ctx.client.id, title: `Delete ${kind.title}`, description: `Delete this ${kind.noun} from ${clientLabel(ctx.client)}? This cannot be undone.` });
  },
  submit(ctx) {
    const record = getRecord(ctx);
    if (!record) return notFound();
    ctx.client[ctx.params.kind] = ctx.client[ctx.params.kind].filter((r) => r !== record);
    changed(ctx.client);
    return clientPath(ctx.client);
  },
});

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const userRoute = {
  view: () => userPage({ name: state.user, first: !state.user }),
  submit(ctx, body) {
    const name = cleanName(body.name);
    if (!name) return userPage({ name: '', first: !state.user, error: 'Enter your name.' });
    state.user = name;
    rememberUser(name);
    return ctx.path === '/user' ? '/clients' : ctx.path; // first visit: carry on to where they were going
  },
};
route('/user', userRoute);
route('/about', { view: () => aboutPage({ build: BUILD, schedules }) });

// ---------- showing a screen ----------
function resolve() {
  const [rawPath, rawQuery = ''] = location.hash.replace(/^#/, '').split('?');
  const path = rawPath.replace(/\/$/, '') || '/clients';
  const ctx = { path, query: Object.fromEntries(new URLSearchParams(rawQuery)), params: {} };
  if (!state.user) return { ctx, handlers: userRoute };
  for (const r of routes) {
    const m = r.re.exec(path);
    if (!m) continue;
    ctx.params = Object.fromEntries(Object.entries(m.groups ?? {}).map(([k, v]) => [k, k === 'kind' ? v : Number(v)]));
    if (ctx.params.id !== undefined) {
      ctx.client = findClient(state.store, ctx.params.id);
      if (!ctx.client) return { ctx, handlers: { view: notFound } };
    }
    return { ctx, handlers: r };
  }
  return { ctx, handlers: { view: notFound } };
}

let pageFooterRule = null; // the report's client name in the printed page footer
function setPrintFooter(text) {
  try {
    const sheet = document.styleSheets[0];
    if (pageFooterRule !== null) { sheet.deleteRule(pageFooterRule); pageFooterRule = null; }
    if (text) {
      const quoted = '"' + text.replace(/[^\w .,'·-]/g, (ch) => '\\' + ch.codePointAt(0).toString(16) + ' ') + '"';
      pageFooterRule = sheet.insertRule(`@page { @bottom-left { content: ${quoted}; } }`, sheet.cssRules.length);
    }
  } catch { /* the report still prints, without the name in the footer */ }
}

function show(page) {
  const flash = state.flash;
  state.flash = null;
  $header.innerHTML = String(headerView({ title: page.title, user: state.user, clientId: page.clientId, file: state.file, version: BUILD.version }));
  $main.innerHTML = String(html`${flash && html`<div class="${flash.error ? 'errorbox' : 'flash'}" role="${flash.error ? 'alert' : 'status'}">${flash.text}</div>`}${page.body}`);
  document.title = page.docTitle ?? `${page.title} - EOHLC Rent Calculator`;
  document.body.classList.toggle('report', Boolean(page.report));
  setPrintFooter(page.report ? page.footer : null);
}

function render() {
  const { ctx, handlers } = resolve();
  show(handlers.view(ctx));
  window.scrollTo(0, 0);
  $main.querySelector('[autofocus]')?.focus();
}

function go(path) {
  if (location.hash === '#' + path) render();
  else location.hash = path; // the hashchange event shows the screen
}

// ---------- the data file ----------
function loadText(fileText, name, handle = null) {
  try {
    const { store, savedBy, savedAt } = parseStore(fileText);
    state.store = store;
    state.file = { name, handle, dirty: false };
    const n = store.clients.length;
    state.flash = { text: `Opened ${name}: ${n} ${n === 1 ? 'client' : 'clients'}${savedBy ? `, last saved by ${savedBy}` : ''}${savedAt ? ` on ${savedAt.slice(5, 7)}-${savedAt.slice(8, 10)}-${savedAt.slice(0, 4)}` : ''}.` };
  } catch (e) {
    state.flash = { text: `${name} could not be opened. ${e.message}`, error: true };
  }
  go('/clients');
}

async function openFile() {
  if (state.file.dirty && !confirm('You have changes that are not saved to a file. Open another file and lose them?')) return;
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
      const file = await handle.getFile();
      return loadText(await file.text(), file.name, handle);
    } catch (e) {
      if (e.name === 'AbortError') return; // the user closed the window
    }
  }
  $filePick.value = '';
  $filePick.click();
}

function download(fileText, name) {
  const url = URL.createObjectURL(new Blob([fileText], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function saveFile() {
  const fileText = serializeStore(state.store, { userName: state.user, appVersion: BUILD.version });
  const name = state.file.name ?? `rent-calculator-data-${today()}.json`;
  let saved = false;
  if (window.showSaveFilePicker) {
    try {
      const handle = state.file.handle ?? await window.showSaveFilePicker({ suggestedName: name, types: FILE_TYPES });
      const writable = await handle.createWritable();
      await writable.write(fileText);
      await writable.close();
      state.file = { name: handle.name, handle, dirty: false };
      state.flash = { text: `Saved to ${handle.name}.` };
      saved = true;
    } catch (e) {
      if (e.name === 'AbortError') return;
      state.file.handle = null; // could not write there; fall back to a download
    }
  }
  if (!saved) {
    download(fileText, name);
    state.file = { name, handle: null, dirty: false };
    state.flash = { text: `Saved as ${name} in your downloads folder. Keep that file: it is the only copy of this data.` };
  }
  render();
}

// ---------- events ----------
document.addEventListener('submit', (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.target));
  if (event.target.dataset.form === 'filter') return go('/clients?' + filterQuery(body));
  const { ctx, handlers } = resolve();
  if (!handlers.submit) return;
  const result = handlers.submit(ctx, body);
  if (typeof result === 'string') return go(result);
  show(result);
  const problem = $main.querySelector('.errorbox, .field.bad input, .field.bad select, .field.bad textarea');
  if (problem) { problem.scrollIntoView({ block: 'center' }); problem.focus?.(); }
});

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'open') openFile();
  else if (action === 'save') saveFile();
  else if (action === 'print') window.print();
  else if (action === 'duplicate') {
    const { ctx } = resolve();
    if (!ctx.client) return;
    const copy = duplicateClient(state.store, ctx.client, state.user);
    changed();
    state.flash = { text: 'This is a new copy of the client. Edit its file details as needed.' };
    go(clientPath(copy));
  }
});

$filePick.addEventListener('change', async () => {
  const file = $filePick.files[0];
  if (file) loadText(await file.text(), file.name);
});

window.addEventListener('hashchange', render);
window.addEventListener('beforeunload', (event) => { if (state.file.dirty) event.preventDefault(); });
render();
