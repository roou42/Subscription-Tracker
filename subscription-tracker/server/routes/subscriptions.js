import { Router } from 'express';
import { pool, withTransaction } from '../db.js';
import { enumValuesCached, wrap } from '../utils.js';
import {
  HttpError, parseId, parseIdList, parsePrice, parseDate, parseText, parseOneOf, escapeLike,
} from '../validate.js';

const router = Router();

const DEBUG_SQL = process.env.DEBUG_SQL !== 'false';

const SORTS = {
  service_name: 's.service_name',
  category: 'c.name',
  price: 's.price',
  next_renewal_date: 's.next_renewal_date',
  status: 's.status',
};

const BASE_SELECT = `
  SELECT s.subscription_id, s.service_name, s.price, s.start_date, s.next_renewal_date,
         s.status, s.notes, s.version,
         s.category_id, c.name AS category,
         s.cycle_id, b.name AS cycle, b.months_interval,
         s.method_id, pm.label AS payment_method
    FROM subscriptions s
    JOIN categories c      ON c.category_id = s.category_id
    JOIN billing_cycles b  ON b.cycle_id    = s.cycle_id
    LEFT JOIN payment_methods pm ON pm.method_id = s.method_id`;

const has = (v) => v !== undefined && v !== null && v !== '';

router.get('/statuses', wrap(async (req, res) => {
  res.json(await enumValuesCached('subscriptions', 'status'));
}));

router.get('/', wrap(async (req, res) => {
  const q = req.query;
  const where = ['s.user_id = ?'];
  const params = [req.user.id];

  if (has(q.minPrice)) { where.push('s.price >= ?'); params.push(parsePrice(q.minPrice, 'Minimum price')); }
  if (has(q.maxPrice)) { where.push('s.price <= ?'); params.push(parsePrice(q.maxPrice, 'Maximum price')); }
  if (has(q.renewFrom)) { where.push('s.next_renewal_date >= ?'); params.push(parseDate(q.renewFrom, 'Renewal from')); }
  if (has(q.renewTo)) { where.push('s.next_renewal_date <= ?'); params.push(parseDate(q.renewTo, 'Renewal to')); }

  const search = parseText(q.search, 'Search', { max: 100 });
  if (search) {
    where.push('s.service_name LIKE ?');
    params.push(`%${escapeLike(search)}%`);
  }

  const cats = parseIdList(q.categories, 'category');
  if (cats.length) {
    where.push(`s.category_id IN (${cats.map(() => '?').join(',')})`);
    params.push(...cats);
  }

  const allowedStatuses = await enumValuesCached('subscriptions', 'status');
  const statuses = has(q.statuses)
    ? String(q.statuses).split(',').filter(Boolean).map((s) => parseOneOf(s, allowedStatuses, 'status'))
    : [];
  if (statuses.length) {
    where.push(`s.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }

  const sortCol = Object.hasOwn(SORTS, q.sortBy) ? SORTS[q.sortBy] : SORTS.next_renewal_date;
  const dir = q.sortDir === 'desc' ? 'DESC' : 'ASC';

  const whereClause = where.join(' AND ');
  if (DEBUG_SQL) {
    console.log('\n--- GET /api/subscriptions ---');
    console.log('WHERE clause:', whereClause);
    console.log('Parameters:  ', params);
  }

  const [rows] = await pool.execute(
    `${BASE_SELECT} WHERE ${whereClause} ORDER BY ${sortCol} ${dir}, s.subscription_id`,
    params
  );

  if (DEBUG_SQL) {
    console.log(`Query returned ${rows.length} row(s):`);
    console.table(rows, [
      'subscription_id', 'service_name', 'category', 'price',
      'cycle', 'next_renewal_date', 'status', 'payment_method',
    ]);
  }

  const monthlyTotal = rows
    .filter((r) => r.status === 'active')
    .reduce((sum, r) => sum + Number(r.price) / r.months_interval, 0);

  res.json({
    rows,
    summary: { count: rows.length, monthlyTotal: Math.round(monthlyTotal * 100) / 100 },
  });
}));

//Throws HttpError(400) on bad input.
async function parseSubscription(body, userId) {
  const v = {
    service_name: parseText(body.service_name, 'Service name', { max: 100, required: true }),
    price: parsePrice(body.price),
    category_id: parseId(body.category_id, 'category'),
    cycle_id: parseId(body.cycle_id, 'billing cycle'),
    method_id: has(body.method_id) ? parseId(body.method_id, 'payment method') : null,
    start_date: parseDate(body.start_date, 'Start date'),
    next_renewal_date: parseDate(body.next_renewal_date, 'Next renewal date'),
    status: parseOneOf(body.status ?? 'active', await enumValuesCached('subscriptions', 'status'), 'status'),
    notes: parseText(body.notes, 'Notes', { max: 255 }),
  };
  if (v.method_id) {
    // A user may only attach their own payment methods
    const [rows] = await pool.execute(
      'SELECT 1 FROM payment_methods WHERE method_id = ? AND user_id = ?',
      [v.method_id, userId]
    );
    if (!rows.length) throw new HttpError(400, 'Invalid payment method');
  }
  return v;
}

//CREATE
router.post('/', wrap(async (req, res) => {
  const v = await parseSubscription(req.body, req.user.id);
  const [r] = await pool.execute(
    `INSERT INTO subscriptions
       (user_id, category_id, cycle_id, method_id, service_name, price,
        start_date, next_renewal_date, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, v.category_id, v.cycle_id, v.method_id, v.service_name, v.price,
     v.start_date, v.next_renewal_date, v.status, v.notes]
  );
  const [rows] = await pool.execute(`${BASE_SELECT} WHERE s.subscription_id = ?`, [r.insertId]);
  res.status(201).json(rows[0]);
}));


router.put('/:id', wrap(async (req, res) => {
  const id = parseId(req.params.id, 'subscription id');
  const version = parseId(req.body.version, 'version');
  const v = await parseSubscription(req.body, req.user.id);

  const [r] = await pool.execute(
    `UPDATE subscriptions
        SET category_id = ?, cycle_id = ?, method_id = ?, service_name = ?, price = ?,
            start_date = ?, next_renewal_date = ?, status = ?, notes = ?,
            version = version + 1
      WHERE subscription_id = ? AND user_id = ? AND version = ?`,
    [v.category_id, v.cycle_id, v.method_id, v.service_name, v.price,
     v.start_date, v.next_renewal_date, v.status, v.notes,
     id, req.user.id, version]
  );

  if (!r.affectedRows) {
    const [exists] = await pool.execute(
      'SELECT 1 FROM subscriptions WHERE subscription_id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!exists.length) throw new HttpError(404, 'Subscription not found');
    throw new HttpError(409, 'This subscription was changed somewhere else. The list has been refreshed; please re-open it and try again.');
  }
  const [rows] = await pool.execute(`${BASE_SELECT} WHERE s.subscription_id = ?`, [id]);
  res.json(rows[0]);
}));

// DELETE
router.delete('/:id', wrap(async (req, res) => {
  const [r] = await pool.execute(
    'DELETE FROM subscriptions WHERE subscription_id = ? AND user_id = ?',
    [parseId(req.params.id, 'subscription id'), req.user.id]
  );
  if (!r.affectedRows) throw new HttpError(404, 'Subscription not found');
  res.json({ ok: true });
}));


router.post('/:id/renew', wrap(async (req, res) => {
  const id = parseId(req.params.id, 'subscription id');
  const version = parseId(req.body.version, 'version');

  await withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT cycle_id, price, status, version
         FROM subscriptions
        WHERE subscription_id = ? AND user_id = ?
        FOR UPDATE`,
      [id, req.user.id]
    );
    if (!rows.length) throw new HttpError(404, 'Subscription not found');
    const s = rows[0];
    if (s.version !== version) {
      throw new HttpError(409, 'This subscription was already changed (maybe renewed in another tab). The list has been refreshed.');
    }
    if (s.status !== 'active') throw new HttpError(409, 'Only active subscriptions can be renewed');

    const [cycles] = await conn.execute(
      'SELECT months_interval FROM billing_cycles WHERE cycle_id = ?',
      [s.cycle_id]
    );

    await conn.execute(
      'INSERT INTO payments (subscription_id, amount, paid_on) VALUES (?, ?, CURDATE())',
      [id, s.price]
    );
    await conn.execute(
      `UPDATE subscriptions
          SET next_renewal_date = DATE_ADD(next_renewal_date, INTERVAL CAST(? AS SIGNED) MONTH),
              version = version + 1
        WHERE subscription_id = ?`,
      [cycles[0].months_interval, id]
    );
  }, { isolation: 'REPEATABLE READ' });

  const [rows] = await pool.execute(`${BASE_SELECT} WHERE s.subscription_id = ?`, [id]);
  res.json(rows[0]);
}));

export default router;
