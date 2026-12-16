// Ultimul „paznic” din lanț: transformă ORICE eroare în răspunsul JSON standard
// { error: { code, message, details? } }. Erorile neașteptate devin 500 cu mesaj generic:
// detaliile interne (stack trace, mesaje SQL) apar doar în logul serverului, nu la client.
import { AppError, notFound } from '../errors.js';

export function notFoundHandler(req, res, next) {
  next(notFound(`Ruta ${req.method} ${req.path} nu există`));
}

// Express recunoaște un handler de erori după cei 4 parametri, chiar dacă „next” nu e folosit.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let appError = err;

  if (!(err instanceof AppError)) {
    if (err.type === 'entity.parse.failed') {
      // JSON stricat trimis de client
      appError = new AppError(400, 'VALIDATION_ERROR', 'Corpul cererii nu este JSON valid');
    } else if (err.type === 'entity.too.large') {
      appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Corpul cererii este prea mare');
    } else if (err.name === 'MulterError' && err.code === 'LIMIT_FILE_SIZE') {
      appError = new AppError(413, 'FILE_TOO_LARGE', 'Fișierul depășește mărimea maximă permisă');
    } else if (err.name === 'MulterError') {
      // de exemplu mai multe fișiere sau un câmp neașteptat
      appError = new AppError(400, 'VALIDATION_ERROR', 'Încărcare invalidă: trimiteți un singur fișier în câmpul „file”');
    } else {
      console.error('[eroare neașteptată]', err);
      appError = new AppError(500, 'INTERNAL_ERROR', 'A apărut o eroare internă');
    }
  }

  const body = { error: { code: appError.code, message: appError.message } };
  if (appError.details) body.error.details = appError.details;
  res.status(appError.status).json(body);
}
