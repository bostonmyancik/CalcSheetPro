// Builds rent-calculator.html: the whole tool (screens, calculation, styles,
// schedules, version and change log) in one file with nothing to install.
//
//   npm run build
//
// The modules in src/ are joined into one script. Each becomes a function that
// returns what it exports, so names in one module cannot clash with another.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { packSchedules } from '../src/schedules.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const MODULES = ['calc', 'schema', 'schedules', 'store', 'views', 'report', 'app']; // each after the modules it imports
export const OUTPUT = 'rent-calculator.html';

/** CHANGELOG.md as [{ version, date, items }], newest first. */
export function readChangelog(text = read('CHANGELOG.md')) {
  const changes = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})\s*$/.exec(line);
    if (head) changes.push({ version: head[1], date: head[2], items: [] });
    else if (/^## /.test(line)) throw new Error(`CHANGELOG.md: heading must look like "## 1.2.3 - 2027-01-31": ${line}`);
    else if (changes.length && line.startsWith('- ')) changes.at(-1).items.push(line.slice(2).trim());
  }
  return changes;
}

function bundleModule(name) {
  const exported = [];
  const body = read(`src/${name}.js`)
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*'\.\/(\w+)\.js';[ \t]*$/gm, (_, names, from) => `const {${names}} = __m.${from};`)
    .replace(/^export\s+(const|function|class)\s+(\w+)/gm, (_, kind, id) => { exported.push(id); return `${kind} ${id}`; });
  if (/^\s*(import|export)\b/m.test(body)) throw new Error(`src/${name}.js: an import or export the build does not understand.`);
  return `// ---- ${name}.js ----\n__m.${name} = (() => {\n${body}\nreturn { ${exported.join(', ')} };\n})();\n`;
}

const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

export function build() {
  const version = JSON.parse(read('package.json')).version;
  const changes = readChangelog();
  if (!changes.length || changes[0].version !== version) {
    throw new Error(`package.json is version ${version} but the newest entry in CHANGELOG.md is ${changes[0]?.version ?? 'missing'}. Add a "## ${version} - <date>" entry describing what changed.`);
  }
  if (changes.some((c) => c.items.length === 0)) throw new Error('CHANGELOG.md: every version needs at least one "- " line.');

  const schedules = packSchedules(read('data/payment-standards.csv'), read('data/utility-allowances.csv'));
  const js = `\n'use strict';\n(() => {\nconst BUILD = ${json({ version, date: changes[0].date, changes })};\nconst SCHEDULE_DATA = ${json(schedules)};\nconst __m = {};\n${MODULES.map(bundleModule).join('')}})();\n`;
  const css = `\n${read('src/app.css')}`;
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('The script or styles contain a closing tag that would break the page.');

  const csp = `default-src 'none'; script-src ${sha(js)}; style-src ${sha(css)}; base-uri 'none'; form-action 'none'`;
  const parts = { CSP: csp, CSS: css, JS: js };
  return read('src/page.html').replace(/\{\{(CSP|CSS|JS)\}\}/g, (_, key) => parts[key]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const page = build();
  writeFileSync(new URL(OUTPUT, root), page);
  console.log(`Wrote ${OUTPUT} (${Math.round(page.length / 1024)} KB), version ${JSON.parse(read('package.json')).version}.`);
}
