// Teste de integrare pentru autentificare (M2, pasul 3).
// Trimitem cereri HTTP reale către aplicație și verificăm răspunsurile ȘI baza de date.
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { config } from '../../src/config.js';
import { createUser, loginAs, sessionCookie, PASSWORD } from '../helpers.js';

const { User, AuditLog } = models;
let app;

beforeEach(async () => {
  await initDatabase({ reset: true });
  app = createApp();
});

const contNou = { email: 'ana@exemplu.test', password: 'Secret123', fullName: 'Ana Popescu' };

describe('POST /api/auth/register', () => {
  it('creează un cont de solicitant și NU întoarce hash-ul parolei', async () => {
    const res = await request(app).post('/api/auth/register').send(contNou);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'ana@exemplu.test', fullName: 'Ana Popescu', role: 'applicant' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Secret123');
  });

  it('salvează parola doar ca hash bcrypt, niciodată în clar', async () => {
    await request(app).post('/api/auth/register').send(contNou);
    const user = await User.scope('withPassword').findOne({ where: { email: 'ana@exemplu.test' } });

    expect(user.passwordHash).not.toBe('Secret123');
    expect(user.passwordHash).toMatch(/^\$2[aby]\$/); // așa începe un hash bcrypt
  });

  it('ignoră rolul trimis de client (nimeni nu se face singur admin)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...contNou, role: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('applicant');
  });

  it('refuză un email deja folosit cu 409, indiferent de majuscule', async () => {
    await request(app).post('/api/auth/register').send(contNou);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...contNou, email: 'ANA@exemplu.test' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('validează datele și spune exact ce câmp e greșit', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'nu-e-email', password: '123', fullName: 'A' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'password', 'fullName']));
  });

  it('cere o parolă de minimum 8 caractere, cu literă și cifră', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...contNou, password: 'doarlitere' });
    expect(res.status).toBe(400);
  });

  it('scrie în audit înregistrarea', async () => {
    const res = await request(app).post('/api/auth/register').send(contNou);
    const entry = await AuditLog.findOne({ where: { action: 'auth.register' } });

    expect(entry).not.toBeNull();
    expect(entry.actorId).toBe(res.body.user.id);
    expect(entry.outcome).toBe('success');
  });
});

describe('POST /api/auth/login', () => {
  it('cu date corecte: 200 și cookie de sesiune securizat', async () => {
    const user = await createUser('applicant');
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, role: 'applicant' });
    expect(res.body.user.passwordHash).toBeUndefined();

    const cookie = sessionCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i); // JavaScript-ul din pagină nu îl poate citi
    expect(cookie).toMatch(/SameSite=Strict/i); // nu pleacă din cereri venite de pe alte site-uri
    expect(cookie).toMatch(/Path=\//);
  });

  it('acceptă emailul scris cu majuscule', async () => {
    const user = await createUser('applicant');
    const res = await request(app).post('/api/auth/login').send({ email: user.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it('parolă greșită și email inexistent dau ACELAȘI răspuns (nu aflăm ce conturi există)', async () => {
    const user = await createUser('applicant');
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: user.email, password: 'Gresita123' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nimeni@exemplu.test', password: 'Gresita123' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(sessionCookie(wrongPassword)).toBeUndefined();
  });

  it('scrie în audit login-ul reușit și pe cel eșuat, fără parolă', async () => {
    const user = await createUser('reviewer');
    await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    await request(app).post('/api/auth/login').send({ email: user.email, password: 'Gresita123' });

    const ok = await AuditLog.findOne({ where: { action: 'auth.login' } });
    const failed = await AuditLog.findOne({ where: { action: 'auth.login_failed' } });

    expect(ok).toMatchObject({ actorId: user.id, actorRole: 'reviewer', outcome: 'success' });
    expect(failed).toMatchObject({ outcome: 'failed' });
    expect(JSON.stringify(failed.details)).not.toContain('Gresita123');
  });

  it('date lipsă → 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'x@exemplu.test' });
    expect(res.status).toBe(400);
  });
});

describe('Limitarea încercărilor de login (forță brută)', () => {
  it('după 10 încercări pe minut, a 11-a primește 429', async () => {
    const user = await createUser('applicant');
    const attempt = () => request(app).post('/api/auth/login').send({ email: user.email, password: 'Gresita123' });

    for (let i = 0; i < 10; i += 1) {
      expect((await attempt()).status).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
  });
});

describe('GET /api/auth/me', () => {
  it('fără cookie → 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('cu sesiune validă → utilizatorul curent', async () => {
    const user = await createUser('admin');
    const agent = await loginAs(app, user);
    const res = await agent.get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, email: user.email, role: 'admin' });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('un token semnat cu alt secret (falsificat) → 401', async () => {
    const user = await createUser('applicant');
    const fake = jwt.sign({ sub: user.id, role: 'admin' }, 'secret-ghicit-de-atacator-123');
    const res = await request(app).get('/api/auth/me').set('Cookie', `session=${fake}`);
    expect(res.status).toBe(401);
  });

  it('un token expirat → 401', async () => {
    const user = await createUser('applicant');
    const expired = jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: -10 });
    const res = await request(app).get('/api/auth/me').set('Cookie', `session=${expired}`);
    expect(res.status).toBe(401);
  });

  it('rolul vine din baza de date, nu din token (un token vechi nu păstrează drepturi vechi)', async () => {
    const user = await createUser('applicant');
    const token = jwt.sign({ sub: user.id, role: 'admin' }, config.jwtSecret);
    const res = await request(app).get('/api/auth/me').set('Cookie', `session=${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('applicant');
  });

  it('token pentru un utilizator care nu mai există → 401', async () => {
    const token = jwt.sign({ sub: 9999 }, config.jwtSecret);
    const res = await request(app).get('/api/auth/me').set('Cookie', `session=${token}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('șterge cookie-ul, iar după aceea /me răspunde 401', async () => {
    const agent = await loginAs(app, await createUser('applicant'));
    const res = await agent.post('/api/auth/logout');

    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/session=;/); // cookie golit
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});

describe('Erori și antete comune', () => {
  it('o adresă /api inexistentă → 404 în formatul standard de eroare', async () => {
    const res = await request(app).get('/api/nu-exista');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
  });

  it('JSON stricat în corpul cererii → 400, fără detalii interne', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/); // fără stack trace
  });

  it('antetele de securitate helmet sunt prezente', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined(); // nu spunem atacatorului că folosim Express
  });
});
