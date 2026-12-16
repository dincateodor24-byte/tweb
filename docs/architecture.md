# Arhitectură

## 1. Componente

```
 Browser (React SPA, Vite)          Server API (Node + Express)              Serviciu extern simulat
 ┌──────────────────────┐  /api   ┌──────────────────────────────┐  HTTP   ┌──────────────────────┐
 │ pagini pe rol        │ ──────► │ rute → middleware auth/rol → │ ──────► │ notifier (email)     │
 │ fetch + cookie sesiune│ ◄────── │ servicii → Sequelize         │ ◄────── │ POST /send           │
 └──────────────────────┘  JSON   └──────────────┬───────────────┘  JSON   └──────────────────────┘
                                                 │
                                         ┌───────▼────────┐
                                         │ SQLite (fișier)│  + folder uploads/ pentru atașamente
                                         └────────────────┘
```

Codul serverului e împărțit pe straturi:

| Strat | Folder | Rol |
|---|---|---|
| Rute | `server/src/routes/` | primesc cererea HTTP, validează intrarea, apelează serviciul, trimit răspunsul |
| Middleware | `server/src/middleware/` | autentificare (cine ești), verificare rol, tratarea erorilor |
| Servicii | `server/src/services/` | regulile de business: mașina de stări, audit, tranzacții |
| Domeniu | `server/src/domain/` | mașina de stări pură (fără bază de date), ușor de testat |
| Modele | `server/src/models/` | tabelele Sequelize și constrângerile |

## 2. Schema bazei de date

```
users ─────────┐ 1
 id PK          │
 email UNIQUE   │ n                 n ┌──────────────────────┐
 passwordHash   ├─────────► requests ◄──────────┐  reviewer │
 fullName       │  applicant  id PK              │           │
 role (enum)    │             applicantId FK ────┘           │
 createdAt      │             reviewerId FK (nullable) ──────┘
                │             title, category, description
                │             status (enum), version
                │             submittedAt, decidedAt
                │
                │      1 request ──► n attachments (originalName, storedName, mimeType, size, uploadedById)
                │      1 request ──► n decisions   (reviewerId, decision, reason)          ← append-only
                │      1 request ──► n clarification_replies (authorId, message)           ← append-only
                │      1 request ──► n notifications (recipient, subject, status, attempts) ← outbox
                │
                └──► n audit_logs (actorId, actorRole, action, targetType, targetId,
                                   fromStatus, toStatus, outcome, details JSON, ip, createdAt) ← append-only
```

**Constrângeri de integritate:**
- `users.email` e unic; `role` e un enum (`applicant`, `reviewer`, `admin`);
- `requests.status` și `requests.category` sunt enum-uri validate de Sequelize și de un `CHECK` în SQLite;
- cheile străine au `ON DELETE RESTRICT`, deci un utilizator cu cereri nu poate fi șters;
- `decisions.reason` are minimum 10 caractere (validare) și e `NOT NULL`;
- **triggere SQLite** pe `audit_logs`, `decisions` și `clarification_replies` care resping orice `UPDATE` și `DELETE` (`RAISE(ABORT)`).

## 3. Mașina de stări

Toate tranzițiile stau într-un singur tabel (`server/src/domain/workflow.js`). Nicio altă parte a codului nu schimbă `status` direct.

| Acțiune | Din starea | În starea | Cine | Condiție suplimentară |
|---|---|---|---|---|
| `submit` | `draft` | `submitted` | `applicant` | să fie proprietarul cererii |
| `assign` | `submitted` | `in_review` | `admin` | evaluatorul ales are rolul `reviewer` |
| `reassign` | `in_review`, `clarification_requested` | (aceeași) | `admin` | evaluator nou, diferit de cel curent |
| `request_clarification` | `in_review` | `clarification_requested` | `reviewer` | să fie evaluatorul repartizat; motiv obligatoriu |
| `respond_clarification` | `clarification_requested` | `in_review` | `applicant` | proprietarul; mesaj obligatoriu |
| `approve` | `in_review` | `approved` | `reviewer` | evaluatorul repartizat; motiv obligatoriu |
| `reject` | `in_review` | `rejected` | `reviewer` | evaluatorul repartizat; motiv obligatoriu |

Editarea (`PATCH`) nu e o tranziție: e permisă doar proprietarului, în `draft` sau `clarification_requested`.

**Cereri repetate și concurență:** schimbarea de stare se face cu `UPDATE requests SET status = ? WHERE id = ? AND status = ?` în tranzacție. Dacă între timp altcineva a schimbat starea, nu se modifică niciun rând și răspunsul e `409 INVALID_TRANSITION`.

## 4. API

Toate răspunsurile sunt JSON. Prefixul e `/api`.

| Metodă | Cale | Cine are voie | Descriere |
|---|---|---|---|
| GET | `/health` | oricine | starea serverului |
| POST | `/auth/register` | oricine | cont nou de **solicitant** (rolul din corp e ignorat) |
| POST | `/auth/login` | oricine | setează cookie-ul de sesiune |
| POST | `/auth/logout` | autentificat | șterge cookie-ul |
| GET | `/auth/me` | autentificat | utilizatorul curent |
| GET | `/requests` | autentificat | listă filtrată pe rol: `?status=&category=&reviewerId=&q=&sort=&order=&page=&pageSize=` |
| POST | `/requests` | applicant | creează ciornă |
| GET | `/requests/:id` | proprietar, evaluator repartizat, admin | detalii + decizii + răspunsuri + atașamente |
| PATCH | `/requests/:id` | proprietar (draft / clarificare) | editare |
| POST | `/requests/:id/submit` | proprietar | `draft → submitted` |
| POST | `/requests/:id/assign` | admin | `{ reviewerId }`, repartizare sau re-repartizare |
| POST | `/requests/:id/decisions` | evaluator repartizat | `{ decision: approve\|reject\|request_clarification, reason }` |
| POST | `/requests/:id/clarification-replies` | proprietar | `{ message }`, `clarification_requested → in_review` |
| GET | `/requests/:id/timeline` | proprietar, evaluator repartizat, admin | cronologia reconstruită din audit (pachet AUD) |
| POST | `/requests/:id/attachments` | proprietar (draft / clarificare) | `multipart/form-data`, câmpul `file` |
| GET | `/attachments/:id` | cine poate vedea cererea | descarcă fișierul |
| GET | `/audit` | admin | jurnalul complet, filtrabil (`?targetId=&actorId=&action=&outcome=&page=`) |
| GET | `/reports/summary` | admin | totaluri pe stare/categorie, încărcare pe evaluator, timp mediu de decizie |
| GET | `/users` | admin | listă de utilizatori (`?role=reviewer`), fără hash-uri de parole |

### Lista de cereri: filtre, căutare, sortare, paginare

`GET /api/requests?status=submitted,in_review&category=bursa_sociala&q=erasmus&sort=title&order=asc&page=1&pageSize=20`

| Parametru | Valori | Observații |
|---|---|---|
| `status` | una sau mai multe stări, separate prin virgulă | o stare inexistentă dă 400 |
| `category` | o categorie | |
| `reviewerId` | id de evaluator | **doar admin**; ceilalți primesc 403 |
| `q` | text, maximum 100 de caractere | caută în titlu cu `instr(lower(title), lower(q))`, deci `%` și `_` sunt text, nu șabloane |
| `sort` | `createdAt`, `updatedAt`, `submittedAt`, `title`, `status` | **listă albă**; orice alt câmp dă 400 |
| `order` | `asc` / `desc` (implicit `desc`) | |
| `page`, `pageSize` | `page ≥ 1`, `1 ≤ pageSize ≤ 100` (implicit 20) | răspunsul conține `total` și `totalPages` |

Filtrele se combină cu regula de acces prin **ȘI** (`requestScope(user) AND filtre`), deci pot doar restrânge rezultatele. La valori egale se sortează și după `id`, ca paginile să nu se suprapună.

**Limite:** `lower()` din SQLite transformă doar literele ASCII (căutarea „ȘCOALĂ” nu găsește „școală”), iar sortarea după titlu e binară (titlurile care încep cu diacritice ajung la final). Paginarea folosește `OFFSET`, suficient pentru câteva sute de cereri.

### Format de eroare (identic peste tot)

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Date invalide", "details": [{ "path": "title", "message": "..." }] } }
```

| Cod HTTP | `code` | Când |
|---|---|---|
| 400 | `VALIDATION_ERROR` | date lipsă sau invalide |
| 401 | `UNAUTHENTICATED` | lipsește sesiunea sau a expirat |
| 403 | `FORBIDDEN` | rolul nu are voie la operație (de exemplu un solicitant încearcă să aprobe) |
| 404 | `NOT_FOUND` | obiectul nu există **sau** nu ai voie să-l vezi (nu dezvăluim existența) |
| 409 | `INVALID_TRANSITION` / `CONFLICT` | tranziție nepermisă din starea curentă, decizie repetată, email deja folosit |
| 413 / 415 | `FILE_TOO_LARGE` / `UNSUPPORTED_FILE_TYPE` | atașament invalid |
| 429 | `TOO_MANY_REQUESTS` | prea multe încercări de login |
| 500 | `INTERNAL_ERROR` | eroare neașteptată (fără detalii interne în răspuns) |

**403 sau 404?** Dacă rolul nu are deloc voie la acțiune, răspundem cu 403. Dacă rolul ar avea voie, dar obiectul nu e al tău (alt solicitant, alt evaluator), răspundem cu 404. Astfel un atacator nu poate afla ce ID-uri există (protecție IDOR).

## 5. Politica de securitate (bază)

- **Parole:** bcrypt (cost 10), niciodată returnate în răspunsuri sau loguri.
- **Sesiune:** JWT semnat cu `JWT_SECRET`, pus într-un cookie `httpOnly` (JavaScript din pagină nu îl poate citi, deci un XSS nu îl poate fura), `SameSite=Strict` (cookie-ul nu pleacă din alte site-uri, deci protecție CSRF) și `Secure` în producție.
- **CORS:** în dezvoltare, Vite face proxy pentru `/api`, deci totul e aceeași origine. Serverul acceptă explicit doar `CLIENT_ORIGIN`, cu `credentials: true`; alte origini sunt respinse.
- **Antete:** `helmet` (Content-Security-Policy, X-Content-Type-Options, X-Frame-Options și altele).
- **Intrări:** validare cu `zod` pe fiecare rută; câmpurile necunoscute sunt ignorate, deci nu poți trimite `role: "admin"` la înregistrare.
- **Interogări:** doar prin Sequelize (parametrizate); sortarea acceptă doar câmpuri dintr-o listă albă.
- **Atașamente:** tip verificat (PDF, PNG, JPG), limită de mărime, nume de fișier generat de server (nu cel trimis de utilizator), servite cu `Content-Disposition: attachment`.
- **Login:** limitare la 10 încercări pe minut pe IP; încercările eșuate se scriu în audit fără parolă.
- **Erori:** mesaj generic pentru 500; detaliile apar doar în logul serverului, fără date sensibile.

## 6. Serviciul de notificări (integrare externă)

Serviciul `notifier/` simulează un furnizor de email. **Contractul de integrare:**

```
POST {NOTIFIER_URL}/send
Header: Content-Type: application/json
Header: Idempotency-Key: <id-ul notificării din baza noastră>
Body:   { "to": "email", "subject": "text", "body": "text" }

202 { "id": "...", "duplicate": false }   trimis
200 { "id": "...", "duplicate": true }    aceeași cheie trimisă din nou, nu se dublează
400 { "error": "..." }                    date invalide, NU se reîncearcă
503 { "error": "..." }                    indisponibil, se reîncearcă
```

**Comportament în aplicație:**
1. La o tranziție care merită anunțată (`submit`, `assign`, decizii), în **aceeași tranzacție** se scrie un rând în `notifications` cu `status = pending` (model „outbox”).
2. **După** commit se încearcă trimiterea: timeout 2 s, maximum 3 încercări cu pauză crescătoare (200 ms, 400 ms).
3. Dacă reușește, `status = sent`; dacă nu, `status = failed` și ultima eroare. Starea cererii **nu** se anulează din cauza emailului.
4. `Idempotency-Key` asigură că o reîncercare nu trimite emailul de două ori.

Moduri de eroare simulate (`NOTIFIER_FAILURE_MODE` sau `POST /admin/failure-mode`): `none`, `error` (503), `timeout`, `flaky` (50% erori).

**Cine primește ce** (`server/src/services/notificationService.js`, funcția `messagesFor`):

| Acțiune | Destinatar | Subiect |
|---|---|---|
| `submit` | solicitantul | Cererea #N a fost depusă |
| `assign` | evaluatorul și solicitantul | Cerere nouă de evaluat / Cererea a intrat în evaluare |
| `reassign` | noul evaluator | Cerere nouă de evaluat |
| `request_clarification` | solicitantul | Clarificări cerute (cu întrebarea) |
| `respond_clarification` | evaluatorul | Răspuns la clarificări (cu răspunsul) |
| `approve` / `reject` | solicitantul | Cererea a fost aprobată / respinsă (cu motivul) |

**Ce se reîncearcă:** 5xx, 408, 429, timeout și serviciu oprit. **Nu** se reîncearcă: celelalte 4xx (de exemplu 400), pentru că nu se repară singure.

**Transportul real (SMTP, Gmail).** Cu `NOTIFIER_MODE=smtp`, același outbox trimite prin `nodemailer` (`createSmtpTransport`). Toate emailurile merg la `MAIL_REDIRECT_TO`, cu destinatarul original pe primul rând. Erori: 535/534 (autentificare) și 5xx (adresă respinsă) sunt definitive; 4xx, timeout și conexiune căzută se reîncearcă. Parola nu apare niciodată în `lastError` sau în mesajele de pornire.

**Limite cunoscute:** SMTP **nu** are cheie de idempotență: dacă Gmail primește emailul, dar răspunsul se pierde (timeout), reîncercarea poate trimite emailul a doua oară. `Message-ID`-ul e stabil (`notification-<id>`), dar nu garantează că nu se dublează. Simulatorul, cu `Idempotency-Key`, nu are această problemă. Trimiterea pornește în fundal, în același proces. Dacă serverul se oprește între commit și trimitere, rândul rămâne `pending` și nu există încă un proces care să-l reia (variantă pentru M3: o comandă care retrimite rândurile `pending` mai vechi de câteva minute).

## 7. Structura repo-ului

```
server/      API Express (src/, test/)
client/      SPA React + Vite
notifier/    serviciu extern simulat
docs/        requirements, architecture, testing, capacity, ai-usage, adr/, packages/
load/        scripturi k6 (M3)
zap/         configurare și rapoarte OWASP ZAP (M3)
```
