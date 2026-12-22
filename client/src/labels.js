//Textele pe care le vede utilizatorul pentru codurile trimise de server
export const STATUS_LABELS = {
        draft: "Ciorna",
        submitted: 'Depusa',
        in_review: 'In evaluare',
        clarification_requested: 'Clarificari cerute',
        approved: 'Aprobata',
        rejected: 'Respinsa',
};

export const CATEGORY_LABELS = {
  bursa_sociala: 'Bursă socială',
  bursa_merit: 'Bursă de merit',
  cazare_camin: 'Cazare în cămin',
  echivalare_credite: 'Echivalare de credite',
  adeverinta: 'Adeverință',
  transfer: 'Transfer',
};

// „2026-09-21T08:11:00.000Z” → „21.09.2026”
export function formatDate(value) {
  return value ? new Date(value).toLocaleDateString('ro-RO') : '—';
}

export const DECISION_LABELS = {
    approve: 'Aprobata',
    reject: 'Respinsa',
    request_clarification: 'Clarificari cerute',
};

// „2026-09-21T08:11:00.000Z” → „21.09.2026, 11:11”
export function formatDateTime(value) {
  return value ? new Date(value).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' }) : '—';
}