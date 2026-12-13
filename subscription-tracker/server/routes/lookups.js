import { Router } from 'express';
import { pool } from '../db.js';
import { wrap } from '../utils.js';

const router = Router();

// These two endpoints feed the dropdowns / checkbox lists in the UI.
// Nothing is hard-coded on the front end: it all comes from these SELECTs.

router.get('/categories', wrap(async (req, res) => {
  const [rows] = await pool.execute('SELECT category_id, name FROM categories ORDER BY name');
  res.json(rows);
}));

router.get('/billing-cycles', wrap(async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT cycle_id, name, months_interval FROM billing_cycles ORDER BY months_interval'
  );
  res.json(rows);
}));

export default router;
