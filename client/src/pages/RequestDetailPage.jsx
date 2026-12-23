import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api.js';
import Timeline from '../components/Timeline.jsx';
import { STATUS_LABELS, CATEGORY_LABELS, DECISION_LABELS, formatDate, formatDateTime } from '../labels.js';

export default function RequestDetailPage({user}) {
  // Din adresa /requests/7, useParams() ne dă { id: '7' }.
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api(`/requests/${id}`)
      .then((data) => setRequest(data.request))
      .catch((err) => setError(err.message));
  }, [id]);

  if (error) {
    return (
      <section>
        <Link to="/">← Înapoi la listă</Link>
        <p className="error" role="alert">{error}</p>
      </section>
    );
  }
  if (!request) return <p>Se încarcă cererea…</p>;

  // Deciziile evaluatorului și răspunsurile solicitantului, puse împreună în ordinea în care s-au întâmplat.
  const history = [
    ...request.decisions.map((d) => ({
      key: `d${d.id}`,
      at: d.createdAt,
      who: d.reviewer?.fullName,
      what: DECISION_LABELS[d.decision],
      text: d.reason,
    })),
    ...request.replies.map((r) => ({
      key: `r${r.id}`,
      at: r.createdAt,
      who: r.author?.fullName,
      what: 'Răspuns la clarificări',
      text: r.message,
    })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));

  return (
    <section>
      <Link to="/">← Înapoi la listă</Link>

      <h2>
        #{request.id} {request.title}
      </h2>
      <span className={`badge badge-${request.status}`}>{STATUS_LABELS[request.status]}</span>

      <dl className="details">
        <dt>Categorie</dt>
        <dd>{CATEGORY_LABELS[request.category]}</dd>
        <dt>Solicitant</dt>
        <dd>{request.applicant?.fullName}</dd>
        <dt>Evaluator</dt>
        <dd>{request.reviewer?.fullName ?? 'nerepartizat'}</dd>
        <dt>Creată</dt>
        <dd>{formatDate(request.createdAt)}</dd>
        <dt>Depusă</dt>
        <dd>{formatDate(request.submittedAt)}</dd>
        <dt>Decisă</dt>
        <dd>{formatDate(request.decidedAt)}</dd>
      </dl>

      <h3>Descriere</h3>
      <p className="description">{request.description}</p>

      <h3>Atașamente</h3>
      {request.attachments.length === 0 ? (
        <p>Niciun atașament.</p>
      ) : (
        <ul>
          {request.attachments.map((file) => (
            <li key={file.id}>
              <a href={`/api/attachments/${file.id}`}>{file.originalName}</a> ({Math.ceil(file.sizeBytes / 1024)} KB)
            </li>
          ))}
        </ul>
      )}

      <h3>Decizii și clarificări</h3>
      {history.length === 0 ? (
        <p>Încă nu există.</p>
      ) : (
        <ol className="history">
          {history.map((item) => (
            <li key={item.key}>
              <strong>{item.what}</strong> · {item.who} · {formatDateTime(item.at)}
              <p>{item.text}</p>
            </li>
          ))}
        </ol>
      )}
      
      <h3>Istoric (jurnalul de audit)</h3>
      <Timeline requestId={request.id} isAdmin={user.role === 'admin'} />
    </section>
  );
}