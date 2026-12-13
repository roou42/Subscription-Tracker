import 'dotenv/config';
import mysql from 'mysql2/promise';

// One shared connection pool for the whole app.
// dateStrings:true makes DATE columns come back as 'YYYY-MM-DD' strings
// (instead of JS Date objects), which is what <input type="date"> expects.
//
// multipleStatements is OFF (also the default): a payload like "x'; DROP TABLE users; --"
// could never run a second statement even if a query were ever built unsafely.
export const pool = mysql.createPool({
  // On Google App Engine the app reaches Cloud SQL through a unix socket (DB_SOCKET_PATH);
  // everywhere else it uses host + port.
  ...(process.env.DB_SOCKET_PATH
    ? { socketPath: process.env.DB_SOCKET_PATH }
    : { host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306 }),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'subscription_tracker',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  multipleStatements: false,
  ...(process.env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: false } } : {}),
});

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------
// Runs fn(conn) inside one transaction on a dedicated connection:
//   COMMIT if fn resolves, ROLLBACK if it throws.
// The isolation level is chosen per transaction (see STAGE3.md for why each route
// uses the level it does). A deadlock (MySQL error 1213) rolls the transaction back
// and the whole function is retried, which is the standard recovery for deadlocks.
const LEVELS = new Set(['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE']);

export async function withTransaction(
  fn,
  { isolation = 'REPEATABLE READ', readOnly = false, retries = 3 } = {}
) {
  if (!LEVELS.has(isolation)) throw new Error(`Unknown isolation level: ${isolation}`);

  for (let attempt = 0; ; attempt += 1) {
    const conn = await pool.getConnection();
    try {
      // `isolation` comes from the fixed LEVELS list above, never from user input,
      // and SET TRANSACTION cannot take a bound parameter.
      await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
      await conn.query(readOnly ? 'START TRANSACTION READ ONLY' : 'START TRANSACTION');
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try { await conn.rollback(); } catch { /* connection already gone */ }
      if (err.code === 'ER_LOCK_DEADLOCK' && attempt < retries) {
        console.warn(`Deadlock detected, retrying transaction (attempt ${attempt + 2})`);
        continue; // finally{} below still releases this connection
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}
