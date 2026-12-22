// The data the tool works on, and the JSON file it is loaded from and saved to.
// Nothing here touches the page, so it runs under the tests as well.
//
// Each client has their own data file:
//   { app, formatVersion, appVersion, savedAt, savedBy, nextId, client:
//       { ...file details, ...global deductions, staffName, lastUpdatedByName, createdAt, updatedAt,
//         incomes: [...], assets: [...], expenses: [...], unit: { ..., utilities: [{ utility, fuel }] } | null } }
// In the page the open file is a "doc": { nextId, client }. nextId numbers the income, asset and expense records.
import { calcWorksheet } from './calc.js';
import { CLIENT_FIELDS, DEDUCTION_FIELDS, INCOME_FIELDS, ASSET_FIELDS, EXPENSE_FIELDS, UNIT_FIELDS, UTILITIES, FUELS } from './schema.js';

export const FILE_APP = 'CalcSheetPro';
export const FILE_FORMAT = 2;
export const RECORD_FIELDS = { incomes: INCOME_FIELDS, assets: ASSET_FIELDS, expenses: EXPENSE_FIELDS };
const CLIENT_ALL = [...CLIENT_FIELDS, ...DEDUCTION_FIELDS];

export const newId = (doc) => doc.nextId++;

/** Keep only the known fields of a record, each forced to its type. A file edited by hand cannot break the calculation. */
export function clean(fields, src) {
  const out = {};
  for (const f of fields) {
    const v = src?.[f.name];
    const blank = v === null || v === undefined || v === '';
    if (f.type === 'bool') out[f.name] = v && v !== '0' ? 1 : 0;
    else if (f.type === 'int' || f.type === 'money' || f.type === 'decimal') {
      const num = blank ? NaN : Number(v);
      const ok = Number.isFinite(num) && num >= 0 && (f.type !== 'int' || Number.isInteger(num));
      out[f.name] = ok ? num : f.default ?? null;
    } else if (f.type === 'enum') {
      out[f.name] = f.options.find(([val]) => String(val) === String(v))?.[0] ?? f.default ?? null;
    } else if (f.type === 'date') {
      out[f.name] = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null;
    } else out[f.name] = blank ? null : String(v).slice(0, 4000);
  }
  return out;
}

const text = (v) => (v === null || v === undefined ? null : String(v).slice(0, 200));

function cleanUtilities(list) {
  const out = [];
  for (const u of UTILITIES) {
    const sel = (Array.isArray(list) ? list : []).find((x) => Number(x?.utility) === u.id);
    if (sel) out.push({ utility: u.id, fuel: u.fuels.includes(Number(sel.fuel)) ? Number(sel.fuel) : null });
  }
  return out;
}

/** Read a client's data file. Throws an Error with a message fit to show the user. */
export function parseClientFile(fileText) {
  let data;
  try { data = JSON.parse(fileText); } catch { throw new Error('That file is not a rent calculator client file (it is not valid JSON).'); }
  if (!data || data.app !== FILE_APP) throw new Error('That file is not a rent calculator client file.');
  if (Number(data.formatVersion) > FILE_FORMAT) throw new Error('That file was saved by a newer version of the rent calculator. Open it with the newer version.');
  let c = data.client;
  if (Array.isArray(data.clients)) { // format 1 kept a list of clients in one file
    if (data.clients.length !== 1) throw new Error(`That file is in the earlier format and holds ${data.clients.length} clients. Each client now has their own file.`);
    [c] = data.clients;
  }
  if (!c || typeof c !== 'object') throw new Error('That file is not a rent calculator client file.');

  const seen = new Set();
  const pending = [];
  const client = {
    ...clean(CLIENT_ALL, c),
    staffName: text(c.staffName), lastUpdatedByName: text(c.lastUpdatedByName), createdAt: text(c.createdAt), updatedAt: text(c.updatedAt),
  };
  for (const [kind, fields] of Object.entries(RECORD_FIELDS)) {
    client[kind] = (Array.isArray(c[kind]) ? c[kind] : []).filter((r) => r && typeof r === 'object').map((r) => {
      const record = { id: null, ...clean(fields, r) };
      if (Number.isInteger(r.id) && r.id > 0 && !seen.has(r.id)) { seen.add(r.id); record.id = r.id; } else pending.push(record);
      return record;
    });
  }
  client.unit = c.unit && typeof c.unit === 'object' ? { ...clean(UNIT_FIELDS, c.unit), utilities: cleanUtilities(c.unit.utilities) } : null;
  let nextId = Math.max(0, ...seen) + 1;
  for (const record of pending) record.id = nextId++;
  return { doc: { nextId, client }, savedBy: text(data.savedBy), savedAt: text(data.savedAt), appVersion: text(data.appVersion) };
}

export function serializeClientFile(doc, { userName = null, appVersion = null, now = new Date() } = {}) {
  return JSON.stringify({
    app: FILE_APP, formatVersion: FILE_FORMAT, appVersion, savedAt: now.toISOString(), savedBy: userName,
    nextId: doc.nextId, client: doc.client,
  }, null, 2) + '\n';
}

export function touch(client, userName, now = new Date()) {
  client.lastUpdatedByName = userName;
  client.updatedAt = now.toISOString();
}

export function newClientDoc(values, userName, now = new Date()) {
  return { nextId: 1, client: {
    ...clean(CLIENT_ALL, values),
    staffName: userName, lastUpdatedByName: userName, createdAt: now.toISOString(), updatedAt: now.toISOString(),
    incomes: [], assets: [], expenses: [], unit: null,
  } };
}

/** A separate copy of a client, to be saved as its own file. */
export function duplicateDoc(doc, userName, now = new Date()) {
  const copy = JSON.parse(JSON.stringify(doc));
  Object.assign(copy.client, { staffName: userName, lastUpdatedByName: userName, createdAt: now.toISOString(), updatedAt: now.toISOString() });
  return copy;
}

/** A file name to suggest for a client, such as "A-100 Smith 2027-01-31.json". */
export function fileNameFor(client) {
  const name = [client.clientId, client.lastName, client.effectiveDate].filter(Boolean).join(' ')
    .replace(/[^\w .-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${name || 'rent-calculation'}.json`;
}

/** Everything the client page and the report need: the records plus the calculation, with the schedule lookups done. */
export function worksheetFor(client, schedules) {
  const byId = (a, b) => a.id - b.id;
  const incomes = [...client.incomes].sort(byId);
  const assets = [...client.assets].sort(byId);
  const expenses = [...client.expenses].sort(byId).reverse(); // newest first, as the source tool lists them
  const unit = client.unit;

  let utilityLines = [];
  let paymentStandard = null;
  let effectiveSize = null;
  if (unit) {
    effectiveSize = Math.min(unit.bedroomSize, unit.voucherSize); // 3.5 effectiveSize
    const date = client.effectiveDate;
    utilityLines = unit.utilities.map(({ utility, fuel }) => {
      const def = UTILITIES.find((u) => u.id === utility);
      return {
        label: fuel ? `${def?.label} - ${FUELS[fuel]}` : def?.label,
        amount: schedules.utilityAllowance(unit.unitType, effectiveSize, utility, fuel, date),
      };
    });
    paymentStandard = schedules.paymentStandard(unit.zipCode, effectiveSize, date);
  }
  const calc = calcWorksheet({ client, incomes, assets, expenses, unit, utilityLines, paymentStandard });
  return { client, incomes, assets, expenses, unit, effectiveSize, paymentStandard, calc };
}
