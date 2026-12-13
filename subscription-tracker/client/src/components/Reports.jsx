import { useEffect, useState } from 'react';
import { api } from '../api.js';


const money = (n) => `$${Number(n).toFixed(2)}`;

export default function Reports({ refreshKey }) {
  const [open, setOpen] = useState(true);
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    api(`/reports/overview?days=${days}`)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e.message));
  }, [days, refreshKey, open]);

  const total = data ? data.spending.reduce((s, r) => s + Number(r.monthly_cost), 0) : 0;

  return (
    <section className="card">
      <button
        type="button"
        className="filters-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="chevron">{open ? '▾' : '▸'}</span>
        <h2>Overview</h2>
      </button>

      {open && (
        <div className="reports">
          {error && <div className="error">{error}</div>}

          <div>
            <div className="report-head">
              <h3>Upcoming renewals</h3>
              <label className="inline">
                next
                <input type="number" min="1" max="365" value={days}
                  onChange={(e) => setDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))} />
                days
              </label>
            </div>
            <table>
              <tbody>
                {data?.upcoming.map((r) => (
                  <tr key={r.subscription_id}>
                    <td><strong>{r.service_name}</strong> <span className="muted small">{r.category}</span></td>
                    <td>{r.next_renewal_date}</td>
                    <td className="muted">{r.days_left === 0 ? 'today' : `in ${r.days_left} d`}</td>
                    <td>{money(r.price)}</td>
                  </tr>
                ))}
                {data && !data.upcoming.length && (
                  <tr><td className="empty">Nothing renews in the next {days} days.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div>
            <div className="report-head"><h3>Monthly spending by category</h3></div>
            <table>
              <tbody>
                {data?.spending.map((r) => (
                  <tr key={r.category_id}>
                    <td>{r.category} <span className="muted small">({r.subscriptions})</span></td>
                    <td>{money(r.monthly_cost)}</td>
                  </tr>
                ))}
                {data && !!data.spending.length && (
                  <tr><td><strong>Total (active)</strong></td><td><strong>{money(total)}</strong></td></tr>
                )}
                {data && !data.spending.length && (
                  <tr><td className="empty">No active subscriptions.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
