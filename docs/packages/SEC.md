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

## Rezultate M2 (17 decembrie 2026)

Partea de **teste manuale automatizate** din planul de mai sus e gata; scanarea ZAP urmează în M3. Toate testele rulează cu `npm test` și în GitHub Actions.

### Rezultate pe zone

| Zonă | Ce am verificat | Teste | Rezultat |
|---|---|---|---|
| **Autorizare pe obiect (IDOR)** | alt solicitant / un evaluator nerepartizat încearcă să citească, editeze, depună, decidă, răspundă la clarificări, vadă cronologia, încarce sau descarce atașamente | `requests-applicant`, `requests-review`, `audit-timeline`, `attachments` (10 teste IDOR) | **404** peste tot, identic cu „nu există”; încercarea apare în audit ca `access.denied` |
| Filtrele listei | un filtru sau o căutare nu poate lărgi ce vezi | `requests-list` („Filtrele NU lărgesc accesul”) | trece; proba „SAU în loc de ȘI” e prinsă |
| Autorizare pe rol | solicitantul aprobă / repartizează / vede jurnalul / rapoartele; adminul depune sau decide în locul altora | `requests-*`, `audit-timeline`, `reports`, `role-denials` | **403**; din upgrade-ul de după revizuire, fiecare refuz apare în audit ca `access.denied` (cu metoda, adresa fără query și rolurile cerute) |
| Mass assignment | `role` la înregistrare; `status`, `applicantId`, `reviewerId` la crearea cererii | `auth`, `requests-applicant` | câmpurile sunt ignorate |
| Sesiune | cookie `httpOnly` + `SameSite=Strict` (+ `Secure` în producție); token falsificat, expirat sau al unui cont șters; logout; rolul citit din baza de date, nu din token | `auth` (23 de teste) | trece; probele „fără httpOnly” și „decode fără verificare” sunt prinse |
| Forță brută | 10 încercări de login pe minut | `auth` | a 11-a primește **429** |
| Enumerarea conturilor | email inexistent vs. parolă greșită | `auth` | același mesaj și același timp de răspuns (hash fals comparat) |
| Injecție | `q` cu `' OR 1=1 --`, `%`, `_`; `sort` cu `title; DROP TABLE users` | `requests-list` | text obișnuit / **400**; parametri SQL legați, listă albă la sortare |
| Fișiere | PDF fals, executabil redenumit, fișier prea mare, nume cu `../` | `attachments` | **415**, **413**, nume curățat, nume aleatoriu pe disc, descărcare cu `Content-Disposition: attachment` și `nosniff` |
| Scurgeri de date | hash-uri de parole în răspunsuri, în audit, în lista de utilizatori; stack trace la 500; parola SMTP în erori | `auth`, `audit-timeline`, `reports`, `middleware`, `smtpTransport` | nimic expus |
| Antete | helmet (CSP, `X-Frame-Options`, `X-Content-Type-Options`), fără `X-Powered-By` | `auth` | prezente |
| Integritatea auditului | `UPDATE` / `DELETE` pe `audit_logs` și `decisions`, chiar prin SQL direct | `database` | respinse de triggere |

### Teste de regresie

Fiecare remediere are un test care pică dacă problema reapare. În M2, problemele găsite și testele lor sunt:

| Problemă găsită | Test de regresie |
|---|---|
| Două aprobări simultane puteau trece amândouă (cursă) | `requests-review`: „concurență: două aprobări simultane → exact una reușește, cealaltă 409” |
| Simulatorul de email putea trimite de două ori la cereri simultane cu aceeași cheie | `notifier-contract`: „două cereri SIMULTANE cu aceeași cheie” |
| Parola SMTP putea ajunge în `lastError` la erori de rețea | `smtpTransport`: „nici la alte erori (rețea, 5xx) parola nu ajunge în mesaj” |

### Dependențe (`npm audit --omit=dev`)

`npm audit` raportează 3 probleme. Le-am analizat pe fiecare:

| Pachet | Severitate | Vine din | Se poate exploata la noi? | Decizie |
|---|---|---|---|---|
| `tar` ≤ 8.0.1 | ridicată | `sqlite3` → folosit **doar la instalare**, ca să dezarhiveze binarul oficial sqlite3 | **Nu**: aplicația nu dezarhivează niciodată fișiere primite de la utilizatori (atașamentele sunt PDF / PNG / JPG verificate după conținut) | acceptat; `sqlite3` cere `tar ^7`, iar reparația e în `tar 8`. Revenim când apare o versiune nouă de sqlite3 |
| `uuid` < 11 | moderată | `sequelize` | **Nu**: problema apare doar când se trimite un `buf` la `v3/v5/v6`; sequelize apelează doar `v1()` / `v4()` fără `buf` | acceptat; reparația cere sequelize 7 (versiune majoră, încă în dezvoltare) |
| `sequelize` | moderată | direct (din cauza `uuid`) | idem | idem |

`npm audit fix` (fără `--force`) nu schimbă nimic; `--force` ar instala o versiune foarte veche de sequelize (3.x), deci **nu** îl folosim.

### Ce rămâne pentru M3

- Scanarea ZAP: baseline și activă, autentificată, pe instanța locală; triere (real / fals pozitiv), remedieri, a doua scanare, rapoarte în `zap/reports/`.
- Antetele și cookie-urile verificate și din perspectiva SPA (CORS, CSP pentru frontend).
