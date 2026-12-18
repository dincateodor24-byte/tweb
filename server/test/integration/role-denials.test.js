// Refuzurile de ROL intră în jurnalul de audit (pachetele AUD + SEC).
// Găsit la revizuirea cu criticul de proiect: requireRole răspundea 403, dar încercarea
// nu era notată nicăieri, deci adminul nu vedea, de exemplu, un solicitant care încearcă
// să-și aprobe singur cererea. Refuzurile de tip „nu e cererea ta” (404) erau deja notate.
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createUser, loginAs } from '../helpers.js';

const { AuditLog, Request } = models;

let app;
let ana;
let eva;
let asAna;
let asEva;
let asAdmin;
let cerere;

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
  ana = await createUser('applicant');
  eva = await createUser('reviewer');
  const admin = await createUser('admin');
  [asAna, asEva, asAdmin] = await Promise.all([ana, eva, admin].map((u) => loginAs(app, u)));
  cerere = await Request.create({
    applicantId: ana.id,
    reviewerId: eva.id,
    title: 'Cerere bursa sociala',
    category: 'bursa_sociala',
    description: 'Descriere de test suficient de lungă pentru validare.',
    status: 'in_review',
    submittedAt: new Date(),
  });
});

const refuzuri = () => AuditLog.findAll({ where: { action: 'access.denied', targetType: 'endpoint' }, order: [['id', 'ASC']] });

describe('refuzurile de rol sunt notate în audit', () => {
  it('solicitantul care încearcă să-și aprobe singur cererea → 403 și intrare în jurnal', async () => {
    const res = await asAna
      .post(`/api/requests/${cerere.id}/decisions`)
      .send({ decision: 'approve', reason: 'Îmi aprob singur cererea, de ce nu.' });
    expect(res.status).toBe(403);

    const [entry] = await refuzuri();
    expect(entry).toBeDefined();
    expect(entry.actorId).toBe(ana.id);
    expect(entry.actorRole).toBe('applicant');
    expect(entry.outcome).toBe('denied');
    expect(entry.details).toEqual({
      method: 'POST',
      path: `/api/requests/${cerere.id}/decisions`,
      requiredRoles: ['reviewer'],
    });

    // Cererea a rămas neatinsă.
    await cerere.reload();
    expect(cerere.status).toBe('in_review');
  });

  it('evaluatorul care încearcă să repartizeze o cerere → 403 și intrare în jurnal', async () => {
    const res = await asEva.post(`/api/requests/${cerere.id}/assign`).send({ reviewerId: eva.id });
    expect(res.status).toBe(403);
    const [entry] = await refuzuri();
    expect(entry.actorId).toBe(eva.id);
    expect(entry.details.requiredRoles).toEqual(['admin']);
  });

  it('refuzurile pe rutele adminului (rapoarte, utilizatori) sunt notate și ele', async () => {
    expect((await asEva.get('/api/reports/summary')).status).toBe(403);
    expect((await asAna.get('/api/users')).status).toBe(403);
    const entries = await refuzuri();
    expect(entries.map((e) => e.details.path)).toEqual(['/api/reports/summary', '/api/users']);
  });

  it('în jurnal nu ajunge partea de după „?” din adresă (poate conține date căutate)', async () => {
    await asEva.get('/api/users?role=admin&q=ceva+personal');
    const [entry] = await refuzuri();
    expect(entry.details.path).toBe('/api/users');
  });

  it('o acțiune permisă rolului NU produce refuz în jurnal', async () => {
    expect((await asAdmin.get('/api/reports/summary')).status).toBe(200);
    expect(await refuzuri()).toHaveLength(0);
  });

  it('fără login → 401, iar refuzul de rol nu se notează (nu știm cine e)', async () => {
    expect((await request(app).get('/api/reports/summary')).status).toBe(401);
    expect(await refuzuri()).toHaveLength(0);
  });

  it('adminul găsește încercările în jurnal, cu filtrul action=access.denied', async () => {
    await asAna.post(`/api/requests/${cerere.id}/decisions`).send({ decision: 'approve', reason: 'Încerc să aprob eu.' });
    const res = await asAdmin.get('/api/audit?action=access.denied');
    expect(res.status).toBe(200);
    const { items } = res.body;
    expect(items.some((e) => e.actor?.id === ana.id && e.targetType === 'endpoint')).toBe(true);
  });
});
