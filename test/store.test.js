// The client file, the schedule lookups, and the built HTML file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { packSchedules, makeSchedules } from '../src/schedules.js';
import { parseClientFile, serializeClientFile, newClientDoc, duplicateDoc, fileNameFor, worksheetFor, newId, FILE_APP } from '../src/store.js';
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

function sampleDoc() {
  const doc = newClientDoc({ clientId: 'A-1', lastName: "O'Test", effectiveDate: '2027-01-31', numDependent: 0 }, 'Jane Smith');
  const { client } = doc;
  client.incomes.push({ id: newId(doc), incomeType: 15, rate: 20, hours: 40, hourlyFrequency: 52 });
  client.assets.push({ id: newId(doc), assetType: 2, assetValue: 6000, annualAmount: 0 });
  client.unit = { zipCode: '01570', unitType: 52, bedroomSize: 2, voucherSize: 2, contractRent: 1500, utilities: [{ utility: 1, fuel: 1 }, { utility: 4, fuel: null }] };
  return doc;
}

test('worksheet from a client record matches the source tool', () => {
  const ws = worksheetFor(sampleDoc().client, schedules);
  assert.equal(ws.calc.grossAnnual, 41627);
  assert.equal(ws.calc.rent.utilityAllowance, 261);
  assert.equal(ws.calc.rent.paymentStandard, 1650);
  assert.equal(ws.calc.rent.tenantRentToOwner, 891);
});

test('client file: holds one client; save then open gives the same data and the same result', () => {
  const doc = sampleDoc();
  const text = serializeClientFile(doc, { userName: 'Jane Smith', appVersion: '2.0.0' });
  const file = JSON.parse(text);
  assert.equal(file.app, FILE_APP);
  assert.equal(file.formatVersion, 2);
  assert.equal(file.appVersion, '2.0.0');
  assert.equal(file.savedBy, 'Jane Smith');
  assert.equal(file.client.clientId, 'A-1');
  assert.equal('clients' in file, false);
  const opened = parseClientFile(text);
  assert.equal(opened.savedBy, 'Jane Smith');
  assert.equal(opened.doc.client.incomes[0].rate, 20);
  assert.deepEqual(parseClientFile(serializeClientFile(opened.doc)).doc, opened.doc, 'a second save and open changes nothing');
  assert.equal(worksheetFor(opened.doc.client, schedules).calc.rent.tenantRentToOwner, 891);
  assert.equal(opened.doc.nextId, 3);
});

test('client file: the sample file opens', () => {
  const { doc } = parseClientFile(read('../sample/sample-client.json'));
  assert.equal(doc.client.clientId, 'RCP TESTING 001');
  assert.equal(doc.client.incomes.length, 2);
});

test('client file: wrong files are refused with a plain message', () => {
  assert.throws(() => parseClientFile('<html>'), /not valid JSON/);
  assert.throws(() => parseClientFile('{"client":{}}'), /not a rent calculator client file/);
  assert.throws(() => parseClientFile(JSON.stringify({ app: FILE_APP, formatVersion: 2 })), /not a rent calculator client file/);
  assert.throws(() => parseClientFile(JSON.stringify({ app: FILE_APP, formatVersion: 99, client: {} })), /newer version/);
  assert.throws(() => parseClientFile(JSON.stringify({ app: FILE_APP, formatVersion: 1, clients: [{}, {}] })), /holds 2 clients/);
  assert.equal(parseClientFile(JSON.stringify({ app: FILE_APP, formatVersion: 1, clients: [{ clientId: 'OLD' }] })).doc.client.clientId, 'OLD');
});

test('client file: hand-edited values are forced to their types and ids repaired', () => {
  const { doc } = parseClientFile(JSON.stringify({
    app: FILE_APP, formatVersion: 2,
    client: { clientId: 42, numDependent: 'two', mtw: 'yes', fileAction: 99, effectiveDate: 'soon', extra: '<script>',
      incomes: [{ id: 7, rate: '20', hours: -5, incomeType: '15' }, { id: 7, fixedAmount: 5 }, 'junk'],
      unit: { zipCode: '01570', bedroomSize: '2', utilities: [{ utility: 1, fuel: 9 }, { utility: 77 }] } },
  }));
  const a = doc.client;
  assert.equal(a.clientId, '42');
  assert.equal(a.numDependent, 0);
  assert.equal(a.mtw, 1);
  assert.equal(a.fileAction, null);
  assert.equal(a.effectiveDate, null);
  assert.equal('extra' in a, false);
  assert.deepEqual(a.incomes.map((r) => [r.rate, r.hours, r.incomeType, r.fixedAmount]), [[20, null, 15, null], [null, null, null, 5]]);
  assert.deepEqual(a.unit.utilities, [{ utility: 1, fuel: null }]);
  assert.equal(a.unit.bedroomSize, 2);
  assert.notEqual(a.incomes[0].id, a.incomes[1].id, 'ids are unique');
  assert.ok(doc.nextId > Math.max(...a.incomes.map((r) => r.id)));
  assert.doesNotThrow(() => worksheetFor(a, schedules));
});

test('duplicate makes a separate copy under the new user', () => {
  const doc = sampleDoc();
  const copy = duplicateDoc(doc, 'Sam Lee');
  assert.equal(copy.client.staffName, 'Sam Lee');
  copy.client.incomes[0].rate = 1;
  assert.equal(doc.client.incomes[0].rate, 20, 'the original is untouched');
});

test('suggested file name is safe and says whose file it is', () => {
  assert.equal(fileNameFor(sampleDoc().client), 'A-1 OTest 2027-01-31.json');
  assert.equal(fileNameFor({ clientId: '../..\\x:*?', lastName: null }), '....x.json');
  assert.equal(fileNameFor({}), 'rent-calculation.json');
});

test('change log: newest entry matches package.json', () => {
  const changes = readChangelog();
  assert.equal(changes[0].version, JSON.parse(read('../package.json')).version);
  assert.ok(changes.every((c) => c.items.length > 0));
});

test(`${OUTPUT} is up to date (run "npm run build" after changing src/, data/ or CHANGELOG.md)`, () => {
  assert.equal(read(`../${OUTPUT}`), build());
});
