// SQL-injection attack demo / regression test.
// Fires classic injection payloads at the running API and checks that none of them work.
//
//   1. start the API (npm start)  2. npm run test:sqli
//
// By default it logs in as the demo users from `npm run seed`. To use YOUR OWN two existing users
// (any two different accounts; they do not need any particular data), pass their emails and the
// password they share:
//   npm run test:sqli -- abby@gmail.com laura@gmail.com theirPassword
// Optional: API=http://localhost:5000 (if the API is not on port 5000).
 
const API = process.env.API || 'http://localhost:5000';
const [EMAIL_A = 'alice@example.com', EMAIL_B = 'bob@example.com', PASSWORD = 'password123'] = process.argv.slice(2);
let passed = 0;
let failed = 0;
 
const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
 
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1; else failed += 1;
}
 
const login = async (email) =>
  (await call('/auth/login', { method: 'POST', body: { email, password: PASSWORD } })).data.token;
 
const aliceToken = await login(EMAIL_A);
const bobToken = await login(EMAIL_B);
if (!aliceToken || !bobToken) {
  console.error(`Could not log in as ${EMAIL_A} and ${EMAIL_B} with that password.`);
  console.error('Pass two existing users: npm run test:sqli -- email1 email2 password   (or run `npm run seed` for the defaults)');
  process.exit(1);
}
const aliceTotal = (await call('/subscriptions', { token: aliceToken })).data.rows.length;
const bobTotal = (await call('/subscriptions', { token: bobToken })).data.rows.length;
console.log(`Baseline: ${EMAIL_A} has ${aliceTotal} subscriptions, ${EMAIL_B} has ${bobTotal}\n`);
 
// Shared helpers for creating rows through the API (the tests do not depend on what data exists)
const cats0 = (await call('/categories', { token: aliceToken })).data;
const cycles0 = (await call('/billing-cycles', { token: aliceToken })).data;
const newSub = (name) => ({ service_name: name, price: '1.00', category_id: cats0[0].category_id, cycle_id: cycles0[0].cycle_id,
  start_date: '2026-01-01', next_renewal_date: '2027-01-01', status: 'active' });
 
// 1. Login bypass:  WHERE email = '' OR '1'='1'  would log in as the first user
for (const email of ["' OR '1'='1", `${EMAIL_A}' --`, "' OR 1=1 -- ", 'x" OR ""="']) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password: "' OR '1'='1" } });
  check(`Login bypass rejected: ${email}`, r.status === 401 || r.status === 400, `HTTP ${r.status}`);
}
 
// 2. Non-string types (JSON operator injection style)
const r2 = await call('/auth/login', { method: 'POST', body: { email: { $ne: null }, password: { $ne: null } } });
check('Login with object instead of string rejected', r2.status === 400, `HTTP ${r2.status}`);
 
// 3. UNION / tautology in the search box: must not reveal Bob's rows or other tables
for (const search of ["' OR '1'='1", "%' UNION SELECT user_id,email,password_hash,1,1,1,1,1,1,1,1,1,1,1,1,1,1 FROM users -- ", "x'; DROP TABLE subscriptions; --"]) {
  const r = await call(`/subscriptions?search=${encodeURIComponent(search)}`, { token: aliceToken });
  const leaked = JSON.stringify(r.data).includes('password_hash') || JSON.stringify(r.data).includes('$2a$');
  check(`Search payload returns no extra data: ${search.slice(0, 40)}`,
    r.status === 200 && r.data.rows.length === 0 && !leaked, `HTTP ${r.status}, ${r.data.rows?.length} rows`);
}
 
// 4. Tautology in numeric / date / id filters: rejected by validation (400), never executed
for (const qs of ['minPrice=0 OR 1=1', 'maxPrice=1;DROP TABLE users', "renewFrom=2020-01-01' OR '1'='1", 'categories=1) OR (1=1', 'categories=1,2 UNION SELECT 1', "statuses=active' OR '1'='1"]) {
  const r = await call(`/subscriptions?${qs.replace(/ /g, '%20')}`, { token: aliceToken });
  check(`Filter payload rejected: ${qs}`, r.status === 400, `HTTP ${r.status}`);
}
 
// 5. ORDER BY injection (column names cannot be bound, so they are whitelisted)
for (const sortBy of ['price; DROP TABLE users', '(SELECT SLEEP(5))', 'constructor', '__proto__', 'price,(SELECT 1)']) {
  const t0 = Date.now();
  const r = await call(`/subscriptions?sortBy=${encodeURIComponent(sortBy)}`, { token: aliceToken });
  check(`sortBy payload ignored: ${sortBy}`, r.status === 200 && r.data.rows.length === aliceTotal && Date.now() - t0 < 3000,
    `HTTP ${r.status}, ${Date.now() - t0} ms`);
}
const r5 = await call('/subscriptions?sortDir=desc;DROP%20TABLE%20users', { token: aliceToken });
check('sortDir payload ignored', r5.status === 200);
 
// 6. Path-parameter injection and cross-user access
for (const id of ['1 OR 1=1', '1;DELETE FROM subscriptions', '-1', '1.5']) {
  const r = await call(`/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE', token: aliceToken });
  check(`DELETE with malicious id rejected: ${id}`, r.status === 400, `HTTP ${r.status}`);
}
// Second user needs a row to attack: use an existing one, or create a temporary one
let bobRow = (await call('/subscriptions', { token: bobToken })).data.rows[0];
const bobTemp = !bobRow;
if (bobTemp) bobRow = (await call('/subscriptions', { method: 'POST', token: bobToken, body: newSub('TEMP ownership test') })).data;
const r6 = await call(`/subscriptions/${bobRow.subscription_id}`, { method: 'DELETE', token: aliceToken });
check(`${EMAIL_A} cannot delete ${EMAIL_B}'s subscription (ownership check)`, r6.status === 404, `HTTP ${r6.status}`);
if (bobTemp) await call(`/subscriptions/${bobRow.subscription_id}`, { method: 'DELETE', token: bobToken });
 
// 7. Injection through the create form: stored as plain text, not executed
const evil = "Robert'); DROP TABLE subscriptions;--";
const created = await call('/subscriptions', {
  method: 'POST', token: aliceToken,
  body: { ...newSub(evil), notes: "' OR '1'='1" },
});
check('Malicious service name accepted as harmless text', created.status === 201 && created.data.service_name === evil, `HTTP ${created.status}`);
const after = await call('/subscriptions', { token: aliceToken });
check('subscriptions table still exists and has the new row', after.status === 200 && after.data.rows.length === aliceTotal + 1);
if (created.data.subscription_id) await call(`/subscriptions/${created.data.subscription_id}`, { method: 'DELETE', token: aliceToken });
 
// 8. Bad types in the body
const r8 = await call('/subscriptions', { method: 'POST', token: aliceToken,
  body: { service_name: 'x', price: '1; DROP TABLE users', category_id: '1 OR 1=1', cycle_id: 1, start_date: '2026-01-01', next_renewal_date: '2026-02-30' } });
check('Malformed price / category / impossible date rejected', r8.status === 400, `HTTP ${r8.status}`);
 
// 9. Error messages do not leak SQL
const r9 = await call('/subscriptions?categories=99999999999', { token: aliceToken });
check('Error responses contain no SQL or stack trace', !/select|mysql|sql|at \w+/i.test(JSON.stringify(r9.data)), JSON.stringify(r9.data));
 
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
 