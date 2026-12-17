// Payment standard and utility allowance schedules (spec 3.5), loaded from CSV.
// Each row carries an effective date; a lookup uses the newest row for its key
// that is effective on or before the client's Effective Date of Action.
// (Which client date selects the version is UNKNOWN in the spec; this is assumed.)
import { readFileSync, existsSync } from 'node:fs';

function readCsv(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .slice(1) // header row
    .map((l) => l.split(',').map((c) => c.trim()));
}

export function loadSchedules(dir = process.env.SCHEDULE_DIR ?? new URL('../data/', import.meta.url).pathname) {
  const ps = new Map();
  const ua = new Map();
  const add = (map, key, effective, amount) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ effective, amount: Number(amount) });
  };
  for (const [effective, zip, bedrooms, amount] of readCsv(`${dir}/payment-standards.csv`)) {
    add(ps, `${zip}|${Number(bedrooms)}`, effective, amount);
  }
  for (const [effective, unitType, bedrooms, utility, fuel, amount] of readCsv(`${dir}/utility-allowances.csv`)) {
    add(ua, `${Number(unitType)}|${Number(bedrooms)}|${Number(utility)}|${fuel ? Number(fuel) : ''}`, effective, amount);
  }
  const pick = (rows, date) => {
    if (!rows) return null;
    const usable = rows.filter((r) => !date || r.effective <= date).sort((a, b) => (a.effective < b.effective ? 1 : -1));
    return usable.length ? usable[0].amount : null;
  };
  return {
    paymentStandard: (zip, size, date) => pick(ps.get(`${zip}|${Number(size)}`), date),
    utilityAllowance: (unitType, size, utility, fuel, date) => pick(ua.get(`${Number(unitType)}|${Number(size)}|${Number(utility)}|${fuel ?? ''}`), date),
    counts: { paymentStandards: ps.size, utilityAllowances: ua.size },
  };
}
