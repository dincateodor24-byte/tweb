// Logica de înregistrare și login.
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { models } from '../models/index.js';
import { withTransaction } from '../db.js';
import { conflict, unauthenticated } from '../errors.js';
import { recordAudit } from './auditService.js';

const { User } = models;

// Un hash „fals”, calculat o singură dată. Când emailul nu există, comparăm totuși parola cu el,
// ca răspunsul să dureze la fel de mult ca la o parolă greșită. Altfel un atacator ar putea
// afla ce emailuri au cont doar măsurând cât durează răspunsul.
const DUMMY_HASH = bcrypt.hashSync('parola-inexistenta-pentru-timp-constant', config.bcryptRounds);

/** Răspunsul public despre un utilizator: fără hash-ul parolei. */
export function publicUser(user) {
  return { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
}

export async function register({ email, password, fullName }, { ip } = {}) {
  const normalized = email.trim().toLowerCase();
  if (await User.count({ where: { email: normalized } })) {
    throw conflict('Există deja un cont cu acest email');
  }
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);

  // Contul și intrarea de audit se salvează împreună.
  return withTransaction(async (transaction) => {
    // Rolul e fixat aici: înregistrarea publică creează DOAR solicitanți.
    const user = await User.create({ email: normalized, passwordHash, fullName, role: 'applicant' }, { transaction });
    await recordAudit(
      { actor: user, action: 'auth.register', targetType: 'user', targetId: user.id, outcome: 'success', ip },
      { transaction },
    );
    return publicUser(user);
  });
}

export async function login({ email, password }, { ip } = {}) {
  const normalized = email.trim().toLowerCase();
  const user = await User.scope('withPassword').findOne({ where: { email: normalized } });
  const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

  if (!user || !passwordOk) {
    await recordAudit({
      actor: user ? { id: user.id, role: user.role } : null,
      action: 'auth.login_failed',
      targetType: 'user',
      targetId: user?.id,
      outcome: 'failed',
      // Păstrăm emailul încercat (util la investigații), NICIODATĂ parola.
      details: { email: normalized },
      ip,
    });
    // Același mesaj în ambele cazuri: nu dezvăluim dacă emailul există.
    throw unauthenticated('Email sau parolă incorecte');
  }

  await recordAudit({
    actor: user,
    action: 'auth.login',
    targetType: 'user',
    targetId: user.id,
    outcome: 'success',
    ip,
  });

  // În token punem doar id-ul. Rolul îl citim mereu din baza de date (vezi middleware/auth.js).
  const token = jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
  return { token, user: publicUser(user) };
}
