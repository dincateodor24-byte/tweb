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

_Se completează după fiecare predare (vezi mai jos)._
