// Valorile permise în aplicație, definite O SINGURĂ DATĂ.
// Le folosesc modelele (validare), triggerele SQLite (protecție în baza de date)
// și, mai târziu, mașina de stări și validarea de pe rute.

export const ROLES = Object.freeze(['applicant', 'reviewer', 'admin']);

export const STATUSES = Object.freeze([
  'draft', // ciornă, doar solicitantul o vede
  'submitted', // depusă, așteaptă repartizarea
  'in_review', // la evaluatorul repartizat
  'clarification_requested', // evaluatorul a cerut clarificări
  'approved', // finală
  'rejected', // finală
]);

export const FINAL_STATUSES = Object.freeze(['approved', 'rejected']);

export const CATEGORIES = Object.freeze([
  'bursa_sociala',
  'bursa_merit',
  'cazare_camin',
  'echivalare_credite',
  'adeverinta',
  'transfer',
]);

export const DECISION_TYPES = Object.freeze(['approve', 'reject', 'request_clarification']);

export const AUDIT_OUTCOMES = Object.freeze(['success', 'denied', 'failed']);

export const NOTIFICATION_STATUSES = Object.freeze(['pending', 'sent', 'failed']);

export const ALLOWED_MIME_TYPES = Object.freeze(['application/pdf', 'image/png', 'image/jpeg']);
