import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import FilterBar from '../components/FilterBar.jsx';
import SubscriptionForm from '../components/SubscriptionForm.jsx';
import PaymentMethods from '../components/PaymentMethods.jsx';
import Reports from '../components/Reports.jsx';

const EMPTY_FILTERS = {
  search: '',
  minPrice: '',
  maxPrice: '',
  renewFrom: '',
  renewTo: '',
  categories: [], // category_ids ticked in the checkbox list
  statuses: [],   // status strings ticked in the checkbox list
};

function toQuery(f, sortBy, sortDir) {
  const p = new URLSearchParams();
  ['search', 'minPrice', 'maxPrice', 'renewFrom', 'renewTo'].forEach((k) => {
    if (f[k] !== '') p.set(k, f[k]);
  });
  if (f.categories.length) p.set('categories', f.categories.join(','));
  if (f.statuses.length) p.set('statuses', f.statuses.join(','));
  p.set('sortBy', sortBy);
  p.set('sortDir', sortDir);
  return p.toString();
}

const money = (n) => `$${Number(n).toFixed(2)}`;

// How many filter groups are currently applied (shown as a badge when Filters is collapsed)
const countActive = (f) =>
  [f.search !== '', f.minPrice !== '' || f.maxPrice !== '', f.renewFrom !== '' || f.renewTo !== '',
   f.categories.length > 0, f.statuses.length > 0].filter(Boolean).length;

const COLUMNS = [
  ['service_name', 'Service'],
  ['category', 'Category'],
  ['price', 'Price'],
  [null, 'Cycle'],
  ['next_renewal_date', 'Next renewal'],
  ['status', 'Status'],
  [null, 'Paid with'],
];

export default function Subscriptions() {
  // Lookup lists, all loaded from the database through the API
  const [lookups, setLookups] = useState({
    categories: [], cycles: [], methods: [], statuses: [], methodTypes: [],
  });
  const [draft, setDraft] = useState(EMPTY_FILTERS); // what the user is typing
  const [applied, setApplied] = useState({           // what the report is currently using
    filters: EMPTY_FILTERS, sortBy: 'next_renewal_date', sortDir: 'asc',
  });
  const [report, setReport] = useState({ rows: [], summary: { count: 0, monthlyTotal: 0 } });
  const [editing, setEditing] = useState(null); // null = form closed, {} = new, row = edit
  const [refreshKey, setRefreshKey] = useState(0); // bumps after every data change so the Overview reloads
  const [error, setError] = useState('');

  const loadMethods = useCallback(async () => {
    const [methods, methodTypes] = await Promise.all([
      api('/payment-methods'),
      api('/payment-methods/types'),
    ]);
    setLookups((l) => ({ ...l, methods, methodTypes }));
  }, []);

  const loadReport = useCallback(async (a) => {
    try {
      setReport(await api(`/subscriptions?${toQuery(a.filters, a.sortBy, a.sortDir)}`));
      setRefreshKey((k) => k + 1);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Build every dropdown / checkbox list from the database on first render
  useEffect(() => {
    (async () => {
      try {
        const [categories, cycles, statuses] = await Promise.all([
          api('/categories'),
          api('/billing-cycles'),
          api('/subscriptions/statuses'),
        ]);
        setLookups((l) => ({ ...l, categories, cycles, statuses }));
        await loadMethods();
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [loadMethods]);

  // Re-run the report whenever the applied filters or sort change
  useEffect(() => { loadReport(applied); }, [applied, loadReport]);

  const applyFilters = () => setApplied((a) => ({ ...a, filters: draft }));
  const resetFilters = () => {
    setDraft(EMPTY_FILTERS);
    setApplied((a) => ({ ...a, filters: EMPTY_FILTERS }));
  };

  const sortBy = (key) =>
    setApplied((a) => ({
      ...a,
      sortBy: key,
      sortDir: a.sortBy === key && a.sortDir === 'asc' ? 'desc' : 'asc',
    }));

  async function handleSave(values) {
    const body = { ...values, method_id: values.method_id || null };
    try {
      if (values.subscription_id) {
        await api(`/subscriptions/${values.subscription_id}`, { method: 'PUT', body });
      } else {
        await api('/subscriptions', { method: 'POST', body });
      }
    } catch (e) {
      await loadReport(applied);
      throw e;
    }
    setEditing(null);
    await loadReport(applied);
  }

  async function handleRenew(row) {
    try {
      await api(`/subscriptions/${row.subscription_id}/renew`, { method: 'POST', body: { version: row.version } });
      setError('');
    } catch (e) {
      setError(e.message);
    }
    await loadReport(applied);
  }

  async function handleDelete(row) {
    if (!window.confirm(`Delete "${row.service_name}"? This cannot be undone.`)) return;
    try {
      await api(`/subscriptions/${row.subscription_id}`, { method: 'DELETE' });
      await loadReport(applied);
    } catch (e) {
      setError(e.message);
    }
  }

  const arrow = (key) =>
    applied.sortBy === key ? (applied.sortDir === 'asc' ? ' ▲' : ' ▼') : '';

  return (
    <main className="content">
      {error && <div className="error">{error}</div>}

      <FilterBar
        lookups={lookups}
        draft={draft}
        setDraft={setDraft}
        onApply={applyFilters}
        onReset={resetFilters}
        activeCount={countActive(applied.filters)}
      />

      <section className="card">
        <div className="report-head">
          <div>
            <h2>Report</h2>
            <p className="muted">
              {report.summary.count} subscription{report.summary.count === 1 ? '' : 's'} ·{' '}
              <strong>{money(report.summary.monthlyTotal)}</strong> per month (active only)
            </p>
          </div>
          <button className="btn primary" onClick={() => setEditing({})}>+ Add subscription</button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {COLUMNS.map(([key, label]) => (
                  <th
                    key={label}
                    className={key ? 'sortable' : ''}
                    onClick={key ? () => sortBy(key) : undefined}
                  >
                    {label}{key && arrow(key)}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.subscription_id}>
                  <td><strong>{r.service_name}</strong>{r.notes && <div className="muted small">{r.notes}</div>}</td>
                  <td>{r.category}</td>
                  <td>{money(r.price)}</td>
                  <td>{r.cycle}</td>
                  <td>{r.next_renewal_date}</td>
                  <td><span className={`pill ${r.status}`}>{r.status}</span></td>
                  <td>{r.payment_method || <span className="muted">-</span>}</td>
                  <td className="actions">
                    {r.status === 'active' && (
                      <button className="btn small" title="Record a payment and move the renewal date forward" onClick={() => handleRenew(r)}>Renew</button>
                    )}
                    <button className="btn small" onClick={() => setEditing(r)}>Edit</button>
                    <button className="btn small danger" onClick={() => handleDelete(r)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!report.rows.length && (
                <tr><td colSpan={8} className="empty">No subscriptions match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Reports refreshKey={refreshKey} />

      <PaymentMethods lookups={lookups} onChange={loadMethods} />


      {editing && (
        <SubscriptionForm
          initial={editing}
          lookups={lookups}
          onSave={handleSave}
          onCancel={() => setEditing(null)}
        />
      )}
    </main>
  );
}
