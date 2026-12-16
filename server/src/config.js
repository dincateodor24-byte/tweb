// Configurația aplicației. Valorile vin din variabile de mediu (fișierul .env),
// cu valori implicite sigure pentru dezvoltare. Niciun secret real nu stă în cod.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');

// Încărcare minimă a fișierului .env (fără bibliotecă suplimentară).
// Node 22+ are process.loadEnvFile, care citește fișierul dacă există.
const envFile = path.join(SERVER_ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const env = process.env;
const isTest = env.NODE_ENV === 'test' || env.VITEST === 'true';

export const config = {
  env: isTest ? 'test' : env.NODE_ENV || 'development',
  isTest,
  isProduction: env.NODE_ENV === 'production',
  port: Number(env.PORT || 3000),
  // În teste folosim o bază de date în memorie, ca fiecare test să pornească de la zero.
  databaseFile: isTest ? ':memory:' : env.DATABASE_FILE || path.join(SERVER_ROOT, 'data', 'app.sqlite'),
  jwtSecret: env.JWT_SECRET || (isTest ? 'secret-doar-pentru-teste' : ''),
  jwtExpiresIn: env.JWT_EXPIRES_IN || '8h',
  clientOrigin: env.CLIENT_ORIGIN || 'http://localhost:5173',
  uploadDir: isTest
    ? path.join(SERVER_ROOT, '.test-uploads')
    : env.UPLOAD_DIR || path.join(SERVER_ROOT, 'uploads'),
  maxUploadBytes: Number(env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
  notifierUrl: env.NOTIFIER_URL || 'http://localhost:4100',
  notifierTimeoutMs: Number(env.NOTIFIER_TIMEOUT_MS || 2000),
  notifierMaxAttempts: Number(env.NOTIFIER_MAX_ATTEMPTS || 3),
  // pauza dintre încercări: 200 ms, apoi 400 ms (se dublează)
  notifierBackoffMs: Number(env.NOTIFIER_BACKOFF_MS || 200),
  // În teste NU trimitem nimic automat „în fundal”: testele apelează trimiterea explicit.
  notifierAutoDispatch: !isTest,
  bcryptRounds: isTest ? 4 : Number(env.BCRYPT_ROUNDS || 10),
};

export function assertConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 16) {
    throw new Error(
      'JWT_SECRET lipsește sau e prea scurt (minimum 16 caractere). Copiați server/.env.example în server/.env și completați-l.',
    );
  }
}
