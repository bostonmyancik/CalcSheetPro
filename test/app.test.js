// End-to-end test over HTTP with an in-memory database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb, insert, hashPassword } from '../src/db.js';
import { loadSchedules } from '../src/schedules.js';
import { createApp } from '../src/server.js';

let server, base, cookie = '', csrf = '';
const db = openDb(':memory:');

async function call(path, form) {
  const res = await fetch(base + path, {
    method: form ? 'POST' : 'GET',
    redirect: 'manual',
    headers: { cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams({ _csrf: csrf, ...form }) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await res.text();
  const m = /name="_csrf" value="([0-9a-f]+)"/.exec(text);
  if (m) csrf = m[1];
  return { status: res.status, location: res.headers.get('location'), text };
}

before(async () => {
  insert(db, 'users', { userName: 'tester', displayName: 'Test Staff', passwordHash: hashPassword('test-password-123') });
  server = createServer(createApp({ db, schedules: loadSchedules(new URL('./schedules', import.meta.url).pathname) }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('pages require login', async () => {
  const r = await call('/clients');
  assert.equal(r.status, 303);
  assert.equal(r.location, '/login');
});

test('wrong password is rejected', async () => {
  assert.equal((await call('/login', { userName: 'tester', password: 'nope' })).status, 401);
});

test('full worksheet: enter client, income, asset, unit, and read the result', async () => {
  assert.equal((await call('/login', { userName: 'tester', password: 'test-password-123' })).location, '/clients');
  await call('/clients/new');

  const created = await call('/clients', { clientId: 'T-1', lastName: 'Example', effectiveDate: '2027-01-31', subsidyType: 'Tenant Based' });
  assert.equal(created.status, 303);
  const home = created.location;

  assert.equal((await call(`${home}/incomes`, { incomeType: '15', rate: '20', hours: '40', hourlyFrequency: '52' })).status, 303);
  assert.equal((await call(`${home}/assets`, { assetType: '2', assetValue: '6,000' })).status, 303);
  assert.equal((await call(`${home}/unit`, {
    zipCode: '01570', unitType: '52', bedroomSize: '2', voucherSize: '2', contractRent: '$1,500',
    util_1: '1', fuel_1: '1', util_4: '1',
  })).status, 303);

  const page = (await call(home)).text;
  const cell = (label) => new RegExp(`<td>${label}</td><td class="num">([^<]*)</td>`).exec(page)?.[1];
  assert.equal(cell('Total Gross Income'), '$41,627');
  assert.equal(cell('Utility Allowance'), '$261');
  assert.equal(cell('Payment Standard'), '$1,650');
  assert.equal(cell('Total Tenant Payment \\(TTP\\)'), '$1,041');
  assert.equal(cell('Total HAP'), '$609');
  assert.equal(cell('Tenant Rent to Owner'), '$891');
  assert.match(page, /Used Imputed Asset Income/);
  assert.match(page, /Last updated by: Test Staff/);

  // Voucher smaller than unit: both lookups switch to the 1-bedroom values (fixture rent-voucher-smaller-than-unit).
  await call(`${home}/unit`, { zipCode: '01570', unitType: '52', bedroomSize: '2', voucherSize: '1', contractRent: '1500', util_1: '1', fuel_1: '1', util_4: '1' });
  const smaller = (await call(home)).text;
  assert.match(smaller, /Based on Voucher Size \(SAFMR\)/);
  assert.match(smaller, /<td>Tenant Rent to Owner<\/td><td class="num">\$1,254<\/td>/);
});

test('validation: bad numbers and space-separated child support are rejected, not saved', async () => {
  const bad = await call('/clients/1/incomes', { incomeType: '2', childSupportMonths: '6', childSupportPymt: '145.00 175.50 133.75' });
  assert.equal(bad.status, 422);
  assert.match(bad.text, /one amount per line/i);
  const nan = await call('/clients/1/assets', { assetType: '2', assetValue: 'lots' });
  assert.equal(nan.status, 422);
  const two = await call('/clients/1/incomes', { incomeType: '15', fixedAmount: '100', incomeFrequency: '12', rate: '20', hours: '40', hourlyFrequency: '52' });
  assert.equal(two.status, 422);
  assert.equal(db.prepare('SELECT count(*) AS n FROM incomes').get().n, 1);
});

test('posts without the CSRF token are refused; deletes are POST only', async () => {
  const saved = csrf;
  csrf = 'wrong';
  assert.equal((await call('/clients/1/incomes/1/delete', {})).status, 403);
  csrf = saved;
  assert.equal((await call('/clients/1/incomes/1/delete')).status, 200); // GET only shows the confirmation
  assert.equal(db.prepare('SELECT count(*) AS n FROM incomes').get().n, 1);
  assert.equal((await call('/clients/1/incomes/1/delete', {})).status, 303);
  assert.equal(db.prepare('SELECT count(*) AS n FROM incomes').get().n, 0);
});

test('duplicate client copies its records', async () => {
  const r = await call('/clients/1/duplicate', {});
  assert.equal(r.location, '/clients/2?copied=1');
  assert.equal(db.prepare('SELECT count(*) AS n FROM assets WHERE clientRef = 2').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM units WHERE clientRef = 2').get().n, 1);
});

test('client list filters', async () => {
  assert.match((await call('/clients?lastName=Exam')).text, /2 clients/);
  assert.match((await call('/clients?year=2026')).text, /No clients match/);
});
