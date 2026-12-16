// Teste pentru pachetul AUD (M2, pasul 4c): reconstituirea istoriei unei cereri
// și accesul la jurnalul de audit.
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createUser, loginAs, PASSWORD } from '../helpers.js';

const { AuditLog } = models;

let app;
let ana;
let mihai;
let eva;
let radu;
let admin;
let asAna;
let asMihai;
let asEva;
let asRadu;
let asAdmin;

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

/** Parcurge un flux complet și întoarce id-ul cererii (stare finală: approved). */
async function fluxComplet() {
  const created = await asAna.post('/api/requests').send({
    title: 'Cazare cămin anul II',
    category: 'cazare_camin',
    description: 'Solicit un loc în cămin pentru anul universitar 2026–2027.',
  });
  const id = created.body.request.id;
  await asAna.post(`/api/requests/${id}/submit`);
  await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
  await asEva
    .post(`/api/requests/${id}/decisions`)
    .send({ decision: 'request_clarification', reason: 'Atașați adeverința de student.' });
  await asAna.patch(`/api/requests/${id}`).send({ description: 'Solicit un loc în cămin; am atașat adeverința de student.' });
  await asAna.post(`/api/requests/${id}/clarification-replies`).send({ message: 'Am atașat adeverința.' });
  await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: 'Dosar complet, criterii îndeplinite.' });
  return id;
}

describe('GET /api/requests/:id/timeline — reconstituirea istoriei', () => {
  it('conține toate evenimentele, în ordine, cu actor, acțiune și stări', async () => {
    const id = await fluxComplet();
    const res = await asAdmin.get(`/api/requests/${id}/timeline`);

    expect(res.status).toBe(200);
    expect(res.body.events.map((e) => e.action)).toEqual([
      'request.create',
      'request.submit',
      'request.assign',
      'request.request_clarification',
      'request.update',
      'request.respond_clarification',
      'request.approve',
    ]);
    expect(res.body.events.map((e) => e.actor.id)).toEqual([ana.id, ana.id, admin.id, eva.id, ana.id, ana.id, eva.id]);
    for (const event of res.body.events) {
      expect(event.at).toBeTruthy();
      expect(event.outcome).toBe('success');
    }
  });

  it('stările se înlănțuie: fiecare pas pornește din starea în care a ajuns cel dinainte', async () => {
    const id = await fluxComplet();
    const { events } = (await asAdmin.get(`/api/requests/${id}/timeline`)).body;

    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].fromStatus).toBe(events[i - 1].toStatus);
    }
  });

  it('starea reconstituită din jurnal coincide cu starea reală a cererii', async () => {
    const id = await fluxComplet();
    const res = await asAdmin.get(`/api/requests/${id}/timeline`);

    expect(res.body).toMatchObject({
      requestId: id,
      currentStatus: 'approved',
      reconstructedStatus: 'approved',
      consistent: true,
    });
  });

  it('detectează o schimbare de stare făcută pe ocolite, fără audit (consistent: false)', async () => {
    const created = await asAna.post('/api/requests').send({
      title: 'Bursă de merit',
      category: 'bursa_merit',
      description: 'Solicit bursa de merit pentru media 9,80 din anul anterior.',
    });
    const id = created.body.request.id;
    // Cineva cu acces direct la baza de date „aprobă” cererea, ocolind aplicația (deci fără audit).
    await models.Request.sequelize.query("UPDATE requests SET status = 'approved' WHERE id = ?", { replacements: [id] });

    const res = await asAdmin.get(`/api/requests/${id}/timeline`);
    expect(res.body).toMatchObject({ currentStatus: 'approved', reconstructedStatus: 'draft', consistent: false });
  });

  it('deciziile apar în cronologie cu motivul lor', async () => {
    const id = await fluxComplet();
    const { events } = (await asAdmin.get(`/api/requests/${id}/timeline`)).body;
    const approve = events.find((e) => e.action === 'request.approve');
    expect(approve.details.reason).toBe('Dosar complet, criterii îndeplinite.');
  });

  it('proprietara și evaluatoarea repartizată văd cronologia, fără IP-uri și fără încercări refuzate', async () => {
    const id = await fluxComplet();
    await asMihai.get(`/api/requests/${id}`); // încercare refuzată (IDOR)

    for (const agent of [asAna, asEva]) {
      const res = await agent.get(`/api/requests/${id}/timeline`);
      expect(res.status).toBe(200);
      expect(res.body.events).toHaveLength(7);
      expect(res.body.events.every((e) => e.ip === undefined)).toBe(true);
      expect(res.body.events.some((e) => e.outcome === 'denied')).toBe(false);
    }
  });

  it('adminul vede și încercările refuzate, cu cine a încercat', async () => {
    const id = await fluxComplet();
    await asMihai.get(`/api/requests/${id}`);
    const { events } = (await asAdmin.get(`/api/requests/${id}/timeline`)).body;

    const denied = events.find((e) => e.action === 'access.denied');
    expect(denied).toMatchObject({ outcome: 'denied', actor: { id: mihai.id } });
    expect(denied.ip).toBeDefined();
  });

  it('IDOR: alt solicitant și un evaluator nerepartizat primesc 404', async () => {
    const id = await fluxComplet();
    expect((await asMihai.get(`/api/requests/${id}/timeline`)).status).toBe(404);
    expect((await asRadu.get(`/api/requests/${id}/timeline`)).status).toBe(404);
  });

  it('o cerere abia creată are un singur eveniment', async () => {
    const created = await asAna.post('/api/requests').send({
      title: 'Adeverință de student',
      category: 'adeverinta',
      description: 'Solicit o adeverință de student pentru angajator.',
    });
    const res = await asAna.get(`/api/requests/${created.body.request.id}/timeline`);
    expect(res.body.events).toHaveLength(1);
    expect(res.body).toMatchObject({ reconstructedStatus: 'draft', consistent: true });
  });
});

describe('GET /api/audit — jurnalul complet (doar admin)', () => {
  it('adminul îl vede, paginat, cu cele mai noi intrări primele', async () => {
    await fluxComplet();
    const res = await asAdmin.get('/api/audit?pageSize=5');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(5);
    expect(res.body.total).toBeGreaterThan(5);
    const times = res.body.items.map((e) => new Date(e.at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('filtrează după cerere, acțiune, rezultat și actor', async () => {
    const id = await fluxComplet();
    await asMihai.get(`/api/requests/${id}`);

    const byTarget = (await asAdmin.get(`/api/audit?targetType=request&targetId=${id}`)).body;
    expect(byTarget.items.every((e) => e.targetId === id)).toBe(true);

    const byAction = (await asAdmin.get('/api/audit?action=request.approve')).body;
    expect(byAction.total).toBe(1);

    const byOutcome = (await asAdmin.get('/api/audit?outcome=denied')).body;
    expect(byOutcome.items.every((e) => e.outcome === 'denied')).toBe(true);
    expect(byOutcome.total).toBeGreaterThanOrEqual(1);

    const byActor = (await asAdmin.get(`/api/audit?actorId=${eva.id}`)).body;
    expect(byActor.items.every((e) => e.actor?.id === eva.id)).toBe(true);
  });

  it('filtrează după perioadă', async () => {
    await fluxComplet();
    const future = new Date(Date.now() + 60_000).toISOString();
    const res = await asAdmin.get(`/api/audit?from=${encodeURIComponent(future)}`);
    expect(res.body.total).toBe(0);
  });

  it('solicitantul și evaluatorul primesc 403; fără login 401', async () => {
    expect((await asAna.get('/api/audit')).status).toBe(403);
    expect((await asEva.get('/api/audit')).status).toBe(403);
    expect((await request(app).get('/api/audit')).status).toBe(401);
  });

  it('citirea jurnalului e și ea auditată: reușită pentru admin, refuzată pentru alții', async () => {
    await asAdmin.get('/api/audit');
    await asAna.get('/api/audit');

    expect(await AuditLog.count({ where: { action: 'audit.view', outcome: 'success', actorId: admin.id } })).toBe(1);
    expect(await AuditLog.count({ where: { action: 'audit.view', outcome: 'denied', actorId: ana.id } })).toBe(1);
  });

  it('filtre invalide → 400', async () => {
    expect((await asAdmin.get('/api/audit?outcome=poate')).status).toBe(400);
    expect((await asAdmin.get('/api/audit?pageSize=1000')).status).toBe(400);
    expect((await asAdmin.get('/api/audit?from=nu-e-data')).status).toBe(400);
  });

  it('nu există nicio rută care să modifice sau să șteargă jurnalul (nici pentru admin)', async () => {
    await fluxComplet();
    const entry = await AuditLog.findOne();
    const before = await AuditLog.count();

    expect((await asAdmin.delete(`/api/audit/${entry.id}`)).status).toBe(404);
    expect((await asAdmin.patch(`/api/audit/${entry.id}`).send({ outcome: 'denied' })).status).toBe(404);
    expect((await asAdmin.put(`/api/audit/${entry.id}`).send({ outcome: 'denied' })).status).toBe(404);
    expect((await asAdmin.delete('/api/audit')).status).toBe(404);

    expect((await AuditLog.findByPk(entry.id)).outcome).toBe(entry.outcome);
    expect(await AuditLog.count()).toBe(before);
  });

  it('nicio intrare din jurnal nu conține parole sau hash-uri de parole', async () => {
    await request(app).post('/api/auth/register').send({ email: 'nou@exemplu.test', password: 'Secret123', fullName: 'Cont Nou' });
    await request(app).post('/api/auth/login').send({ email: 'nou@exemplu.test', password: 'Gresita123' });
    await fluxComplet();

    const all = JSON.stringify((await AuditLog.findAll()).map((e) => e.toJSON()));
    for (const secret of ['Secret123', 'Gresita123', PASSWORD, '$2a$', '$2b$']) {
      expect(all).not.toContain(secret);
    }
  });
});
