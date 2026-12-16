// Rute doar pentru administrator: rapoarte (/api/reports) și utilizatori (/api/users).
import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../domain/constants.js';
import { validate } from '../middleware/validate.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { getSummary, listUsers } from '../services/reportService.js';

const usersQuery = z.object({
  role: z.enum(ROLES, { error: 'Rol inexistent' }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export function reportsRouter() {
  const router = Router();
  router.use(authenticate, requireRole('admin'));
  router.get('/summary', async (req, res) => {
    res.json(await getSummary());
  });
  return router;
}

export function usersRouter() {
  const router = Router();
  router.use(authenticate, requireRole('admin'));
  router.get('/', validate(usersQuery, 'query'), async (req, res) => {
    res.json(await listUsers(req.valid.query));
  });
  return router;
}
