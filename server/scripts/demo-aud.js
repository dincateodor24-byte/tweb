// Demonstrația pachetului AUD pe datele seed, prin API-ul care rulează (fără interfață).
//
//   npm run seed          (o dată)
//   npm run dev:server    (într-un terminal separat)
//   npm run demo:aud      (în alt terminal)
//
// Pași: login ca admin1 → alege o cerere cu istorie bogată → afișează cronologia și verificarea
// de consistență → arată că un solicitant străin primește 404 și că încercarea apare în jurnal.
const BASE = process.env.API_URL || 'http://localhost:3000';
const PASSWORD = 'Parola123!';

async function login(email) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login eșuat pentru ${email} (${res.status}). Ați rulat „npm run seed”?`);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('session=')).split(';')[0];
  return (path) => fetch(`${BASE}${path}`, { headers: { cookie } });
}

const fmt = (iso) => new Date(iso).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' });

try {
  await fetch(`${BASE}/api/health`);
} catch {
  console.error(`Serverul nu răspunde la ${BASE}. Porniți-l cu „npm run dev:server”.`);
  process.exit(1);
}

const asAdmin = await login('admin1@exemplu.test');

// 1. Căutăm o cerere aprobată cu re-repartizare sau clarificări (istorie interesantă).
const list = await (await asAdmin('/api/requests?status=approved&pageSize=100')).json();
let chosen;
for (const item of list.items) {
  const t = await (await asAdmin(`/api/requests/${item.id}/timeline`)).json();
  const actions = t.events.map((e) => e.action);
  if (actions.includes('request.request_clarification') && actions.includes('request.reassign')) {
    chosen = { item, timeline: t };
    break;
  }
  chosen ??= { item, timeline: t };
}

const { item, timeline } = chosen;
console.log(`\n=== Cronologia cererii #${item.id}: „${item.title}” (solicitant: ${item.applicant.fullName}) ===\n`);
for (const e of timeline.events) {
  const change = e.fromStatus || e.toStatus ? `${e.fromStatus ?? '—'} → ${e.toStatus ?? '—'}` : '';
  console.log(`${fmt(e.at)}  ${e.action.padEnd(32)} ${String(e.actor?.fullName ?? '').padEnd(24)} ${change}`);
}
console.log(`\nStarea din tabel:          ${timeline.currentStatus}`);
console.log(`Starea refăcută din jurnal: ${timeline.reconstructedStatus}`);
console.log(`Consistent:                 ${timeline.consistent ? 'DA' : 'NU'}`);

// 2. Un solicitant străin încearcă să vadă cererea.
const strangerEmail = item.applicant.email === 'solicitant1@exemplu.test' ? 'solicitant2@exemplu.test' : 'solicitant1@exemplu.test';
const asStranger = await login(strangerEmail);
const denied = await asStranger(`/api/requests/${item.id}`);
console.log(`\n=== ${strangerEmail} încearcă GET /api/requests/${item.id} → ${denied.status} ===`);

// 3. Adminul vede încercarea în jurnal.
const log = await (await asAdmin(`/api/audit?targetId=${item.id}&outcome=denied&action=access.denied`)).json();
const last = log.items[0];
console.log(
  last
    ? `În jurnal: ${fmt(last.at)}  ${last.action}  de ${last.actor?.fullName ?? last.actorId} (IP ${last.ip ?? '—'})`
    : 'În jurnal nu s-a găsit încercarea (neașteptat).',
);
console.log(`\nTotal intrări în jurnal: ${(await (await asAdmin('/api/audit?pageSize=1')).json()).total}\n`);
