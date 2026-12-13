import { Router } from 'express';
import { withTransaction } from '../db.js';
import { wrap } from '../utils.js';
import { HttpError, parseId } from '../validate.js';

const router = Router();

// Two dashboard reports computed in ONE read-only transaction.
//
// REPEATABLE READ gives both queries the same snapshot, so the "Upcoming renewals" list and the
// "Spending by category" totals always agree with each other, even if the user renews a
// subscription in another tab while this request is running. (Under READ COMMITTED the second
// query could see a newer state than the first.)
//
//   GET /api/reports/overview?days=30
router.get('/overview', wrap(async (req, res) => {
  const days = req.query.days === undefined ? 30 : parseId(req.query.days, 'days');
  if (days > 365) throw new HttpError(400, 'days must be between 1 and 365');
  const userId = req.user.id;

  const result = await withTransaction(async (conn) => {
    // REPORT A: Upcoming renewals
    // Index: idx_user_renewal (user_id, next_renewal_date)
    //   user_id = ?                              -> this user's rows only
    //   next_renewal_date BETWEEN ... AND ...    -> range scan; rows already in date order (no filesort)
    //   status = 'active'                        -> checked on the few rows in that date window
    const [upcoming] = await conn.execute(
      `SELECT s.subscription_id, s.service_name, s.price, s.next_renewal_date,
              DATEDIFF(s.next_renewal_date, CURDATE()) AS days_left,
              c.name AS category
         FROM subscriptions s
         JOIN categories c ON c.category_id = s.category_id
        WHERE s.user_id = ? AND s.status = 'active'
          AND s.next_renewal_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL CAST(? AS SIGNED) DAY)
        ORDER BY s.next_renewal_date, s.subscription_id`,
      [userId, days]
    );

    // REPORT B: Spending by category (monthly cost of active subscriptions)
    // Index: idx_user_renewal finds this user's rows; grouping happens on that small set
    const [spending] = await conn.execute(
      `SELECT c.category_id, c.name AS category,
              COUNT(*) AS subscriptions,
              ROUND(SUM(s.price / b.months_interval), 2) AS monthly_cost
         FROM subscriptions s
         JOIN categories c     ON c.category_id = s.category_id
         JOIN billing_cycles b ON b.cycle_id    = s.cycle_id
        WHERE s.user_id = ? AND s.status = 'active'
        GROUP BY c.category_id, c.name
        ORDER BY monthly_cost DESC, c.name`,
      [userId]
    );

    return { upcoming, spending };
  }, { isolation: 'REPEATABLE READ', readOnly: true });

  res.json({ days, ...result });
}));

export default router;
