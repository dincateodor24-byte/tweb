// Seed: date SINTETICE pentru demonstrație, teste de încărcare și susținere.
//
//   npm run seed            → șterge baza de date și o umple din nou
//
// Principii:
//   - Seed fix (faker.seed): aceleași date la fiecare rulare. Nicio persoană reală.
//   - Cererile NU se scriu direct în tabele: trec prin ACELEAȘI funcții ca API-ul
//     (createDraft, submitRequest, assignReviewer, decide...). Așa respectă automat
//     mașina de stări, au decizii cu motiv și un audit consistent cu starea.
//   - Datele „se întâmplă” în trecut, înaintea unei date de referință fixe.
//   - Nu se pune niciun email în coadă (altfel serverul ar trimite sute de emailuri).
import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { fakerRO as faker } from '@faker-js/faker';
import { config } from '../config.js';
import { initDatabase, models, sequelize } from '../models/index.js';
import { STATUSES } from '../domain/constants.js';
import {
  createDraft,
  updateRequest,
  submitRequest,
  assignReviewer,
  decide,
  replyToClarification,
} from '../services/requestService.js';

const { User, Request, AuditLog } = models;

export const SEED_PASSWORD = 'Parola123!';
const DEFAULT_REFERENCE = new Date('2026-12-15T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Câte cereri în fiecare stare (proporții din 240).
const STATUS_WEIGHTS = {
  draft: 30,
  submitted: 36,
  in_review: 48,
  clarification_requested: 30,
  approved: 54,
  rejected: 42,
};

// ---------------------------------------------------------------------------
// Texte realiste pe categorii
// ---------------------------------------------------------------------------

const CONTENT = {
  bursa_sociala: {
    titles: ['Bursă socială semestrul I', 'Bursă socială semestrul II', 'Bursă socială — venit sub plafon', 'Cerere bursă socială (orfan de un părinte)'],
    describe: (city) =>
      `Solicit acordarea bursei sociale. Venitul net mediu pe membru de familie este sub plafonul stabilit, familia locuiește în ${city}, iar atașez adeverințele de venit pe ultimele 3 luni.`,
  },
  bursa_merit: {
    titles: ['Bursă de merit', 'Bursă de performanță', 'Bursă de merit — media peste 9,50', 'Bursă de studiu'],
    describe: () =>
      `Solicit bursa de merit pentru semestrul curent. Am promovat toate examenele în sesiunea normală, cu media ${faker.number.float({ min: 8.5, max: 10, fractionDigits: 2 })}.`,
  },
  cazare_camin: {
    titles: ['Cazare în cămin', 'Cerere de cazare — anul I', 'Mutare în alt cămin', 'Prelungire cazare pe perioada verii'],
    describe: (city) =>
      `Solicit cazare în căminul facultății pentru anul universitar curent. Domiciliul meu este în ${city}, la peste 50 km de centrul universitar.`,
  },
  echivalare_credite: {
    titles: ['Echivalare credite Erasmus', 'Recunoaștere credite mobilitate', 'Echivalare disciplină opțională', 'Echivalare credite de la altă facultate'],
    describe: () =>
      `Solicit echivalarea a ${faker.number.int({ min: 5, max: 30 })} de credite obținute în cadrul mobilității. Atașez foaia matricolă și programele analitice ale disciplinelor.`,
  },
  adeverinta: {
    titles: ['Adeverință de student', 'Adeverință pentru bursă de transport', 'Adeverință pentru angajator', 'Adeverință de venit pentru alocație'],
    describe: () =>
      `Solicit eliberarea unei adeverințe care să ateste calitatea de student la forma de învățământ cu frecvență, necesară pentru ${faker.helpers.arrayElement(['angajator', 'medicul de familie', 'bancă', 'abonamentul de transport'])}.`,
  },
  transfer: {
    titles: ['Transfer la altă grupă', 'Transfer la altă specializare', 'Transfer de la altă universitate', 'Schimbare formă de finanțare'],
    describe: () =>
      `Solicit transferul începând cu semestrul următor, din motive ${faker.helpers.arrayElement(['personale', 'medicale', 'de program de lucru', 'familiale'])}. Am îndeplinit toate obligațiile din anul anterior.`,
  },
};

const REASONS = {
  approve: [
    'Dosar complet; condițiile din regulament sunt îndeplinite.',
    'Documentele justificative sunt valide și în termen.',
    'Situația școlară confirmă îndeplinirea criteriilor.',
    'Cerere aprobată conform metodologiei în vigoare.',
  ],
  reject: [
    'Venitul pe membru de familie depășește plafonul.',
    'Cererea a fost depusă după termenul-limită.',
    'Media nu îndeplinește pragul minim cerut.',
    'Documentele justificative lipsesc sau sunt expirate.',
  ],
  request_clarification: [
    'Lipsește adeverința de venit a unuia dintre părinți.',
    'Vă rugăm să atașați foaia matricolă semnată.',
    'Adeverința atașată este expirată; trimiteți una recentă.',
    'Precizați perioada exactă pentru care faceți cererea.',
  ],
  reply: [
    'Am atașat adeverința solicitată.',
    'Am încărcat documentul semnat și ștampilat.',
    'Perioada este semestrul al doilea al anului curent.',
    'Am actualizat cererea cu informațiile cerute.',
  ],
};

// ---------------------------------------------------------------------------

function buildStatusPlan(total) {
  const sum = Object.values(STATUS_WEIGHTS).reduce((a, b) => a + b, 0);
  const plan = [];
  for (const [status, weight] of Object.entries(STATUS_WEIGHTS)) {
    plan.push(...Array(Math.max(1, Math.round((weight / sum) * total))).fill(status));
  }
  while (plan.length > total) plan.splice(plan.lastIndexOf('approved'), 1);
  while (plan.length < total) plan.push('approved');
  return faker.helpers.shuffle(plan);
}

async function createUsers() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, config.bcryptRounds);
  const rows = [];
  const add = (role, prefix, count) => {
    for (let i = 1; i <= count; i += 1) {
      rows.push({ email: `${prefix}${i}@exemplu.test`, fullName: faker.person.fullName(), role, passwordHash });
    }
  };
  add('admin', 'admin', 2);
  add('reviewer', 'evaluator', 8);
  add('applicant', 'solicitant', 60);
  await User.bulkCreate(rows);

  const [admins, reviewers, applicants] = await Promise.all(
    ['admin', 'reviewer', 'applicant'].map((role) => User.findAll({ where: { role }, order: [['id', 'ASC']] })),
  );
  return { admins, reviewers, applicants };
}

/** Construiește istoria unei cereri, pas cu pas, până la starea dorită. */
async function buildRequest(target, { admins, reviewers, applicants }, reference) {
  const applicant = faker.helpers.arrayElement(applicants);
  const admin = faker.helpers.arrayElement(admins);
  const category = faker.helpers.objectKey(CONTENT);
  const content = CONTENT[category];

  // Ceasul cererii: pornește între 20 și 180 de zile în urmă și avansează 1–48 h la fiecare pas.
  let clock = reference.getTime() - faker.number.int({ min: 20 * DAY, max: 180 * DAY });
  const tick = () => {
    clock += faker.number.int({ min: HOUR, max: 48 * HOUR });
    return new Date(clock);
  };

  const draft = await createDraft(
    applicant,
    { title: faker.helpers.arrayElement(content.titles), category, description: content.describe(faker.location.city()) },
    { now: new Date(clock) },
  );
  const id = draft.id;

  if (faker.datatype.boolean(0.3)) {
    await updateRequest(applicant, id, { description: `${content.describe(faker.location.city())} Revin cu precizări.` }, { now: tick() });
  }
  if (target === 'draft') return;

  await submitRequest(applicant, id, { now: tick() });
  if (target === 'submitted') return;

  let reviewer = faker.helpers.arrayElement(reviewers);
  await assignReviewer(admin, id, reviewer.id, { now: tick() });

  if (faker.datatype.boolean(0.2)) {
    const other = faker.helpers.arrayElement(reviewers.filter((r) => r.id !== reviewer.id));
    await assignReviewer(admin, id, other.id, { now: tick() });
    reviewer = other;
  }
  if (target === 'in_review') return;

  const clarify = () =>
    decide(reviewer, id, { decision: 'request_clarification', reason: faker.helpers.arrayElement(REASONS.request_clarification) }, { now: tick() });

  if (target === 'clarification_requested') {
    await clarify();
    return;
  }

  // approved / rejected: uneori cu o rundă de clarificări înainte
  if (faker.datatype.boolean(0.3)) {
    await clarify();
    await replyToClarification(applicant, id, { message: faker.helpers.arrayElement(REASONS.reply) }, { now: tick() });
  }
  const decision = target === 'approved' ? 'approve' : 'reject';
  await decide(reviewer, id, { decision, reason: faker.helpers.arrayElement(REASONS[decision]) }, { now: tick() });
}

/**
 * Umple o bază de date GOALĂ (apelantul o resetează înainte).
 * @returns rezumat: conturi pe rol, cereri pe stare, intrări de audit
 */
export async function runSeed({ requests = 240, seed = 2026, referenceDate = DEFAULT_REFERENCE, log = () => {} } = {}) {
  faker.seed(seed);
  const previous = config.notificationsEnabled;
  config.notificationsEnabled = false;

  try {
    const users = await createUsers();
    log(`conturi: ${users.admins.length} admin, ${users.reviewers.length} evaluatori, ${users.applicants.length} solicitanți`);

    const plan = buildStatusPlan(requests);
    for (let i = 0; i < plan.length; i += 1) {
      await buildRequest(plan[i], users, referenceDate);
      if ((i + 1) % 40 === 0) log(`cereri: ${i + 1}/${plan.length}`);
    }
  } finally {
    config.notificationsEnabled = previous;
  }

  const counts = Object.fromEntries(
    await Promise.all(STATUSES.map(async (s) => [s, await Request.count({ where: { status: s } })])),
  );
  return {
    users: {
      admin: await User.count({ where: { role: 'admin' } }),
      reviewer: await User.count({ where: { role: 'reviewer' } }),
      applicant: await User.count({ where: { role: 'applicant' } }),
    },
    requests: counts,
    auditEntries: await AuditLog.count(),
  };
}

// Rulare directă: node src/seed/seed.js  (sau npm run seed)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (config.isProduction && !process.argv.includes('--force')) {
    console.error('Refuz să șterg baza de date în producție. Adăugați --force dacă sunteți sigur.');
    process.exit(1);
  }
  const started = Date.now();
  console.log(`Seed în ${config.databaseFile} (baza de date se șterge și se recreează)...`);
  await initDatabase({ reset: true });
  const summary = await runSeed({ log: (line) => console.log(`  ${line}`) });
  console.log('Gata în', ((Date.now() - started) / 1000).toFixed(1), 's');
  console.table(summary.requests);
  console.log(`Intrări de audit: ${summary.auditEntries}. Parola tuturor conturilor: ${SEED_PASSWORD}`);
  await sequelize.close();
}
