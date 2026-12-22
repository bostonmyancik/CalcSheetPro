// The data file, the schedule lookups, and the built HTML file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { packSchedules, makeSchedules } from '../src/schedules.js';
import { emptyStore, parseStore, serializeStore, addClient, duplicateClient, worksheetFor, newId, FILE_APP } from '../src/store.js';
import { build, readChangelog, OUTPUT } from '../scripts/build.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const schedules = makeSchedules(packSchedules(read('./schedules/payment-standards.csv'), read('./schedules/utility-allowances.csv')));

test('schedules: newest row effective on or before the date', () => {
  assert.equal(schedules.paymentStandard('01570', 2, '2027-01-31'), 1650);
  assert.equal(schedules.paymentStandard('01570', 1, '2027-01-31'), 1287);
  assert.equal(schedules.paymentStandard('01570', 2, '2026-12-31'), null, 'before the effective date');
  assert.equal(schedules.paymentStandard('01570', 5, '2027-01-31'), null, 'size not loaded');
  assert.equal(schedules.utilityAllowance(52, 2, 1, 1, '2027-01-31'), 132);
  assert.equal(schedules.utilityAllowance(52, 2, 4, null, '2027-01-31'), 129);
  const two = makeSchedules(packSchedules('h\n2026-01-01,01570,2,1500\n2027-01-01,01570,2,1650\n', ''));
  assert.equal(two.paymentStandard('01570', 2, '2026-06-30'), 1500);
  assert.equal(two.paymentStandard('01570', 2, '2027-06-30'), 1650);
});

test('the live schedule in data/ packs and looks up', () => {
  const live = makeSchedules(packSchedules(read('../data/payment-standards.csv'), read('../data/utility-allowances.csv')));
  assert.equal(live.paymentStandard('01570', 2, '2027-01-31'), 1860);
  assert.equal(live.paymentStandard('01570', -1, '2027-01-31'), live.paymentStandard('01570', 0, '2027-01-31'));
  assert.equal(live.summary.paymentStandards[0].zips, 635);
});

function sampleStore() {
  const store = emptyStore();
  const client = addClient(store, { clientId: 'A-1', lastName: 'Test', effectiveDate: '2027-01-31', numDependent: 0 }, 'Jane Smith');
  client.incomes.push({ id: newId(store), incomeType: 15, rate: 20, hours: 40, hourlyFrequency: 52 });
  client.assets.push({ id: newId(store), assetType: 2, assetValue: 6000, annualAmount: 0 });
  client.unit = { zipCode: '01570', unitType: 52, bedroomSize: 2, voucherSize: 2, contractRent: 1500, utilities: [{ utility: 1, fuel: 1 }, { utility: 4, fuel: null }] };
  return { store, client };
}

test('worksheet from a client record matches the source tool', () => {
  const { client } = sampleStore();
  const ws = worksheetFor(client, schedules);
  assert.equal(ws.calc.grossAnnual, 41627);
  assert.equal(ws.calc.rent.utilityAllowance, 261);
  assert.equal(ws.calc.rent.paymentStandard, 1650);
  assert.equal(ws.calc.rent.tenantRentToOwner, 891);
});

test('data file: save then open gives the same data and the same result', () => {
  const { store, client } = sampleStore();
  const text = serializeStore(store, { userName: 'Jane Smith', appVersion: '2.0.0' });
  const file = JSON.parse(text);
  assert.equal(file.app, FILE_APP);
  assert.equal(file.appVersion, '2.0.0');
  assert.equal(file.savedBy, 'Jane Smith');
  const opened = parseStore(text);
  assert.deepEqual(opened.store.clients[0].incomes[0], { id: 2, householdMember: null, incomeType: 15, excluded: 0, notes: null, ...opened.store.clients[0].incomes[0], rate: 20, hours: 40, hourlyFrequency: 52 });
  assert.deepEqual(parseStore(serializeStore(opened.store)).store, opened.store, 'a second save and open changes nothing');
  assert.equal(opened.savedBy, 'Jane Smith');
  assert.equal(worksheetFor(opened.store.clients[0], schedules).calc.rent.tenantRentToOwner, worksheetFor(client, schedules).calc.rent.tenantRentToOwner);
});

test('data file: the sample file opens', () => {
  const { store } = parseStore(read('../sample/sample-data.json'));
  assert.equal(store.clients.length, 1);
  assert.equal(store.clients[0].incomes.length, 2);
});

test('data file: wrong files are refused with a plain message', () => {
  assert.throws(() => parseStore('<html>'), /not valid JSON/);
  assert.throws(() => parseStore('{"clients":[]}'), /not a rent calculator data file/);
  assert.throws(() => parseStore(JSON.stringify({ app: FILE_APP, formatVersion: 99, clients: [] })), /newer version/);
});

test('data file: hand-edited values are forced to their types and ids repaired', () => {
  const { store } = parseStore(JSON.stringify({
    app: FILE_APP, formatVersion: 1,
    clients: [
      { id: 7, clientId: 42, numDependent: 'two', mtw: 'yes', fileAction: 99, effectiveDate: 'soon', extra: '<script>',
        incomes: [{ id: 7, rate: '20', hours: -5, incomeType: '15' }, 'junk'], unit: { zipCode: '01570', bedroomSize: '2', utilities: [{ utility: 1, fuel: 9 }, { utility: 77 }] } },
      { id: 7, clientId: 'B' },
    ],
  }));
  const [a, b] = store.clients;
  assert.equal(a.clientId, '42');
  assert.equal(a.numDependent, 0);
  assert.equal(a.mtw, 1);
  assert.equal(a.fileAction, null);
  assert.equal(a.effectiveDate, null);
  assert.equal('extra' in a, false);
  assert.deepEqual(a.incomes.map((r) => [r.rate, r.hours, r.incomeType]), [[20, null, 15]]);
  assert.deepEqual(a.unit.utilities, [{ utility: 1, fuel: null }]);
  assert.equal(a.unit.bedroomSize, 2);
  const ids = [a.id, b.id, a.incomes[0].id];
  assert.equal(new Set(ids).size, 3, 'ids are unique');
  assert.ok(store.nextId > Math.max(...ids));
  assert.doesNotThrow(() => worksheetFor(a, schedules));
});

test('duplicate client copies the records under new ids', () => {
  const { store, client } = sampleStore();
  const copy = duplicateClient(store, client, 'Sam Lee');
  assert.notEqual(copy.id, client.id);
  assert.notEqual(copy.incomes[0].id, client.incomes[0].id);
  assert.equal(copy.staffName, 'Sam Lee');
  copy.incomes[0].rate = 1;
  assert.equal(client.incomes[0].rate, 20, 'the original is untouched');
});

test('change log: newest entry matches package.json', () => {
  const changes = readChangelog();
  assert.equal(changes[0].version, JSON.parse(read('../package.json')).version);
  assert.ok(changes.every((c) => c.items.length > 0));
});

test(`${OUTPUT} is up to date (run "npm run build" after changing src/, data/ or CHANGELOG.md)`, () => {
  assert.equal(read(`../${OUTPUT}`), build());
});
