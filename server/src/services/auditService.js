// Scrierea în jurnalul de audit (pachetul AUD).
// IMPORTANT: când auditul însoțește o schimbare de stare, apelantul trimite `transaction`,
// ca intrarea de audit și schimbarea să fie salvate împreună sau deloc (invariantul I3).
import { models } from '../models/index.js';
import { withTransaction } from '../db.js';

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
