// Rutele pentru cereri: /api/requests/...
// Rutele sunt „subțiri”: validează datele, apelează serviciul, trimit răspunsul.
// Regulile de business stau în services/requestService.js și domain/workflow.js.
import { Router } from 'express';
import { z } from 'zod';
import { CATEGORIES, DECISION_TYPES, STATUSES } from '../domain/constants.js';
import { SORTABLE_FIELDS } from '../services/requestService.js';
import { validate } from '../middleware/validate.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as requestService from '../services/requestService.js';
import { uploadSingleFile, handleUpload } from './attachments.js';

const fields = {
  title: z.string().trim().min(5, 'Titlul trebuie să aibă minimum 5 caractere').max(150),
  category: z.enum(CATEGORIES, { error: 'Categorie invalidă' }),
  description: z.string().trim().min(20, 'Descrierea trebuie să aibă minimum 20 de caractere').max(5000),
};

const createSchema = z.object(fields);

// La editare, toate câmpurile sunt opționale, dar măcar unul trebuie trimis.
const updateSchema = z
  .object({ title: fields.title.optional(), category: fields.category.optional(), description: fields.description.optional() })
  .refine((data) => Object.keys(data).length > 0, { message: 'Trimiteți cel puțin un câmp de modificat' });

const idParams = z.object({ id: z.coerce.number().int().positive('Id invalid') });

const assignSchema = z.object({
  reviewerId: z.number({ error: 'Alegeți un evaluator' }).int().positive(),
});

const decisionSchema = z.object({
  decision: z.enum(DECISION_TYPES, { error: 'Decizia trebuie să fie approve, reject sau request_clarification' }),
  reason: z.string().trim().min(10, 'Motivul trebuie să aibă minimum 10 caractere').max(2000),
});

const replySchema = z.object({
  message: z.string().trim().min(5, 'Răspunsul trebuie să aibă minimum 5 caractere').max(2000),
});

// „draft,submitted” → ['draft', 'submitted'], apoi fiecare valoare trebuie să fie o stare reală.
const statusList = z
  .string()
  .transform((s) =>
    s
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(STATUSES, { error: 'Stare inexistentă' })).min(1));

const listQuery = z.object({
  status: statusList.optional(),
  category: z.enum(CATEGORIES, { error: 'Categorie inexistentă' }).optional(),
  reviewerId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().min(1).max(100, 'Textul căutat poate avea maximum 100 de caractere').optional(),
  // LISTA ALBĂ: se poate sorta doar după aceste câmpuri. Orice altceva → 400.
  sort: z.enum(SORTABLE_FIELDS, { error: `Sortare permisă doar după: ${SORTABLE_FIELDS.join(', ')}` }).default('createdAt'),
  order: z.enum(['asc', 'desc'], { error: 'order poate fi asc sau desc' }).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function requestsRouter() {
  const router = Router();
  // Toate rutele de cereri cer login.
  router.use(authenticate);

  router.get('/', validate(listQuery, 'query'), async (req, res) => {
    res.json(await requestService.listRequests(req.user, req.valid.query));
  });

  router.post('/', requireRole('applicant'), validate(createSchema), async (req, res) => {
    const created = await requestService.createDraft(req.user, req.valid.body, { ip: req.ip });
    res.status(201).json({ request: await requestService.getRequest(req.user, created.id, { ip: req.ip }) });
  });

  router.get('/:id', validate(idParams, 'params'), async (req, res) => {
    res.json({ request: await requestService.getRequest(req.user, req.valid.params.id, { ip: req.ip }) });
  });

  // Cronologia (pachetul AUD): istoria cererii reconstituită din jurnalul de audit.
  router.get('/:id/timeline', validate(idParams, 'params'), async (req, res) => {
    res.json(await requestService.getTimeline(req.user, req.valid.params.id, { ip: req.ip }));
  });

  router.patch('/:id', validate(idParams, 'params'), validate(updateSchema), async (req, res) => {
    const updated = await requestService.updateRequest(req.user, req.valid.params.id, req.valid.body, { ip: req.ip });
    res.json({ request: updated });
  });

  router.post('/:id/submit', validate(idParams, 'params'), async (req, res) => {
    res.json({ request: await requestService.submitRequest(req.user, req.valid.params.id, { ip: req.ip }) });
  });

  // Rolul se verifică ÎNAINTE de a citi fișierul: nu primim fișiere de la cine oricum nu are voie.
  router.post('/:id/attachments', requireRole('applicant'), validate(idParams, 'params'), uploadSingleFile, handleUpload);

  // requireRole pus ÎNAINTE de validare: un solicitant primește 403 fără să afle ceva despre evaluatori.
  router.post('/:id/assign', requireRole('admin'), validate(idParams, 'params'), validate(assignSchema), async (req, res) => {
    const { id } = req.valid.params;
    const updated = await requestService.assignReviewer(req.user, id, req.valid.body.reviewerId, { ip: req.ip });
    res.json({ request: updated });
  });

  router.post('/:id/decisions', requireRole('reviewer'), validate(idParams, 'params'), validate(decisionSchema), async (req, res) => {
    const updated = await requestService.decide(req.user, req.valid.params.id, req.valid.body, { ip: req.ip });
    res.json({ request: updated });
  });

  router.post(
    '/:id/clarification-replies',
    requireRole('applicant'),
    validate(idParams, 'params'),
    validate(replySchema),
    async (req, res) => {
      const updated = await requestService.replyToClarification(req.user, req.valid.params.id, req.valid.body, { ip: req.ip });
      res.json({ request: updated });
    },
  );

  return router;
}
