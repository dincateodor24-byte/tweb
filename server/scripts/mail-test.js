// Verifică setările Gmail din server/.env trimițând UN email de test la MAIL_REDIRECT_TO.
// Rulare: npm run mail:test --prefix server
// Folosește exact același transport ca aplicația, dar nu are nevoie de baza de date.
import { config } from '../src/config.js';
import { createSmtpTransport } from '../src/services/notificationService.js';

const { smtp } = config;
const missing = [
  ['SMTP_USER', smtp.user],
  ['SMTP_PASS', smtp.pass],
  ['MAIL_REDIRECT_TO', smtp.redirectTo],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (missing.length) {
  console.error(`Lipsesc din server/.env: ${missing.join(', ')}. Vezi README, secțiunea „Email real (Gmail)”.`);
  process.exit(1);
}

console.log(`Trimit un email de test prin ${smtp.host}:${smtp.port} către adresa din MAIL_REDIRECT_TO...`);

try {
  const info = await createSmtpTransport(smtp).send({
    id: `test-${Date.now()}`,
    to: smtp.redirectTo,
    subject: 'Test: aprobări administrative',
    body: 'Dacă citești acest email, setările SMTP din server/.env sunt corecte.',
  });
  console.log(`Trimis. Răspunsul serverului: ${info.response ?? 'OK'}`);
  console.log('Verifică inbox-ul (și folderul Spam).');
} catch (err) {
  console.error(`Nu s-a putut trimite: ${err.message}`);
  process.exit(1);
}
