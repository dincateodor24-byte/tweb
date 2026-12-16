// Teste pentru seed (M2, pasul 7): datele sintetice trebuie să respecte EXACT aceleași
// reguli ca datele create prin aplicație (stări, decizii, audit consistent).
import { describe, it, expect, beforeAll } from 'vitest';
import { Op } from 'sequelize';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { config } from '../../src/config.js';
import { STATUSES, CATEGORIES } from '../../src/domain/constants.js';
import { getTimeline } from '../../src/services/auditService.js';
import { runSeed, SEED_PASSWORD } from '../../src/seed/seed.js';
import { loginAs } from '../helpers.js';

const { User, Request, Decision, AuditLog, Notification, ClarificationReply } = models;
const REFERENCE = new Date('2026-12-15T12:00:00Z');

let summary;

beforeAll(async () => {
  await initDatabase({ reset: true });
  summary = await runSeed({ referenceDate: REFERENCE });
}, 120_000);

describe('Seed: volum', () => {
  it('70 de conturi: 2 administratori, 8 evaluatori, 60 de solicitanți', async () => {
    expect(await User.count({ where: { role: 'admin' } })).toBe(2);
    expect(await User.count({ where: { role: 'reviewer' } })).toBe(8);
    expect(await User.count({ where: { role: 'applicant' } })).toBe(60);
    expect(summary.users).toEqual({ admin: 2, reviewer: 8, applicant: 60 });
  });

  it('conturile au adresele din README', async () => {
    for (const email of ['admin1@exemplu.test', 'evaluator8@exemplu.test', 'solicitant1@exemplu.test', 'solicitant60@exemplu.test']) {
      expect(await User.count({ where: { email } }), email).toBe(1);
    }
  });

  it('240 de cereri (peste minimul de 200), în TOATE cele 6 stări și TOATE categoriile', async () => {
    expect(await Request.count()).toBe(240);
    for (const status of STATUSES) {
      expect(await Request.count({ where: { status } }), status).toBeGreaterThanOrEqual(10);
    }
    for (const category of CATEGORIES) {
      expect(await Request.count({ where: { category } }), category).toBeGreaterThanOrEqual(5);
    }
  });

  it('rezumatul întors se potrivește cu baza de date', async () => {
    const total = Object.values(summary.requests).reduce((a, b) => a + b, 0);
    expect(total).toBe(240);
    expect(summary.requests.approved).toBe(await Request.count({ where: { status: 'approved' } }));
  });
});

describe('Seed: respectă regulile aplicației', () => {
  it('fiecare cerere are cronologia de audit CONSISTENTĂ cu starea ei', async () => {
    const admin = await User.findOne({ where: { role: 'admin' } });
    const requests = await Request.findAll();
    for (const r of requests) {
      const t = await getTimeline(r, admin);
      expect(t.consistent, `cererea #${r.id} (${r.status})`).toBe(true);
    }
  });

  it('cererile în evaluare sau decise au un evaluator real; ciornele și cele depuse, nu', async () => {
    const reviewers = new Set((await User.findAll({ where: { role: 'reviewer' } })).map((u) => u.id));
    for (const r of await Request.findAll()) {
      if (['draft', 'submitted'].includes(r.status)) expect(r.reviewerId, `#${r.id}`).toBeNull();
      else expect(reviewers.has(r.reviewerId), `#${r.id}`).toBe(true);
    }
  });

  it('fiecare cerere aprobată / respinsă are decizia ei, cu motiv, de la evaluatorul repartizat', async () => {
    const decided = await Request.findAll({ where: { status: { [Op.in]: ['approved', 'rejected'] } } });
    for (const r of decided) {
      const d = await Decision.findOne({ where: { requestId: r.id, decision: r.status === 'approved' ? 'approve' : 'reject' } });
      expect(d, `#${r.id}`).not.toBeNull();
      expect(d.reviewerId).toBe(r.reviewerId);
      expect(d.reason.length).toBeGreaterThanOrEqual(10);
      expect(r.decidedAt.getTime()).toBeGreaterThan(r.submittedAt.getTime());
    }
  });

  it('există și istorii mai complicate: clarificări cu răspuns și re-repartizări', async () => {
    expect(await ClarificationReply.count()).toBeGreaterThanOrEqual(10);
    expect(await AuditLog.count({ where: { action: 'request.reassign' } })).toBeGreaterThanOrEqual(5);
  });

  it('datele sunt în trecut, în ultimele ~6 luni înainte de data de referință', async () => {
    const oldest = await AuditLog.min('createdAt');
    const newest = await AuditLog.max('createdAt');
    expect(new Date(newest).getTime()).toBeLessThanOrEqual(REFERENCE.getTime());
    expect(REFERENCE.getTime() - new Date(oldest).getTime()).toBeLessThan(190 * 24 * 3600 * 1000);
  });

  it('nu pune niciun email în coadă (altfel serverul ar trimite sute de emailuri reale)', async () => {
    expect(await Notification.count()).toBe(0);
    expect(config.notificationsEnabled).toBe(true); // setarea revine la normal după seed
  });

  it('parolele sunt salvate ca hash, iar login-ul cu parola din README merge', async () => {
    const u = await User.scope('withPassword').findOne({ where: { email: 'solicitant1@exemplu.test' } });
    expect(u.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(SEED_PASSWORD).toBe('Parola123!');
    const agent = await loginAs(createApp(), u);
    expect((await agent.get('/api/requests')).body.total).toBeGreaterThan(0);
  });
});

describe('Seed: reproductibil', () => {
  it('același seed dă aceleași date la fiecare rulare', async () => {
    const snapshot = async () =>
      (await Request.findAll({ order: [['id', 'ASC']], include: [{ model: User, as: 'applicant' }] })).map((r) =>
        [r.title, r.category, r.status, r.applicant.email, r.createdAt.toISOString()].join('|'),
      );

    await initDatabase({ reset: true });
    await runSeed({ requests: 40, referenceDate: REFERENCE });
    const first = await snapshot();

    await initDatabase({ reset: true });
    await runSeed({ requests: 40, referenceDate: REFERENCE });
    expect(await snapshot()).toEqual(first);
  }, 120_000);
});
