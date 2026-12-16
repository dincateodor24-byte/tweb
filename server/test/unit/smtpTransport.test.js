// Teste pentru trimiterea REALĂ prin SMTP (Gmail) — pasul 6b.
// Nu trimitem nimic pe internet: în locul lui nodemailer punem un „poștaș fals”
// care ține minte ce i s-a dat și poate simula erorile pe care le dă Gmail.
import { describe, it, expect } from 'vitest';
import { createSmtpTransport, createDefaultTransport, TransportError } from '../../src/services/notificationService.js';
import { config, assertConfig, resolveNotifierMode } from '../../src/config.js';

const SMTP = {
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  user: 'proiect@exemplu.test',
  pass: 'parola-de-aplicatie-falsa',
  from: 'Aprobări administrative <proiect@exemplu.test>',
  redirectTo: 'inbox-demo@exemplu.test',
};

/** Poștaș fals: înlocuiește nodemailer.createTransport în teste. */
function fakeMailer({ fail } = {}) {
  const calls = { options: null, sent: [] };
  const createTransport = (options) => {
    calls.options = options;
    return {
      async sendMail(mail) {
        if (fail) throw fail;
        calls.sent.push(mail);
        return { messageId: '<fals@test>', accepted: [mail.to] };
      },
    };
  };
  return { calls, createTransport };
}

const msg = { id: 7, to: 'applicant3@exemplu.test', subject: 'Cererea #3 a fost depusă', body: 'Corpul emailului.' };
const smtpError = (props) => Object.assign(new Error(props.message ?? 'eroare smtp'), props);

describe('createSmtpTransport', () => {
  it('se conectează la Gmail cu datele din configurație și un timeout', () => {
    const { calls, createTransport } = fakeMailer();
    createSmtpTransport({ ...SMTP, timeoutMs: 5000, createTransport });

    expect(calls.options).toMatchObject({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: SMTP.user, pass: SMTP.pass },
      connectionTimeout: 5000,
    });
  });

  it('trimite subiectul și textul, de la adresa configurată', async () => {
    const { calls, createTransport } = fakeMailer();
    const transport = createSmtpTransport({ ...SMTP, redirectTo: '', createTransport });
    await transport.send(msg);

    expect(calls.sent).toHaveLength(1);
    expect(calls.sent[0]).toMatchObject({ from: SMTP.from, to: msg.to, subject: msg.subject });
    expect(calls.sent[0].text).toContain('Corpul emailului.');
  });

  it('cu redirecționare: toate emailurile merg la o singură adresă, cu destinatarul original notat', async () => {
    // Adresele @exemplu.test nu există; fără redirecționare Gmail ar primi „bounce”-uri.
    const { calls, createTransport } = fakeMailer();
    const transport = createSmtpTransport({ ...SMTP, createTransport });
    await transport.send(msg);

    expect(calls.sent[0].to).toBe(SMTP.redirectTo);
    expect(calls.sent[0].subject).toBe(msg.subject);
    expect(calls.sent[0].text).toContain('Destinatar original: applicant3@exemplu.test');
    expect(calls.sent[0].text).toContain('Corpul emailului.');
  });

  it('pune un Message-ID stabil, derivat din id-ul notificării', async () => {
    const { calls, createTransport } = fakeMailer();
    await createSmtpTransport({ ...SMTP, createTransport }).send(msg);
    expect(calls.sent[0].messageId).toMatch(/^<notification-7@/);
  });

  it('parolă greșită (EAUTH / 535): eroare definitivă, fără reîncercare', async () => {
    const { createTransport } = fakeMailer({ fail: smtpError({ code: 'EAUTH', responseCode: 535, message: 'Invalid login' }) });
    const transport = createSmtpTransport({ ...SMTP, createTransport });

    const err = await transport.send(msg).catch((e) => e);
    expect(err).toBeInstanceOf(TransportError);
    expect(err.retryable).toBe(false);
    expect(err.message).toMatch(/autentificare/i);
  });

  it('adresă respinsă (550): definitivă', async () => {
    const { createTransport } = fakeMailer({ fail: smtpError({ code: 'EENVELOPE', responseCode: 550 }) });
    const err = await createSmtpTransport({ ...SMTP, createTransport }).send(msg).catch((e) => e);
    expect(err.retryable).toBe(false);
  });

  it('server ocupat (421 / 450) sau conexiune căzută / timeout: se reîncearcă', async () => {
    for (const fail of [
      smtpError({ responseCode: 421 }),
      smtpError({ responseCode: 450 }),
      smtpError({ code: 'ETIMEDOUT' }),
      smtpError({ code: 'ECONNECTION' }),
      smtpError({ code: 'ESOCKET' }),
    ]) {
      const { createTransport } = fakeMailer({ fail });
      const err = await createSmtpTransport({ ...SMTP, createTransport }).send(msg).catch((e) => e);
      expect(err.retryable, JSON.stringify(fail)).toBe(true);
    }
  });

  it('mesajul de eroare nu conține niciodată parola', async () => {
    const { createTransport } = fakeMailer({
      fail: smtpError({ code: 'EAUTH', responseCode: 535, message: `login failed for ${SMTP.user}:${SMTP.pass}` }),
    });
    const err = await createSmtpTransport({ ...SMTP, createTransport }).send(msg).catch((e) => e);
    expect(err.message).not.toContain(SMTP.pass);
  });

  it('nici la alte erori (rețea, 5xx) parola nu ajunge în mesaj (și deci nici în baza de date)', async () => {
    for (const fail of [
      smtpError({ code: 'ESOCKET', message: `socket closed, auth=${SMTP.pass}` }),
      smtpError({ responseCode: 554, message: `rejected ${SMTP.pass}` }),
      smtpError({ responseCode: 451, message: `try later ${SMTP.pass}` }),
    ]) {
      const { createTransport } = fakeMailer({ fail });
      const err = await createSmtpTransport({ ...SMTP, createTransport }).send(msg).catch((e) => e);
      expect(err.message).not.toContain(SMTP.pass);
      expect(err.message).toContain('***');
    }
  });
});

describe('Alegerea transportului și verificarea setărilor', () => {
  it('în teste se folosește MEREU simulatorul, chiar dacă .env spune smtp', () => {
    expect(resolveNotifierMode({ NOTIFIER_MODE: 'smtp' }, true)).toBe('simulated');
    expect(config.notifierMode).toBe('simulated');
    expect(createDefaultTransport().name).toBe('simulated');
  });

  it('în afara testelor se respectă NOTIFIER_MODE (implicit: simulated)', () => {
    expect(resolveNotifierMode({ NOTIFIER_MODE: 'smtp' }, false)).toBe('smtp');
    expect(resolveNotifierMode({}, false)).toBe('simulated');
    expect(() => resolveNotifierMode({ NOTIFIER_MODE: 'porumbel' }, false)).toThrow(/NOTIFIER_MODE/);
  });

  const base = { jwtSecret: 'x'.repeat(32), notifierMode: 'smtp', smtp: { ...SMTP } };

  it('modul smtp fără utilizator, parolă sau adresă de redirecționare: serverul refuză să pornească', () => {
    expect(() => assertConfig(base)).not.toThrow();
    expect(() => assertConfig({ ...base, smtp: { ...SMTP, user: '' } })).toThrow(/SMTP_USER/);
    expect(() => assertConfig({ ...base, smtp: { ...SMTP, pass: '' } })).toThrow(/SMTP_PASS/);
    expect(() => assertConfig({ ...base, smtp: { ...SMTP, redirectTo: '' } })).toThrow(/MAIL_REDIRECT_TO/);
  });

  it('mesajul de eroare de pornire nu afișează parola', () => {
    const err = (() => {
      try {
        assertConfig({ ...base, smtp: { ...SMTP, user: '' } });
      } catch (e) {
        return e;
      }
    })();
    expect(err.message).not.toContain(SMTP.pass);
  });
});
