// Teste pentru rapoartele adminului și lista de utilizatori (M2, pasul 5c).
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { createUser, loginAs } from '../helpers.js';
import { STATUSES, CATEGORIES } from '../../src/domain/constants.js';

const { Request } = models;

let app;
let ana;
let eva;
let radu;
let dan; // evaluator fără nicio cerere
let asAna;
let asEva;
let asAdmin;

const ora = 60 * 60 * 1000;
const t0 = new Date(Date.UTC(2026, 10, 1, 8, 0));

async function cerere({ status, category = 'bursa_sociala', reviewer = null, submittedAfterH = null, decidedAfterH = null }) {
  return Request.create({
    applicantId: ana.id,
    reviewerId: reviewer?.id ?? null,
    title: `Cerere ${status}`,
    category,
    description: 'Descriere de test suficient de lungă pentru validare.',
    status,
    submittedAt: submittedAfterH === null ? null : new Date(t0.getTime() + submittedAfterH * ora),
    decidedAt: decidedAfterH === null ? null : new Date(t0.getTime() + decidedAfterH * ora),
  });
}

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
  ana = await createUser('applicant');
  [eva, radu, dan] = [await createUser('reviewer'), await createUser('reviewer'), await createUser('reviewer')];
  const admin = await createUser('admin');
  [asAna, asEva, asAdmin] = await Promise.all([ana, eva, admin].map((u) => loginAs(app, u)));
});

async function dateDeTest() {
  await cerere({ status: 'draft' });
  await cerere({ status: 'submitted', submittedAfterH: 0 });
  await cerere({ status: 'submitted', category: 'cazare_camin', submittedAfterH: 0 });
  await cerere({ status: 'in_review', reviewer: eva, submittedAfterH: 0 });
  await cerere({ status: 'clarification_requested', reviewer: eva, submittedAfterH: 0 });
  await cerere({ status: 'in_review', reviewer: radu, submittedAfterH: 0 });
  // Decizii: 24 h și 48 h de la depunere → media 36 h
  await cerere({ status: 'approved', reviewer: eva, submittedAfterH: 0, decidedAfterH: 24 });
  await cerere({ status: 'rejected', category: 'transfer', reviewer: radu, submittedAfterH: 10, decidedAfterH: 58 });
}

describe('GET /api/reports/summary', () => {
  it('totaluri pe stare, cu toate stările prezente (și cele cu 0)', async () => {
    await dateDeTest();
    const res = await asAdmin.get('/api/reports/summary');

    expect(res.status).toBe(200);
    expect(res.body.totals.all).toBe(8);
    expect(Object.keys(res.body.totals.byStatus).sort()).toEqual([...STATUSES].sort());
    expect(res.body.totals.byStatus).toEqual({
      draft: 1,
      submitted: 2,
      in_review: 2,
      clarification_requested: 1,
      approved: 1,
      rejected: 1,
    });
  });

  it('totaluri pe categorie, cu toate categoriile prezente', async () => {
    await dateDeTest();
    const { byCategory } = (await asAdmin.get('/api/reports/summary')).body.totals;

    expect(Object.keys(byCategory).sort()).toEqual([...CATEGORIES].sort());
    expect(byCategory).toMatchObject({ bursa_sociala: 6, cazare_camin: 1, transfer: 1, bursa_merit: 0 });
  });

  it('câte cereri așteaptă repartizarea', async () => {
    await dateDeTest();
    expect((await asAdmin.get('/api/reports/summary')).body.pendingAssignment).toBe(2);
  });

  it('încărcarea fiecărui evaluator, inclusiv a celor fără cereri', async () => {
    await dateDeTest();
    const { reviewers } = (await asAdmin.get('/api/reports/summary')).body;
    const byId = Object.fromEntries(reviewers.map((r) => [r.id, r]));

    expect(reviewers).toHaveLength(3);
    expect(byId[eva.id]).toMatchObject({ fullName: eva.fullName, active: 2, decided: 1 });
    expect(byId[radu.id]).toMatchObject({ active: 1, decided: 1 });
    expect(byId[dan.id]).toMatchObject({ active: 0, decided: 0 });
    expect(byId[eva.id].email).toBeUndefined(); // raportul nu are nevoie de emailuri
  });

  it('timpul mediu de la depunere la decizie și rata de aprobare', async () => {
    await dateDeTest();
    const { decisions } = (await asAdmin.get('/api/reports/summary')).body;

    expect(decisions).toEqual({ decidedCount: 2, approved: 1, rejected: 1, approvalRate: 0.5, averageHoursToDecision: 36 });
  });

  it('fără nicio decizie: media și rata sunt null (nu 0 și nu NaN)', async () => {
    await cerere({ status: 'draft' });
    const { decisions } = (await asAdmin.get('/api/reports/summary')).body;
    expect(decisions).toEqual({ decidedCount: 0, approved: 0, rejected: 0, approvalRate: null, averageHoursToDecision: null });
  });

  it('cifrele raportului se potrivesc cu lista de cereri', async () => {
    await dateDeTest();
    const report = (await asAdmin.get('/api/reports/summary')).body;
    const list = (await asAdmin.get('/api/requests')).body;
    const inReview = (await asAdmin.get('/api/requests?status=in_review')).body;

    const sum = Object.values(report.totals.byStatus).reduce((a, b) => a + b, 0);
    expect(sum).toBe(report.totals.all);
    expect(report.totals.all).toBe(list.total);
    expect(report.totals.byStatus.in_review).toBe(inReview.total);
  });

  it('o bază de date goală dă zerouri, nu erori', async () => {
    const res = await asAdmin.get('/api/reports/summary');
    expect(res.status).toBe(200);
    expect(res.body.totals.all).toBe(0);
    expect(res.body.generatedAt).toBeTruthy();
    // fiecare stare și categorie apare cu 0, ca interfața să nu primească chei lipsă
    expect(res.body.totals.byStatus).toEqual(Object.fromEntries(STATUSES.map((s) => [s, 0])));
    expect(res.body.totals.byCategory).toEqual(Object.fromEntries(CATEGORIES.map((c) => [c, 0])));
    expect(res.body.pendingAssignment).toBe(0);
  });

  it('doar adminul vede rapoartele (solicitant / evaluator → 403, fără login → 401)', async () => {
    expect((await asAna.get('/api/reports/summary')).status).toBe(403);
    expect((await asEva.get('/api/reports/summary')).status).toBe(403);
    expect((await request(app).get('/api/reports/summary')).status).toBe(401);
  });
});

describe('GET /api/users', () => {
  it('adminul vede evaluatorii (pentru repartizare), fără hash-uri de parole', async () => {
    const res = await asAdmin.get('/api/users?role=reviewer');

    expect(res.status).toBe(200);
    expect(res.body.items.map((u) => u.id).sort()).toEqual([eva.id, radu.id, dan.id].sort());
    expect(res.body.items.every((u) => u.role === 'reviewer')).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('fără filtru: toți utilizatorii, paginat', async () => {
    const res = await asAdmin.get('/api/users?pageSize=2');
    expect(res.body.items).toHaveLength(2);
    expect(res.body.total).toBe(5);
    expect(res.body.totalPages).toBe(3);
  });

  it('un rol inexistent → 400', async () => {
    expect((await asAdmin.get('/api/users?role=superadmin')).status).toBe(400);
  });

  it('doar adminul (ceilalți → 403)', async () => {
    expect((await asAna.get('/api/users')).status).toBe(403);
    expect((await asEva.get('/api/users?role=reviewer')).status).toBe(403);
  });
});
