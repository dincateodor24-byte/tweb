import { useState } from 'react';
import { STATUS_LABELS, CATEGORY_LABELS } from '../labels.js';

const EMPTY = { status: '', category: '', q: '' };

export default function FiltersBar({ onApply }) {
  // Ce alege utilizatorul în formular. Lista se schimbă abia când apasă „Caută”.
  const [form, setForm] = useState(EMPTY);

  // O singură funcție pentru toate câmpurile: name="status" schimbă form.status etc.
  function handleChange(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  function handleSubmit(event) {
    event.preventDefault();
    onApply({ ...form, q: form.q.trim() });
  }

  function handleReset() {
    setForm(EMPTY);
    onApply(EMPTY);
  }

  return (
    <form className="filters" onSubmit={handleSubmit}>
      <label>
        Stare
        <select name="status" value={form.status} onChange={handleChange}>
          <option value="">Toate</option>
          {Object.entries(STATUS_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label>
        Categorie
        <select name="category" value={form.category} onChange={handleChange}>
          <option value="">Toate</option>
          {Object.entries(CATEGORY_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label>
        Caută în titlu
        <input name="q" type="search" maxLength={100} value={form.q} onChange={handleChange} />
      </label>

      <button type="submit">Caută</button>
      <button type="button" className="secondary" onClick={handleReset}>
        Resetează
      </button>
    </form>
  );
}