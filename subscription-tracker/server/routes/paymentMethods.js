import { Router } from 'express';
import { pool } from '../db.js';
import { enumValuesCached, wrap } from '../utils.js';
import { HttpError, parseId, parseOneOf, parseText } from '../validate.js';

const router = Router();

// The dropdown on the subscription form is built from THIS query,
// so each user only sees their own payment methods.
// Index idx_pm_user_label (user_id, label): finds the user's rows already sorted by label.
router.get('/', wrap(async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT method_id, label, method_type FROM payment_methods WHERE user_id = ? ORDER BY label',
    [req.user.id]
  );
  res.json(rows);
}));

router.get('/types', wrap(async (req, res) => {
  res.json(await enumValuesCached('payment_methods', 'method_type'));
}));

router.post('/', wrap(async (req, res) => {
  const label = parseText(req.body.label, 'Label', { max: 50, required: true });
  const type = parseOneOf(req.body.method_type, await enumValuesCached('payment_methods', 'method_type'), 'method type');
  const [r] = await pool.execute(
    'INSERT INTO payment_methods (user_id, label, method_type) VALUES (?, ?, ?)',
    [req.user.id, label, type]
  );
  res.status(201).json({ method_id: r.insertId, label, method_type: type });
}));

router.delete('/:id', wrap(async (req, res) => {
  // FK is ON DELETE SET NULL, so subscriptions using this method simply lose the link
  const [r] = await pool.execute(
    'DELETE FROM payment_methods WHERE method_id = ? AND user_id = ?',
    [parseId(req.params.id, 'payment method id'), req.user.id]
  );
  if (!r.affectedRows) throw new HttpError(404, 'Payment method not found');
  res.json({ ok: true });
}));

export default router;
