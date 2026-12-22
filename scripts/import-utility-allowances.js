// Build data/utility-allowances.csv from the utility allowance breakdown workbook (.xlsx).
//
//   node scripts/import-utility-allowances.js <Utility_Allowance_Breakdown.xlsx> --effective YYYY-MM-DD [--out path]
//
// The workbook is one sheet of stacked tables, one per building type: a title
// row, a header row ("Code | Utility or Service | 0 BR | 1 BR | ..."), then one
// row per utility line. Lines are identified by the two-digit number that
// starts the "Utility or Service" cell (e.g. " 01: Heating - a. Natural Gas").
//
// Decisions recorded here (2026-12-22):
//   - SRO uses the 0-bedroom figure (same rule as the payment standards).
//   - A $0 cell means "not on the schedule" and is not written, so the
//     worksheet warns instead of silently counting $0. That leaves out 6 BR
//     and up everywhere, and 5 BR for Mobile Home.
//   - Heat pump (fuel 5) and trash (utility 7) are loaded; the calculator's
//     unit form was given those choices for this schedule. A line with no
//     mapping below stops the import rather than being dropped.
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { sheetRows } from './xlsx.js';

// Table title in the workbook -> unit type id in src/schema.js.
const UNIT_TYPES = [
  [/high rise/i, 9],
  [/row house/i, 15],
  [/duplex/i, 21],
  [/single family/i, 26],
  [/mobile home/i, 30],
  [/older home converted/i, 51],
  [/older multi family/i, 52],
];
// Workbook line number -> [utility id, fuel id] in src/schema.js.
// Fuels: 1 Natural Gas, 2 Oil, 3 Bottle Gas, 4 Electric, 5 Heat Pump.
const LINES = {
  '01': [1, 1], '02': [1, 3], '03': [1, 4], '04': [1, 5], '05': [1, 2],
  '07': [2, 1], '08': [2, 3], '09': [2, 4],
  11: [4, ''], 12: [12, ''],
  13: [3, 1], 14: [3, 3], 15: [3, 4], 16: [3, 5], 17: [3, 2],
  18: [5, ''], 19: [6, ''], 21: [7, ''], 22: [8, ''], 23: [10, ''],
};

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const effective = opt('--effective');
const out = opt('--out', new URL('../data/utility-allowances.csv', import.meta.url).pathname);
const [source] = args;
if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(effective ?? '')) {
  console.error('Usage: node scripts/import-utility-allowances.js <workbook.xlsx> --effective YYYY-MM-DD [--out path]');
  process.exit(1);
}

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const rows = [];        // [unitType, bedrooms, utility, fuel, amount]
const seen = new Set();
const tables = [];
let table = null;       // { title, unitType, sizes: [[bedrooms, columnIndex]] }

for (const raw of sheetRows(source)) {
  const cells = raw.map(clean);
  const filled = cells.filter(Boolean);
  if (filled.length === 0) continue;
  if (filled.length === 1 && cells[0]) {            // table title
    const match = UNIT_TYPES.find(([re]) => re.test(cells[0]));
    if (!match) throw new Error(`Unrecognised table "${cells[0]}".`);
    if (tables.some((t) => t.unitType === match[1])) throw new Error(`Two tables map to the same unit type: "${cells[0]}".`);
    table = { title: cells[0], unitType: match[1], sizes: null, count: 0 };
    tables.push(table);
    continue;
  }
  if (!table) throw new Error(`Data before the first table title: ${filled.join(' | ')}`);
  if (cells[0] === 'Code') {                        // header row
    table.sizes = cells.flatMap((c, i) => (/^(\d+) BR$/.test(c) ? [[Number(c.split(' ')[0]), i]] : []));
    if (!table.sizes.length) throw new Error(`"${table.title}": no bedroom columns in the header row.`);
    continue;
  }
  if (!table.sizes) throw new Error(`"${table.title}": data row before its header row.`);
  const line = /^(\d\d):/.exec(cells[1])?.[1];
  if (!line) throw new Error(`"${table.title}": cannot read a line number from "${cells[1]}".`);
  const target = LINES[line] ?? LINES[Number(line)];
  if (!target) throw new Error(`"${table.title}": line ${line} ("${cells[1]}") has no mapping to a calculator utility.`);
  const [utility, fuel] = target;
  for (const [bedrooms, i] of table.sizes) {
    if (!/^\d+$/.test(cells[i])) throw new Error(`"${table.title}", "${cells[1]}", ${bedrooms} BR: "${cells[i]}" is not a whole-dollar amount.`);
    const amount = Number(cells[i]);
    if (amount === 0) continue;
    const key = `${table.unitType}|${bedrooms}|${utility}|${fuel}`;
    if (seen.has(key)) throw new Error(`"${table.title}": "${cells[1]}" appears twice.`);
    seen.add(key);
    if (bedrooms === 0) rows.push([table.unitType, -1, utility, fuel, amount]);
    rows.push([table.unitType, bedrooms, utility, fuel, amount]);
    table.count++;
  }
}
const missing = UNIT_TYPES.filter(([, id]) => !tables.some((t) => t.unitType === id)).map(([re]) => re.source);
if (missing.length) throw new Error(`No table found for: ${missing.join(', ')}`);

const lines = [
  '# Utility allowances, by unit type, bedroom size, utility and fuel. Generated file: re-run the importer rather than editing by hand.',
  `# Source: ${basename(source)}.`,
  '# unit_type: 9 High Rise, 15 Row House/Town House/Garden, 21 Duplex/2-3 Family, 26 Single Family,',
  '#            30 Mobile Home, 51 Older Home Converted (Semi-Detached), 52 Older Multi Family (Low Rise)',
  '# bedrooms:  -1 = SRO (uses the 0-bedroom figure), 0 and up. Sizes the source shows as $0 are not loaded.',
  '# utility:   1 Heating, 2 Cooking, 3 Water Heating, 4 Electric, 5 Water, 6 Sewer, 7 Trash, 8 Range, 10 Refrigerator, 12 Air Conditioning',
  '# fuel:      1 Natural Gas, 2 Oil, 3 Bottle Gas, 4 Electric, 5 Heat Pump (blank for utilities with no fuel choice)',
  'effective_date,unit_type,bedrooms,utility,fuel,amount',
  ...rows.map((r) => `${effective},${r.join(',')}`),
];
writeFileSync(out, lines.join('\n') + '\n');
console.log(`Wrote ${rows.length} rows effective ${effective} to ${out}`);
for (const t of tables) console.log(`  unit type ${t.unitType}: "${t.title}", ${t.count} amounts`);
