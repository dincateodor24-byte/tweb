// Teste pentru atașamente (M2, pasul 5a): încărcare, validarea conținutului,
// limite, acces la descărcare și curățenie la eșec.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { initDatabase, models } from '../../src/models/index.js';
import { config } from '../../src/config.js';
import { createUser, loginAs } from '../helpers.js';

const { Attachment, AuditLog } = models;

// Conținut minim, dar REAL, pentru fiecare tip: primii octeți („semnătura”) sunt cei care contează.
const PDF = Buffer.from('%PDF-1.4\n%test\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const EXE = Buffer.from('MZ\x90\x00 acesta ar fi un executabil Windows');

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
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
  app = createApp();
  [ana, mihai] = [await createUser('applicant'), await createUser('applicant')];
  [eva, radu] = [await createUser('reviewer'), await createUser('reviewer')];
  admin = await createUser('admin');
  [asAna, asMihai, asEva, asRadu, asAdmin] = await Promise.all(
    [ana, mihai, eva, radu, admin].map((u) => loginAs(app, u)),
  );
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(config.uploadDir, { recursive: true, force: true }));

async function ciornaAnei() {
  const res = await asAna.post('/api/requests').send({
    title: 'Bursă socială cu acte',
    category: 'bursa_sociala',
    description: 'Solicit bursa socială; atașez adeverințele de venit ale familiei.',
  });
  return res.body.request.id;
}

const upload = (agent, id, buffer, filename = 'adeverinta.pdf', contentType = 'application/pdf') =>
  agent.post(`/api/requests/${id}/attachments`).attach('file', buffer, { filename, contentType });

const filesOnDisk = () => (fs.existsSync(config.uploadDir) ? fs.readdirSync(config.uploadDir) : []);

describe('POST /api/requests/:id/attachments — încărcare', () => {
  it('proprietara încarcă un PDF în ciornă: 201, salvat sub un nume generat de server', async () => {
    const id = await ciornaAnei();
    const res = await upload(asAna, id, PDF);

    expect(res.status).toBe(201);
    expect(res.body.attachment).toMatchObject({
      originalName: 'adeverinta.pdf',
      mimeType: 'application/pdf',
      sizeBytes: PDF.length,
    });
    expect(res.body.attachment.storedName).toBeUndefined(); // numele de pe disc nu e expus

    const row = await Attachment.findByPk(res.body.attachment.id);
    expect(row.storedName).not.toBe('adeverinta.pdf');
    expect(row.storedName).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(fs.readFileSync(path.join(config.uploadDir, row.storedName))).toEqual(PDF);
  });

  it('acceptă PNG și JPG', async () => {
    const id = await ciornaAnei();
    expect((await upload(asAna, id, PNG, 'scan.png', 'image/png')).status).toBe(201);
    expect((await upload(asAna, id, JPG, 'poza.jpg', 'image/jpeg')).status).toBe(201);
  });

  it('atașamentul apare în detaliile cererii', async () => {
    const id = await ciornaAnei();
    await upload(asAna, id, PDF);
    const res = await asAna.get(`/api/requests/${id}`);
    expect(res.body.request.attachments).toHaveLength(1);
    expect(res.body.request.attachments[0].originalName).toBe('adeverinta.pdf');
  });

  it('scrie în audit attachment.upload', async () => {
    const id = await ciornaAnei();
    const res = await upload(asAna, id, PDF);
    const entry = await AuditLog.findOne({ where: { action: 'attachment.upload' } });

    expect(entry).toMatchObject({ actorId: ana.id, targetType: 'request', targetId: id, outcome: 'success' });
    expect(entry.details).toMatchObject({ attachmentId: res.body.attachment.id, originalName: 'adeverinta.pdf' });
  });

  it('refuză un fișier care se dă drept PDF, dar nu e (verificăm conținutul) → 415', async () => {
    const id = await ciornaAnei();
    const res = await upload(asAna, id, Buffer.from('doar text, nu e PDF'), 'fals.pdf', 'application/pdf');

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(await Attachment.count()).toBe(0);
    expect(filesOnDisk()).toEqual([]);
  });

  it('refuză un executabil redenumit → 415', async () => {
    const id = await ciornaAnei();
    expect((await upload(asAna, id, EXE, 'poza.jpg', 'image/jpeg')).status).toBe(415);
  });

  it('refuză un fișier mai mare decât limita → 413', async () => {
    const id = await ciornaAnei();
    const big = Buffer.concat([PDF, Buffer.alloc(config.maxUploadBytes)]);
    const res = await upload(asAna, id, big);

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
    expect(await Attachment.count()).toBe(0);
  });

  it('fără fișier → 400', async () => {
    const id = await ciornaAnei();
    const res = await asAna.post(`/api/requests/${id}/attachments`).field('altceva', 'x');
    expect(res.status).toBe(400);
  });

  it('un nume de fișier cu „../” nu poate ieși din folderul de încărcări', async () => {
    const id = await ciornaAnei();
    const res = await upload(asAna, id, PDF, '../../src/index.pdf');

    expect(res.status).toBe(201);
    expect(res.body.attachment.originalName).toBe('index.pdf');
    const row = await Attachment.findByPk(res.body.attachment.id);
    expect(fs.existsSync(path.join(config.uploadDir, row.storedName))).toBe(true);
  });

  it('maximum 10 atașamente pe cerere; al 11-lea → 409', async () => {
    const id = await ciornaAnei();
    for (let i = 0; i < 10; i += 1) {
      expect((await upload(asAna, id, PDF, `doc${i}.pdf`)).status).toBe(201);
    }
    expect((await upload(asAna, id, PDF, 'doc10.pdf')).status).toBe(409);
  });

  it('după depunere nu se mai pot adăuga atașamente → 409', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    expect((await upload(asAna, id, PDF)).status).toBe(409);
  });

  it('când evaluatorul cere clarificări, solicitanta poate adăuga documente', async () => {
    const id = await ciornaAnei();
    await asAna.post(`/api/requests/${id}/submit`);
    await asAdmin.post(`/api/requests/${id}/assign`).send({ reviewerId: eva.id });
    await asEva.post(`/api/requests/${id}/decisions`).send({ decision: 'request_clarification', reason: 'Lipsește adeverința.' });

    expect((await upload(asAna, id, PDF)).status).toBe(201);
  });

  it('IDOR: Mihai nu poate încărca la cererea Anei (404); evaluatorul nu încarcă (403)', async () => {
    const id = await ciornaAnei();
    expect((await upload(asMihai, id, PDF)).status).toBe(404);
    expect((await upload(asEva, id, PDF)).status).toBe(403);
    expect(await Attachment.count()).toBe(0);
  });

  it('dacă auditul eșuează: niciun rând în baza de date și niciun fișier rămas pe disc', async () => {
    const id = await ciornaAnei();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disc plin (simulat)'));

    const res = await upload(asAna, id, PDF);

    expect(res.status).toBe(500);
    expect(await Attachment.count()).toBe(0);
    expect(filesOnDisk()).toEqual([]);
  });
});

describe('GET /api/attachments/:id — descărcare', () => {
  async function cerereCuAtasament() {
    const id = await ciornaAnei();
    const res = await upload(asAna, id, PDF, 'adeverinta venit.pdf');
    return { requestId: id, attachmentId: res.body.attachment.id };
  }

  it('proprietara descarcă fișierul, ca atașament, cu numele original', async () => {
    const { attachmentId } = await cerereCuAtasament();
    const res = await asAna.get(`/api/attachments/${attachmentId}`).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-disposition']).toContain('adeverinta');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toEqual(PDF);
  });

  it('evaluatoarea repartizată și adminul pot descărca', async () => {
    const { requestId, attachmentId } = await cerereCuAtasament();
    await asAna.post(`/api/requests/${requestId}/submit`);
    await asAdmin.post(`/api/requests/${requestId}/assign`).send({ reviewerId: eva.id });

    expect((await asEva.get(`/api/attachments/${attachmentId}`)).status).toBe(200);
    expect((await asAdmin.get(`/api/attachments/${attachmentId}`)).status).toBe(200);
  });

  it('IDOR: Mihai și un evaluator nerepartizat primesc 404, iar încercarea apare în audit', async () => {
    const { requestId, attachmentId } = await cerereCuAtasament();

    expect((await asMihai.get(`/api/attachments/${attachmentId}`)).status).toBe(404);
    expect((await asRadu.get(`/api/attachments/${attachmentId}`)).status).toBe(404);
    expect(await AuditLog.count({ where: { action: 'access.denied', targetId: requestId, actorId: mihai.id } })).toBe(1);
  });

  it('un atașament inexistent → 404; un id invalid → 400', async () => {
    expect((await asAna.get('/api/attachments/99999')).status).toBe(404);
    expect((await asAna.get('/api/attachments/abc')).status).toBe(400);
  });

  it('descărcarea se notează în audit', async () => {
    const { attachmentId } = await cerereCuAtasament();
    await asAna.get(`/api/attachments/${attachmentId}`);
    const entry = await AuditLog.findOne({ where: { action: 'attachment.download' } });
    expect(entry).toMatchObject({ actorId: ana.id, outcome: 'success' });
    expect(entry.details).toMatchObject({ attachmentId });
  });
});
