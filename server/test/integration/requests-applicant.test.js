// Teste de integrare pentru partea solicitantului (M2, pasul 4a):
// creare ciornă, citire, editare, depunere, listă și auditul lor în tranzacție.
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createUser, loginAs } from '../helpers.js';

const { Request, AuditLog } = models;

let app;
let ana; // solicitantă
let mihai; // alt solicitant
let eva; // evaluatoare
let admin;
let asAna;
let asMihai;

const cerereValida = {
  title: 'Bursă socială semestrul I',
  category: 'bursa_sociala',
  description: 'Solicit bursa socială; venitul pe membru de familie este sub pragul stabilit.',
};

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
  ana = await createUser('applicant');
  mihai = await createUser('applicant');
  eva = await createUser('reviewer');
  admin = await createUser('admin');
  asAna = await loginAs(app, ana);
  asMihai = await loginAs(app, mihai);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function ciornaAnei(overrides = {}) {
  const res = await asAna.post('/api/requests').send({ ...cerereValida, ...overrides });
  expect(res.status).toBe(201);
  return res.body.request;
}

describe('POST /api/requests — creare ciornă', () => {
  it('creează o ciornă a solicitantului logat', async () => {
    const res = await asAna.post('/api/requests').send(cerereValida);

    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({ ...cerereValida, status: 'draft', applicantId: ana.id, reviewerId: null });
  });

  it('ignoră status, applicantId și reviewerId trimise de client (mass assignment)', async () => {
    const res = await asAna
      .post('/api/requests')
      .send({ ...cerereValida, status: 'approved', applicantId: mihai.id, reviewerId: eva.id });

    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({ status: 'draft', applicantId: ana.id, reviewerId: null });
  });

  it('validează câmpurile', async () => {
    const res = await asAna.post('/api/requests').send({ title: 'Abc', category: 'vacanta', description: 'scurt' });

    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['title', 'category', 'description']));
  });

  it('doar solicitanții pot crea cereri (evaluator / admin → 403)', async () => {
    expect((await (await loginAs(app, eva)).post('/api/requests').send(cerereValida)).status).toBe(403);
    expect((await (await loginAs(app, admin)).post('/api/requests').send(cerereValida)).status).toBe(403);
  });

  it('fără login → 401', async () => {
    expect((await request(app).post('/api/requests').send(cerereValida)).status).toBe(401);
  });

  it('scrie în audit request.create', async () => {
    const cerere = await ciornaAnei();
    const entry = await AuditLog.findOne({ where: { action: 'request.create', targetId: cerere.id } });
    expect(entry).toMatchObject({ actorId: ana.id, targetType: 'request', toStatus: 'draft', outcome: 'success' });
  });
});

describe('GET /api/requests/:id — citire și acces', () => {
  it('proprietara își vede cererea, cu acțiunile posibile', async () => {
    const cerere = await ciornaAnei();
    const res = await asAna.get(`/api/requests/${cerere.id}`);

    expect(res.status).toBe(200);
    expect(res.body.request.id).toBe(cerere.id);
    expect(res.body.request.allowedActions).toEqual(['submit']);
    expect(res.body.request.canEdit).toBe(true);
    expect(res.body.request.applicant).toMatchObject({ id: ana.id });
    expect(res.body.request.applicant.passwordHash).toBeUndefined();
  });

  it('IDOR: alt solicitant primește 404, iar încercarea apare în audit', async () => {
    const cerere = await ciornaAnei();
    const res = await asMihai.get(`/api/requests/${cerere.id}`);

    expect(res.status).toBe(404);
    const denied = await AuditLog.findOne({ where: { action: 'access.denied', targetId: cerere.id } });
    expect(denied).toMatchObject({ actorId: mihai.id, outcome: 'denied' });
  });

  it('o cerere care chiar nu există primește același 404', async () => {
    const res = await asMihai.get('/api/requests/99999');
    expect(res.status).toBe(404);
  });

  it('un evaluator nerepartizat nu vede cererea (404); adminul o vede (200)', async () => {
    const cerere = await ciornaAnei();
    expect((await (await loginAs(app, eva)).get(`/api/requests/${cerere.id}`)).status).toBe(404);
    expect((await (await loginAs(app, admin)).get(`/api/requests/${cerere.id}`)).status).toBe(200);
  });

  it('un id invalid (text) → 400', async () => {
    expect((await asAna.get('/api/requests/abc')).status).toBe(400);
  });
});

describe('PATCH /api/requests/:id — editare', () => {
  it('proprietara își editează ciorna; versiunea crește', async () => {
    const cerere = await ciornaAnei();
    const res = await asAna.patch(`/api/requests/${cerere.id}`).send({ title: 'Bursă socială — actualizat' });

    expect(res.status).toBe(200);
    expect(res.body.request.title).toBe('Bursă socială — actualizat');
    expect(res.body.request.version).toBe(cerere.version + 1);
  });

  it('editarea nu poate schimba starea (status e ignorat)', async () => {
    const cerere = await ciornaAnei();
    const res = await asAna.patch(`/api/requests/${cerere.id}`).send({ status: 'approved', title: 'Titlu nou valid' });

    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe('draft');
  });

  it('un corp gol sau fără câmpuri cunoscute → 400', async () => {
    const cerere = await ciornaAnei();
    expect((await asAna.patch(`/api/requests/${cerere.id}`).send({ status: 'approved' })).status).toBe(400);
  });

  it('IDOR: alt solicitant nu poate edita (404), iar cererea rămâne neschimbată', async () => {
    const cerere = await ciornaAnei();
    const res = await asMihai.patch(`/api/requests/${cerere.id}`).send({ title: 'Modificat de Mihai' });

    expect(res.status).toBe(404);
    expect((await Request.findByPk(cerere.id)).title).toBe(cerereValida.title);
  });

  it('scrie în audit ce câmpuri s-au schimbat, cu valoarea veche și cea nouă', async () => {
    const cerere = await ciornaAnei();
    await asAna.patch(`/api/requests/${cerere.id}`).send({ title: 'Titlu schimbat aici' });
    const entry = await AuditLog.findOne({ where: { action: 'request.update', targetId: cerere.id } });

    expect(entry.details).toEqual({
      fields: ['title'],
      changes: { title: { before: cerere.title, after: 'Titlu schimbat aici' } },
    });
  });

  it('un câmp trimis cu aceeași valoare nu apare ca schimbare', async () => {
    const cerere = await ciornaAnei();
    await asAna.patch(`/api/requests/${cerere.id}`).send({ title: cerere.title, category: 'bursa_merit' });
    const entry = await AuditLog.findOne({ where: { action: 'request.update', targetId: cerere.id } });

    expect(entry.details.fields).toEqual(['category']);
    expect(Object.keys(entry.details.changes)).toEqual(['category']);
  });

  it('AUD: din cronologie se poate afla ce a văzut evaluatorul ÎNAINTE de editarea de la clarificări', async () => {
    // Ana scrie „1200 lei”, evaluatoarea cere clarificări, Ana schimbă în „2500 lei”.
    const { body } = await asAna.post('/api/requests').send({
      title: 'Bursă socială cu venit',
      category: 'bursa_sociala',
      description: 'Venitul familiei este de 1200 lei pe membru.',
    });
    const id = body.request.id;
    const admin = await createUser('admin');
    const eva = await createUser('reviewer');
    const [asAdmin, asEva] = await Promise.all([loginAs(app, admin), loginAs(app, eva)]);
    await asAna.post(`/api/requests/${id}/submit`);
    await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
    await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'request_clarification', reason: 'Confirmați venitul exact.' });
    await asAna.patch(`/api/requests/${id}`).send({ description: 'Venitul familiei este de 2500 lei pe membru, am greșit.' });

    const timeline = (await asAdmin.get(`/api/requests/${id}/timeline`)).body;
    const edit = timeline.events.find((e) => e.action === 'request.update');

    expect(edit.fromStatus).toBe('clarification_requested');
    expect(edit.details.changes.description).toEqual({
      before: 'Venitul familiei este de 1200 lei pe membru.',
      after: 'Venitul familiei este de 2500 lei pe membru, am greșit.',
    });
  });
});

describe('POST /api/requests/:id/submit — depunere', () => {
  it('trece cererea din draft în submitted și setează data depunerii', async () => {
    const cerere = await ciornaAnei();
    const res = await asAna.post(`/api/requests/${cerere.id}/submit`);

    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe('submitted');
    expect(res.body.request.submittedAt).toBeTruthy();
  });

  it('depunerea repetată → 409, starea nu se schimbă', async () => {
    const cerere = await ciornaAnei();
    await asAna.post(`/api/requests/${cerere.id}/submit`);
    const second = await asAna.post(`/api/requests/${cerere.id}/submit`);

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('INVALID_TRANSITION');
    expect(await AuditLog.count({ where: { action: 'request.submit', outcome: 'success' } })).toBe(1);
  });

  it('o încercare refuzată apare în audit cu outcome denied', async () => {
    const cerere = await ciornaAnei();
    await asAna.post(`/api/requests/${cerere.id}/submit`);
    await asAna.post(`/api/requests/${cerere.id}/submit`);

    const denied = await AuditLog.findOne({ where: { action: 'request.submit', outcome: 'denied' } });
    expect(denied).not.toBeNull();
    expect(denied.details).toMatchObject({ code: 'INVALID_TRANSITION' });
  });

  it('după depunere, editarea → 409', async () => {
    const cerere = await ciornaAnei();
    await asAna.post(`/api/requests/${cerere.id}/submit`);
    const res = await asAna.patch(`/api/requests/${cerere.id}`).send({ title: 'Prea târziu pentru asta' });

    expect(res.status).toBe(409);
  });

  it('IDOR: alt solicitant nu poate depune cererea Anei (404)', async () => {
    const cerere = await ciornaAnei();
    expect((await asMihai.post(`/api/requests/${cerere.id}/submit`)).status).toBe(404);
    expect((await Request.findByPk(cerere.id)).status).toBe('draft');
  });

  it('adminul nu poate depune în numele solicitantului (403)', async () => {
    const cerere = await ciornaAnei();
    expect((await (await loginAs(app, admin)).post(`/api/requests/${cerere.id}/submit`)).status).toBe(403);
  });

  it('auditul păstrează starea dinainte și de după', async () => {
    const cerere = await ciornaAnei();
    await asAna.post(`/api/requests/${cerere.id}/submit`);
    const entry = await AuditLog.findOne({ where: { action: 'request.submit', outcome: 'success' } });

    expect(entry).toMatchObject({ actorId: ana.id, fromStatus: 'draft', toStatus: 'submitted', targetId: cerere.id });
  });
});

describe('Invariantul I3: auditul se salvează ÎMPREUNĂ cu schimbarea de stare', () => {
  it('dacă scrierea auditului eșuează, cererea rămâne draft (rollback)', async () => {
    const cerere = await ciornaAnei();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Simulăm o defecțiune: următoarea scriere în audit_logs aruncă eroare.
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disc plin (simulat)'));

    const res = await asAna.post(`/api/requests/${cerere.id}/submit`);

    expect(res.status).toBe(500);
    const fromDb = await Request.findByPk(cerere.id);
    expect(fromDb.status).toBe('draft'); // schimbarea de stare a fost anulată
    expect(fromDb.submittedAt).toBeNull();
    expect(fromDb.version).toBe(cerere.version);
  });
});

describe('GET /api/requests — listă', () => {
  it('solicitantul vede doar cererile proprii', async () => {
    await ciornaAnei();
    await ciornaAnei({ title: 'A doua cerere a Anei' });
    await asMihai.post('/api/requests').send(cerereValida);

    const res = await asAna.get('/api/requests');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items.every((r) => r.applicantId === ana.id)).toBe(true);
    expect(res.body.total).toBe(2);
  });

  it('adminul vede toate cererile', async () => {
    await ciornaAnei();
    await asMihai.post('/api/requests').send(cerereValida);
    const res = await (await loginAs(app, admin)).get('/api/requests');
    expect(res.body.total).toBe(2);
  });

  it('un evaluator fără cereri repartizate vede o listă goală', async () => {
    await ciornaAnei();
    const res = await (await loginAs(app, eva)).get('/api/requests');
    expect(res.body.items).toEqual([]);
  });
});
