// DEVELOPMENT ONLY: creates the login and test client described in seed/dev-seed.json.
import { readFileSync } from 'node:fs';
import { openDb, insert, hashPassword } from '../src/db.js';
import { DEDUCTION_FIELDS, defaults } from '../src/schema.js';

const seed = JSON.parse(readFileSync(new URL('../seed/dev-seed.json', import.meta.url), 'utf8'));
const db = openDb();
if (db.prepare('SELECT 1 FROM users WHERE userName = ?').get(seed.user.userName)) {
  console.log('Seed user already exists; nothing to do.');
  process.exit(0);
}
const userId = insert(db, 'users', { userName: seed.user.userName, displayName: seed.user.displayName, passwordHash: hashPassword(seed.user.password) });
const clientRef = insert(db, 'clients', {
  ...seed.client, ...defaults(DEDUCTION_FIELDS), dateEntered: new Date().toISOString().slice(0, 10), staffId: userId, lastUpdatedBy: userId,
});
for (const row of seed.incomes) insert(db, 'incomes', { clientRef, ...row });
for (const row of seed.assets) insert(db, 'assets', { clientRef, ...row });
insert(db, 'units', { clientRef, ...seed.unit, utilities: JSON.stringify(seed.unit.utilities) });
console.log(`Seeded user "${seed.user.userName}" (password in seed/dev-seed.json) and client "${seed.client.clientId}".`);
