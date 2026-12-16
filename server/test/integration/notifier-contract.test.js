// Teste pentru CONTRACTUL serviciului de notificări simulat (docs/architecture.md, secțiunea 6).
// Dacă cineva schimbă notifier-ul și strică formatul promis, aceste teste pică.
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createNotifier } from '../../../notifier/src/index.js';

const mesaj = { to: 'solicitant1@exemplu.test', subject: 'Cerere depusă', body: 'Cererea #1 a fost depusă.' };

describe('Contractul notifier: POST /send', () => {
  it('acceptă un mesaj valid cu 202 și îi dă un id', async () => {
    const app = createNotifier();
    const res = await request(app).post('/send').send(mesaj);

    expect(res.status).toBe(202);
    expect(res.body.id).toBeTruthy();
    expect(res.body.duplicate).toBe(false);
  });

  it('respinge un mesaj fără câmpuri obligatorii cu 400', async () => {
    const res = await request(createNotifier()).post('/send').send({ to: 'x@exemplu.test' });
    expect(res.status).toBe(400);
  });

  it('nu dublează mesajul când aceeași Idempotency-Key e trimisă de două ori', async () => {
    const app = createNotifier();
    const first = await request(app).post('/send').set('Idempotency-Key', 'notif-1').send(mesaj);
    const second = await request(app).post('/send').set('Idempotency-Key', 'notif-1').send(mesaj);
    const messages = await request(app).get('/messages');

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ id: first.body.id, duplicate: true });
    expect(messages.body).toHaveLength(1);
  });

  it('în modul „error” răspunde 503, ca să putem testa reîncercările', async () => {
    const app = createNotifier({ failureMode: 'error' });
    const res = await request(app).post('/send').send(mesaj);
    expect(res.status).toBe(503);
  });

  it('două cereri SIMULTANE cu aceeași cheie produc un singur mesaj (și când serviciul e lent)', async () => {
    const app = createNotifier({ delayMs: 100 });
    const [a, b] = await Promise.all([
      request(app).post('/send').set('Idempotency-Key', 'notif-2').send(mesaj),
      request(app).post('/send').set('Idempotency-Key', 'notif-2').send(mesaj),
    ]);
    const messages = await request(app).get('/messages');

    expect([a.status, b.status].sort()).toEqual([200, 202]);
    expect(a.body.id).toBe(b.body.id);
    expect(messages.body).toHaveLength(1);
  });

  it('modul de eroare poate fi schimbat din teste prin /admin/failure-mode', async () => {
    const app = createNotifier();
    await request(app).post('/admin/failure-mode').send({ mode: 'error' });
    expect((await request(app).post('/send').send(mesaj)).status).toBe(503);

    await request(app).post('/admin/failure-mode').send({ mode: 'none' });
    expect((await request(app).post('/send').send(mesaj)).status).toBe(202);
  });
});
