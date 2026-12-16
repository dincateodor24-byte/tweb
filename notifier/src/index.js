// Serviciu extern SIMULAT de notificări email.
// Joacă rolul unui furnizor real de email (gen SendGrid), dar rulează local, gratuit,
// și poate simula erori ca să testăm cum reacționează aplicația noastră.
//
// Contractul de integrare e descris în docs/architecture.md (secțiunea „Serviciul de notificări”).
import express from 'express';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function createNotifier({ failureMode = process.env.NOTIFIER_FAILURE_MODE || 'none', delayMs = Number(process.env.NOTIFIER_DELAY_MS || 0) } = {}) {
  const app = express();
  app.use(express.json({ limit: '20kb' }));

  // Mesajele „trimise” rămân în memorie, ca să le putem vedea (GET /messages).
  const messages = [];
  // Cheile de idempotență deja văzute: același mesaj trimis de două ori nu se dublează.
  const seenKeys = new Map();
  const state = { failureMode, delayMs };

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Permite schimbarea comportamentului din teste: none | error | timeout | flaky
  app.post('/admin/failure-mode', (req, res) => {
    state.failureMode = req.body?.mode || 'none';
    state.delayMs = Number(req.body?.delayMs || 0);
    res.json(state);
  });

  app.get('/messages', (req, res) => res.json(messages));

  app.post('/send', async (req, res) => {
    const { to, subject, body } = req.body || {};
    const key = req.get('Idempotency-Key');

    if (!to || !subject || !body) {
      return res.status(400).json({ error: 'Câmpurile to, subject și body sunt obligatorii' });
    }
    if (key && seenKeys.has(key)) {
      // Cheia e deja văzută (sau mesajul cu ea e încă „în lucru”): așteptăm rezultatul primei cereri.
      const id = await seenKeys.get(key);
      if (id) return res.status(200).json({ id, duplicate: true });
      // prima cerere a eșuat: tratăm aceasta ca pe o încercare nouă (mai jos)
    }

    // Rezervăm cheia IMEDIAT, înainte de orice pauză, ca o a doua cerere simultană
    // să nu treacă și ea de verificarea de mai sus.
    let settle;
    if (key) seenKeys.set(key, new Promise((resolve) => (settle = resolve)));
    const fail = (status, error) => {
      if (key) {
        seenKeys.delete(key);
        settle(null);
      }
      return res.status(status).json({ error });
    };

    if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
    if (state.failureMode === 'timeout') {
      await new Promise((r) => setTimeout(r, 10_000));
    }
    if (state.failureMode === 'error') return fail(503, 'Serviciu indisponibil (simulat)');
    if (state.failureMode === 'flaky' && Math.random() < 0.5) return fail(503, 'Eroare intermitentă (simulată)');

    const id = randomUUID();
    messages.push({ id, to, subject, body, receivedAt: new Date().toISOString() });
    if (key) settle(id);
    return res.status(202).json({ id, duplicate: false });
  });

  return app;
}

// Pornire directă: node src/index.js
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.NOTIFIER_PORT || 4100);
  createNotifier().listen(port, () => console.log(`Notifier simulat pornit pe http://localhost:${port}`));
}
