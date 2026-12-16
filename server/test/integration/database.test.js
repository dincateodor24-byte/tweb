// Teste pentru schema bazei de date (M2, pasul 1).
// Verificăm că regulile importante sunt protejate DE BAZA DE DATE, nu doar de codul nostru:
// chiar dacă cineva scrie SQL direct, baza de date refuză operațiile interzise.
import { describe, it, expect, beforeEach } from 'vitest';
import { sequelize, models, initDatabase } from '../../src/models/index.js';

const { User, Request, Decision, ClarificationReply, AuditLog, Notification } = models;

// Rulează SQL „brut”, ocolind complet modelele Sequelize și validările lor.
const raw = (sql, replacements = []) => sequelize.query(sql, { replacements });

// Sequelize „împachetează” erorile SQLite: la suprafață scrie doar „Validation error”,
// iar mesajul real al triggerului stă în error.original. Verificăm mesajul real.
async function expectDbRejects(promise, pattern) {
  const error = await promise.then(
    () => null,
    (e) => e,
  );
  expect(error, 'operația trebuia refuzată de baza de date').not.toBeNull();
  expect(error.original?.message ?? error.message).toMatch(pattern);
}

async function createUser(overrides = {}) {
  return User.create({
    email: `user${Math.random().toString(36).slice(2)}@exemplu.test`,
    passwordHash: 'hash-de-test',
    fullName: 'Utilizator Test',
    role: 'applicant',
    ...overrides,
  });
}

async function createRequest(applicant, overrides = {}) {
  return Request.create({
    applicantId: applicant.id,
    title: 'Cerere bursă socială',
    category: 'bursa_sociala',
    description: 'Solicit acordarea bursei sociale pentru semestrul I.',
    ...overrides,
  });
}

beforeEach(async () => {
  // Fiecare test pornește de la o bază de date goală, cu toate tabelele și triggerele.
  await initDatabase({ reset: true });
});

describe('Tabelele', () => {
  it('există toate cele 7 tabele', async () => {
    const tables = await sequelize.getQueryInterface().showAllTables();
    expect(tables).toEqual(
      expect.arrayContaining([
        'users',
        'requests',
        'attachments',
        'decisions',
        'clarification_replies',
        'audit_logs',
        'notifications',
      ]),
    );
  });

  it('o cerere nouă pornește în starea draft, cu versiunea 0', async () => {
    const req = await createRequest(await createUser());
    expect(req.status).toBe('draft');
    expect(req.version).toBe(0);
  });
});

describe('Utilizatori', () => {
  it('emailul trebuie să fie unic', async () => {
    await createUser({ email: 'ana@exemplu.test' });
    await expect(createUser({ email: 'ana@exemplu.test' })).rejects.toThrow();
  });

  it('baza de date refuză un rol inexistent, chiar prin SQL direct', async () => {
    await expectDbRejects(raw(
        "INSERT INTO users (email, passwordHash, fullName, role, createdAt, updatedAt) VALUES ('x@exemplu.test', 'h', 'X', 'superadmin', datetime('now'), datetime('now'))",
      ), /rol invalid/);
  });
});

describe('Cereri', () => {
  it('baza de date refuză o stare inexistentă, chiar prin SQL direct', async () => {
    const req = await createRequest(await createUser());
    await expectDbRejects(raw("UPDATE requests SET status = 'aprobat_de_mine' WHERE id = ?", [req.id]), /stare invalida/);
  });

  it('baza de date refuză o categorie inexistentă', async () => {
    const user = await createUser();
    await expectDbRejects(raw(
        "INSERT INTO requests (applicantId, title, category, description, status, version, createdAt, updatedAt) VALUES (?, 'Titlu valid', 'vacanta', 'Descriere suficient de lunga aici.', 'draft', 0, datetime('now'), datetime('now'))",
        [user.id],
      ), /categorie invalida/);
  });

  it('nu se poate crea o cerere pentru un solicitant care nu există (cheie străină)', async () => {
    await expect(createRequest({ id: 9999 })).rejects.toThrow();
  });

  it('nu se poate șterge un utilizator care are cereri (ON DELETE RESTRICT)', async () => {
    const user = await createUser();
    await createRequest(user);
    await expectDbRejects(raw('DELETE FROM users WHERE id = ?', [user.id]), /FOREIGN KEY constraint failed/);
  });
});

describe('Decizii (invariantul I2: nu pot fi șterse sau modificate)', () => {
  async function createDecision() {
    const applicant = await createUser();
    const reviewer = await createUser({ role: 'reviewer' });
    const req = await createRequest(applicant, { reviewerId: reviewer.id, status: 'in_review' });
    return Decision.create({
      requestId: req.id,
      reviewerId: reviewer.id,
      decision: 'request_clarification',
      reason: 'Lipsește adeverința de venit pe ultimele 3 luni.',
    });
  }

  it('motivul deciziei trebuie să aibă minimum 10 caractere', async () => {
    const applicant = await createUser();
    const reviewer = await createUser({ role: 'reviewer' });
    const req = await createRequest(applicant, { reviewerId: reviewer.id });
    await expect(
      Decision.create({ requestId: req.id, reviewerId: reviewer.id, decision: 'approve', reason: 'ok' }),
    ).rejects.toThrow();
  });

  it('UPDATE pe decisions e refuzat de baza de date', async () => {
    const d = await createDecision();
    await expectDbRejects(raw("UPDATE decisions SET reason = 'Motiv schimbat ulterior' WHERE id = ?", [d.id]), /append-only/);
  });

  it('DELETE pe decisions e refuzat de baza de date', async () => {
    const d = await createDecision();
    await expectDbRejects(raw('DELETE FROM decisions WHERE id = ?', [d.id]), /append-only/);
    expect(await Decision.count()).toBe(1);
  });

  it('nici prin Sequelize nu se poate modifica o decizie', async () => {
    const d = await createDecision();
    d.reason = 'Încerc să rescriu motivul deciziei';
    await expect(d.save()).rejects.toThrow(/append-only/);
  });
});

describe('Răspunsuri la clarificări (append-only)', () => {
  it('UPDATE și DELETE sunt refuzate', async () => {
    const applicant = await createUser();
    const req = await createRequest(applicant);
    const reply = await ClarificationReply.create({
      requestId: req.id,
      authorId: applicant.id,
      message: 'Am atașat adeverința cerută.',
    });
    await expectDbRejects(raw("UPDATE clarification_replies SET message = 'altceva' WHERE id = ?", [reply.id]), /append-only/);
    await expectDbRejects(raw('DELETE FROM clarification_replies WHERE id = ?', [reply.id]), /append-only/);
  });
});

describe('Jurnalul de audit (invariantul I4: imutabil)', () => {
  async function createAudit() {
    const user = await createUser();
    return AuditLog.create({
      actorId: user.id,
      actorRole: user.role,
      action: 'request.create',
      targetType: 'request',
      targetId: 1,
      outcome: 'success',
      details: { title: 'Cerere test' },
    });
  }

  it('o intrare de audit păstrează actor, acțiune, obiect, rezultat și timp', async () => {
    const entry = await createAudit();
    const fromDb = await AuditLog.findByPk(entry.id);
    expect(fromDb.action).toBe('request.create');
    expect(fromDb.targetType).toBe('request');
    expect(fromDb.outcome).toBe('success');
    expect(fromDb.details).toEqual({ title: 'Cerere test' });
    expect(fromDb.createdAt).toBeInstanceOf(Date);
  });

  it('UPDATE pe audit_logs e refuzat de baza de date', async () => {
    const entry = await createAudit();
    await expectDbRejects(raw("UPDATE audit_logs SET outcome = 'denied' WHERE id = ?", [entry.id]), /append-only/);
  });

  it('DELETE pe audit_logs e refuzat de baza de date', async () => {
    const entry = await createAudit();
    await expectDbRejects(raw('DELETE FROM audit_logs WHERE id = ?', [entry.id]), /append-only/);
    expect(await AuditLog.count()).toBe(1);
  });

  it('rezultatul (outcome) poate fi doar success, denied sau failed', async () => {
    await expect(
      AuditLog.create({ action: 'x', targetType: 'request', targetId: 1, outcome: 'poate' }),
    ).rejects.toThrow();
  });
});

describe('Notificări (outbox)', () => {
  it('o notificare nouă pornește ca pending, cu 0 încercări', async () => {
    const n = await Notification.create({
      recipient: 'solicitant@exemplu.test',
      subject: 'Cerere depusă',
      body: 'Cererea a fost depusă.',
    });
    expect(n.status).toBe('pending');
    expect(n.attempts).toBe(0);
  });
});
