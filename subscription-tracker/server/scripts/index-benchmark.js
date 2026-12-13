// Index demo: runs each real report query twice, once normally and once with the secondary
// indexes ignored (IGNORE INDEX = what the database would do without them), and prints
// which index MySQL picked, how many rows it had to examine and the average run time.
//
//   npm run seed:bulk       (needs ~100,000 rows or the difference is too small to see)
//   npm run demo:indexes    (optional: node scripts/index-benchmark.js bulk7@example.com)
//
// The SQL below is copied from the route files named in each entry's `where` field.

import 'dotenv/config';
import { pool } from '../db.js';

const email = process.argv[2] || 'bulk1@example.com';
const [[u]] = await pool.query('SELECT user_id FROM users WHERE email = ?', [email]);
if (!u) { console.error(`No user ${email}. Run npm run seed:bulk first.`); process.exit(1); }
const RUNS = 30;

// Every non-primary index that currently exists on subscriptions (read from the database, so this
// keeps working when indexes are added or removed). Ignoring them all simulates "no indexes".
const [idxRows] = await pool.query(
  `SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscriptions' AND INDEX_NAME <> 'PRIMARY'`
);
const S_IDX = idxRows.map((r) => r.name).join(', ');
const JOINS = `JOIN categories c ON c.category_id = s.category_id
               JOIN billing_cycles b ON b.cycle_id = s.cycle_id
               LEFT JOIN payment_methods pm ON pm.method_id = s.method_id`;
const COLS = `s.subscription_id, s.service_name, s.price, s.next_renewal_date, s.status, c.name AS category, b.name AS cycle, pm.label AS payment_method`;

// `{S}` is replaced by "" (use indexes) or "IGNORE INDEX (...)" (simulate no indexes)
const tests = [
  { name: 'Main report, default sort (user + ORDER BY renewal date)', where: 'routes/subscriptions.js  GET /',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT ${COLS} FROM subscriptions s {S} ${JOINS} WHERE s.user_id = ? ORDER BY s.next_renewal_date, s.subscription_id`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Report filter: price range 10-30', where: 'routes/subscriptions.js  GET /?minPrice&maxPrice',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT ${COLS} FROM subscriptions s {S} ${JOINS} WHERE s.user_id = ? AND s.price >= 10 AND s.price <= 30`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Report filter: next renewal in a date range', where: 'routes/subscriptions.js  GET /?renewFrom&renewTo',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT ${COLS} FROM subscriptions s {S} ${JOINS} WHERE s.user_id = ? AND s.next_renewal_date >= CURDATE() AND s.next_renewal_date <= DATE_ADD(CURDATE(), INTERVAL 60 DAY) ORDER BY s.next_renewal_date`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Report filter: categories 1,2', where: 'routes/subscriptions.js  GET /?categories=1,2',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT ${COLS} FROM subscriptions s {S} ${JOINS} WHERE s.user_id = ? AND s.category_id IN (1,2)`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Upcoming Renewals report (next 30 days, active)', where: 'routes/reports.js  GET /overview (report A)',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT s.subscription_id, s.service_name, s.price, s.next_renewal_date, c.name FROM subscriptions s {S} JOIN categories c ON c.category_id = s.category_id
           WHERE s.user_id = ? AND s.status = 'active' AND s.next_renewal_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)
           ORDER BY s.next_renewal_date, s.subscription_id`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Spending by Category report', where: 'routes/reports.js  GET /overview (report B)',
    index: 'idx_user_renewal', table: 's',
    sql: `SELECT c.name, COUNT(*), ROUND(SUM(s.price / b.months_interval), 2) FROM subscriptions s {S}
           JOIN categories c ON c.category_id = s.category_id JOIN billing_cycles b ON b.cycle_id = s.cycle_id
           WHERE s.user_id = ? AND s.status = 'active' GROUP BY c.category_id, c.name`,
    params: [u.user_id], ignore: S_IDX },
  { name: 'Payment-method dropdown', where: 'routes/paymentMethods.js  GET /',
    index: 'idx_pm_user_label', table: 'payment_methods',
    sql: 'SELECT method_id, label, method_type FROM payment_methods {S} WHERE user_id = ? ORDER BY label',
    params: [u.user_id], ignore: 'idx_pm_user_label' },
  { name: 'Login (lookup by email)', where: 'routes/auth.js  POST /login',
    index: 'email (UNIQUE)', table: 'users',
    sql: 'SELECT user_id, name, email, password_hash FROM users {S} WHERE email = ?',
    params: [email], ignore: 'email' },
];

const times = async (sql, params) => {
  await pool.query(sql, params); // warm up
  const t = process.hrtime.bigint();
  for (let i = 0; i < RUNS; i += 1) await pool.query(sql, params);
  return Number(process.hrtime.bigint() - t) / 1e6 / RUNS;
};
const explain = async (sql, params, table) => {
  const [rows] = await pool.query(`EXPLAIN ${sql}`, params);
  const r = rows.find((x) => x.table === table) || rows[0];
  return { key: r.key || 'NONE (full scan)', rows: r.rows, extra: (r.Extra || '').replace(/Using index condition/g, 'idx-cond') };
};

console.log(`User ${email} (user_id ${u.user_id}); average of ${RUNS} runs\n`);
const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM subscriptions');
const [[{ n: np }]] = await pool.query('SELECT COUNT(*) AS n FROM payments');
console.log(`Table sizes: subscriptions=${n}, payments=${np}\n`);

for (const t of tests) {
  const withIdx = t.sql.replace('{S}', '');
  const without = t.sql.replace('{S}', `IGNORE INDEX (${t.ignore})`);
  const [e1, e2] = [await explain(withIdx, t.params, t.table), await explain(without, t.params, t.table)];
  const [m1, m2] = [await times(withIdx, t.params), await times(without, t.params)];
  console.log(`# ${t.name}\n  used in: ${t.where}\n  index  : ${t.index}`);
  console.log(`  WITH    key=${e1.key.padEnd(28)} est. rows=${String(e1.rows).padStart(6)}  ${m1.toFixed(2).padStart(7)} ms   ${e1.extra}`);
  console.log(`  WITHOUT key=${e2.key.padEnd(28)} est. rows=${String(e2.rows).padStart(6)}  ${m2.toFixed(2).padStart(7)} ms   ${e2.extra}`);
  console.log(`  speed-up: ${(m2 / m1).toFixed(1)}x\n`);
}
await pool.end();
