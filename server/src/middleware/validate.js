// Validarea datelor primite, cu biblioteca zod.
// Schema descrie cum trebuie să arate datele; dacă nu se potrivesc, răspundem 400 cu lista câmpurilor greșite.
// Bonus de securitate: z.object() păstrează DOAR câmpurile din schemă, deci câmpuri ca „role” sau „status”
// trimise de un atacator sunt aruncate înainte să ajungă în cod (protecție „mass assignment”).
import { badRequest } from '../errors.js';

export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(badRequest('Date invalide', details));
    }
    // În Express 5, req.query e doar pentru citire, așa că păstrăm datele curate în req.valid
    req.valid = { ...req.valid, [source]: result.data };
    return next();
  };
}
