# Pachetul SEC — Evaluare de securitate cu OWASP ZAP

## Cerința

Un plan de test de securitate pe o **instanță controlată** (doar aplicația noastră, rulată local), cu scanare, triere, remediere și teste manuale. Trebuie livrate: un **raport ZAP**, rezultate explicate, **teste de acces la obiectele altui utilizator** (IDOR) și **teste de regresie** după remedieri.

## Ce înseamnă, simplu

- **OWASP ZAP** e un program gratuit care se comportă ca un atacator automat: trimite cereri ciudate către aplicație și raportează ce i se pare periculos (antete lipsă, cookie-uri nesigure, posibile injecții).
- **IDOR** (Insecure Direct Object Reference) înseamnă „schimb numărul din URL și văd datele altcuiva”. Un scanner nu poate găsi singur asta, pentru că nu știe că cererea 16 e a altui om. De aceea scriem teste manuale automatizate.
- **Regresie:** după ce reparăm o problemă, scriem un test care pică dacă problema reapare.

## Plan de test

| Zonă | Ce verificăm | Cum |
|---|---|---|
| Autorizare pe obiect | cereri, atașamente și cronologii ale altor utilizatori | teste supertest cu 2 solicitanți și 2 evaluatori |
| Autorizare pe rol | operațiile adminului și evaluatorului încercate de un solicitant | teste supertest (403) |
| Mass assignment | `role`, `status`, `applicantId` trimise în corpul cererii | teste: câmpurile sunt ignorate |
| Sesiune | cookie `httpOnly`, `SameSite=Strict`, expirare, logout | teste pe antetul `Set-Cookie` + ZAP |
| Intrări | validare, injecție în căutare / sortare, fișiere periculoase | teste + ZAP active scan |
| Antete | CSP, X-Frame-Options, X-Content-Type-Options | ZAP passive scan |
| Scurgeri de date | hash-uri de parole, stack trace-uri în erori | teste + ZAP |
| Forță brută la login | limitare de rată | test (429) |

## Alternative analizate (M1)

| # | Variantă | Pro | Contra |
|---|---|---|---|
| S1 | **Sesiune în cookie `httpOnly` + `SameSite=Strict`** (JWT în cookie) | JavaScript nu poate fura token-ul (protecție XSS); `SameSite` oprește CSRF | trebuie gândit CORS cu `credentials`; logout-ul nu invalidează token-ul pe server până la expirare |
| S2 | Token JWT în `localStorage`, trimis în antetul `Authorization` | simplu, fără probleme de CSRF | orice XSS poate citi token-ul; ZAP raportează adesea această practică |
| S3 | Sesiune pe server (express-session + tabel de sesiuni) | logout real, revocare imediată | stare pe server, încă o tabelă; mai mult cod |

| # | Autorizare pe obiect | Pro | Contra |
|---|---|---|---|
| Z1 | **Filtrare centralizată**: o funcție `scopeFor(user)` adaugă condițiile pe rol la *orice* interogare de cereri | o singură regulă, greu de uitat | trebuie folosită peste tot |
| Z2 | Verificări individuale `if (request.applicantId !== user.id)` în fiecare rută | explicit | ușor de uitat într-o rută nouă, adică exact cum apar IDOR-urile |

**Alegeri propuse:** **S1** și **Z1**. Detalii în `docs/adr/0002-sesiune-si-autorizare.md`.

## Scanarea ZAP (M3)

- Țintă: `http://localhost:3000` (API) și `http://localhost:5173` (SPA), doar local.
- Pași: baseline (pasiv), apoi scanare activă autentificată cu un cont de test de solicitant.
- Livrabile: `zap/reports/` (HTML + JSON), un tabel de triere (alertă → real / fals pozitiv → remediere → test de regresie).

## Rezultate

_Se completează în M2 (teste IDOR și autorizare) și M3 (ZAP)._
