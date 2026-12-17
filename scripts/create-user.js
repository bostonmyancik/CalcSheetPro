// Create a staff login, or reset the password of an existing one.
//   npm run create-user -- <username> "<Display Name>"
// The password is read from the terminal (or from stdin when piped).
import { createInterface } from 'node:readline/promises';
import { openDb, insert, update, hashPassword } from '../src/db.js';

const [userName, displayName] = process.argv.slice(2);
if (!userName || !/^[\w.@-]{3,64}$/.test(userName)) {
  console.error('Usage: npm run create-user -- <username> "<Display Name>"');
  process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stderr });
const password = (await rl.question('Password (10+ characters): ')).trim();
rl.close();
if (password.length < 10) { console.error('Password must be at least 10 characters.'); process.exit(1); }

const db = openDb();
const existing = db.prepare('SELECT id FROM users WHERE userName = ?').get(userName);
if (existing) {
  update(db, 'users', { id: existing.id }, { passwordHash: hashPassword(password), ...(displayName ? { displayName } : {}) });
  db.prepare('DELETE FROM sessions WHERE userId = ?').run(existing.id);
  console.log(`Password reset for ${userName}.`);
} else {
  insert(db, 'users', { userName, displayName: displayName ?? userName, passwordHash: hashPassword(password) });
  console.log(`Created user ${userName}.`);
}
