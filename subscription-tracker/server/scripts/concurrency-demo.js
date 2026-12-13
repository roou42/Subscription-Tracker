// Concurrency / transaction / isolation-level demo. Talks to MySQL directly with several
// connections so you can SEE what two simultaneous users would cause.
//
//   npm run demo:concurrency                       (uses alice@example.com from `npm run seed`)
//   npm run demo:concurrency -- abby@gmail.com     (or any existing user's email)
// It only creates temporary rows named "DEMO ..." under that user and deletes them at the end.
//
// Parts:  1. lost update / double charge without a lock   vs   with SELECT ... FOR UPDATE
//         2. isolation levels: dirty read, non-repeatable read, snapshot read
//         3. deadlock and how it is avoided
 
import 'dotenv/config';
import mysql from 'mysql2/promise';
 
const cfg = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'subscription_tracker',
  dateStrings: true,
};
const t0 = Date.now();
const log = (who, msg) => console.log(`  [${String(Date.now() - t0).padStart(5)} ms] ${who.padEnd(4)} ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const header = (t) => console.log(`\n=== ${t} ===`);
const open = () => mysql.createConnection(cfg);
 
const admin = await open();
const owner = process.argv[2] || 'alice@example.com';
const [[alice]] = await admin.query('SELECT user_id FROM users WHERE email = ?', [owner]);
if (!alice) {
  console.error(`No user ${owner}. Pass an existing user's email: npm run demo:concurrency -- you@example.com`);
  process.exit(1);
}
const [[cat]] = await admin.query('SELECT category_id FROM categories LIMIT 1');
const [[cyc]] = await admin.query('SELECT cycle_id FROM billing_cycles ORDER BY months_interval LIMIT 1');
if (!cat || !cyc) { console.error('The categories and billing_cycles tables are empty.'); process.exit(1); }
 
async function makeRow(name, price = 10) {
  const [r] = await admin.query(
    `INSERT INTO subscriptions (user_id, category_id, cycle_id, service_name, price, start_date, next_renewal_date)
     VALUES (?, ?, ?, ?, ?, '2026-01-01', '2027-01-15')`,
    [alice.user_id, cat.category_id, cyc.cycle_id, name, price]
  );
  return r.insertId;
}
const state = async (id) => {
  const [[s]] = await admin.query('SELECT next_renewal_date AS renewal, version, price FROM subscriptions WHERE subscription_id = ?', [id]);
  const [[p]] = await admin.query('SELECT COUNT(*) AS n FROM payments WHERE subscription_id = ?', [id]);
  return { ...s, payments: p.n };
};
 
try {
  // ------------------------------------------------------------------ PART 1
  header('PART 1a: two simultaneous "renew" clicks WITHOUT a lock (read-then-write)');
  let id = await makeRow('DEMO renew (no lock)');
  console.log('  before:', await state(id));
  const [A, B] = [await open(), await open()];
  const renewNaive = async (c, who) => {
    const [[s]] = await c.query('SELECT next_renewal_date, price FROM subscriptions WHERE subscription_id = ?', [id]);
    log(who, `read renewal date ${s.next_renewal_date}`);
    await sleep(300); // the other user reads in this window
    await c.query('INSERT INTO payments (subscription_id, amount, paid_on) VALUES (?, ?, CURDATE())', [id, s.price]);
    await c.query('UPDATE subscriptions SET next_renewal_date = DATE_ADD(?, INTERVAL 1 MONTH) WHERE subscription_id = ?', [s.next_renewal_date, id]);
    log(who, 'charged + moved renewal date forward');
  };
  await Promise.all([renewNaive(A, 'A'), renewNaive(B, 'B')]);
  console.log('  after: ', await state(id));
  console.log('  -> TWO payments were recorded but the date only moved ONE month: the user was charged twice (lost update).');
 
  header('PART 1b: same two clicks with a TRANSACTION + SELECT ... FOR UPDATE + version check');
  id = await makeRow('DEMO renew (lock)');
  console.log('  before:', await state(id));
  const renewSafe = async (c, who, version, work) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await c.query('START TRANSACTION');
    log(who, 'BEGIN, asking for the row lock...');
    const [[s]] = await c.query('SELECT price, version FROM subscriptions WHERE subscription_id = ? FOR UPDATE', [id]);
    log(who, `got the lock, row is at version ${s.version} (I loaded version ${version})`);
    if (s.version !== version) {
      await c.query('ROLLBACK');
      return log(who, 'version changed -> ROLLBACK, nothing charged (API answers 409)');
    }
    await sleep(work);
    await c.query('INSERT INTO payments (subscription_id, amount, paid_on) VALUES (?, ?, CURDATE())', [id, s.price]);
    await c.query('UPDATE subscriptions SET next_renewal_date = DATE_ADD(next_renewal_date, INTERVAL 1 MONTH), version = version + 1 WHERE subscription_id = ?', [id]);
    await c.query('COMMIT');
    return log(who, 'COMMIT (payment + new date + version, all or nothing)');
  };
  await Promise.all([renewSafe(A, 'A', 1, 800), sleep(100).then(() => renewSafe(B, 'B', 1, 0))]);
  console.log('  after: ', await state(id));
  console.log('  -> B had to WAIT for A\'s lock, then saw the new version and was rejected: exactly one charge.');
 
  // ------------------------------------------------------------------ PART 2
  header('PART 2: isolation levels (T1 reads a price twice while T2 changes it in between)');
  async function isolation(level, t2Commits) {
    const rid = await makeRow(`DEMO iso ${level}`, 10);
    const [T1, T2] = [await open(), await open()];
    console.log(`\n  --- ${level} ${t2Commits ? '(T2 commits)' : '(T2 rolls back)'} ---`);
    const price = async (c) => (await c.query('SELECT price FROM subscriptions WHERE subscription_id = ?', [rid]))[0][0].price;
    await T1.query(`SET TRANSACTION ISOLATION LEVEL ${level}`);
    await T1.query('START TRANSACTION');
    log('T1', `reads price = ${await price(T1)}`);
    await T2.query('START TRANSACTION');
    await T2.query('UPDATE subscriptions SET price = 99.99 WHERE subscription_id = ?', [rid]);
    log('T2', 'UPDATE price = 99.99 (not committed yet)');
    log('T1', `reads price = ${await price(T1)}   <- ${level === 'READ UNCOMMITTED' ? 'DIRTY READ: sees uncommitted data' : 'only committed data'}`);
    await T2.query(t2Commits ? 'COMMIT' : 'ROLLBACK');
    log('T2', t2Commits ? 'COMMIT' : 'ROLLBACK');
    log('T1', `reads price = ${await price(T1)}   <- ${level === 'READ COMMITTED' ? 'NON-REPEATABLE READ: changed inside one transaction' : level === 'REPEATABLE READ' ? 'same answer: snapshot taken at the first read' : 'back to the real value'}`);
    await T1.query('COMMIT');
    await Promise.all([T1.end(), T2.end()]);
  }
  await isolation('READ UNCOMMITTED', false);
  await isolation('READ COMMITTED', true);
  await isolation('REPEATABLE READ', true);
 
  // ------------------------------------------------------------------ PART 3
  header('PART 3: deadlock (two transactions lock the same two rows in opposite order)');
  async function twoRows(order1, order2, label) {
    const r1 = await makeRow('DEMO dl 1');
    const r2 = await makeRow('DEMO dl 2');
    const ids = { 1: r1, 2: r2 };
    console.log(`\n  --- ${label} ---`);
    const [X, Y] = [await open(), await open()];
    const run = async (c, who, order) => {
      await c.query('START TRANSACTION');
      try {
        await c.query('UPDATE subscriptions SET notes = ? WHERE subscription_id = ?', [who, ids[order[0]]]);
        log(who, `locked row ${order[0]}`);
        await sleep(300);
        await c.query('UPDATE subscriptions SET notes = ? WHERE subscription_id = ?', [who, ids[order[1]]]);
        log(who, `locked row ${order[1]}`);
        await c.query('COMMIT');
        log(who, 'COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        log(who, `${e.code} (errno ${e.errno}) -> rolled back by MySQL; withTransaction() in db.js retries this automatically`);
      }
    };
    await Promise.all([run(X, 'X', order1), run(Y, 'Y', order2)]);
    await Promise.all([X.end(), Y.end()]);
  }
  await twoRows([1, 2], [2, 1], 'opposite lock order -> DEADLOCK');
  await twoRows([1, 2], [1, 2], 'same lock order (the fix) -> no deadlock, second one just waits');
  await Promise.all([A.end(), B.end()]);
} finally {
  await admin.query("DELETE FROM subscriptions WHERE service_name LIKE 'DEMO %'");
  await admin.end();
  console.log('\nTemporary DEMO rows removed.');
}
 