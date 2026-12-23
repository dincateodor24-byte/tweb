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


export const ROLE_LABELS = {
  applicant: 'solicitant',
  reviewer: 'evaluator',
  admin: 'administrator',
};

// Acțiunile din jurnalul de audit ( docs/packages/AUD.md).
export const ACTION_LABELS = {
  'request.create': 'A creat cererea',
  'request.update': 'A modificat cererea',
  'request.submit': 'A depus cererea',
  'request.assign': 'A repartizat cererea',
  'request.reassign': 'A re-repartizat cererea',
  'request.request_clarification': 'A cerut clarificări',
  'request.respond_clarification': 'A răspuns la clarificări',
  'request.approve': 'A aprobat cererea',
  'request.reject': 'A respins cererea',
  'attachment.upload': 'A încărcat un atașament',
  'attachment.download': 'A descărcat un atașament',
  'access.denied': 'Acces refuzat',
};

export const OUTCOME_LABELS = {
  success: 'reușit',
  denied: 'refuzat',
  failed: 'eșuat',
};