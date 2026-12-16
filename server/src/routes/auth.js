// Rutele de autentificare: /api/auth/...
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { authenticate, sessionCookieOptions, SESSION_COOKIE } from '../middleware/auth.js';
import { tooManyRequests } from '../errors.js';
import * as authService from '../services/authService.js';

// Regulile pentru datele primite (zod). Câmpurile care nu apar aici sunt ignorate.
const registerSchema = z.object({
  email: z.email('Email invalid').max(254),
  password: z
    .string()
    .min(8, 'Parola trebuie să aibă minimum 8 caractere')
    .max(128)
    .regex(/[A-Za-z]/, 'Parola trebuie să conțină cel puțin o literă')
    .regex(/[0-9]/, 'Parola trebuie să conțină cel puțin o cifră'),
  fullName: z.string().trim().min(2, 'Numele trebuie să aibă minimum 2 caractere').max(120),
});

const loginSchema = z.object({
  email: z.string().min(1, 'Emailul este obligatoriu').max(254),
  password: z.string().min(1, 'Parola este obligatorie').max(128),
});

export function authRouter({ loginLimit = 10 } = {}) {
  const router = Router();

  // Maximum `loginLimit` încercări de login pe minut de pe aceeași adresă IP (protecție la forță brută).
  // Limitatorul e creat la fiecare createApp(), ca testele să pornească fiecare cu contorul la zero.
  const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: loginLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(tooManyRequests()),
  });

  router.post('/register', validate(registerSchema), async (req, res) => {
    const user = await authService.register(req.valid.body, { ip: req.ip });
    res.status(201).json({ user });
  });

  router.post('/login', loginLimiter, validate(loginSchema), async (req, res) => {
    const { token, user } = await authService.login(req.valid.body, { ip: req.ip });
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
    res.json({ user });
  });

  router.post('/logout', (req, res) => {
    const { maxAge, ...options } = sessionCookieOptions();
    res.clearCookie(SESSION_COOKIE, options);
    res.status(204).end();
  });

  router.get('/me', authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
