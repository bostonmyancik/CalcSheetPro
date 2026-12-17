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
// No dependencies: an .xlsx is a zip of XML files, read here with zlib.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { basename } from 'node:path';

function unzip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Not a zip/xlsx file.');
  const files = new Map();
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip directory.');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files.set(name, () => (method === 0 ? data : inflateRawSync(data)).toString('utf8'));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

const unescape = (s) => s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, n, dec, hex) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n.toLowerCase()]);
const text = (xml) => [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('');
const colIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function* sheetRows(files) {
  const shared = files.has('xl/sharedStrings.xml')
    ? [...files.get('xl/sharedStrings.xml')().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => text(m[1]))
    : [];
  const sheet = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheet) throw new Error('No worksheet found in the workbook.');
  for (const row of files.get(sheet)().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const out = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]);
      const type = /\bt="(\w+)"/.exec(c[1])?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1];
      out[colIndex(ref[1])] = type === 'inlineStr' ? text(c[2]) : v === undefined ? null : type === 's' ? shared[Number(v)] : unescape(v);
    }
    yield out;
  }
}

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
const rows = sheetRows(unzip(readFileSync(source)));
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
