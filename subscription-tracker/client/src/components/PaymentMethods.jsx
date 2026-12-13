import { useState } from 'react';
import { api } from '../api.js';


export default function PaymentMethods({ lookups, onChange }) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState('');
  const [error, setError] = useState('');

  async function add(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/payment-methods', {
        method: 'POST',
        body: { label, method_type: type || lookups.methodTypes[0] },
      });
      setLabel('');
      await onChange();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(m) {
    if (!window.confirm(`Remove "${m.label}"? Subscriptions using it will show no payment method.`)) return;
    try {
      await api(`/payment-methods/${m.method_id}`, { method: 'DELETE' });
      await onChange();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <details className="card">
      <summary><strong>My payment methods</strong> <span className="muted">({lookups.methods.length})</span></summary>

      <ul className="methods">
        {lookups.methods.map((m) => (
          <li key={m.method_id}>
            <span>{m.label} <span className="muted small">({m.method_type})</span></span>
            <button className="btn small danger" onClick={() => remove(m)}>Remove</button>
          </li>
        ))}
        {!lookups.methods.length && <li className="muted">No payment methods yet.</li>}
      </ul>

      <form className="row" onSubmit={add}>
        <input placeholder="e.g. Visa ending 1234" value={label} onChange={(e) => setLabel(e.target.value)} required />
        <select value={type || lookups.methodTypes[0] || ''} onChange={(e) => setType(e.target.value)}>
          {lookups.methodTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button className="btn">Add</button>
      </form>
      {error && <div className="error">{error}</div>}
    </details>
  );
}
