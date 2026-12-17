import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { openDb, insert, update, hashPassword, verifyPassword } from './db.js';
import { loadSchedules } from './schedules.js';
import { loadWorksheet } from './worksheet.js';
import {
  CLIENT_FIELDS, DEDUCTION_FIELDS, INCOME_FIELDS, ASSET_FIELDS, EXPENSE_FIELDS, UNIT_FIELDS,
  defaults, parseFields, parseUtilities, validateClient, validateIncome, validateExpense, validateUnit,
} from './schema.js';
import * as view from './views.js';

const PAGE_SIZE = 25;
const SESSION_MS = 12 * 60 * 60 * 1000;
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const sha = (s) => createHash('sha256').update(s).digest('hex');

const KINDS = {
  incomes: { fields: INCOME_FIELDS, validate: validateIncome, title: 'Income', noun: 'income record' },
  assets: { fields: ASSET_FIELDS, validate: () => {}, title: 'Asset', noun: 'asset' },
  expenses: { fields: EXPENSE_FIELDS, validate: validateExpense, title: 'Deduction', noun: 'expense deduction' },
};

export function createApp({ db = openDb(), schedules = loadSchedules() } = {}) {
  const css = readFileSync(new URL('./app.css', import.meta.url));
  const routes = [];
  const route = (method, pattern, handler, open = false) =>
    routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>\\d+)').replace(/\{kind\}/, '(?<kind>incomes|assets|expenses)') + '$'), handler, open });

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...headers,
    });
    res.end(String(body));
  };
  const redirect = (res, location, headers = {}) => { res.writeHead(303, { Location: location, ...headers }); res.end(); };
  const notFound = (ctx) => send(ctx.res, 404, view.messagePage({ title: 'Not found', message: 'That page or record does not exist.', user: ctx.user }));

  const getClient = (id) => db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  const touch = (clientId, user) => db.prepare("UPDATE clients SET lastUpdatedBy = ?, updatedAt = datetime('now') WHERE id = ?").run(user.id, clientId);
  const clientLabel = (c) => [c.clientId, c.firstName, c.lastName].filter(Boolean).join(' ');

  // ---------- auth ----------
  route('GET', '/login', (ctx) => (ctx.user ? redirect(ctx.res, '/clients') : send(ctx.res, 200, view.loginPage({}))), true);
  route('POST', '/login', (ctx) => {
    const userName = String(ctx.body.userName ?? '').trim();
    const row = db.prepare('SELECT * FROM users WHERE userName = ?').get(userName);
    if (!row || !verifyPassword(String(ctx.body.password ?? ''), row.passwordHash)) {
      return send(ctx.res, 401, view.loginPage({ error: 'Username or password is incorrect.', userName }));
    }
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expiresAt < ?').run(Date.now());
    insert(db, 'sessions', { tokenHash: sha(token), userId: row.id, csrf: randomBytes(24).toString('hex'), expiresAt: Date.now() + SESSION_MS });
    const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
    redirect(ctx.res, '/clients', { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}` });
  }, true);
  route('POST', '/logout', (ctx) => {
    db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(ctx.user.tokenHash);
    redirect(ctx.res, '/login', { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  });
  route('GET', '/', (ctx) => redirect(ctx.res, '/clients'));

  // ---------- client list ----------
  route('GET', '/clients', (ctx) => {
    const q = ctx.query;
    const where = [];
    const args = [];
    const like = (col, v) => { if (v) { where.push(`c."${col}" LIKE ? ESCAPE '\\'`); args.push('%' + v.replace(/[\\%_]/g, '\\$&') + '%'); } };
    if (/^\d+$/.test(q.staff ?? '')) { where.push('c.staffId = ?'); args.push(Number(q.staff)); }
    if (/^\d{1,2}$/.test(q.month ?? '')) { where.push("strftime('%m', c.effectiveDate) = ?"); args.push(q.month.padStart(2, '0')); }
    if (/^\d{4}$/.test(q.year ?? '')) { where.push("strftime('%Y', c.effectiveDate) = ?"); args.push(q.year); }
    like('lastName', q.lastName); like('firstName', q.firstName); like('clientId', q.clientId);
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT count(*) AS n FROM clients c ${clause}`).get(...args).n;
    const page = Math.min(Math.max(1, Number(q.page) || 1), Math.max(1, Math.ceil(total / PAGE_SIZE)));
    const rows = db.prepare(`SELECT c.*, s.displayName AS staffName FROM clients c LEFT JOIN users s ON s.id = c.staffId ${clause}
      ORDER BY c.id DESC LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    const queryFor = (p) => {
      const sp = new URLSearchParams();
      for (const k of ['staff', 'month', 'year', 'lastName', 'firstName', 'clientId']) if (q[k]) sp.set(k, q[k]);
      sp.set('page', p);
      return sp.toString();
    };
    send(ctx.res, 200, view.clientListPage({
      user: ctx.user, rows, total, page, pageSize: PAGE_SIZE, filters: q, queryFor,
      staff: db.prepare('SELECT id, displayName FROM users ORDER BY displayName').all(),
    }));
  });

  // ---------- client add / edit / view ----------
  const clientForm = (ctx, { client, values, errors }) => send(ctx.res, errors ? 422 : 200, view.formPage({
    title: client ? 'Edit Client - File Details' : 'Enter Client - File Details', user: ctx.user, clientId: client?.id,
    action: client ? `/clients/${client.id}` : '/clients', fields: CLIENT_FIELDS, values, errors,
    cancel: client ? `/clients/${client.id}` : '/clients',
  }));
  const saveClient = (ctx, client) => {
    const { values, errors } = parseFields(CLIENT_FIELDS, ctx.body);
    validateClient(values, errors);
    if (Object.keys(errors).length) return clientForm(ctx, { client, values: ctx.body, errors });
    let id = client?.id;
    if (client) update(db, 'clients', { id }, values);
    else id = insert(db, 'clients', { ...values, ...defaults(DEDUCTION_FIELDS), staffId: ctx.user.id });
    touch(id, ctx.user);
    redirect(ctx.res, `/clients/${id}`);
  };
  route('GET', '/clients/new', (ctx) => clientForm(ctx, { values: { dateEntered: today(), subsidyType: 'Tenant Based' } }));
  route('POST', '/clients', (ctx) => saveClient(ctx));
  route('GET', '/clients/:id', (ctx) => {
    const ws = loadWorksheet(db, schedules, ctx.params.id);
    if (!ws) return notFound(ctx);
    send(ctx.res, 200, view.clientViewPage({ user: ctx.user, ws, flash: ctx.query.copied ? 'This is a new copy of the client. Edit its file details as needed.' : null }));
  });
  route('GET', '/clients/:id/edit', (ctx) => clientForm(ctx, { client: ctx.client, values: ctx.client }));
  route('POST', '/clients/:id', (ctx) => saveClient(ctx, ctx.client));

  route('POST', '/clients/:id/duplicate', (ctx) => {
    const strip = ({ id, clientRef, createdAt, updatedAt, ...rest }) => rest;
    db.exec('BEGIN');
    try {
      const newId = insert(db, 'clients', { ...strip(ctx.client), staffId: ctx.user.id, lastUpdatedBy: ctx.user.id });
      for (const table of ['incomes', 'assets', 'expenses', 'units']) {
        for (const row of db.prepare(`SELECT * FROM ${table} WHERE clientRef = ?`).all(ctx.client.id)) {
          insert(db, table, { ...strip(row), clientRef: newId });
        }
      }
      db.exec('COMMIT');
      redirect(ctx.res, `/clients/${newId}?copied=1`);
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  // ---------- global deductions ----------
  const deductionsForm = (ctx, values, errors) => send(ctx.res, errors ? 422 : 200, view.formPage({
    title: 'Global Deductions', user: ctx.user, clientId: ctx.client.id, action: `/clients/${ctx.client.id}/deductions`,
    fields: DEDUCTION_FIELDS, values, errors, cancel: `/clients/${ctx.client.id}`, intro: clientLabel(ctx.client),
  }));
  route('GET', '/clients/:id/deductions', (ctx) => deductionsForm(ctx, ctx.client));
  route('POST', '/clients/:id/deductions', (ctx) => {
    const { values, errors } = parseFields(DEDUCTION_FIELDS, ctx.body);
    if (Object.keys(errors).length) return deductionsForm(ctx, ctx.body, errors);
    update(db, 'clients', { id: ctx.client.id }, values);
    touch(ctx.client.id, ctx.user);
    redirect(ctx.res, `/clients/${ctx.client.id}`);
  });

  // ---------- unit ----------
  const unitForm = (ctx, values, utilities, errors) => send(ctx.res, errors ? 422 : 200, view.formPage({
    title: 'Unit Information & Fees', user: ctx.user, clientId: ctx.client.id, action: `/clients/${ctx.client.id}/unit`,
    fields: UNIT_FIELDS, values, errors, cancel: `/clients/${ctx.client.id}`, intro: clientLabel(ctx.client),
    extra: view.utilitiesFieldset(utilities, errors ?? {}),
  }));
  route('GET', '/clients/:id/unit', (ctx) => {
    const unit = db.prepare('SELECT * FROM units WHERE clientRef = ?').get(ctx.client.id);
    unitForm(ctx, unit ?? {}, unit ? JSON.parse(unit.utilities) : []);
  });
  route('POST', '/clients/:id/unit', (ctx) => {
    const { values, errors } = parseFields(UNIT_FIELDS, ctx.body);
    validateUnit(values, errors);
    const utilities = parseUtilities(ctx.body, errors);
    if (Object.keys(errors).length) return unitForm(ctx, ctx.body, utilities, errors);
    const row = { ...values, utilities: JSON.stringify(utilities) };
    if (!update(db, 'units', { clientRef: ctx.client.id }, row)) insert(db, 'units', { clientRef: ctx.client.id, ...row });
    touch(ctx.client.id, ctx.user);
    redirect(ctx.res, `/clients/${ctx.client.id}`);
  });

  // ---------- income / asset / expense records ----------
  const recordForm = (ctx, { record, values, errors }) => {
    const kind = KINDS[ctx.params.kind];
    const base = `/clients/${ctx.client.id}/${ctx.params.kind}`;
    send(ctx.res, errors ? 422 : 200, view.formPage({
      title: `${record ? 'Edit' : 'Add'} ${kind.title}`, user: ctx.user, clientId: ctx.client.id,
      action: record ? `${base}/${record.id}` : base, fields: kind.fields, values, errors,
      cancel: `/clients/${ctx.client.id}`, intro: clientLabel(ctx.client),
    }));
  };
  const getRecord = (ctx) => db.prepare(`SELECT * FROM ${ctx.params.kind} WHERE id = ? AND clientRef = ?`).get(ctx.params.rid, ctx.client.id);
  const saveRecord = (ctx, record) => {
    const kind = KINDS[ctx.params.kind];
    const { values, errors } = parseFields(kind.fields, ctx.body);
    kind.validate(values, errors);
    if (Object.keys(errors).length) return recordForm(ctx, { record, values: ctx.body, errors });
    if (record) update(db, ctx.params.kind, { id: record.id }, values);
    else insert(db, ctx.params.kind, { clientRef: ctx.client.id, ...values });
    touch(ctx.client.id, ctx.user);
    redirect(ctx.res, `/clients/${ctx.client.id}`);
  };
  route('GET', '/clients/:id/{kind}/new', (ctx) => recordForm(ctx, { values: defaults(KINDS[ctx.params.kind].fields) }));
  route('POST', '/clients/:id/{kind}', (ctx) => saveRecord(ctx));
  route('GET', '/clients/:id/{kind}/:rid/edit', (ctx) => {
    const record = getRecord(ctx);
    return record ? recordForm(ctx, { record, values: record }) : notFound(ctx);
  });
  route('POST', '/clients/:id/{kind}/:rid', (ctx) => {
    const record = getRecord(ctx);
    return record ? saveRecord(ctx, record) : notFound(ctx);
  });
  route('GET', '/clients/:id/{kind}/:rid/delete', (ctx) => {
    if (!getRecord(ctx)) return notFound(ctx);
    const kind = KINDS[ctx.params.kind];
    send(ctx.res, 200, view.confirmDeletePage({
      user: ctx.user, clientId: ctx.client.id, title: `Delete ${kind.title}`,
      description: `Delete this ${kind.noun} from ${clientLabel(ctx.client)}? This cannot be undone.`,
      action: `/clients/${ctx.client.id}/${ctx.params.kind}/${ctx.params.rid}/delete`,
    }));
  });
  route('POST', '/clients/:id/{kind}/:rid/delete', (ctx) => {
    if (!getRecord(ctx)) return notFound(ctx);
    db.prepare(`DELETE FROM ${ctx.params.kind} WHERE id = ? AND clientRef = ?`).run(ctx.params.rid, ctx.client.id);
    touch(ctx.client.id, ctx.user);
    redirect(ctx.res, `/clients/${ctx.client.id}`);
  });

  // ---------- user info ----------
  route('GET', '/user', (ctx) => send(ctx.res, 200, view.userPage({ user: ctx.user, values: ctx.user, flash: ctx.query.saved ? 'Saved.' : null })));
  route('POST', '/user', (ctx) => {
    const b = ctx.body;
    const errors = {};
    const displayName = String(b.displayName ?? '').trim();
    const userName = String(b.userName ?? '').trim();
    const newPassword = String(b.newPassword ?? '');
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id);
    if (!displayName) errors.displayName = 'Required.';
    if (!/^[\w.@-]{3,64}$/.test(userName)) errors.userName = 'Use 3 to 64 letters, numbers, or . _ - @';
    else if (db.prepare('SELECT 1 FROM users WHERE userName = ? AND id <> ?').get(userName, row.id)) errors.userName = 'That username is taken.';
    if (newPassword && newPassword.length < 10) errors.newPassword = 'Use at least 10 characters.';
    if (newPassword !== String(b.confirmPassword ?? '')) errors.confirmPassword = 'Does not match the new password.';
    if (!verifyPassword(String(b.currentPassword ?? ''), row.passwordHash)) errors.currentPassword = 'Current password is incorrect.';
    if (Object.keys(errors).length) return send(ctx.res, 422, view.userPage({ user: ctx.user, values: { displayName, userName }, errors }));
    update(db, 'users', { id: row.id }, { displayName, userName, ...(newPassword ? { passwordHash: hashPassword(newPassword) } : {}) });
    if (newPassword) db.prepare('DELETE FROM sessions WHERE userId = ? AND tokenHash <> ?').run(row.id, ctx.user.tokenHash);
    redirect(ctx.res, '/user?saved=1');
  });

  // ---------- request handling ----------
  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 200_000) throw Object.assign(new Error('Body too large'), { status: 413 });
      chunks.push(chunk);
    }
    return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
  }

  function currentUser(req) {
    const m = /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie ?? '');
    if (!m) return null;
    const tokenHash = sha(m[1]);
    const row = db.prepare(`SELECT u.id, u.userName, u.displayName, s.csrf, s.expiresAt FROM sessions s JOIN users u ON u.id = s.userId WHERE s.tokenHash = ?`).get(tokenHash);
    if (!row || row.expiresAt < Date.now()) return null;
    return { ...row, tokenHash };
  }

  return async function handle(req, res) {
    const ctx = { req, res, user: null };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/static/app.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(css);
      }
      ctx.user = currentUser(req);
      ctx.query = Object.fromEntries(url.searchParams);
      const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(path);
        if (!m) continue;
        if (!r.open && !ctx.user) return redirect(res, '/login');
        ctx.params = Object.fromEntries(Object.entries(m.groups ?? {}).map(([k, v]) => [k, k === 'kind' ? v : Number(v)]));
        if (req.method === 'POST') {
          ctx.body = await readBody(req);
          if (!r.open && ctx.body._csrf !== ctx.user.csrf) {
            return send(res, 403, view.messagePage({ title: 'Form expired', message: 'Please go back, reload the page and try again.', user: ctx.user }));
          }
        }
        if (ctx.params.id !== undefined) {
          ctx.client = getClient(ctx.params.id);
          if (!ctx.client) return notFound(ctx);
        }
        return await r.handler(ctx);
      }
      if (!ctx.user) return redirect(res, '/login');
      notFound(ctx);
    } catch (e) {
      if (!e.status) console.error(e);
      if (res.headersSent) return res.end();
      send(res, e.status ?? 500, view.messagePage({ title: 'Something went wrong', message: e.status === 413 ? 'That form was too large.' : 'The request could not be completed. Nothing was saved.', user: ctx.user }));
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  createServer(createApp()).listen(port, host, () => console.log(`Rent calculator listening on http://${host}:${port}`));
}
