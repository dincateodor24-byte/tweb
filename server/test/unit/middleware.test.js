// Teste de unitate pentru „paznici” (middleware) și pentru tratarea erorilor.
// Nu pornim serverul: dăm funcțiilor obiecte false req/res și vedem ce fac.
import { describe, it, expect, vi } from 'vitest';
import { requireRole } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { AppError } from '../../src/errors.js';
import { recordAudit } from '../../src/services/auditService.js';

// Fără bază de date în testele de unitate: înlocuim scrierea în audit cu o funcție falsă,
// ca să vedem doar CE ar scrie paznicul (testul cu baza reală e în role-denials.test.js).
vi.mock('../../src/services/auditService.js', () => ({ recordAudit: vi.fn(async () => {}) }));

function fakeRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('requireRole', () => {
  it('lasă să treacă rolul permis', () => {
    const next = vi.fn();
    requireRole('admin')({ user: { role: 'admin' } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('acceptă mai multe roluri', () => {
    const next = vi.fn();
    requireRole('reviewer', 'admin')({ user: { role: 'reviewer' } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('oprește alt rol cu FORBIDDEN (403) și notează refuzul în audit', async () => {
    const next = vi.fn();
    const req = { user: { id: 7, role: 'applicant' }, method: 'GET', originalUrl: '/api/users?q=x', ip: '::1' };
    await requireRole('admin')(req, {}, next);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'access.denied',
      outcome: 'denied',
      details: { method: 'GET', path: '/api/users', requiredRoles: ['admin'] },
    }));
  });

  it('dacă auditul nu se poate scrie → eroare (500), nu acces', async () => {
    recordAudit.mockRejectedValueOnce(new Error('disc plin'));
    const next = vi.fn();
    const req = { user: { id: 7, role: 'applicant' }, method: 'GET', originalUrl: '/api/users', ip: '::1' };
    await requireRole('admin')(req, {}, next);
    const err = next.mock.calls[0][0];
    expect(err.message).toBe('disc plin');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('fără utilizator logat → UNAUTHENTICATED (401)', () => {
    const next = vi.fn();
    requireRole('admin')({}, {}, next);
    expect(next.mock.calls[0][0].status).toBe(401);
  });
});

describe('errorHandler', () => {
  it('o eroare neașteptată → 500 cu mesaj generic (fără detalii interne)', () => {
    const res = fakeRes();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    errorHandler(new Error('parola bazei de date este X'), {}, res, () => {});

    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0][0];
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('parola bazei de date');
    spy.mockRestore();
  });

  it('un AppError își păstrează codul, mesajul și detaliile', () => {
    const res = fakeRes();
    errorHandler(new AppError(409, 'CONFLICT', 'Deja există', [{ path: 'email', message: 'folosit' }]), {}, res, () => {});

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: 'CONFLICT', message: 'Deja există', details: [{ path: 'email', message: 'folosit' }] },
    });
  });
});
