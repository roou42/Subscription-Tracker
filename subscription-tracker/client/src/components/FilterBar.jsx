import { useState } from 'react';


export default function FilterBar({ lookups, draft, setDraft, onApply, onReset, activeCount }) {
  const [open, setOpen] = useState(true);

  const setField = (key) => (e) => setDraft({ ...draft, [key]: e.target.value });

  const toggle = (key, value) =>
    setDraft((d) => ({
      ...d,
      [key]: d[key].includes(value) ? d[key].filter((x) => x !== value) : [...d[key], value],
    }));

  return (
    <section className="card">
      <button
        type="button"
        className="filters-toggle"
        aria-expanded={open}
        aria-controls="filters-body"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="chevron">{open ? '▾' : '▸'}</span>
        <h2>Filters</h2>
        {activeCount > 0 && <span className="badge">{activeCount} active</span>}
      </button>

      {open && (
        <form
          id="filters-body"
          className="filters"
          onSubmit={(e) => { e.preventDefault(); onApply(); }}
        >
          <label>Search service
            <input value={draft.search} onChange={setField('search')} placeholder="e.g. Netflix" />
          </label>

          <fieldset>
            <legend>Price range ($)</legend>
            <div className="row">
              <input type="number" min="0" step="0.01" placeholder="min" value={draft.minPrice} onChange={setField('minPrice')} />
              <span>to</span>
              <input type="number" min="0" step="0.01" placeholder="max" value={draft.maxPrice} onChange={setField('maxPrice')} />
            </div>
          </fieldset>

          <fieldset>
            <legend>Next renewal between</legend>
            <div className="row">
              <input type="date" value={draft.renewFrom} onChange={setField('renewFrom')} />
              <span>and</span>
              <input type="date" value={draft.renewTo} onChange={setField('renewTo')} />
            </div>
          </fieldset>

          <fieldset>
            <legend>Category</legend>
            <div className="checks">
              {lookups.categories.map((c) => (
                <label key={c.category_id} className="check">
                  <input
                    type="checkbox"
                    checked={draft.categories.includes(c.category_id)}
                    onChange={() => toggle('categories', c.category_id)}
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Status</legend>
            <div className="checks">
              {lookups.statuses.map((s) => (
                <label key={s} className="check">
                  <input
                    type="checkbox"
                    checked={draft.statuses.includes(s)}
                    onChange={() => toggle('statuses', s)}
                  />
                  {s}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="row buttons">
            <button className="btn primary">Apply filters</button>
            <button type="button" className="btn ghost" onClick={onReset}>Reset</button>
          </div>
        </form>
      )}
    </section>
  );
}
