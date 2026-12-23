import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ACTION_LABELS, OUTCOME_LABELS, ROLE_LABELS, STATUS_LABELS, formatDateTime } from '../labels.js';

const FIELD_LABELS = { title: 'titlu', category: 'categorie', description: 'descriere' };

// „draft → submitted” devine „Ciornă → Depusă”.
function describeStatus(event) {
  if (!event.toStatus) return '—';
  if (!event.fromStatus) return `→ ${STATUS_LABELS[event.toStatus]}`;
  if (event.fromStatus === event.toStatus) return STATUS_LABELS[event.toStatus];
  return `${STATUS_LABELS[event.fromStatus]} → ${STATUS_LABELS[event.toStatus]}`;
}

export default function Timeline({ requestId, isAdmin }) {
  const [timeline, setTimeline] = useState(null); // { events, consistent, currentStatus, reconstructedStatus }
  const [error, setError] = useState(null);

  useEffect(() => {
    api(`/requests/${requestId}/timeline`)
      .then(setTimeline)
      .catch((err) => setError(err.message));
  }, [requestId]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!timeline) return <p>Se încarcă istoricul…</p>;

  return (
    <>
      {/* Pachetul AUD: starea refăcută DOAR din jurnal trebuie să fie aceeași cu starea din tabel. */}
      {isAdmin && (
        <p className={timeline.consistent ? 'ok' : 'error'}>
          Starea refăcută din jurnal: {STATUS_LABELS[timeline.reconstructedStatus] ?? '—'} ·{' '}
          {timeline.consistent ? 'corespunde cu starea cererii' : 'NU corespunde cu starea cererii'}
        </p>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Când</th>
              <th>Cine</th>
              <th>Ce a făcut</th>
              <th>Stare</th>
              {isAdmin && <th>Rezultat</th>}
              {isAdmin && <th>IP</th>}
            </tr>
          </thead>
          <tbody>
            {timeline.events.map((event) => (
              <tr key={event.id} className={event.outcome === 'success' ? undefined : 'row-denied'}>
                <td>{formatDateTime(event.at)}</td>
                <td>
                  {event.actor?.fullName ?? 'necunoscut'}{' '}
                  <small>({ROLE_LABELS[event.actorRole] ?? event.actorRole})</small>
                </td>
                <td>
                  {ACTION_LABELS[event.action] ?? event.action}
                  {event.details?.fields && (
                    <small> ({event.details.fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')})</small>
                  )}
                </td>
                <td>{describeStatus(event)}</td>
                {isAdmin && <td>{OUTCOME_LABELS[event.outcome]}</td>}
                {isAdmin && <td>{event.ip ?? '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}