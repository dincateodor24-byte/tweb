// MAȘINA DE STĂRI a unei cereri.
// Toate regulile de forma „din starea X, acțiunea A, făcută de rolul R, duce în starea Y”
// stau AICI, într-un singur tabel. Nicio altă parte a codului nu decide singură o tranziție.
//
// Funcțiile sunt „pure”: primesc date, întorc un răspuns, nu ating baza de date.
// De aceea pot fi testate foarte simplu (test/unit/workflow.test.js).

// relation = ce legătură trebuie să ai cu cererea:
//   'owner'    → să fii solicitantul care a creat-o
//   'assigned' → să fii evaluatorul repartizat pe ea
//   'any'      → nicio legătură anume (adminul vede tot)
// to = 'same' → starea rămâne aceeași (de exemplu la re-repartizare)
const rule = (r) => Object.freeze({ ...r, from: Object.freeze([...r.from]) });

export const TRANSITIONS = Object.freeze({
  submit: rule({ from: ['draft'], to: 'submitted', role: 'applicant', relation: 'owner' }),
  assign: rule({ from: ['submitted'], to: 'in_review', role: 'admin', relation: 'any' }),
  reassign: rule({ from: ['in_review', 'clarification_requested'], to: 'same', role: 'admin', relation: 'any' }),
  request_clarification: rule({ from: ['in_review'], to: 'clarification_requested', role: 'reviewer', relation: 'assigned' }),
  respond_clarification: rule({ from: ['clarification_requested'], to: 'in_review', role: 'applicant', relation: 'owner' }),
  approve: rule({ from: ['in_review'], to: 'approved', role: 'reviewer', relation: 'assigned' }),
  reject: rule({ from: ['in_review'], to: 'rejected', role: 'reviewer', relation: 'assigned' }),
});

// Stările în care solicitantul își poate modifica conținutul cererii
const EDITABLE_STATUSES = Object.freeze(['draft', 'clarification_requested']);

function hasRelation(relation, user, request) {
  if (relation === 'owner') return request.applicantId === user.id;
  if (relation === 'assigned') return request.reviewerId === user.id;
  return true; // 'any'
}

const fail = (code, message) => ({ ok: false, code, message });

/**
 * Verifică dacă `user` poate face `action` pe `request`.
 * Ordinea verificărilor contează:
 *   1. acțiunea există?            altfel UNKNOWN_ACTION
 *   2. rolul are voie?             altfel FORBIDDEN          (403)
 *   3. cererea e a ta / repartizată ție?  altfel NOT_FOUND   (404, nu dezvăluim existența)
 *   4. starea curentă permite?     altfel INVALID_TRANSITION (409)
 *
 * @returns {{ok: true, from: string, to: string} | {ok: false, code: string, message: string}}
 */
export function checkTransition({ action, user, request }) {
  const r = Object.hasOwn(TRANSITIONS, action) ? TRANSITIONS[action] : null;
  if (!r) return fail('UNKNOWN_ACTION', `Acțiune necunoscută: ${action}`);

  if (user.role !== r.role) {
    return fail('FORBIDDEN', `Rolul ${user.role} nu poate face acțiunea ${action}`);
  }
  if (!hasRelation(r.relation, user, request)) {
    return fail('NOT_FOUND', 'Cererea nu există');
  }
  if (!r.from.includes(request.status)) {
    return fail('INVALID_TRANSITION', `Acțiunea ${action} nu e permisă din starea ${request.status}`);
  }

  const to = r.to === 'same' ? request.status : r.to;
  return { ok: true, from: request.status, to };
}

/** Poate `user` modifica titlul, descrierea, categoria sau atașamentele cererii? */
export function canEdit(user, request) {
  return user.role === 'applicant' && request.applicantId === user.id && EDITABLE_STATUSES.includes(request.status);
}

/** Lista acțiunilor pe care `user` le poate face acum (interfața le arată ca butoane). */
export function allowedActions(user, request) {
  return Object.keys(TRANSITIONS).filter((action) => checkTransition({ action, user, request }).ok);
}
