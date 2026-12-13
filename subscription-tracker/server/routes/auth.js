import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { wrap } from '../utils.js';
import { HttpError, parseEmail, parseText } from '../validate.js';

const router = Router();

function issueToken(user) {
  const payload = { id: user.user_id, name: user.name };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });
  return { token, user: { id: user.user_id, name: user.name, email: user.email } };
}

// bcrypt only uses the first 72 bytes, so longer passwords are refused rather than silently cut
function parsePassword(value) {
  if (typeof value !== 'string' || !value) throw new HttpError(400, 'Password is required');
  if (value.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  if (Buffer.byteLength(value) > 72) throw new HttpError(400, 'Password is too long (72 bytes max)');
  return value;
}

router.post('/register', wrap(async (req, res) => {
  const name = parseText(req.body.name, 'Name', { max: 100, required: true });
  const email = parseEmail(req.body.email);
  const hash = await bcrypt.hash(parsePassword(req.body.password), 10);
  try {
    const [r] = await pool.execute(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      [name, email, hash]
    );
    res.status(201).json(issueToken({ user_id: r.insertId, name, email }));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That email is already registered');
    throw err;
  }
}));

// Login: the classic injection target ("' OR '1'='1"). The email is bound as a parameter, so it
// is only ever compared as a string, and the password is checked with bcrypt, not in SQL.
// Uses the UNIQUE index on users.email.
router.post('/login', wrap(async (req, res) => {
  if (typeof req.body.email !== 'string' || typeof req.body.password !== 'string') {
    throw new HttpError(400, 'Email and password are required');
  }
  const [rows] = await pool.execute(
    'SELECT user_id, name, email, password_hash FROM users WHERE email = ?',
    [req.body.email.trim().toLowerCase()]
  );
  const user = rows[0];
  if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  res.json(issueToken(user));
}));

export default router;
