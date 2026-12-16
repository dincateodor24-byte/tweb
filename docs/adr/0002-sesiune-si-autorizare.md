# ADR 0002 — Sesiune în cookie httpOnly și autorizare centralizată pe obiect

- **Stare:** Acceptat (M2), cu scanarea ZAP planificată pentru M3
- **Pachet:** SEC

## Problemă

Aplicația are trei roluri și date personale (cereri, atașamente). Cele mai probabile vulnerabilități sunt:
- **IDOR:** un utilizator schimbă ID-ul din URL și vede sau modifică obiectele altcuiva;
- **furtul sesiunii:** prin XSS;
- **CSRF:** un site străin trimite cereri în numele utilizatorului.

## Alternative

**Sesiune:** S1 JWT în cookie `httpOnly` + `SameSite=Strict`, S2 JWT în `localStorage`, S3 sesiune stocată pe server.
**Autorizare pe obiect:** Z1 filtrare centralizată pe rol, Z2 verificări individuale în fiecare rută.

Comparația detaliată e în `docs/packages/SEC.md`.

## Decizie

- **S1:** cookie `httpOnly`, `SameSite=Strict`, `Secure` în producție, expirare 8 h.
- **Z1:** `server/src/services/access.js` exportă `requestScope(user)`, care întoarce condiția `WHERE` potrivită rolului:
  - solicitant: doar cererile proprii;
  - evaluator: doar cererile repartizate lui;
  - admin: toate.

  Orice citire a unei cereri (listă, detalii, cronologie, atașamente) trece prin această funcție. Dacă cererea nu e în „scope”, răspunsul e **404**, nu 403, ca să nu dezvăluim că ID-ul există.
- Verificarea rolului pentru *acțiuni* se face în mașina de stări (`domain/workflow.js`), iar dacă rolul e greșit răspunsul e 403.

## Experiment / test

- `test/integration/authorization.test.js`: matrice de teste IDOR (2 solicitanți × 2 evaluatori × operații: citire, editare, depunere, decizie, cronologie, atașament).
- Teste pe antetul `Set-Cookie` (`HttpOnly`, `SameSite=Strict`).
- M3: scanare OWASP ZAP, triere, remedieri și teste de regresie pentru fiecare remediere.

## Limite

- Un JWT emis rămâne valid până la expirare, chiar după logout (logout-ul doar șterge cookie-ul). Pentru revocare imediată ar fi nevoie de S3 sau de o listă neagră.
- `SameSite=Strict` protejează browserele moderne; nu adăugăm token CSRF separat.
- ZAP nu găsește IDOR-uri, de aceea testele manuale automatizate rămân obligatorii.
