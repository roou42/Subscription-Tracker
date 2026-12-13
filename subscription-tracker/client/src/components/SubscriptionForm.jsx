import { useState } from 'react';


const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time

export default function SubscriptionForm({ initial, lookups, onSave, onCancel }) {
  const isEdit = Boolean(initial.subscription_id);

  const [values, setValues] = useState({
    subscription_id: initial.subscription_id || null,
    version: initial.version || null, // optimistic-locking counter, sent back on save
    service_name: initial.service_name || '',
    price: initial.price ?? '',
    category_id: initial.category_id || '',
    cycle_id: initial.cycle_id || '',
    method_id: initial.method_id || '',
    start_date: initial.start_date || today(),
    next_renewal_date: initial.next_renewal_date || today(),
    status: initial.status || 'active',
    notes: initial.notes || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setValues({ ...values, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave(values);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{isEdit ? 'Edit subscription' : 'Add subscription'}</h2>

        <label>Service name
          <input value={values.service_name} onChange={set('service_name')} required autoFocus />
        </label>

        <div className="grid2">
          <label>Price ($)
            <input type="number" min="0" step="0.01" value={values.price} onChange={set('price')} required />
          </label>

          <label>Billing cycle
            <select value={values.cycle_id} onChange={set('cycle_id')} required>
              <option value="">Select...</option>
              {lookups.cycles.map((c) => (
                <option key={c.cycle_id} value={c.cycle_id}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid2">
          <label>Category
            <select value={values.category_id} onChange={set('category_id')} required>
              <option value="">Select...</option>
              {lookups.categories.map((c) => (
                <option key={c.category_id} value={c.category_id}>{c.name}</option>
              ))}
            </select>
          </label>

          <label>Payment method
            <select value={values.method_id} onChange={set('method_id')}>
              <option value="">None</option>
              {lookups.methods.map((m) => (
                <option key={m.method_id} value={m.method_id}>{m.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid2">
          <label>Start date
            <input type="date" value={values.start_date} onChange={set('start_date')} required />
          </label>
          <label>Next renewal date
            <input type="date" value={values.next_renewal_date} onChange={set('next_renewal_date')} required />
          </label>
        </div>

        <label>Status
          <select value={values.status} onChange={set('status')}>
            {lookups.statuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>

        <label>Notes
          <input value={values.notes} onChange={set('notes')} maxLength={255} />
        </label>

        {error && <div className="error">{error}</div>}

        <div className="row buttons">
          <button className="btn primary" disabled={busy}>{isEdit ? 'Save changes' : 'Add'}</button>
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
