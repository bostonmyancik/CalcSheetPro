// Payment standard and utility allowance schedules (spec 3.5).
// The CSVs in data/ are packed into the HTML file when it is built. Each row
// carries an effective date; a lookup uses the newest row for its key that is
// effective on or before the client's Effective Date of Action.
// (Which client date selects the version is UNKNOWN in the spec; this is assumed.)

export function parseCsv(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .slice(1) // header row
    .map((l) => l.split(',').map((c) => c.trim()));
}

/**
 * Pack the two CSVs into the form embedded in the HTML file:
 *   paymentStandards:  [{ effective, sizes: [-1, 0, ...], zips: { '01001': [amount per size or null] } }]
 *   utilityAllowances: [[effective, unitType, bedrooms, utility, fuel|null, amount]]
 */
export function packSchedules(paymentStandardsCsv, utilityAllowancesCsv) {
  const byDate = new Map();
  for (const [effective, zip, bedrooms, amount] of parseCsv(paymentStandardsCsv)) {
    if (!byDate.has(effective)) byDate.set(effective, new Map());
    const zips = byDate.get(effective);
    if (!zips.has(zip)) zips.set(zip, new Map());
    zips.get(zip).set(Number(bedrooms), Number(amount));
  }
  const paymentStandards = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([effective, zips]) => {
    const sizes = [...new Set([...zips.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
    const out = {};
    for (const [zip, m] of [...zips.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) out[zip] = sizes.map((s) => m.get(s) ?? null);
    return { effective, sizes, zips: out };
  });
  const utilityAllowances = parseCsv(utilityAllowancesCsv).map(([effective, unitType, bedrooms, utility, fuel, amount]) =>
    [effective, Number(unitType), Number(bedrooms), Number(utility), fuel ? Number(fuel) : null, Number(amount)]);
  return { paymentStandards, utilityAllowances };
}

export function makeSchedules(data) {
  const ps = new Map();
  const ua = new Map();
  const add = (map, key, effective, amount) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ effective, amount });
  };
  for (const { effective, sizes, zips } of data.paymentStandards ?? []) {
    for (const [zip, amounts] of Object.entries(zips)) {
      sizes.forEach((size, i) => { if (amounts[i] !== null && amounts[i] !== undefined) add(ps, `${zip}|${size}`, effective, amounts[i]); });
    }
  }
  for (const [effective, unitType, bedrooms, utility, fuel, amount] of data.utilityAllowances ?? []) {
    add(ua, `${unitType}|${bedrooms}|${utility}|${fuel ?? ''}`, effective, amount);
  }
  const pick = (rows, date) => {
    if (!rows) return null;
    const usable = rows.filter((r) => !date || r.effective <= date).sort((a, b) => (a.effective < b.effective ? 1 : -1));
    return usable.length ? usable[0].amount : null;
  };
  const dates = (rows) => [...new Set(rows)].sort();
  return {
    paymentStandard: (zip, size, date) => pick(ps.get(`${zip}|${Number(size)}`), date),
    utilityAllowance: (unitType, size, utility, fuel, date) => pick(ua.get(`${Number(unitType)}|${Number(size)}|${Number(utility)}|${fuel ?? ''}`), date),
    counts: { paymentStandards: ps.size, utilityAllowances: ua.size },
    summary: {
      paymentStandards: (data.paymentStandards ?? []).map((p) => ({ effective: p.effective, zips: Object.keys(p.zips).length, sizes: p.sizes })),
      utilityAllowances: { rows: (data.utilityAllowances ?? []).length, effective: dates((data.utilityAllowances ?? []).map((r) => r[0])) },
    },
  };
}
