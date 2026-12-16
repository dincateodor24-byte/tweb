// Teste pentru notificări (M2, pasul 6a): coada de emailuri („outbox”), trimiterea prin
// serviciul simulat, reîncercările și faptul că o pană a emailului NU strică cererea.
//
// Serviciul simulat pornește aici pe un port liber, iar trimiterea o declanșăm explicit
// (dispatchNotifications), ca testele să nu depindă de ceva care rulează „în fundal”.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createNotifier } from '../../../notifier/src/index.js';
import {
  dispatchNotifications,
  createHttpTransport,
  TransportError,
} from '../../src/services/notificationService.js';
import { createUser, loginAs } from '../helpers.js';

const { Notification, AuditLog, Request } = models;

let app;
let ana;
let mihai;
let eva;
let radu;
let asAna;
let asMihai;
let asEva;
let asAdmin;

// serviciul simulat de email, pornit pentru fiecare test
let notifierServer;
let notifierUrl;
let transport;

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
  [ana, mihai] = [await createUser('applicant'), await createUser('applicant')];
  [eva, radu] = [await createUser('reviewer'), await createUser('reviewer')];
  const admin = await createUser('admin');
  [asAna, asMihai, asEva, asAdmin] = await Promise.all([ana, mihai, eva, admin].map((u) => loginAs(app, u)));

  notifierServer = await new Promise((resolve) => {
    const s = createNotifier().listen(0, () => resolve(s));
  });
  notifierUrl = `http://127.0.0.1:${notifierServer.address().port}`;
  transport = createHttpTransport({ url: notifierUrl, timeoutMs: 150 });
});

afterEach(async () => {
  vi.restoreAllMocks();
  notifierServer.closeAllConnections();
  await new Promise((resolve) => notifierServer.close(resolve));
});

const setFailureMode = (mode, delayMs = 0) =>
  request(notifierServer).post('/admin/failure-mode').send({ mode, delayMs });
const received = async () => (await request(notifierServer).get('/messages')).body;
const pendingIds = async () => (await Notification.findAll({ where: { status: 'pending' } })).map((n) => n.id);
const fast = { transport: undefined, backoffMs: 0 };

async function ciornaAnei() {
  const res = await asAna.post('/api/requests').send({
    title: 'Bursă socială semestrul II',
    category: 'bursa_sociala',
    description: 'Solicit bursa socială; atașez adeverințele de venit ale familiei.',
  });
  return res.body.request.id;
}

async function cerereInEvaluare() {
  const id = await ciornaAnei();
  await asAna.post(`/api/requests/${id}/submit`);
  await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
  return id;
}

describe('Coada de emailuri: ce se scrie la fiecare pas', () => {
  it('la depunere: un email pentru solicitantă, în așteptare, legat de cerere', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);

    const rows = await Notification.findAll();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipient: ana.email, status: 'pending', attempts: 0, requestId: id });
    expect(rows[0].subject).toContain(`#${id}`);
    expect(rows[0].subject).toMatch(/depusă/);
    expect(rows[0].body).toContain('Bursă socială semestrul II');
  });

  it('ciorna nu trimite nimic (doar acțiunile importante se anunță)', async () => {
    await ciornaAnei();
    expect(await Notification.count()).toBe(0);
  });

  it('la repartizare: evaluatoarea primește cererea, solicitanta află că a intrat în evaluare', async () => {
    const id = await cerereInEvaluare();
    const rows = await Notification.findAll({ order: [['id', 'ASC']] });

    expect(rows.map((r) => r.recipient)).toEqual([ana.email, eva.email, ana.email]);
    expect(rows[1].subject).toMatch(/evaluat/);
    expect(rows[2].subject).toMatch(/evaluare/);
    expect(rows.every((r) => r.requestId === id)).toBe(true);
  });

  it('la re-repartizare: anunțat doar noul evaluator', async () => {
    const id = await cerereInEvaluare();
    const before = await Notification.count();
    await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: radu.id });

    const all = await Notification.findAll({ order: [['id', 'ASC']] });
    expect(all.slice(before).map((r) => r.recipient)).toEqual([radu.email]);
  });

  it('la aprobare și respingere: solicitanta primește decizia și motivul', async () => {
    const id = await cerereInEvaluare();
    await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'approve', reason: 'Dosar complet și corect.' });

    const last = await Notification.findOne({ order: [['id', 'DESC']] });
    expect(last.recipient).toBe(ana.email);
    expect(last.subject).toMatch(/aprobată/);
    expect(last.body).toContain('Dosar complet și corect.');

    const id2 = await cerereInEvaluare();
    await asEva.post(`/api/requests/${id2}/decisions`).send({ decision: 'reject', reason: 'Venitul depășește plafonul.' });
    const last2 = await Notification.findOne({ order: [['id', 'DESC']] });
    expect(last2.subject).toMatch(/respinsă/);
    expect(last2.body).toContain('Venitul depășește plafonul.');
  });

  it('clarificări: solicitanta primește întrebarea, evaluatoarea primește răspunsul', async () => {
    const id = await cerereInEvaluare();
    await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'request_clarification', reason: 'Lipsește adeverința de la tată.' });
    const q = await Notification.findOne({ order: [['id', 'DESC']] });
    expect(q.recipient).toBe(ana.email);
    expect(q.body).toContain('Lipsește adeverința de la tată.');

    await asAna.post(`/api/requests/${id}/clarification-replies`).send({ message: 'Am atașat adeverința.' });
    const a = await Notification.findOne({ order: [['id', 'DESC']] });
    expect(a.recipient).toBe(eva.email);
    expect(a.body).toContain('Am atașat adeverința.');
  });

  it('o acțiune refuzată nu pune nimic în coadă', async () => {
    const id = await ciornaAnei();
    expect((await asMihai.post(`/api/requests/${id}/submit`)).status).toBe(404);
    await asAna.post(`/api/requests/${id}/submit`);
    expect((await asAna.post(`/api/requests/${id}/submit`)).status).toBe(409);

    expect(await Notification.count()).toBe(1); // doar depunerea reușită
  });

  it('dacă auditul eșuează, nu rămâne nici emailul în coadă (aceeași tranzacție)', async () => {
    const id = await ciornaAnei();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disc plin (simulat)'));

    expect((await asAna.post(`/api/requests/${id}/submit`)).status).toBe(500);
    expect((await Request.findByPk(id)).status).toBe('draft');
    expect(await Notification.count()).toBe(0);
  });
});

describe('Trimiterea prin serviciul simulat', () => {
  it('trimite emailul și îl marchează „sent”', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);

    const [result] = await dispatchNotifications(await pendingIds(), { ...fast, transport });

    expect(result).toMatchObject({ status: 'sent', attempts: 1 });
    const row = await Notification.findOne();
    expect(row).toMatchObject({ status: 'sent', attempts: 1, lastError: null });
    expect(row.sentAt).toBeInstanceOf(Date);

    const inbox = await received();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ to: ana.email, subject: row.subject });
  });

  it('un email deja trimis nu se mai trimite a doua oară', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    const ids = await pendingIds();

    await dispatchNotifications(ids, { ...fast, transport });
    const [again] = await dispatchNotifications(ids, { ...fast, transport });

    expect(again.status).toBe('sent');
    expect(await received()).toHaveLength(1);
  });

  it('serviciul de email căzut (503): cererea rămâne depusă, emailul „failed” după 3 încercări', async () => {
    await setFailureMode('error');
    const id = await ciornaAnei();
    const res = await asAna.post(`/api/requests/${id}/submit`);
    expect(res.status).toBe(200);

    const [result] = await dispatchNotifications(await pendingIds(), { ...fast, transport, maxAttempts: 3 });

    expect(result).toMatchObject({ status: 'failed', attempts: 3 });
    const row = await Notification.findOne();
    expect(row.status).toBe('failed');
    expect(row.lastError).toMatch(/503/);
    expect((await Request.findByPk(id)).status).toBe('submitted');
    expect(await received()).toHaveLength(0);
  });

  it('o pană trecătoare: reîncercarea reușește', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    let calls = 0;
    const flaky = {
      async send(msg) {
        calls += 1;
        if (calls < 3) throw new TransportError('503 indisponibil', { retryable: true });
        return transport.send(msg);
      },
    };

    const [result] = await dispatchNotifications(await pendingIds(), { ...fast, transport: flaky });

    expect(result).toMatchObject({ status: 'sent', attempts: 3 });
    expect(await received()).toHaveLength(1);
  });

  it('o eroare definitivă (ex. 400, adresă respinsă) nu se reîncearcă', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    const send = vi.fn().mockRejectedValue(new TransportError('400 date invalide', { retryable: false }));

    const [result] = await dispatchNotifications(await pendingIds(), { ...fast, transport: { send } });

    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('transportul HTTP: 400 = definitiv, 503 = reîncercabil, timeout = reîncercabil', async () => {
    const msg = { id: 1, to: 'x@exemplu.test', subject: 'Test', body: 'Corp' };

    await expect(transport.send({ ...msg, subject: '' })).rejects.toMatchObject({ retryable: false });
    await setFailureMode('error');
    await expect(transport.send(msg)).rejects.toMatchObject({ retryable: true });
    await setFailureMode('none', 1000);
    await expect(transport.send(msg)).rejects.toMatchObject({ retryable: true, message: expect.stringMatching(/timeout/i) });
  });

  it('reîncercările după timeout NU dublează emailul (Idempotency-Key)', async () => {
    // Serviciul răspunde mai încet decât așteptăm noi: fiecare încercare „expiră” la noi,
    // dar serviciul primește toate cele 3 cereri. Cheia face ca emailul să plece o singură dată.
    await setFailureMode('none', 1000);
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);

    const [result] = await dispatchNotifications(await pendingIds(), { ...fast, transport, maxAttempts: 3 });
    expect(result).toMatchObject({ status: 'failed', attempts: 3 });

    await new Promise((r) => setTimeout(r, 1200)); // lăsăm serviciul să termine cele 3 cereri
    expect(await received()).toHaveLength(1);
  });

  it('textul erorii salvate e limitat la 500 de caractere', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    const send = vi.fn().mockRejectedValue(new TransportError('x'.repeat(2000), { retryable: false }));

    await dispatchNotifications(await pendingIds(), { ...fast, transport: { send } });
    expect((await Notification.findOne()).lastError.length).toBeLessThanOrEqual(500);
  });
});
