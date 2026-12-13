import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import lookupRoutes from './routes/lookups.js';
import subscriptionRoutes from './routes/subscriptions.js';
import paymentMethodRoutes from './routes/paymentMethods.js';
import reportRoutes from './routes/reports.js';
import { requireAuth } from './middleware/auth.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '20kb' })); // small bodies only

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);                                   // public
app.use('/api/reports', requireAuth, reportRoutes);
app.use('/api/subscriptions', requireAuth, subscriptionRoutes);
app.use('/api/payment-methods', requireAuth, paymentMethodRoutes);
app.use('/api', requireAuth, lookupRoutes);                         // /categories, /billing-cycles

// Production: if the React app has been built (cd client && npm run build), serve it from this
// same server, so one process / one URL runs the whole app (used for the cloud deployment).
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Central error handler. Clients only ever get a short message: SQL text, stack traces and
// driver error details stay in the server log (they would help an attacker).
app.use((err, req, res, next) => {
  if (err.status && err.status < 500) {           // HttpError from validate.js, or bad JSON from express.json
    return res.status(err.status).json({ error: err.type === 'entity.parse.failed' ? 'Invalid JSON' : err.message });
  }
  console.error(err);
  switch (err.code) {
    case 'ER_NO_REFERENCED_ROW_2':
      return res.status(400).json({ error: 'Invalid category, billing cycle or payment method' });
    case 'ER_ROW_IS_REFERENCED_2':
      return res.status(409).json({ error: 'This record is in use and cannot be deleted' });
    case 'ER_LOCK_WAIT_TIMEOUT':
    case 'ER_LOCK_DEADLOCK':
      return res.status(503).json({ error: 'The database is busy, please try again' });
    default:
      return res.status(500).json({ error: 'Server error' });
  }
});

const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`API running on http://localhost:${port}`));
