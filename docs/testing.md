# Plan de testare

## 1. Unelte

| Tip | Unealtă | Unde |
|---|---|---|
| Unitate | Vitest | `server/test/unit/` |
| Integrare API + persistență | Vitest + supertest + SQLite în memorie | `server/test/integration/` |
| Coverage | `@vitest/coverage-v8` (statement + branch) | `server/coverage/` |
| End-to-end | Playwright (M3) | `e2e/` |
| Încărcare | k6 (M3) | `load/` |
| Securitate automată | OWASP ZAP (M3) | `zap/` |

Fiecare fișier de test de integrare pornește o bază de date nouă, **în memorie**, cu aceleași triggere ca în producție. Testele nu depind unele de altele și nici de datele seed.

## 2. Ce testăm

### Unitate
- **Mașina de stări:** fiecare tranziție validă din tabel; tranziții invalide (de exemplu `approve` din `draft`); rol greșit; stări finale fără nicio ieșire.
- **Validare:** scheme `zod` pentru cerere, decizie și înregistrare (limite de lungime, enum-uri).

### Integrare
| Zonă | Scenarii |
|---|---|
| Autentificare | înregistrare, email duplicat (409), login corect / greșit, `me` fără cookie (401), hash-ul parolei nu apare în răspuns, rolul trimis la înregistrare e ignorat |
| Flux F1 | creare ciornă, editare, depunere, editare după depunere (409), depunere dublă (409) |
| Flux F2 | repartizare de către admin, decizie de către evaluatorul repartizat, decizie dublă (409), motiv prea scurt (400) |
| Flux F3 | clarificare → editare → răspuns → `in_review`; întrebarea evaluatorului rămâne neschimbată |
| Permisiuni (SEC) | solicitantul A citește / editează / depune cererea lui B (404); evaluatorul 2 decide cererea evaluatorului 1 (404); solicitantul aprobă (403); solicitantul repartizează (403); solicitantul accesează `/audit` (403); descărcarea atașamentului altcuiva (404) |
| Audit (AUD) | fiecare tranziție creează exact o intrare de audit; cronologia unei cereri e completă și ordonată; **rollback**: dacă scrierea auditului eșuează, starea cererii NU se schimbă; `UPDATE` și `DELETE` pe `audit_logs` și `decisions` sunt respinse de baza de date |
| Listă | filtrare după stare și categorie, sortare, paginare corectă (total, pagini), câmp de sortare nepermis (400), fiecare rol vede doar ce are voie |
| Atașamente | încărcare validă, tip nepermis (415), prea mare (413), încărcare după depunere (409) |
| Notificări | outbox `pending → sent`; notifier în eroare → reîncercări limitate → `failed`, fără să schimbe starea cererii; idempotență |
| Rapoarte | doar admin; totalurile corespund datelor |

### End-to-end (M3)
Un flux complet în browser: solicitantul depune, adminul repartizează, evaluatorul aprobă, iar solicitantul vede starea `approved`.

## 3. Coverage

- Se măsoară pentru `server/src/**`.
- **Excluderi justificate:**
  - `src/index.js`: doar pornește serverul pe un port;
  - `src/seed/**`: generatorul de date, verificat de `seed.test.js` prin rezultat (volum, stări, decizii, cronologii consistente, fără emailuri, reproductibil), nu prin procent de linii;
  - `src/config.js`: doar citește variabilele de mediu și pune valori implicite. Fără excludere, fiecare `||` din el ar conta ca ramură netestată, deși nu conține reguli de business.
- **Praguri impuse în configurare:** ≥ 70% statements, ≥ 60% branches. Dacă scad sub prag, `npm run coverage` eșuează.
- Raportul de lacune (ce nu e testat și ce risc implică) e în secțiunea 5.

## 4. Cum se rulează

```bash
cd server
npm test            # toate testele
npm run coverage    # teste + raport coverage (server/coverage/index.html)
```

## 5. Rezultate și lacune

### M2 (17 decembrie 2026)

Comandă: `npm run coverage` (din rădăcina repo-ului). Rulează și în GitHub Actions la fiecare push.

**272 de teste, toate trec** (262 la finalul M2 + 10 din upgrade-urile de după revizuirea cu criticul) (aproximativ 45 de secunde pe un laptop obișnuit).

| Fișier | Teste | Ce acoperă |
|---|---|---|
| `unit/workflow.test.js` | 47 | fiecare tranziție, rol, relație și stare finală din mașina de stări |
| `unit/middleware.test.js` | 6 | validare, formatul erorilor, 500 fără detalii interne |
| `unit/smtpTransport.test.js` | 13 | Gmail SMTP cu un „poștaș fals”: redirecționare, clasificarea erorilor, parola ascunsă, modul forțat `simulated` în teste |
| `integration/database.test.js` | 18 | constrângeri, triggere append-only, valori permise chiar prin SQL direct |
| `integration/auth.test.js` | 23 | înregistrare, login, cookie, token falsificat / expirat, 429, antete |
| `integration/requests-applicant.test.js` | 27 | fluxul F1, IDOR, mass assignment, rollback audit |
| `integration/requests-review.test.js` | 22 | repartizare, decizii, clarificări, concurență (două aprobări simultane) |
| `integration/audit-timeline.test.js` | 17 | cronologie, consistență, jurnal doar pentru admin |
| `integration/requests-list.test.js` | 22 | filtre, căutare, sortare cu listă albă, paginare, filtrele nu lărgesc accesul |
| `integration/attachments.test.js` | 19 | tip după conținut, 413 / 415, `../`, IDOR la descărcare, curățenie la eșec |
| `integration/reports.test.js` | 13 | rapoarte și utilizatori, doar admin |
| `integration/notifications.test.js` | 16 | outbox în tranzacție, reîncercări, erori definitive, idempotență |
| `integration/notifier-contract.test.js` | 6 | contractul serviciului simulat, inclusiv cereri simultane |
| `integration/seed.test.js` | 12 | volum, stări, cronologii consistente, fără emailuri, reproductibil |
| `integration/health.test.js` | 1 | serverul răspunde |

**Coverage (server/src):**

| Metrică | Rezultat | Prag |
|---|---|---|
| Statements | 96,4% | 70% |
| Branches | 89,0% | 60% |
| Functions | 98,1% | — |
| Lines | 97,9% | — |

**Probe de verificare (mutation testing manual).** La fiecare pas am stricat intenționat codul și am verificat că pică testul care trebuie. Exemple: audit scris în afara tranzacției, filtre combinate cu SAU, lipsa listei albe la sortare, încredere în tipul de fișier declarat de browser, lipsa cheii de idempotență. De trei ori proba **nu** a fost prinsă: testul era prea slab și l-am întărit (zerourile din rapoarte, ascunderea parolei SMTP, cazul `consistent: false`). Detalii în `docs/ai-usage.md`.

### Lacune cunoscute (ce nu e testat și ce risc implică)

| Ce nu e acoperit | De ce | Risc | Plan |
|---|---|---|---|
| Concurența pe baza de date **din fișier** | testele folosesc SQLite în memorie; seed-ul pe fișier a rulat corect, dar secvențial | mediu: `SQLITE_BUSY` sub încărcare | testul k6 din M3 |
| Trimiterea automată în fundal (`scheduleDispatch`) | oprită intenționat în teste (ar rula după ce testul s-a terminat) | mic: funcția doar apelează `dispatchNotifications`, care e testată | verificare manuală / E2E în M3 |
| Serviciul de email **oprit** (conexiune refuzată) | testăm 503 și timeout, nu lipsa totală a serviciului | mic: aceeași ramură „reîncercabil” | test suplimentar dacă rămâne timp |
| Trimitere reală prin Gmail | nu trimitem emailuri reale din teste / CI | mic: transportul e testat cu un poștaș fals | `npm run mail:test`, manual |
| Rândurile `pending` rămase după o oprire a serverului | nu există încă un proces care să le reia | mic | comandă de retrimitere în M3 |
| Interfața (SPA) | nu există încă | — | Playwright în M3 |
| Scanare automată de securitate | — | — | ZAP în M3 |
