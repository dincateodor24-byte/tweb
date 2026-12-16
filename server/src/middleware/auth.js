// „Paznicii” de autentificare și autorizare.
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { models } from '../models/index.js';
import { unauthenticated, forbidden } from '../errors.js';

export const SESSION_COOKIE = 'session';

/** Opțiunile cookie-ului de sesiune (explicate în docs/architecture.md, secțiunea 5). */
export function sessionCookieOptions() {
  return {
    httpOnly: true, // JavaScript-ul din pagină nu îl poate citi → un XSS nu poate fura sesiunea
    sameSite: 'strict', // nu e trimis la cereri pornite de pe alte site-uri → protecție CSRF
    secure: config.isProduction, // în producție, doar prin HTTPS
    path: '/',
    maxAge: 8 * 60 * 60 * 1000, // 8 ore
  };
}

/**
 * Paznicul 1: cine ești? Citește cookie-ul, verifică semnătura token-ului și
 * încarcă utilizatorul din baza de date în req.user. Fără sesiune validă → 401.
 */
export async function authenticate(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next(unauthenticated());

  let payload;
  try {
    // verify aruncă eroare dacă semnătura e falsă sau dacă token-ul a expirat
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return next(unauthenticated('Sesiune invalidă sau expirată'));
  }

  // Rolul vine din baza de date, nu din token: dacă rolul se schimbă, contează imediat.
  const user = await models.User.findByPk(payload.sub);
  if (!user) return next(unauthenticated('Sesiune invalidă sau expirată'));

  req.user = { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
  return next();
}

/** Paznicul 2: ai rolul potrivit? Folosire: requireRole('admin') sau requireRole('reviewer', 'admin'). */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthenticated());
    if (!roles.includes(req.user.role)) return next(forbidden());
    return next();
  };
}
