// Construiește aplicația Express. E separată de pornirea serverului (index.js)
// ca testele să poată folosi aplicația fără să deschidă un port real.
//
// Ordinea contează: fiecare cerere trece prin aceste „straturi” de sus în jos.
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { authRouter } from './routes/auth.js';
import { requestsRouter } from './routes/requests.js';
import { auditRouter } from './routes/audit.js';
import { attachmentsRouter } from './routes/attachments.js';
import { reportsRouter, usersRouter } from './routes/admin.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

export function createApp({ loginLimit } = {}) {
  const app = express();

  // Nu anunțăm în antete că folosim Express (o informație în minus pentru un atacator).
  app.disable('x-powered-by');
  // Antete de securitate standard: X-Content-Type-Options, X-Frame-Options, Content-Security-Policy etc.
  app.use(helmet());
  // CORS: acceptăm cereri cu cookie DOAR de la adresa frontend-ului nostru.
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter({ loginLimit }));
  app.use('/api/requests', requestsRouter());
  app.use('/api/audit', auditRouter());
  app.use('/api/attachments', attachmentsRouter());
  app.use('/api/reports', reportsRouter());
  app.use('/api/users', usersRouter());

  // Orice altă adresă /api → 404 în formatul standard
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
