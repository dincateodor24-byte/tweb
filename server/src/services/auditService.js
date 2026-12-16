// Scrierea în jurnalul de audit (pachetul AUD).
// IMPORTANT: când auditul însoțește o schimbare de stare, apelantul trimite `transaction`,
// ca intrarea de audit și schimbarea să fie salvate împreună sau deloc (invariantul I3).
import { Op } from 'sequelize';
import { models } from '../models/index.js';
import { withTransaction } from '../db.js';

const ACTOR = { model: models.User, as: 'actor', attributes: ['id', 'fullName', 'email', 'role'] };

/**
 * @param {object} entry
 * @param {{id:number, role:string}|null} entry.actor  cine a făcut acțiunea (poate lipsi)
 * @param {string} entry.action      de exemplu 'request.approve'
 * @param {string} entry.targetType  de exemplu 'request' sau 'user'
 * @param {number} [entry.targetId]
 * @param {'success'|'denied'|'failed'} entry.outcome
 * @param {string} [entry.fromStatus]
 * @param {string} [entry.toStatus]
 * @param {object} [entry.details]   NICIODATĂ parole sau token-uri
 * @param {string} [entry.ip]
 * @param {Date} [entry.at]          momentul acțiunii (folosit de seed); implicit acum
 * @param {{transaction?: import('sequelize').Transaction}} [options]
 */
export async function recordAudit(entry, { transaction } = {}) {
  const row = {
    actorId: entry.actor?.id ?? null,
    actorRole: entry.actor?.role ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    fromStatus: entry.fromStatus ?? null,
    toStatus: entry.toStatus ?? null,
    outcome: entry.outcome,
    details: entry.details ?? null,
    ip: entry.ip ?? null,
    ...(entry.at ? { createdAt: entry.at } : {}),
  };

  if (transaction) return models.AuditLog.create(row, { transaction });

  // Fără tranzacție primită (de exemplu „acces refuzat”, „login eșuat”): scrierea intră totuși
  // la coada de scrieri, ca să nu se amestece cu tranzacția altei cereri aflate în desfășurare.
  return withTransaction((t) => models.AuditLog.create(row, { transaction: t }));
}

/**
 * Transformă un rând din audit_logs într-un „eveniment” pentru API.
 * `full` = adminul: vede și IP-ul. Ceilalți nu.
 */
function toEvent(row, { full }) {
  const event = {
    id: row.id,
    at: row.createdAt,
    action: row.action,
    actor: row.actor ? { id: row.actor.id, fullName: row.actor.fullName, role: row.actor.role } : null,
    actorRole: row.actorRole,
    targetType: row.targetType,
    targetId: row.targetId,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    outcome: row.outcome,
    details: row.details,
  };
  if (full) event.ip = row.ip;
  return event;
}

/**
 * Reconstituie istoria unei cereri DOAR din jurnalul de audit.
 * Pornim de la „nicio stare” și aplicăm pe rând evenimentele reușite care au toStatus.
 * Dacă lanțul e neîntrerupt (fiecare pas pornește din starea lăsată de cel dinainte)
 * și ajungem la starea reală a cererii, jurnalul e complet: consistent = true.
 *
 * @param {object} request  cererea (deja verificată că utilizatorul are voie să o vadă)
 * @param {object} user     cine cere cronologia
 */
export async function getTimeline(request, user) {
  const full = user.role === 'admin';
  const rows = await models.AuditLog.findAll({
    where: {
      targetType: 'request',
      targetId: request.id,
      // Doar adminul vede încercările refuzate / eșuate.
      ...(full ? {} : { outcome: 'success' }),
    },
    include: [ACTOR],
    // id-ul e crescător, deci păstrează ordinea reală chiar dacă două evenimente au aceeași oră.
    order: [
      ['createdAt', 'ASC'],
      ['id', 'ASC'],
    ],
  });

  let state = null;
  let chainOk = true;
  for (const row of rows) {
    if (row.outcome !== 'success' || !row.toStatus) continue;
    if (row.fromStatus !== null && row.fromStatus !== state) chainOk = false;
    state = row.toStatus;
  }

  return {
    requestId: request.id,
    currentStatus: request.status,
    reconstructedStatus: state,
    consistent: chainOk && state === request.status,
    events: rows.map((row) => toEvent(row, { full })),
  };
}

/** Jurnalul complet, cu filtre și paginare (doar pentru admin; verificarea rolului e în rută). */
export async function listAudit({ targetType, targetId, actorId, action, outcome, from, to, page = 1, pageSize = 50 }) {
  const where = {};
  if (targetType) where.targetType = targetType;
  if (targetId) where.targetId = targetId;
  if (actorId) where.actorId = actorId;
  if (action) where.action = action;
  if (outcome) where.outcome = outcome;
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt[Op.gte] = from;
    if (to) where.createdAt[Op.lte] = to;
  }

  const { rows, count } = await models.AuditLog.findAndCountAll({
    where,
    include: [ACTOR],
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  return {
    items: rows.map((row) => toEvent(row, { full: true })),
    page,
    pageSize,
    total: count,
    totalPages: Math.ceil(count / pageSize),
  };
}
