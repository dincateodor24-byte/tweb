// Primul test de integrare: verifică faptul că scheletul pornește și răspunde.
// supertest trimite cereri HTTP direct către aplicația Express, fără să pornească un port real.
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('GET /api/health', () => {
  it('răspunde cu status ok și ora serverului', async () => {
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.status).toBe('ok');
    expect(new Date(res.body.time).toString()).not.toBe('Invalid Date');
  });
});
