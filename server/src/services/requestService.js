// Regulile de business pentru cereri.
// Fiecare operație care schimbă ceva rulează într-o TRANZACȚIE împreună cu auditul ei (invariantul I3).
import { Op } from 'sequelize';
import { sequelize, models } from '../models/index.js';
import { withTransaction } from '../db.js';
import { checkTransition, canEdit, allowedActions } from '../domain/workflow.js';
import { forbidden, notFound, conflict, badRequest } from '../errors.js';
import { recordAudit, getTimeline as buildTimeline } from './auditService.js';
import { requestScope, findVisibleRequest } from './access.js';
import { queueNotifications, scheduleDispatch } from './notificationService.js';

const { Request, User, Decision, ClarificationReply, Attachment } = models;

// Câmpurile pe care solicitantul le poate scrie. Orice altceva (status, applicantId...) e ignorat.
const EDITABLE_FIELDS = ['title', 'category', 'description'];

const PERSON = ['id', 'fullName', 'email', 'role'];

// Ce se încarcă împreună cu o cerere la afișarea detaliilor
const DETAIL_INCLUDE = [
  { model: User, as: 'applicant', attributes: PERSON },
  { model: User, as: 'reviewer', attributes: PERSON },
  { model: Decision, as: 'decisions', include: [{ model: User, as: 'reviewer', attributes: PERSON }] },
  { model: ClarificationReply, as: 'replies', include: [{ model: User, as: 'author', attributes: PERSON }] },
  { model: Attachment, as: 'attachments', attributes: ['id', 'originalName', 'mimeType', 'sizeBytes', 'createdAt'] },
];

// Codurile mașinii de stări → erori HTTP
function transitionError(result) {
  switch (result.code) {
    case 'FORBIDDEN':
      return forbidden(result.message);
    case 'NOT_FOUND':
      return notFound('Cererea nu există');
    case 'INVALID_TRANSITION':
      return conflict(result.message, 'INVALID_TRANSITION');
    default:
      return badRequest(result.message);
  }
}

/** Transformă o cerere în răspunsul API, cu acțiunile posibile pentru utilizatorul curent. */
export function toDto(request, user) {
  const plain = request.get({ plain: true });
  const sortByDate = (list = []) => [...list].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return {
    ...plain,
    ...(plain.decisions && { decisions: sortByDate(plain.decisions) }),
    ...(plain.replies && { replies: sortByDate(plain.replies) }),
    allowedActions: allowedActions(user, plain),
    canEdit: canEdit(user, plain),
  };
}

export async function createDraft(user, data, { ip, now = new Date() } = {}) {
  return withTransaction(async (transaction) => {
    const fields = Object.fromEntries(EDITABLE_FIELDS.filter((f) => f in data).map((f) => [f, data[f]]));
    const request = await Request.create(
      { ...fields, applicantId: user.id, status: 'draft', createdAt: now, updatedAt: now },
      { transaction },
    );
    await recordAudit(
      {
        actor: user,
        action: 'request.create',
        targetType: 'request',
        targetId: request.id,
        toStatus: 'draft',
        outcome: 'success',
        details: { title: request.title, category: request.category },
        ip,
        at: now,
      },
      { transaction },
    );
    return request;
  });
}

export async function getRequest(user, id, { ip } = {}) {
  const request = await findVisibleRequest(user, id, { ip, include: DETAIL_INCLUDE });
  return toDto(request, user);
}

/** Cronologia: aceeași regulă de acces ca la citirea cererii (404 dacă nu ai voie). */
export async function getTimeline(user, id, { ip } = {}) {
  const request = await findVisibleRequest(user, id, { ip });
  return buildTimeline(request, user);
}

// Lista albă pentru sortare (folosită și de validarea din rută).
export const SORTABLE_FIELDS = Object.freeze(['createdAt', 'updatedAt', 'submittedAt', 'title', 'status']);

/**
 * Lista de cereri cu filtre, căutare, sortare și paginare.
 * Regula de acces (requestScope) se combină cu filtrele prin ȘI, deci filtrele pot doar
 * restrânge rezultatele, niciodată lărgi.
 */
export async function listRequests(
  user,
  { status, category, reviewerId, q, sort = 'createdAt', order = 'desc', page = 1, pageSize = 20 } = {},
) {
  if (reviewerId && user.role !== 'admin') {
    throw forbidden('Doar administratorii pot filtra după evaluator');
  }
  if (!SORTABLE_FIELDS.includes(sort)) throw badRequest('Câmp de sortare nepermis');

  const filters = [];
  if (status?.length) filters.push({ status: { [Op.in]: status } });
  if (category) filters.push({ category });
  if (reviewerId) filters.push({ reviewerId });
  if (q) {
    // instr(lower(title), lower(q)) > 0 caută textul EXACT: „%” și „_” nu sunt șabloane, ca la LIKE.
    // Valoarea q ajunge în SQL ca parametru, nu lipită în text.
    filters.push(
      sequelize.where(sequelize.fn('instr', sequelize.fn('lower', sequelize.col('Request.title')), q.toLowerCase()), Op.gt, 0),
    );
  }

  const direction = order === 'asc' ? 'ASC' : 'DESC';
  const { rows, count } = await Request.findAndCountAll({
    where: { [Op.and]: [requestScope(user), ...filters] },
    include: [
      { model: User, as: 'applicant', attributes: PERSON },
      { model: User, as: 'reviewer', attributes: PERSON },
    ],
    // id ca al doilea criteriu: ordinea rămâne stabilă între pagini când două cereri au aceeași valoare.
    order: [
      [sort, direction],
      ['id', direction],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  return {
    items: rows.map((r) => toDto(r, user)),
    page,
    pageSize,
    total: count,
    totalPages: Math.ceil(count / pageSize),
    sort,
    order,
  };
}

export async function updateRequest(user, id, data, { ip, now = new Date() } = {}) {
  const request = await findVisibleRequest(user, id, { ip });

  if (user.role !== 'applicant') throw forbidden('Doar solicitantul își poate edita cererea');
  if (!canEdit(user, request)) {
    throw conflict(`Cererea nu mai poate fi editată în starea ${request.status}`, 'INVALID_TRANSITION');
  }

  // Păstrăm doar câmpurile care chiar se schimbă, iar pentru jurnal și valoarea de dinainte.
  const changed = EDITABLE_FIELDS.filter((f) => f in data && data[f] !== request[f]);
  const changes = Object.fromEntries(changed.map((f) => [f, data[f]]));
  const history = Object.fromEntries(changed.map((f) => [f, { before: request[f], after: data[f] }]));

  await withTransaction(async (transaction) => {
    // Actualizare CONDIȚIONATĂ: reușește doar dacă starea nu s-a schimbat între timp.
    const [affected] = await Request.update(
      { ...changes, version: sequelize.literal('version + 1'), updatedAt: now },
      { where: { id, status: request.status }, transaction },
    );
    if (affected === 0) throw conflict('Cererea a fost modificată între timp', 'INVALID_TRANSITION');

    await recordAudit(
      {
        actor: user,
        action: 'request.update',
        targetType: 'request',
        targetId: id,
        fromStatus: request.status,
        toStatus: request.status,
        outcome: 'success',
        // Notăm ce câmpuri s-au schimbat și DIN CE ÎN CE, ca istoricul conținutului să poată fi refăcut.
        details: { fields: changed, changes: history },
        ip,
        at: now,
      },
      { transaction },
    );
  });

  return getRequest(user, id, { ip });
}

/**
 * „Plicul” comun pentru toate schimbările de stare:
 *   1. găsește cererea (doar dacă ai voie s-o vezi, altfel 404)
 *   2. întreabă mașina de stări dacă acțiunea e permisă (altfel 403 / 404 / 409 + audit „denied”)
 *   3. într-o tranzacție: actualizare condiționată + pași suplimentari + audit
 *
 * @param {object} p
 * @param {object} p.user
 * @param {number} p.id
 * @param {string} p.action            numele din domain/workflow.js
 * @param {object} [p.changes]         câmpuri suplimentare de actualizat pe cerere
 * @param {Function} [p.extra]         async (transaction, request) => void, pași în aceeași tranzacție
 * @param {object} [p.details]         detalii pentru audit
 * @param {string} [p.ip]
 * @param {Date} [p.now]
 */
export async function applyTransition({ user, id, action, changes = {}, extra, details, ip, now = new Date() }) {
  const request = await findVisibleRequest(user, id, { ip });
  const check = checkTransition({ action, user, request });

  if (!check.ok) {
    await recordAudit({
      actor: user,
      action: `request.${action}`,
      targetType: 'request',
      targetId: id,
      fromStatus: request.status,
      outcome: 'denied',
      details: { code: check.code },
      ip,
      at: now,
    });
    throw transitionError(check);
  }

  const notificationIds = await withTransaction(async (transaction) => {
    const [affected] = await Request.update(
      { ...changes, status: check.to, version: sequelize.literal('version + 1'), updatedAt: now },
      // WHERE status = starea citită: dacă între timp altă cerere a schimbat-o, nu se modifică nimic.
      { where: { id, status: check.from }, transaction },
    );
    if (affected === 0) {
      throw conflict('Cererea a fost modificată între timp; reîncărcați și încercați din nou', 'INVALID_TRANSITION');
    }

    if (extra) await extra(transaction, request);

    await recordAudit(
      {
        actor: user,
        action: `request.${action}`,
        targetType: 'request',
        targetId: id,
        fromStatus: check.from,
        toStatus: check.to,
        outcome: 'success',
        details,
        ip,
        at: now,
      },
      { transaction },
    );

    // Emailurile intră în coadă tot în tranzacție: dacă ceva de mai sus eșuează, nu pleacă nimic.
    return queueNotifications(action, request, { reviewerId: changes.reviewerId, details, transaction });
  });

  // Trimiterea propriu-zisă: după commit, în fundal, fără să întârzie răspunsul.
  scheduleDispatch(notificationIds);

  return getRequest(user, id, { ip });
}

export async function submitRequest(user, id, { ip, now = new Date() } = {}) {
  return applyTransition({ user, id, action: 'submit', changes: { submittedAt: now }, ip, now });
}

/**
 * Adminul repartizează cererea unui evaluator.
 * Dacă cererea e `submitted`, e o repartizare (→ in_review);
 * dacă e deja în evaluare, e o re-repartizare (starea rămâne aceeași).
 */
export async function assignReviewer(user, id, reviewerId, { ip, now = new Date() } = {}) {
  const reviewer = await User.findByPk(reviewerId);
  if (!reviewer || reviewer.role !== 'reviewer') {
    throw badRequest('Evaluator invalid', [{ path: 'reviewerId', message: 'Utilizatorul ales nu este evaluator' }]);
  }

  const request = await findVisibleRequest(user, id, { ip });
  const action = request.status === 'submitted' ? 'assign' : 'reassign';
  if (action === 'reassign' && request.reviewerId === reviewerId) {
    throw conflict('Cererea este deja repartizată acestui evaluator');
  }

  return applyTransition({
    user,
    id,
    action,
    changes: { reviewerId },
    details: { reviewerId, previousReviewerId: request.reviewerId },
    ip,
    now,
  });
}

/**
 * Evaluatorul repartizat decide: approve | reject | request_clarification.
 * Decizia și motivul se scriu în `decisions` (append-only) ÎN ACEEAȘI tranzacție cu starea și auditul.
 */
export async function decide(user, id, { decision, reason }, { ip, now = new Date() } = {}) {
  const isFinal = decision === 'approve' || decision === 'reject';
  return applyTransition({
    user,
    id,
    action: decision,
    changes: isFinal ? { decidedAt: now } : {},
    extra: (transaction) =>
      Decision.create({ requestId: id, reviewerId: user.id, decision, reason, createdAt: now }, { transaction }),
    details: { decision, reason },
    ip,
    now,
  });
}

/** Solicitantul răspunde la clarificări; cererea revine la evaluator. */
export async function replyToClarification(user, id, { message }, { ip, now = new Date() } = {}) {
  return applyTransition({
    user,
    id,
    action: 'respond_clarification',
    extra: (transaction) =>
      ClarificationReply.create({ requestId: id, authorId: user.id, message, createdAt: now }, { transaction }),
    details: { message },
    ip,
    now,
  });
}
