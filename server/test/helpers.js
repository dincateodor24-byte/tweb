// Funcții ajutătoare folosite de mai multe fișiere de test.
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { models } from '../src/models/index.js';

export const PASSWORD = 'Parola123!';

let counter = 0;

/** Creează direct în baza de date un utilizator cu rolul dat și parola PASSWORD. */
export async function createUser(role = 'applicant', overrides = {}) {
  counter += 1;
  return models.User.create({
    email: `${role}${counter}@exemplu.test`,
    passwordHash: await bcrypt.hash(PASSWORD, 4),
    fullName: `Test ${role} ${counter}`,
    role,
    ...overrides,
  });
}

/**
 * Face login și întoarce un „agent” supertest care păstrează cookie-ul,
 * exact ca un browser: cererile următoare sunt trimise ca utilizatorul logat.
 */
export async function loginAs(app, user) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: user.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`Login eșuat pentru ${user.email}: ${res.status}`);
  return agent;
}

/** Extrage cookie-ul de sesiune din antetul Set-Cookie. */
export function sessionCookie(res) {
  return (res.headers['set-cookie'] || []).find((c) => c.startsWith('session='));
}
