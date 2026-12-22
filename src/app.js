// The page itself: which screen is showing, what happens when a form is saved,
// and opening and saving the client's file. Screens are addressed by the part
// of the address after "#", so the browser's Back button works.
//
// Saving. One client file is open at a time. After every change:
//   1. a safety copy goes into this browser's storage straight away, then
//   2. the client's file is rewritten, if the browser lets the page write to it
//      (Chrome and Edge). When that succeeds the safety copy is removed.
// If the window closes before the file is written, or the browser cannot write
// files, the safety copy is picked up the next time the tool is opened.
/* global BUILD, SCHEDULE_DATA */
import {
  CLIENT_FIELDS, DEDUCTION_FIELDS, UNIT_FIELDS,
  defaults, parseFields, parseUtilities, validateClient, validateIncome, validateExpense, validateUnit,
} from './schema.js';
import { makeSchedules } from './schedules.js';
import { newId, parseClientFile, serializeClientFile, touch, newClientDoc, duplicateDoc, fileNameFor, worksheetFor, RECORD_FIELDS } from './store.js';
import { html, headerView, startPage, messagePage, userPage, formPage, utilitiesFieldset, confirmDeletePage, clientViewPage, aboutPage } from './views.js';
import { reportPage } from './report.js';

const USER_KEY = 'calcsheetpro.user';
const DRAFT_KEY = 'calcsheetpro.unsaved';
const FILE_TYPES = [{ description: 'Rent calculator client file', accept: { 'application/json': ['.json'] } }];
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

const stored = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* nothing to remove */ } },
};

const state = {
  user: stored.get(USER_KEY) || null,
  doc: null, // the open client: { nextId, client }
  file: {
    name: null, handle: null, // handle: the file on disk, when the browser lets the page write to it
    saved: true, // the file on disk has every change
    failed: false, // the last attempt to write the file did not work
    draft: true, // the safety copy in this browser has every change that the file does not
  },
  flash: null, // { text, error } shown once at the top of the next screen
};
let changeCount = 0;
let lastPage = { title: '' };

const clientLabel = (c) => [c.clientId, c.firstName, c.lastName].filter(Boolean).join(' ');
const notFound = () => messagePage({ title: 'Not found', message: 'That page or record does not exist in the open client file.' });

// ---------- saving ----------
const fileText = () => serializeClientFile(state.doc, { userName: state.user, appVersion: BUILD.version });

function fileStatus() {
  const f = state.file;
  if (!state.doc) return { open: false };
  if (f.saved) return { open: true, status: `${f.name} · all changes saved` };
  if (f.handle && !f.failed) return { open: true, status: `${f.name} · saving…` };
  const where = f.draft ? 'changes are kept in this browser only' : 'CHANGES ARE NOT SAVED';
  if (f.failed) return { open: true, needsSave: true, status: `Could not save to ${f.name} · ${where}` };
  return { open: true, needsSave: true, status: `${f.name ? 'Changed since it was saved to a file' : 'Not saved to a file yet'} · ${where}` };
}

const showHeader = () => { $header.innerHTML = String(headerView({ title: lastPage.title, user: state.user, file: fileStatus(), version: BUILD.version })); };

let writes = Promise.resolve();
function writeToFile() {
  const { handle } = state.file;
  if (!handle || !state.doc) return writes;
  const count = changeCount;
  const body = fileText();
  writes = writes.then(async () => {
    if (state.file.handle === handle && count !== changeCount) return; // a newer write for this file is queued behind this one
    try {
      const writable = await handle.createWritable();
      await writable.write(body);
      await writable.close();
      if (state.file.handle === handle && count === changeCount) {
        Object.assign(state.file, { saved: true, failed: false, name: handle.name });
        stored.remove(DRAFT_KEY);
      }
    } catch {
      if (state.file.handle === handle) state.file.failed = true;
    }
    showHeader();
  });
  return writes;
}

/** Call after every change to the open client. */
function changed() {
  touch(state.doc.client, state.user);
  changeCount++;
  state.file.saved = false;
  state.file.draft = stored.set(DRAFT_KEY, JSON.stringify({ name: state.file.name, text: fileText() }));
  writeToFile();
}

function openDoc(doc, { name = null, handle = null, saved = false } = {}) {
  changeCount++;
  state.doc = doc;
  state.file = { name, handle, saved, failed: false, draft: true };
  if (saved) stored.remove(DRAFT_KEY);
}

/** True when it is safe to replace the open client: it is all in a file, or the user agrees to lose the rest. */
function mayLeave(doing) {
  if (!state.doc || state.file.saved || (state.file.handle && !state.file.failed)) return true;
  return confirm(`${clientLabel(state.doc.client) || 'This client'} has changes that are not saved to a file. ${doing} and lose them?`);
}

function loadText(text, name, handle = null) {
  try {
    const { doc, savedBy, savedAt } = parseClientFile(text);
    openDoc(doc, { name, handle, saved: true });
    const when = savedAt ? ` on ${savedAt.slice(5, 7)}-${savedAt.slice(8, 10)}-${savedAt.slice(0, 4)}` : '';
    state.flash = { text: `Opened ${name}${savedBy ? `, last saved by ${savedBy}${when}` : ''}.${handle ? ' Changes are saved to this file as you go.' : ''}` };
  } catch (e) {
    state.flash = { text: `${name} could not be opened. ${e.message}`, error: true };
  }
  go('/');
}

async function openFile() {
  if (!mayLeave('Open another file')) return;
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
      const file = await handle.getFile();
      let canWrite = false; // ask now, while the click still counts, so later saves need no prompt
      try { canWrite = (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { /* treated as read-only */ }
      return loadText(await file.text(), file.name, canWrite ? handle : null);
    } catch (e) {
      if (e.name === 'AbortError') return; // the user closed the window
    }
  }
  $filePick.value = '';
  $filePick.click();
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Give the open client a file: choose where it lives (then it saves itself), or download a copy where that is not possible. */
async function saveToFile({ unasked = false } = {}) {
  if (!state.doc) return;
  const name = fileNameFor(state.doc.client);
  if (unasked && !window.showSaveFilePicker) return; // no surprise downloads; the header offers "Save to a file"
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name, types: FILE_TYPES });
      Object.assign(state.file, { handle, name: handle.name, failed: false });
      showHeader();
      await writeToFile();
      if (state.file.saved) state.flash = { text: `Saved to ${handle.name}. Changes are saved to this file as you go.` };
      return render();
    } catch (e) {
      if (e.name === 'AbortError') return showHeader();
    }
  }
  download(fileText(), name);
  Object.assign(state.file, { name, handle: null, saved: true, failed: false });
  stored.remove(DRAFT_KEY);
  state.flash = { text: `Saved as ${name} in your downloads folder. This browser cannot save to the file as you go, so use "Save to a file" again after making changes.` };
  render();
}

function recoverDraft() {
  const raw = stored.get(DRAFT_KEY);
  if (!raw) return;
  try {
    const { name, text } = JSON.parse(raw);
    const { doc } = parseClientFile(text);
    openDoc(doc, { name: name ?? null });
    state.flash = { text: `Recovered unsaved work for ${clientLabel(doc.client) || 'a client'} from the last time the calculator was open. Use "Save to a file" to keep it.` };
  } catch {
    stored.remove(DRAFT_KEY);
  }
}

// ---------- screens ----------
// Each route has `view(ctx)` returning a page, and optionally `submit(ctx, body)`
// returning the address to go to next or a page to show (the form again, with errors).
// Routes marked `open: true` work without a client file open.
const routes = [];
const route = (pattern, handlers) => routes.push({
  re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>\\d+)').replace(/\{kind\}/, '(?<kind>incomes|assets|expenses)') + '$'), ...handlers,
});

route('/', { view: () => clientViewPage({ ws: worksheetFor(state.doc.client, schedules) }) });

const clientForm = (isNew, values, errors) => formPage({
  title: isNew ? 'New Client - File Details' : 'Edit Client - File Details', fields: CLIENT_FIELDS, values, errors, cancel: '#/',
  intro: isNew ? 'Saving this starts a new client file. You will be asked where to keep it.' : null,
});
function readClientForm(body) {
  const { values, errors } = parseFields(CLIENT_FIELDS, body);
  validateClient(values, errors);
  return { values, errors: Object.keys(errors).length ? errors : null };
}
route('/new', {
  open: true,
  view: () => clientForm(true, { dateEntered: today(), subsidyType: 'Tenant Based' }),
  submit(ctx, body) {
    const { values, errors } = readClientForm(body);
    if (errors) return clientForm(true, body, errors);
    if (!mayLeave('Start a new client')) return null;
    openDoc(newClientDoc({ ...defaults(DEDUCTION_FIELDS), ...values }, state.user));
    changed();
    go('/');
    saveToFile({ unasked: true }); // asks where to keep the file while the click still counts
    return null;
  },
});
route('/edit', {
  view: () => clientForm(false, state.doc.client),
  submit(ctx, body) {
    const { values, errors } = readClientForm(body);
    if (errors) return clientForm(false, body, errors);
    Object.assign(state.doc.client, values);
    changed();
    return '/';
  },
});
route('/report', {
  view: () => reportPage({ ws: worksheetFor(state.doc.client, schedules), user: state.user, build: BUILD, today: today() }),
});

const deductionsForm = (values, errors) => formPage({
  title: 'Global Deductions', fields: DEDUCTION_FIELDS, values, errors, cancel: '#/', intro: clientLabel(state.doc.client),
});
route('/deductions', {
  view: () => deductionsForm(state.doc.client),
  submit(ctx, body) {
    const { values, errors } = parseFields(DEDUCTION_FIELDS, body);
    if (Object.keys(errors).length) return deductionsForm(body, errors);
    Object.assign(state.doc.client, values);
    changed();
    return '/';
  },
});

const unitForm = (values, utilities, errors) => formPage({
  title: 'Unit Information & Fees', fields: UNIT_FIELDS, values, errors,
  cancel: '#/', intro: clientLabel(state.doc.client), extra: utilitiesFieldset(utilities, errors ?? {}),
});
route('/unit', {
  view: () => unitForm(state.doc.client.unit ?? {}, state.doc.client.unit?.utilities ?? []),
  submit(ctx, body) {
    const { values, errors } = parseFields(UNIT_FIELDS, body);
    validateUnit(values, errors);
    const utilities = parseUtilities(body, errors);
    if (Object.keys(errors).length) return unitForm(body, utilities, errors);
    state.doc.client.unit = { ...values, utilities };
    changed();
    return '/';
  },
});

const recordForm = (ctx, record, values, errors) => formPage({
  title: `${record ? 'Edit' : 'Add'} ${KINDS[ctx.params.kind].title}`,
  fields: RECORD_FIELDS[ctx.params.kind], values, errors, cancel: '#/', intro: clientLabel(state.doc.client),
});
const getRecord = (ctx) => state.doc.client[ctx.params.kind].find((r) => r.id === ctx.params.rid);
function saveRecord(ctx, record, body) {
  const { kind } = ctx.params;
  const { values, errors } = parseFields(RECORD_FIELDS[kind], body);
  KINDS[kind].validate(values, errors);
  if (Object.keys(errors).length) return recordForm(ctx, record, body, errors);
  if (record) Object.assign(record, values);
  else state.doc.client[kind].push({ id: newId(state.doc), ...values });
  changed();
  return '/';
}
route('/{kind}/new', {
  view: (ctx) => recordForm(ctx, null, defaults(RECORD_FIELDS[ctx.params.kind])),
  submit: (ctx, body) => saveRecord(ctx, null, body),
});
route('/{kind}/:rid/edit', {
  view: (ctx) => { const record = getRecord(ctx); return record ? recordForm(ctx, record, record) : notFound(); },
  submit: (ctx, body) => { const record = getRecord(ctx); return record ? saveRecord(ctx, record, body) : notFound(); },
});
route('/{kind}/:rid/delete', {
  view(ctx) {
    if (!getRecord(ctx)) return notFound();
    const kind = KINDS[ctx.params.kind];
    return confirmDeletePage({ title: `Delete ${kind.title}`, description: `Delete this ${kind.noun} from ${clientLabel(state.doc.client)}? This cannot be undone.` });
  },
  submit(ctx) {
    const record = getRecord(ctx);
    if (!record) return notFound();
    const { kind } = ctx.params;
    state.doc.client[kind] = state.doc.client[kind].filter((r) => r !== record);
    changed();
    return '/';
  },
});

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const userRoute = {
  open: true,
  view: () => userPage({ name: state.user, first: !state.user }),
  submit(ctx, body) {
    const name = cleanName(body.name);
    if (!name) return userPage({ name: '', first: !state.user, error: 'Enter your name.' });
    state.user = name;
    stored.set(USER_KEY, name);
    return ctx.path === '/user' ? '/' : ctx.path; // first visit: carry on to where they were going
  },
};
route('/user', userRoute);
route('/about', { open: true, view: () => aboutPage({ build: BUILD, schedules }) });

// ---------- showing a screen ----------
function resolve() {
  const path = location.hash.replace(/^#/, '').split('?')[0].replace(/\/$/, '') || '/';
  const ctx = { path, params: {} };
  if (!state.user) return { ctx, handlers: userRoute };
  for (const r of routes) {
    const m = r.re.exec(path);
    if (!m) continue;
    if (!state.doc && !r.open) return { ctx, handlers: { view: startPage } };
    ctx.params = Object.fromEntries(Object.entries(m.groups ?? {}).map(([k, v]) => [k, k === 'kind' ? v : Number(v)]));
    return { ctx, handlers: r };
  }
  return { ctx, handlers: { view: state.doc ? notFound : startPage } };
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
  lastPage = page;
  showHeader();
  $main.innerHTML = String(html`${flash && html`<div class="${flash.error ? 'errorbox' : 'flash'}" role="${flash.error ? 'alert' : 'status'}">${flash.text}</div>`}${page.body}`);
  document.title = page.docTitle ?? `${page.title} - EOHLC Rent Calculator`;
  document.body.classList.toggle('report', Boolean(page.report));
  setPrintFooter(page.report ? page.footer : null);
}

let shownHash = null;
function render() {
  shownHash = location.hash;
  const { ctx, handlers } = resolve();
  show(handlers.view(ctx));
  window.scrollTo(0, 0);
  $main.querySelector('[autofocus]')?.focus();
}

function go(path) {
  if (location.hash !== '#' + path) location.hash = path;
  render();
}

// ---------- events ----------
document.addEventListener('submit', (event) => {
  event.preventDefault();
  const { ctx, handlers } = resolve();
  if (!handlers.submit) return;
  const result = handlers.submit(ctx, Object.fromEntries(new FormData(event.target)));
  if (result === null) return; // the handler has already moved on
  if (typeof result === 'string') return go(result);
  show(result);
  const problem = $main.querySelector('.errorbox, .field.bad input, .field.bad select, .field.bad textarea');
  if (problem) { problem.scrollIntoView({ block: 'center' }); problem.focus?.(); }
});

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'open') openFile();
  else if (action === 'save') saveToFile();
  else if (action === 'print') window.print();
  else if (action === 'duplicate' && state.doc && mayLeave('Start the copy')) {
    openDoc(duplicateDoc(state.doc, state.user));
    changed();
    state.flash = { text: 'This is a new copy of the client, to be kept in its own file. Edit its file details as needed.' };
    go('/');
    saveToFile({ unasked: true });
  }
});

$filePick.addEventListener('change', async () => {
  const file = $filePick.files[0];
  if (file) loadText(await file.text(), file.name);
});

window.addEventListener('hashchange', () => { if (location.hash !== shownHash) render(); }); // Back, Forward and links
// Only warn when closing would really lose something: not in the file, and no safety copy either.
window.addEventListener('beforeunload', (event) => { if (state.doc && !state.file.saved && !state.file.draft) event.preventDefault(); });
recoverDraft();
render();
