// Build data/payment-standards.csv from HUD's Small Area FMR workbook (.xlsx).
//
//   node scripts/import-safmr.js <FYxx_safmrs.xlsx> --effective YYYY-MM-DD [--column 100|90|110] [--out path]
//
// Decisions recorded here (2026-12-17):
//   - Payment standard = 100% of SAFMR unless --column says otherwise.
//   - SRO uses the 0-bedroom figure.
//   - 5, 6 and 7 bedrooms are NOT written; the workbook stops at 4 and the
//     larger sizes are unverified. Those units show "could not be retrieved".
//   - Only Massachusetts zips (01001 through 02791) are kept.
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { sheetRows } from './xlsx.js';

// ---------- arguments ----------
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const effective = opt('--effective');
const column = opt('--column', '100');
const out = opt('--out', new URL('../data/payment-standards.csv', import.meta.url).pathname);
const [source] = args;
if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(effective ?? '') || !['90', '100', '110'].includes(column)) {
  console.error('Usage: node scripts/import-safmr.js <safmrs.xlsx> --effective YYYY-MM-DD [--column 100|90|110] [--out path]');
  process.exit(1);
}

// ---------- read ----------
const rows = sheetRows(source);
const header = rows.next().value.map((h) => String(h ?? '').replace(/\s+/g, ' ').trim());
const find = (label) => {
  const i = header.indexOf(label);
  if (i < 0) throw new Error(`Column "${label}" not found. Columns are: ${header.join(' | ')}`);
  return i;
};
const zipCol = find('ZIP Code');
const sizeCols = [0, 1, 2, 3, 4].map((br) => [br, find(column === '100' ? `SAFMR ${br}BR` : `SAFMR ${br}BR - ${column}% Payment Standard`)]);

const byZip = new Map();
for (const row of rows) {
  const zip = row[zipCol];
  if (!zip || zip < '01001' || zip > '02791') continue;
  if (!/^\d{5}$/.test(zip)) throw new Error(`Unexpected zip code "${zip}".`);
  const amounts = sizeCols.map(([, i]) => {
    if (!/^\d+$/.test(row[i] ?? '')) throw new Error(`Zip ${zip}: "${row[i]}" is not a whole-dollar amount.`);
    return Number(row[i]);
  });
  // HUD lists a zip once per FMR area it touches. Those rows must agree.
  const seen = byZip.get(zip);
  if (seen && seen.join() !== amounts.join()) throw new Error(`Zip ${zip} appears more than once with different amounts.`);
  byZip.set(zip, amounts);
}
if (byZip.size === 0) throw new Error('No Massachusetts zip codes (01001 to 02791) found.');

// ---------- write ----------
const lines = [
  '# Payment standards by zip code and bedroom size. Generated file: re-run the importer rather than editing by hand.',
  `# Source: ${basename(source)} (HUD Small Area FMRs), column: ${column === '100' ? 'SAFMR (100%)' : `${column}% Payment Standard`}.`,
  '# bedrooms: -1 = SRO (uses the 0-bedroom figure), 0 through 4. Sizes 5 to 7 are not loaded (unverified).',
  `# ${byZip.size} Massachusetts zip codes.`,
  'effective_date,zip,bedrooms,amount',
];
for (const zip of [...byZip.keys()].sort()) {
  const amounts = byZip.get(zip);
  lines.push(`${effective},${zip},-1,${amounts[0]}`);
  sizeCols.forEach(([br], i) => lines.push(`${effective},${zip},${br},${amounts[i]}`));
}
writeFileSync(out, lines.join('\n') + '\n');
console.log(`Wrote ${byZip.size} zip codes (${lines.length - 5} rows) effective ${effective} to ${out}`);
