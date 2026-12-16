// REGULA DE ACCES la cereri, într-un singur loc (ADR 0002, varianta Z1).
// Orice citire a unei cereri trece pe aici. Dacă o rută nouă uită să o folosească,
// testele IDOR din test/integration/ pică.
import { models } from '../models/index.js';
import { notFound } from '../errors.js';
import { recordAudit } from './auditService.js';

/**
 * Condiția WHERE care limitează cererile la cele pe care `user` are voie să le vadă:
 *   solicitant → doar cererile proprii
 *   evaluator  → doar cererile repartizate lui
 *   admin      → toate
 */
export function requestScope(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'reviewer') return { reviewerId: user.id };
  if (user.role === 'applicant') return { applicantId: user.id };
  // Un rol necunoscut nu vede nimic (refuz implicit).
  return { id: null };
}

/**
 * Găsește o cerere pe care `user` are voie să o vadă.
 * Dacă nu există SAU nu e a lui → 404 (nu dezvăluim existența) și notăm încercarea în audit.
 */
export async function findVisibleRequest(user, id, { ip, transaction, include } = {}) {
  const request = await models.Request.findOne({
    where: { ...requestScope(user), id },
    include,
    transaction,
  });
  if (!request) {
    await recordAudit({
      actor: user,
      action: 'access.denied',
      targetType: 'request',
      targetId: id,
      outcome: 'denied',
      ip,
    });
    throw notFound('Cererea nu există');
  }
  return request;
}
