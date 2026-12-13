import { pool } from './db.js';

// Express 4 does not catch rejected promises from async handlers,
// so every async route is wrapped to forward errors to the error middleware.
export const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// Reads the allowed values of an ENUM column straight from the database,
// so the UI never hard-codes things like subscription statuses.
// Table/column names are passed as bound parameters (INFORMATION_SCHEMA is just data).
export async function enumValues(table, column) {
  const [rows] = await pool.execute(
    `SELECT COLUMN_TYPE AS column_type
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (!rows.length) return [];
  return [...rows[0].column_type.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

// Same as enumValues but remembers the answer (ENUM definitions only change when the schema does)
const enumCache = new Map();
export async function enumValuesCached(table, column) {
  const key = `${table}.${column}`;
  if (!enumCache.has(key)) enumCache.set(key, await enumValues(table, column));
  return enumCache.get(key);
}
