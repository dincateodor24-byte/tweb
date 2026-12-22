import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.js';
import { STATUS_LABELS, CATEGORY_LABELS, formatDate } from '../labels.js';
import FiltersBar from '../components/FiltersBar.jsx';

const TITLES = {
  applicant: 'Cererile mele',
  reviewer: 'Cereri repartizate mie',
  admin: 'Toate cererile',
};

export default function RequestsPage({ user }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ status: '', category: '', q: '' });
  const [data, setData] = useState(null); // răspunsul serverului: { items, page, totalPages, total }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Rulează la început și de fiecare dată când se schimbă `page` sau `filters`.
  useEffect(() => {
    // URLSearchParams construiește partea de după „?” și codifică singur spațiile și diacriticele.
    const params = new URLSearchParams({ page, pageSize: 10 });
    if (filters.status) params.set('status', filters.status);
    if (filters.category) params.set('category', filters.category);
    if (filters.q) params.set('q', filters.q);

    api(`/requests?${params}`)
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [page, filters]);

  function goToPage(newPage) {
    setLoading(true);
    setPage(newPage);
  }

  // Filtre noi → începem iar de la pagina 1.
  function applyFilters(newFilters) {
    setLoading(true);
    setFilters(newFilters);
    setPage(1);
  }

  // Solicitantul își vede doar cererile lui, deci coloana „Solicitant” nu-i folosește.
  const showApplicant = user.role !== 'applicant';

  return (
    <section>
      <h2>{TITLES[user.role]}</h2>

      <FiltersBar onApply={applyFilters} />

      {error && <p className="error" role="alert">{error}</p>}
      {loading && !data && <p>Se încarcă cererile…</p>}
      {data && data.items.length === 0 && <p>Nicio cerere nu corespunde.</p>}

      {data && data.items.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Titlu</th>
                <th>Categorie</th>
                <th>Stare</th>
                {showApplicant && <th>Solicitant</th>}
                <th>Creată</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((request) => (
                <tr key={request.id}>
                  <td>{request.id}</td>
                  <td>
                    <Link to={`/requests/${request.id}`}>{request.title}</Link>
                  </td>
                  <td>{CATEGORY_LABELS[request.category]}</td>
                  <td>
                    <span className={`badge badge-${request.status}`}>{STATUS_LABELS[request.status]}</span>
                  </td>
                  {showApplicant && <td>{request.applicant?.fullName}</td>}
                  <td>{formatDate(request.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.totalPages > 1 && (
        <div className="pagination">
          <button disabled={page === 1 || loading} onClick={() => goToPage(page - 1)}>
            ← Înapoi
          </button>
          <span>
            Pagina {page} din {data.totalPages} ({data.total} cereri)
          </span>
          <button disabled={page === data.totalPages || loading} onClick={() => goToPage(page + 1)}>
            Înainte →
          </button>
        </div>
      )}
    </section>
  );
}