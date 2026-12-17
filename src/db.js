import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { CLIENT_FIELDS, DEDUCTION_FIELDS, INCOME_FIELDS, ASSET_FIELDS, EXPENSE_FIELDS, UNIT_FIELDS, sqlType } from './schema.js';

const cols = (fields) => fields.map((f) => `"${f.name}" ${sqlType(f)}`).join(',\n  ');

export function openDb(path = process.env.DB_PATH ?? new URL('../data/rent.db', import.meta.url).pathname) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, userName TEXT NOT NULL UNIQUE, displayName TEXT NOT NULL, passwordHash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, expiresAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  ${cols(CLIENT_FIELDS)},
  ${cols(DEDUCTION_FIELDS)},
  staffId INTEGER REFERENCES users(id), lastUpdatedBy INTEGER REFERENCES users(id),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')), updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS incomes (
  id INTEGER PRIMARY KEY, clientRef INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  ${cols(INCOME_FIELDS)}
);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY, clientRef INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  ${cols(ASSET_FIELDS)}
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, clientRef INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  ${cols(EXPENSE_FIELDS)}
);
CREATE TABLE IF NOT EXISTS units (
  clientRef INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  ${cols(UNIT_FIELDS)},
  utilities TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS incomes_client ON incomes(clientRef);
CREATE INDEX IF NOT EXISTS assets_client ON assets(clientRef);
CREATE INDEX IF NOT EXISTS expenses_client ON expenses(clientRef);
`);
  return db;
}

// Column names below always come from the field definitions, never from user input.
export function insert(db, table, obj) {
  const keys = Object.keys(obj);
  const sql = `INSERT INTO ${table} (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  return Number(db.prepare(sql).run(...keys.map((k) => obj[k] ?? null)).lastInsertRowid);
}

export function update(db, table, where, obj) {
  const keys = Object.keys(obj);
  const wk = Object.keys(where);
  const sql = `UPDATE ${table} SET ${keys.map((k) => `"${k}" = ?`).join(', ')} WHERE ${wk.map((k) => `"${k}" = ?`).join(' AND ')}`;
  return db.prepare(sql).run(...keys.map((k) => obj[k] ?? null), ...wk.map((k) => where[k])).changes;
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), expected.length), expected);
}
