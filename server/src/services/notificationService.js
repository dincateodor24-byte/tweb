// Notificări prin email, cu modelul „outbox” (coada de ieșire):
//
//   1. În ACEEAȘI tranzacție cu schimbarea de stare se scrie un rând în `notifications`
//      (status = pending). Dacă tranzacția se anulează, dispare și emailul: nu anunțăm
//      lucruri care nu s-au întâmplat.
//   2. DUPĂ commit, emailul se trimite prin „transport” (serviciul simulat sau Gmail SMTP),
//      cu timeout și maximum N încercări. Trimiterea NU rulează în coada de scrieri,
//      ca un serviciu de email lent să nu blocheze restul aplicației.
//   3. Rezultatul se notează în rând: sent sau failed (+ ultima eroare). Starea cererii
//      nu se anulează niciodată din cauza emailului.
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { models } from '../models/index.js';
import { withTransaction } from '../db.js';

const { Notification, User } = models;

const CATEGORY_LABELS = {
  bursa_sociala: 'bursă socială',
  bursa_merit: 'bursă de merit',
  cazare_camin: 'cazare în cămin',
  echivalare_credite: 'echivalare de credite',
  adeverinta: 'adeverință',
  transfer: 'transfer',
};

/** Eroare de trimitere. `retryable` spune dacă are sens să mai încercăm. */
export class TransportError extends Error {
  constructor(message, { retryable }) {
    super(message);
    this.name = 'TransportError';
    this.retryable = retryable;
  }
}

// ---------------------------------------------------------------------------
// 1. Ce emailuri pleacă la fiecare acțiune
// ---------------------------------------------------------------------------

function describe(request) {
  return `„${request.title}” (${CATEGORY_LABELS[request.category] ?? request.category})`;
}

/**
 * Întoarce lista de emailuri pentru o tranziție reușită: [{ userId, subject, body }].
 * @param {string} action  submit | assign | reassign | approve | reject | request_clarification | respond_clarification
 */
export function messagesFor(action, request, { reviewerId, details = {} } = {}) {
  const ref = `#${request.id}`;
  const what = describe(request);
  const reviewer = reviewerId ?? request.reviewerId;

  switch (action) {
    case 'submit':
      return [
        {
          userId: request.applicantId,
          subject: `Cererea ${ref} a fost depusă`,
          body: `Cererea ta ${what} a fost depusă și așteaptă repartizarea către un evaluator.`,
        },
      ];
    case 'assign':
      return [
        {
          userId: reviewer,
          subject: `Cerere nouă de evaluat: ${ref}`,
          body: `Ți-a fost repartizată cererea ${what}. O găsești în lista ta de cereri.`,
        },
        {
          userId: request.applicantId,
          subject: `Cererea ${ref} a intrat în evaluare`,
          body: `Cererea ta ${what} a fost repartizată unui evaluator.`,
        },
      ];
    case 'reassign':
      return [
        {
          userId: reviewer,
          subject: `Cerere nouă de evaluat: ${ref}`,
          body: `Ți-a fost repartizată cererea ${what} (preluată de la alt evaluator).`,
        },
      ];
    case 'approve':
      return [
        {
          userId: request.applicantId,
          subject: `Cererea ${ref} a fost aprobată`,
          body: `Cererea ta ${what} a fost aprobată.\n\nMotiv: ${details.reason}`,
        },
      ];
    case 'reject':
      return [
        {
          userId: request.applicantId,
          subject: `Cererea ${ref} a fost respinsă`,
          body: `Cererea ta ${what} a fost respinsă.\n\nMotiv: ${details.reason}`,
        },
      ];
    case 'request_clarification':
      return [
        {
          userId: request.applicantId,
          subject: `Clarificări cerute pentru cererea ${ref}`,
          body: `Evaluatorul are nevoie de clarificări pentru cererea ${what}:\n\n${details.reason}\n\nPoți edita cererea și răspunde din aplicație.`,
        },
      ];
    case 'respond_clarification':
      return [
        {
          userId: reviewer,
          subject: `Răspuns la clarificări pentru cererea ${ref}`,
          body: `Solicitantul a răspuns la clarificările pentru cererea ${what}:\n\n${details.message}`,
        },
      ];
    default:
      return [];
  }
}

/**
 * Scrie emailurile în coadă, ÎN tranzacția primită. Întoarce id-urile rândurilor create.
 */
export async function queueNotifications(action, request, { reviewerId, details, transaction }) {
  if (!config.notificationsEnabled) return [];
  const messages = messagesFor(action, request, { reviewerId, details }).filter((m) => m.userId);
  if (!messages.length) return [];

  const users = await User.findAll({
    where: { id: [...new Set(messages.map((m) => m.userId))] },
    attributes: ['id', 'email'],
    transaction,
  });
  const emailOf = new Map(users.map((u) => [u.id, u.email]));

  const ids = [];
  for (const m of messages) {
    const row = await Notification.create(
      { requestId: request.id, recipient: emailOf.get(m.userId), subject: m.subject, body: m.body },
      { transaction },
    );
    ids.push(row.id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// 2. Transportul: serviciul simulat, prin HTTP (contractul din docs/architecture.md §6)
// ---------------------------------------------------------------------------

export function createHttpTransport({ url = config.notifierUrl, timeoutMs = config.notifierTimeoutMs } = {}) {
  return {
    name: 'simulated',
    async send({ id, to, subject, body }) {
      let res;
      try {
        res = await fetch(`${url}/send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Aceeași cheie la fiecare reîncercare: serviciul nu trimite emailul de două ori.
            'Idempotency-Key': `notification-${id}`,
          },
          body: JSON.stringify({ to, subject, body }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        if (err.name === 'TimeoutError') {
          throw new TransportError(`timeout: serviciul nu a răspuns în ${timeoutMs} ms`, { retryable: true });
        }
        // serviciul oprit, rețea căzută etc.
        throw new TransportError(`serviciul de email nu poate fi contactat (${err.cause?.code ?? err.message})`, {
          retryable: true,
        });
      }

      if (res.ok) return res.json();

      const text = await res.text().catch(() => '');
      // 5xx, 408 și 429 sunt trecătoare; restul (400, 401, 404...) nu se repară prin reîncercare.
      const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
      throw new TransportError(`${res.status} ${text}`.trim(), { retryable });
    },
  };
}

// ---------------------------------------------------------------------------
// 2b. Transportul real: SMTP (Gmail), prin nodemailer
// ---------------------------------------------------------------------------

/** Ce erori SMTP merită reîncercate. */
function classifySmtpError(err, pass) {
  const code = err.code;
  const smtp = Number(err.responseCode) || 0;
  const hide = (text) => (pass ? String(text).split(pass).join('***') : String(text));

  if (code === 'EAUTH' || smtp === 535 || smtp === 534) {
    return new TransportError(
      `autentificare SMTP eșuată (${smtp || code}): verificați SMTP_USER și parola de aplicație`,
      { retryable: false },
    );
  }
  // 4xx = temporar (server ocupat, prea multe mesaje), 5xx = definitiv (adresă respinsă etc.)
  if (smtp >= 400 && smtp < 500) return new TransportError(hide(`SMTP ${smtp}: ${err.message}`), { retryable: true });
  if (smtp >= 500) return new TransportError(hide(`SMTP ${smtp}: ${err.message}`), { retryable: false });
  // probleme de rețea: conexiune căzută, timeout, DNS
  return new TransportError(hide(`SMTP ${code ?? 'eroare'}: ${err.message}`), { retryable: true });
}

export function createSmtpTransport({
  host,
  port,
  secure,
  user,
  pass,
  from,
  redirectTo,
  timeoutMs = 10000,
  createTransport = nodemailer.createTransport,
} = config.smtp) {
  const mailer = createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });
  const domain = (String(from).match(/@([^>\s]+)/) ?? [])[1] ?? 'aprobari.local';

  return {
    name: 'smtp',
    async send({ id, to, subject, body }) {
      // Conturile de test au adrese care nu există: le trimitem pe toate la o singură adresă reală.
      const text = redirectTo ? `[Destinatar original: ${to}]\n\n${body}` : body;
      try {
        return await mailer.sendMail({
          from,
          to: redirectTo || to,
          subject,
          text,
          // Message-ID stabil: același email reîncercat are același identificator.
          // (SMTP NU garantează că nu se dublează; vezi limitele din docs/architecture.md.)
          messageId: `<notification-${id}@${domain}>`,
        });
      } catch (err) {
        throw classifySmtpError(err, pass);
      }
    },
  };
}

export function createDefaultTransport() {
  return config.notifierMode === 'smtp' ? createSmtpTransport(config.smtp) : createHttpTransport();
}

// ---------------------------------------------------------------------------
// 3. Trimiterea, cu reîncercări
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const save = (id, values) =>
  withTransaction((transaction) => Notification.update(values, { where: { id }, transaction }));

/**
 * Trimite emailurile cu id-urile date care sunt încă `pending`.
 * Întoarce [{ id, status, attempts }]. Nu aruncă erori: rezultatul e notat în baza de date.
 */
export async function dispatchNotifications(
  ids,
  {
    transport = createDefaultTransport(),
    maxAttempts = config.notifierMaxAttempts,
    backoffMs = config.notifierBackoffMs,
  } = {},
) {
  const results = [];

  for (const id of ids) {
    const row = await Notification.findByPk(id);
    if (!row) continue;
    if (row.status !== 'pending') {
      results.push({ id, status: row.status, attempts: row.attempts });
      continue;
    }

    let attempts = row.attempts;
    let outcome = { status: 'failed' };

    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        await transport.send({ id, to: row.recipient, subject: row.subject, body: row.body });
        outcome = { status: 'sent', sentAt: new Date(), lastError: null };
        break;
      } catch (err) {
        const lastError = String(err.message ?? err).slice(0, 500);
        outcome = { status: 'failed', lastError };
        const retryable = err instanceof TransportError ? err.retryable : true;
        if (!retryable) break;
        if (attempts < maxAttempts) {
          await save(id, { attempts, lastError });
          await sleep(backoffMs * 2 ** (attempts - 1)); // 200 ms, 400 ms, ...
        }
      }
    }

    await save(id, { ...outcome, attempts });
    results.push({ id, status: outcome.status, attempts });
  }

  return results;
}

/**
 * Pornește trimiterea în fundal, după ce răspunsul HTTP a plecat deja.
 * În teste e oprită (config.notifierAutoDispatch = false): acolo trimiterea se apelează explicit.
 */
export function scheduleDispatch(ids) {
  if (!config.notifierAutoDispatch || !ids.length) return;
  setImmediate(() => {
    dispatchNotifications(ids).catch((err) => console.error('[notificări] eroare la trimitere:', err));
  });
}
