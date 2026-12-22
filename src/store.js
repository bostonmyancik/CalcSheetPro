// The data the tool works on, and the JSON file it is loaded from and saved to.
// Nothing here touches the page, so it runs under the tests as well.
//
// A data file looks like:
//   { app, formatVersion, appVersion, savedAt, savedBy, nextId, clients: [
//       { id, ...file details, ...global deductions, staffName, lastUpdatedByName, createdAt, updatedAt,
//         incomes: [...], assets: [...], expenses: [...], unit: { ..., utilities: [{ utility, fuel }] } | null } ] }
import { calcWorksheet } from './calc.js';
import { CLIENT_FIELDS, DEDUCTION_FIELDS, INCOME_FIELDS, ASSET_FIELDS, EXPENSE_FIELDS, UNIT_FIELDS, UTILITIES, FUELS } from './schema.js';

export const FILE_APP = 'CalcSheetPro';
export const FILE_FORMAT = 1;
export const RECORD_FIELDS = { incomes: INCOME_FIELDS, assets: ASSET_FIELDS, expenses: EXPENSE_FIELDS };
const CLIENT_ALL = [...CLIENT_FIELDS, ...DEDUCTION_FIELDS];

export const emptyStore = () => ({ nextId: 1, clients: [] });
export const newId = (store) => store.nextId++;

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

/** Read a data file. Throws an Error with a message fit to show the user. */
export function parseStore(fileText) {
  let data;
  try { data = JSON.parse(fileText); } catch { throw new Error('That file is not a rent calculator data file (it is not valid JSON).'); }
  if (!data || data.app !== FILE_APP || !Array.isArray(data.clients)) throw new Error('That file is not a rent calculator data file.');
  if (Number(data.formatVersion) > FILE_FORMAT) throw new Error('That file was saved by a newer version of the rent calculator. Open it with the newer version.');

  const seen = new Set();
  const pending = [];
  const keepId = (obj, raw) => {
    if (Number.isInteger(raw) && raw > 0 && !seen.has(raw)) { seen.add(raw); obj.id = raw; } else pending.push(obj);
    return obj;
  };
  const clients = data.clients.filter((c) => c && typeof c === 'object').map((c) => {
    const client = keepId({
      id: null, ...clean(CLIENT_ALL, c),
      staffName: text(c.staffName), lastUpdatedByName: text(c.lastUpdatedByName), createdAt: text(c.createdAt), updatedAt: text(c.updatedAt),
    }, c.id);
    for (const [kind, fields] of Object.entries(RECORD_FIELDS)) {
      client[kind] = (Array.isArray(c[kind]) ? c[kind] : []).filter((r) => r && typeof r === 'object').map((r) => keepId({ id: null, ...clean(fields, r) }, r.id));
    }
    client.unit = c.unit && typeof c.unit === 'object' ? { ...clean(UNIT_FIELDS, c.unit), utilities: cleanUtilities(c.unit.utilities) } : null;
    return client;
  });
  let nextId = Math.max(0, ...seen) + 1;
  for (const obj of pending) obj.id = nextId++;
  return { store: { nextId, clients }, savedBy: text(data.savedBy), savedAt: text(data.savedAt), appVersion: text(data.appVersion) };
}

export function serializeStore(store, { userName = null, appVersion = null, now = new Date() } = {}) {
  return JSON.stringify({
    app: FILE_APP, formatVersion: FILE_FORMAT, appVersion, savedAt: now.toISOString(), savedBy: userName,
    nextId: store.nextId, clients: store.clients,
  }, null, 2) + '\n';
}

export const findClient = (store, id) => store.clients.find((c) => c.id === id) ?? null;

export function touch(client, userName, now = new Date()) {
  client.lastUpdatedByName = userName;
  client.updatedAt = now.toISOString();
}

export function addClient(store, values, userName, now = new Date()) {
  const client = {
    id: newId(store), ...clean(CLIENT_ALL, values),
    staffName: userName, lastUpdatedByName: userName, createdAt: now.toISOString(), updatedAt: now.toISOString(),
    incomes: [], assets: [], expenses: [], unit: null,
  };
  store.clients.push(client);
  return client;
}

export function duplicateClient(store, client, userName, now = new Date()) {
  const copy = JSON.parse(JSON.stringify(client));
  copy.id = newId(store);
  for (const kind of Object.keys(RECORD_FIELDS)) for (const r of copy[kind]) r.id = newId(store);
  Object.assign(copy, { staffName: userName, lastUpdatedByName: userName, createdAt: now.toISOString(), updatedAt: now.toISOString() });
  store.clients.push(copy);
  return copy;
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
