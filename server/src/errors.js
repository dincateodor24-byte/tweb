// Erori „cunoscute” ale aplicației. Fiecare are un cod HTTP și un cod text stabil,
// pe care frontend-ul îl poate folosi (formatul e descris în docs/architecture.md, secțiunea 4).
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message = 'Date invalide', details) => new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthenticated = (message = 'Autentificare necesară') => new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'Nu aveți dreptul să faceți această operație') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Resursa nu există') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message, code = 'CONFLICT') => new AppError(409, code, message);
export const tooManyRequests = (message = 'Prea multe încercări. Reîncercați peste un minut.') =>
  new AppError(429, 'TOO_MANY_REQUESTS', message);
