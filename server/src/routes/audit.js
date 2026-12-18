// Jurnalul de audit: /api/audit (pachetul AUD).
// Există DOAR citire. Intenționat nu există rute PUT / PATCH / DELETE: jurnalul nu se modifică
// prin aplicație, iar triggerele SQLite îl protejează și la nivel de bază de date.
import { Router } from 'express';
import { z } from 'zod';
import { AUDIT_OUTCOMES } from '../domain/constants.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { forbidden } from '../errors.js';
import { listAudit, recordAudit } from '../services/auditService.js';

const listQuery = z.object({
  targetType: z.string().max(30).optional(),
  targetId: z.coerce.number().int().positive().optional(),
  actorId: z.coerce.number().int().positive().optional(),
  action: z.string().max(60).optional(),
  outcome: z.enum(AUDIT_OUTCOMES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * Doar adminul citește jurnalul. Ca requireRole, notăm și încercările refuzate, dar cu
 * acțiunea „audit.view”, ca adminul să vadă separat cine a încercat să citească jurnalul.
 */
async function adminOnlyAudited(req, res, next) {
  if (req.user.role === 'admin') return next();
  await recordAudit({ actor: req.user, action: 'audit.view', targetType: 'audit_log', outcome: 'denied', ip: req.ip });
  return next(forbidden('Doar administratorii pot consulta jurnalul de audit'));
}

export function auditRouter() {
  const router = Router();
  router.use(authenticate, adminOnlyAudited);

  router.get('/', validate(listQuery, 'query'), async (req, res) => {
    const filters = req.valid.query;
    const result = await listAudit(filters);
    // Notăm și consultarea reușită, cu filtrele folosite (cine s-a uitat la ce).
    await recordAudit({
      actor: req.user,
      action: 'audit.view',
      targetType: 'audit_log',
      outcome: 'success',
      details: { filters: { ...filters, from: filters.from?.toISOString(), to: filters.to?.toISOString() } },
      ip: req.ip,
    });
    res.json(result);
  });

  return router;
}
