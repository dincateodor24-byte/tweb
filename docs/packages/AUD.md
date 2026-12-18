# Pachetul AUD — Jurnalizare și reconstrucție

## Cerința

Evenimentele importante se înregistrează cu **actor, timp, obiect, acțiune și rezultat**. Trebuie să putem **reconstitui istoria** unei cereri, iar utilizatorii obișnuiți **nu pot modifica** jurnalul. Fișa temei adaugă două lucruri: auditul se produce **împreună** cu schimbarea de stare, iar accesul la jurnal se verifică.

## Ce se înregistrează

| Câmp | Exemplu |
|---|---|
| `actorId`, `actorRole` | 12, `reviewer` |
| `createdAt` (timp) | 2026-12-16T10:15:00Z |
| `targetType`, `targetId` (obiect) | `request`, 57 |
| `action` | `request.approve` |
| `fromStatus` → `toStatus` | `in_review` → `approved` |
| `outcome` (rezultat) | `success` / `denied` / `failed` |
| `details` | `{ "reason": "...", "reviewerId": 12 }` (fără date sensibile) |
| `ip` | adresa clientului |

**Acțiuni înregistrate:** `auth.register`, `auth.login`, `auth.login_failed`, `request.create`, `request.update`, `request.submit`, `request.assign`, `request.reassign`, `request.approve`, `request.reject`, `request.request_clarification`, `request.respond_clarification`, `attachment.upload`, `access.denied` (încercări refuzate: pe o cerere care nu e a ta, cu `targetType = request`, sau pe o acțiune care nu e pentru rolul tău, cu `targetType = endpoint`) și `notification.sent` / `notification.failed`.

## Alternative analizate (M1)

| # | Variantă | Pro | Contra |
|---|---|---|---|
| A1 | **Audit în aceeași tranzacție** cu schimbarea de stare (tabel `audit_logs`) | atomic: ori ambele, ori niciuna; simplu cu SQLite | jurnalul stă în aceeași bază de date, deci un admin de sistem l-ar putea altera direct pe fișier |
| A2 | Hook-uri Sequelize (`afterUpdate`) care scriu automat auditul | puțin cod în servicii | nu știu *cine* a făcut acțiunea și *de ce*; ușor de ocolit cu `update` în masă; greu de controlat tranzacția |
| A3 | Event sourcing: starea cererii se calculează doar din evenimente | istorie perfectă prin construcție | mult mai complex; interogările de listă devin grele; peste nevoile temei |
| A4 | Log separat în fișier (append-only) | separat de baza de date | nu e atomic cu schimbarea de stare; greu de interogat pentru cronologie |

**Alegere propusă:** **A1**, plus triggere SQLite care blochează `UPDATE` și `DELETE` pe `audit_logs`. Detalii în `docs/adr/0001-audit-tranzactional.md`.

## Verificări (ce demonstrăm)

1. **Reconstrucție:** `GET /api/requests/:id/timeline` întoarce în ordine toate evenimentele unei cereri, inclusiv deciziile și motivele lor.
2. **Atomicitate:** un test forțează eșecul scrierii auditului și verifică că starea cererii **nu** s-a schimbat (rollback).
3. **Imutabilitate:** un test încearcă `UPDATE` și `DELETE` direct în baza de date pe `audit_logs` și verifică că sunt respinse; API-ul nu are niciun endpoint de modificare.
4. **Acces:** `GET /api/audit` → 200 pentru admin, 403 pentru solicitant și evaluator; cronologia unei cereri e vizibilă doar proprietarului, evaluatorului repartizat și adminului.

## Implementare (M2)

| Ce | Unde |
|---|---|
| Tabelul și imutabilitatea (triggere + hook-uri) | `server/src/models/auditLog.js`, `models/triggers.js`, `models/appendOnly.js` |
| Scrierea în aceeași tranzacție cu starea | `server/src/services/requestService.js` → `applyTransition`; `services/auditService.js` → `recordAudit` |
| Coada de scrieri SQLite | `server/src/db.js` → `withTransaction` |
| Cronologia și reconstituirea stării | `services/auditService.js` → `getTimeline`; ruta `GET /api/requests/:id/timeline` |
| Jurnalul complet, doar admin | `server/src/routes/audit.js` → `GET /api/audit` |

**Cine vede ce:**

| | Cronologia unei cereri | Jurnalul complet `/api/audit` |
|---|---|---|
| Solicitant (proprietar) | doar evenimentele reușite, fără IP | 403, iar încercarea se notează `audit.view` / `denied` |
| Evaluator repartizat | doar evenimentele reușite, fără IP | 403, iar încercarea se notează |
| Administrator | tot, inclusiv încercările refuzate și IP-ul | 200, iar consultarea se notează `audit.view` / `success` |
| Oricine altcineva | 404 (nu aflăm că cererea există) | 401 / 403 |

**Reconstituirea:** serverul parcurge evenimentele reușite ale cererii și refăce starea pas cu pas. Răspunsul conține `currentStatus` (din tabelul `requests`), `reconstructedStatus` (din jurnal) și `consistent`. `consistent` e `true` doar dacă fiecare pas pornește din starea lăsată de cel dinainte **și** starea finală coincide cu cea reală. O schimbare făcută pe ocolite, direct în baza de date, apare ca `consistent: false`.

## Cum se demonstrează

**1. Prin teste (reproductibil):**

```bash
cd server
npx vitest run test/integration/audit-timeline.test.js test/integration/database.test.js
```

| Test | Ce dovedește |
|---|---|
| `conține toate evenimentele, în ordine…` | reconstrucția: 7 evenimente, de la creare la aprobare, cu actorul fiecăruia |
| `starea reconstituită din jurnal coincide…` | `consistent: true` pe un flux real |
| `detectează o schimbare de stare făcută pe ocolite…` | `consistent: false` dacă starea e schimbată fără audit |
| `dacă scrierea auditului eșuează, cererea rămâne draft` (`requests-applicant.test.js`) | atomicitatea (I3) |
| `UPDATE / DELETE pe audit_logs e refuzat` (`database.test.js`) | imutabilitatea la nivel de bază de date (I4) |
| `nu există nicio rută care să modifice…` | imutabilitatea prin API |
| `solicitantul și evaluatorul primesc 403…`, `citirea jurnalului e și ea auditată` | accesul la jurnal |

**2. Manual, pe datele seed, prin API:**

```bash
npm run seed
npm run dev:server     # terminal separat
npm run demo:aud
```

Exemplu de rezultat (cererea #7 din seed):

```
21.09.2026, 08:11  request.create                   Duta Vladimir            — → draft
22.09.2026, 03:21  request.submit                   Duta Vladimir            draft → submitted
23.09.2026, 12:01  request.assign                   Frusina Blaga            submitted → in_review
23.09.2026, 19:01  request.reassign                 Frusina Blaga            in_review → in_review
24.09.2026, 01:59  request.request_clarification    Dna Coralia David        in_review → clarification_requested
24.09.2026, 07:23  request.respond_clarification    Duta Vladimir            clarification_requested → in_review
25.09.2026, 07:03  request.approve                  Dna Coralia David        in_review → approved

Starea din tabel:          approved
Starea refăcută din jurnal: approved
Consistent:                 DA

=== solicitant1@exemplu.test încearcă GET /api/requests/7 → 404 ===
În jurnal: 17.12.2026, 17:19  access.denied  de Amalia Zaharia (IP ::1)
```

Toate cele 240 de cereri din seed au cronologia consistentă (verificat automat în `seed.test.js`).

## Rezultate

- Toate testele de mai sus trec (la finalul M2: 262 de teste; după upgrade-urile de revizuire: 272).
- **Probe de verificare** (am stricat intenționat codul și am urmărit că testele pică):
  - auditul scris în afara tranzacției: pică testul de rollback;
  - `consistent` forțat la `true`: pică testul de detectare;
  - fără filtrul care ascunde refuzurile de non-admini: pică testul de acces;
  - triggerele dezactivate: pică cele 8 teste de imutabilitate.

## Limite

- **Refuzurile repetate umplu jurnalul.** Fiecare 403 / 404 refuzat se notează, deci un cont care încearcă în buclă adaugă multe rânduri. Pentru temă e acceptabil (jurnalul e mic, iar adminul vede exact cine a făcut-o); în producție s-ar adăuga o limită de cereri pe utilizator.
- Triggerele nu protejează împotriva cuiva care are acces direct la fișierul `.sqlite` și le poate șterge. Detectarea prin `consistent` prinde schimbările de stare fără audit, dar nu și ștergerea unor intrări de audit împreună cu triggerele. O protecție mai puternică ar fi un lanț de hash-uri (fiecare intrare conține hash-ul celei anterioare). Vezi ADR 0001.
- Ordinea evenimentelor se bazează pe ora serverului și pe id-ul crescător.
- Detaliile de audit conțin motivele deciziilor și emailul încercat la login-urile eșuate, dar niciodată parole sau hash-uri (verificat de test).
