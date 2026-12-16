// Teste pentru lista de cereri (M2, pasul 5b): filtrare, căutare, sortare, paginare
// și faptul că filtrele NU pot lărgi accesul.
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../../src/app.js';
import { initDatabase, models, sequelize } from '../../src/models/index.js';
import { createUser, loginAs } from '../helpers.js';

const { Request } = models;

let app;
let ana;
let mihai;
let eva;
let radu;
let asAna;
let asEva;
let asAdmin;

// Creăm datele direct în baza de date (mai rapid decât prin API); aici testăm doar lista.
let minute = 0;
async function cerere(applicant, { title, category = 'bursa_sociala', status = 'draft', reviewer = null }) {
  minute += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 8, minute));
  return Request.create({
    applicantId: applicant.id,
    reviewerId: reviewer?.id ?? null,
    title,
    category,
    description: 'Descriere de test suficient de lungă pentru validare.',
    status,
    createdAt: at,
    updatedAt: at,
  });
}

beforeEach(async () => {
  await initDatabase({ reset: true });
  minute = 0;
  app = createApp();
  [ana, mihai] = [await createUser('applicant'), await createUser('applicant')];
  [eva, radu] = [await createUser('reviewer'), await createUser('reviewer')];
  const admin = await createUser('admin');

  // Ana: 4 cereri; Mihai: 3 cereri. Unele repartizate Evei, una lui Radu.
  await cerere(ana, { title: 'Bursă socială semestrul I' });
  await cerere(ana, { title: 'Cazare cămin Hașdeu', category: 'cazare_camin', status: 'submitted' });
  await cerere(ana, { title: 'Echivalare Erasmus Lisabona', category: 'echivalare_credite', status: 'in_review', reviewer: eva });
  await cerere(ana, { title: 'Adeverință 100% bursier', category: 'adeverinta', status: 'approved', reviewer: eva });
  await cerere(mihai, { title: 'Bursă de merit', category: 'bursa_merit', status: 'submitted' });
  await cerere(mihai, { title: 'Transfer la altă grupă', category: 'transfer', status: 'in_review', reviewer: radu });
  await cerere(mihai, { title: 'Erasmus: echivalare Madrid', category: 'echivalare_credite', status: 'rejected', reviewer: eva });

  [asAna, asEva, asAdmin] = await Promise.all([ana, eva, admin].map((u) => loginAs(app, u)));
});

const titles = (res) => res.body.items.map((r) => r.title);

describe('Paginare', () => {
  it('implicit: cele mai noi primele, cu total și număr de pagini', async () => {
    const res = await asAdmin.get('/api/requests');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 7, totalPages: 1 });
    expect(res.body.items[0].title).toBe('Erasmus: echivalare Madrid'); // creată ultima
  });

  it('împarte rezultatele pe pagini fără să repete sau să piardă cereri', async () => {
    const p1 = await asAdmin.get('/api/requests?pageSize=3&page=1');
    const p2 = await asAdmin.get('/api/requests?pageSize=3&page=2');
    const p3 = await asAdmin.get('/api/requests?pageSize=3&page=3');

    expect(p1.body.totalPages).toBe(3);
    expect([p1, p2, p3].map((r) => r.body.items.length)).toEqual([3, 3, 1]);
    const ids = [p1, p2, p3].flatMap((r) => r.body.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(7);
  });

  it('o pagină după ultima întoarce o listă goală, nu eroare', async () => {
    const res = await asAdmin.get('/api/requests?pageSize=3&page=9');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.total).toBe(7);
  });

  it('pageSize trebuie să fie între 1 și 100; page minimum 1', async () => {
    expect((await asAdmin.get('/api/requests?pageSize=0')).status).toBe(400);
    expect((await asAdmin.get('/api/requests?pageSize=101')).status).toBe(400);
    expect((await asAdmin.get('/api/requests?page=0')).status).toBe(400);
  });
});

describe('Filtrare', () => {
  it('după o stare', async () => {
    const res = await asAdmin.get('/api/requests?status=submitted');
    expect(res.body.total).toBe(2);
    expect(res.body.items.every((r) => r.status === 'submitted')).toBe(true);
  });

  it('după mai multe stări, separate prin virgulă', async () => {
    const res = await asAdmin.get('/api/requests?status=approved,rejected');
    expect(res.body.total).toBe(2);
  });

  it('după categorie', async () => {
    const res = await asAdmin.get('/api/requests?category=echivalare_credite');
    expect(titles(res).sort()).toEqual(['Echivalare Erasmus Lisabona', 'Erasmus: echivalare Madrid']);
  });

  it('filtrele se combină (stare ȘI categorie)', async () => {
    const res = await asAdmin.get('/api/requests?category=echivalare_credite&status=in_review');
    expect(titles(res)).toEqual(['Echivalare Erasmus Lisabona']);
  });

  it('adminul filtrează după evaluator', async () => {
    const res = await asAdmin.get(`/api/requests?reviewerId=${eva.id}`);
    expect(res.body.total).toBe(3);
  });

  it('o stare sau o categorie inexistentă → 400', async () => {
    expect((await asAdmin.get('/api/requests?status=aprobat')).status).toBe(400);
    expect((await asAdmin.get('/api/requests?status=draft,inventat')).status).toBe(400);
    expect((await asAdmin.get('/api/requests?category=vacanta')).status).toBe(400);
  });
});

describe('Căutare în titlu (q)', () => {
  it('găsește textul oriunde în titlu, fără să conteze literele mari/mici', async () => {
    const res = await asAdmin.get('/api/requests?q=erasmus');
    expect(titles(res).sort()).toEqual(['Echivalare Erasmus Lisabona', 'Erasmus: echivalare Madrid']);
  });

  it('caracterele speciale sunt căutate ca text, nu ca șabloane SQL', async () => {
    // În SQL LIKE, „%” înseamnă „orice”. Aici trebuie să găsească doar titlul care conține chiar „%”.
    expect(titles(await asAdmin.get('/api/requests?q=%25'))).toEqual(['Adeverință 100% bursier']);
    expect((await asAdmin.get('/api/requests?q=_')).body.total).toBe(0);
  });

  it('o încercare de SQL injection e tratată ca text obișnuit', async () => {
    const res = await asAdmin.get(`/api/requests?q=${encodeURIComponent("' OR 1=1 --")}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(await Request.count()).toBe(7);
  });

  it('q prea lung → 400', async () => {
    expect((await asAdmin.get(`/api/requests?q=${'a'.repeat(101)}`)).status).toBe(400);
  });
});

describe('Sortare', () => {
  it('după titlu, crescător', async () => {
    const res = await asAdmin.get('/api/requests?sort=title&order=asc');
    const list = titles(res);
    expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b, 'ro')));
  });

  it('după data creării, crescător (cele mai vechi primele)', async () => {
    const res = await asAdmin.get('/api/requests?sort=createdAt&order=asc');
    expect(res.body.items[0].title).toBe('Bursă socială semestrul I');
  });

  it('acceptă doar câmpurile din lista albă', async () => {
    for (const bad of ['passwordHash', 'applicantId', 'description', 'title; DROP TABLE users', 'id']) {
      const res = await asAdmin.get(`/api/requests?sort=${encodeURIComponent(bad)}`);
      expect(res.status, `sort=${bad}`).toBe(400);
    }
    // tabelele încă există
    expect(await sequelize.getQueryInterface().showAllTables()).toContain('users');
  });

  it('order poate fi doar asc sau desc', async () => {
    expect((await asAdmin.get('/api/requests?sort=title&order=random')).status).toBe(400);
  });
});

describe('Filtrele NU lărgesc accesul', () => {
  it('Ana vede doar cererile ei, oricare ar fi filtrele', async () => {
    const res = await asAna.get('/api/requests?status=submitted,in_review,approved,rejected');
    expect(res.body.total).toBe(3);
    expect(res.body.items.every((r) => r.applicantId === ana.id)).toBe(true);
  });

  it('căutarea nu găsește cererile altora', async () => {
    const res = await asAna.get('/api/requests?q=madrid');
    expect(res.body.total).toBe(0);
  });

  it('Eva vede doar cererile repartizate ei', async () => {
    const res = await asEva.get('/api/requests');
    expect(res.body.total).toBe(3);
    expect(res.body.items.every((r) => r.reviewerId === eva.id)).toBe(true);
  });

  it('doar adminul poate filtra după evaluator (ceilalți → 403)', async () => {
    expect((await asEva.get(`/api/requests?reviewerId=${radu.id}`)).status).toBe(403);
    expect((await asAna.get(`/api/requests?reviewerId=${eva.id}`)).status).toBe(403);
  });
});
