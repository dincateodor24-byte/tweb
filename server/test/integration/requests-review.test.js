// Teste de integrare pentru repartizare, decizii și clarificări (M2, pasul 4b).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createUser, loginAs } from '../helpers.js';

const { Request, Decision, ClarificationReply, AuditLog } = models;

let app;
let ana; // solicitanta, proprietara cererii
let mihai; // alt solicitant
let eva; // evaluatoarea care va fi repartizată
let radu; // alt evaluator
let admin;
let asAna;
let asMihai;
let asEva;
let asRadu;
let asAdmin;

const cerere = {
  title: 'Echivalare credite Erasmus',
  category: 'echivalare_credite',
  description: 'Solicit echivalarea a 30 de credite obținute în mobilitatea Erasmus.',
};

const motiv = 'Documentele sunt complete și corecte.';

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
  [ana, mihai] = [await createUser('applicant'), await createUser('applicant')];
  [eva, radu] = [await createUser('reviewer'), await createUser('reviewer')];
  admin = await createUser('admin');
  [asAna, asMihai, asEva, asRadu, asAdmin] = await Promise.all(
    [ana, mihai, eva, radu, admin].map((u) => loginAs(app, u)),
  );
});

afterEach(() => vi.restoreAllMocks());

/** Ana creează și depune o cerere; întoarce id-ul. */
async function cerereDepusa() {
  const created = await asAna.post('/api/requests').send(cerere);
  await asAna.post(`/api/requests/${created.body.request.id}/submit`);
  return created.body.request.id;
}

/** Cerere depusă și repartizată Evei (in_review). */
async function cerereLaEva() {
  const id = await cerereDepusa();
  const res = await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
  expect(res.status).toBe(200);
  return id;
}

describe('POST /api/requests/:id/assign — repartizare', () => {
  it('adminul repartizează: submitted → in_review, cu evaluatorul ales', async () => {
    const id = await cerereDepusa();
    const res = await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });

    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({ status: 'in_review', reviewerId: eva.id });

    const entry = await AuditLog.findOne({ where: { action: 'request.assign', targetId: id } });
    expect(entry).toMatchObject({
      actorId: admin.id,
      fromStatus: 'submitted',
      toStatus: 'in_review',
      outcome: 'success',
    });
    expect(entry.details).toMatchObject({ reviewerId: eva.id });
  });

  it('evaluatorul ales trebuie să existe și să aibă rolul reviewer (altfel 400)', async () => {
    const id = await cerereDepusa();
    expect((await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: mihai.id })).status).toBe(400);
    expect((await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: 99999 })).status).toBe(400);
    expect((await asAdmin.post(`/api/requests/${id}/assign`).send({})).status).toBe(400);
    expect((await Request.findByPk(id)).status).toBe('submitted');
  });

  it('doar adminul repartizează (solicitant / evaluator → 403)', async () => {
    const id = await cerereDepusa();
    expect((await asAna.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id })).status).toBe(403);
    expect((await asEva.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id })).status).toBe(403);
  });

  it('o ciornă nu poate fi repartizată (409)', async () => {
    const created = await asAna.post('/api/requests').send(cerere);
    const res = await asAdmin.post(`/api/requests/${created.body.request.id}/assign`).send({ reviewerId: eva.id });
    expect(res.status).toBe(409);
  });

  it('după repartizare, Eva vede cererea, iar Radu nu (404)', async () => {
    const id = await cerereLaEva();
    expect((await asEva.get(`/api/requests/${id}`)).status).toBe(200);
    expect((await asEva.get('/api/requests')).body.total).toBe(1);
    expect((await asRadu.get(`/api/requests/${id}`)).status).toBe(404);
  });

  it('re-repartizare: starea rămâne in_review, accesul trece la noul evaluator', async () => {
    const id = await cerereLaEva();
    const res = await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: radu.id });

    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({ status: 'in_review', reviewerId: radu.id });
    expect((await asEva.get(`/api/requests/${id}`)).status).toBe(404);
    expect((await asRadu.get(`/api/requests/${id}`)).status).toBe(200);

    const entry = await AuditLog.findOne({ where: { action: 'request.reassign', targetId: id } });
    expect(entry.details).toMatchObject({ reviewerId: radu.id, previousReviewerId: eva.id });
  });

  it('re-repartizarea către același evaluator → 409', async () => {
    const id = await cerereLaEva();
    const res = await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
    expect(res.status).toBe(409);
  });
});

describe('POST /api/requests/:id/decisions — decizii', () => {
  it('Eva aprobă: starea devine approved, decizia și motivul sunt salvate', async () => {
    const id = await cerereLaEva();
    const res = await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });

    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe('approved');
    expect(res.body.request.decidedAt).toBeTruthy();
    expect(res.body.request.decisions).toHaveLength(1);
    expect(res.body.request.decisions[0]).toMatchObject({ decision: 'approve', reason: motiv, reviewerId: eva.id });

    const entry = await AuditLog.findOne({ where: { action: 'request.approve', targetId: id } });
    expect(entry).toMatchObject({ actorId: eva.id, fromStatus: 'in_review', toStatus: 'approved', outcome: 'success' });
    expect(entry.details).toMatchObject({ reason: motiv });
  });

  it('Eva respinge: starea devine rejected', async () => {
    const id = await cerereLaEva();
    const res = await asEva
      .post(`/api/requests/${id}/decisions`)
      .send({ decision: 'reject', reason: 'Nu sunt îndeplinite condițiile de eligibilitate.' });
    expect(res.body.request.status).toBe('rejected');
  });

  it('motivul e obligatoriu, de minimum 10 caractere; decizia trebuie să fie validă', async () => {
    const id = await cerereLaEva();
    expect((await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: 'ok' })).status).toBe(400);
    expect((await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve' })).status).toBe(400);
    expect((await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'aproba_tot', reason: motiv })).status).toBe(400);
    expect(await Decision.count()).toBe(0);
  });

  it('IDOR: Radu, nerepartizat, nu poate decide (404), iar cererea nu se schimbă', async () => {
    const id = await cerereLaEva();
    const res = await asRadu.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });

    expect(res.status).toBe(404);
    expect((await Request.findByPk(id)).status).toBe('in_review');
    expect(await AuditLog.count({ where: { action: 'access.denied', actorId: radu.id } })).toBe(1);
  });

  it('solicitantul și adminul nu pot decide (403)', async () => {
    const id = await cerereLaEva();
    expect((await asAna.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv })).status).toBe(403);
    expect((await asAdmin.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv })).status).toBe(403);
  });

  it('a doua decizie pe o cerere finală → 409; rămâne o singură decizie', async () => {
    const id = await cerereLaEva();
    await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });
    const again = await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'reject', reason: motiv });

    expect(again.status).toBe(409);
    expect((await Request.findByPk(id)).status).toBe('approved');
    expect(await Decision.count({ where: { requestId: id } })).toBe(1);
  });

  it('concurență: două aprobări simultane → exact una reușește, cealaltă 409', async () => {
    const id = await cerereLaEva();
    const send = () => asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });
    const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort();

    expect(statuses).toEqual([200, 409]);
    expect(await Decision.count({ where: { requestId: id } })).toBe(1);
    expect(await AuditLog.count({ where: { action: 'request.approve', outcome: 'success' } })).toBe(1);
  });

  it('I3: dacă auditul eșuează, nu rămâne nici decizia, nici schimbarea de stare', async () => {
    const id = await cerereLaEva();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disc plin (simulat)'));

    const res = await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });

    expect(res.status).toBe(500);
    expect((await Request.findByPk(id)).status).toBe('in_review');
    expect(await Decision.count({ where: { requestId: id } })).toBe(0);
  });
});

describe('Ciclul de clarificări', () => {
  const intrebare = 'Vă rog atașați foaia matricolă emisă de universitatea parteneră.';

  async function cerereCuClarificari() {
    const id = await cerereLaEva();
    const res = await asEva
      .post(`/api/requests/${id}/decisions`)
      .send({ decision: 'request_clarification', reason: intrebare });
    expect(res.status).toBe(200);
    return id;
  }

  it('evaluatorul cere clarificări: solicitanta poate edita și răspunde', async () => {
    const id = await cerereCuClarificari();
    const res = await asAna.get(`/api/requests/${id}`);

    expect(res.body.request.status).toBe('clarification_requested');
    expect(res.body.request.canEdit).toBe(true);
    expect(res.body.request.allowedActions).toEqual(['respond_clarification']);
  });

  it('I2: editarea cererii NU modifică întrebarea evaluatorului', async () => {
    const id = await cerereCuClarificari();
    const edit = await asAna
      .patch(`/api/requests/${id}`)
      .send({ description: 'Descriere completată: am atașat și foaia matricolă cerută.' });
    expect(edit.status).toBe(200);

    const decisions = await Decision.findAll({ where: { requestId: id } });
    expect(decisions).toHaveLength(1);
    expect(decisions[0].reason).toBe(intrebare);
    expect(edit.body.request.decisions[0].reason).toBe(intrebare);
  });

  it('solicitanta răspunde: cererea revine în in_review, răspunsul e salvat', async () => {
    const id = await cerereCuClarificari();
    const res = await asAna
      .post(`/api/requests/${id}/clarification-replies`)
      .send({ message: 'Am atașat foaia matricolă.' });

    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe('in_review');
    expect(res.body.request.replies).toHaveLength(1);
    expect(res.body.request.replies[0]).toMatchObject({ message: 'Am atașat foaia matricolă.', authorId: ana.id });

    const entry = await AuditLog.findOne({ where: { action: 'request.respond_clarification', targetId: id } });
    expect(entry).toMatchObject({ fromStatus: 'clarification_requested', toStatus: 'in_review' });
  });

  it('răspunsul are minimum 5 caractere', async () => {
    const id = await cerereCuClarificari();
    expect((await asAna.post(`/api/requests/${id}/clarification-replies`).send({ message: 'da' })).status).toBe(400);
  });

  it('IDOR: Mihai nu poate răspunde în locul Anei (404)', async () => {
    const id = await cerereCuClarificari();
    const res = await asMihai.post(`/api/requests/${id}/clarification-replies`).send({ message: 'Răspuns fals' });
    expect(res.status).toBe(404);
    expect(await ClarificationReply.count()).toBe(0);
  });

  it('nu se poate răspunde când nu s-au cerut clarificări (409)', async () => {
    const id = await cerereLaEva();
    const res = await asAna.post(`/api/requests/${id}/clarification-replies`).send({ message: 'Răspuns nesolicitat' });
    expect(res.status).toBe(409);
  });

  it('ciclu complet: clarificare → răspuns → aprobare; deciziile rămân în ordine', async () => {
    const id = await cerereCuClarificari();
    await asAna.post(`/api/requests/${id}/clarification-replies`).send({ message: 'Am atașat documentul.' });
    const res = await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: motiv });

    expect(res.body.request.status).toBe('approved');
    expect(res.body.request.decisions.map((d) => d.decision)).toEqual(['request_clarification', 'approve']);
  });
});
