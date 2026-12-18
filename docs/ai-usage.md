# Utilizarea instrumentelor AI

## 1. Instrumente folosite

| Instrument | La ce l-am folosit |
|---|---|
| Claude Code (agent de codare) | generarea scheletului, a documentelor M1 și a backend-ului M2; propuneri de teste |

**Cum am lucrat:** agentul propune modificări, noi citim diferențele (`git diff`) înainte de fiecare commit, rulăm testele și verificăm manual fluxurile. Răspunderea pentru cod rămâne a echipei.

## 2. Jurnal de probleme găsite pe parcurs

Probleme reale apărute în lucrul cu agentul, din care fiecare membru își poate alege și dezvolta cazul.

| Data | Pas | Ce a propus agentul | Ce am observat | Remediere |
|---|---|---|---|---|
| 2026-12-16 | M2, schema bazei de date | Teste care verificau mesajul triggerului SQLite cu `rejects.toThrow(/append-only/)` | 8 teste picau deși triggerele funcționau: Sequelize împachetează eroarea SQLite (`SQLITE_CONSTRAINT`) într-un `UniqueConstraintError` cu mesajul generic „Validation error”, iar mesajul real stă în `error.original` | Am scris funcția `expectDbRejects`, care verifică `error.original.message`. Apoi am dezactivat temporar triggerele ca să confirmăm că testele pică fără ele (8 picate), deci testele verifică efectiv regula |

| 2026-12-16 | M2, decizii (4b) | Tranzacții simple `sequelize.transaction()` pentru fiecare operație | Testul „două aprobări simultane” a dat 500 + 500 în loc de 200 + 409. Cauza (citită în `sequelize/lib/dialects/sqlite/connection-manager.js`): cu baza în memorie, Sequelize folosește o singură conexiune, deci două tranzacții simultane se suprapun („cannot start a transaction within a transaction”). Pe fișier, fiecare tranzacție are conexiunea ei, dar SQLite are un singur scriitor, deci ar apărea `SQLITE_BUSY`. | Coadă de scrieri în proces (`withTransaction` în `src/db.js`), prin care trec toate tranzacțiile și scrierile de audit. Plus `journal_mode = WAL` pe fișier și reîncercare la `SQLITE_BUSY`. Verificare: fără coadă pică toate cele 22 de teste din `requests-review.test.js` (inclusiv pentru că login-urile din pregătire rulează în paralel); fără condiția `WHERE status = ...` pică testul de concurență (s-ar salva 2 aprobări) |

| 2026-12-16 | M2, atașamente (5a) | Descărcare cu `res.download(caleCompletă, nume)` | Două teste de descărcare dădeau 500 „NotFoundError”, deși fișierul exista. Cauza: folderul din teste e `.test-uploads`, iar modulul `send` folosit de Express ignoră implicit căile care conțin foldere care încep cu punct (fișiere „ascunse”) | `res.download(numeStocat, nume, { root: folderulDeÎncărcări })`. Regula se aplică acum doar numelui fișierului, iar `root` garantează în plus că o cale nu poate ieși din folder. Toate testele de descărcare trec |
| 2026-12-16 | M2, rapoarte (5c) | Testele pentru totalurile pe stare | La proba de verificare am scos completarea cu 0 a stărilor fără cereri, iar toate testele au trecut în continuare. Cauza: în datele de test fiecare stare avea cel puțin o cerere, deci cazul „0” nu era verificat | Testul cu baza de date goală verifică acum explicit că toate stările și categoriile apar cu 0. Repetată, proba face testul să pice |
| 2026-12-16 | M2, notificări (6a) | Simulatorul de email, scris în M1 | Un test nou cu două cereri SIMULTANE cu aceeași `Idempotency-Key` a produs două mesaje. Cauza: simulatorul verifica cheia la sosire, dar o salva abia după pauză, deci a doua cerere trecea și ea de verificare (problema clasică „verific, apoi acționez”) | Cheia se rezervă imediat ce sosește cererea, iar o cerere duplicată așteaptă rezultatul primei. Testul de contract trece, iar proba „fără cheie” face să pice testul de reîncercări |
| 2026-12-16 | M2, Gmail SMTP (6b) | Testul „parola nu apare în erori” | La proba de verificare am scos ascunderea parolei și testul a trecut. Cauza: testul folosea doar eroarea de autentificare, al cărei mesaj e fix și nu conține oricum parola | Test nou pentru erori de rețea, 4xx și 5xx al căror text conține parola. Repetată, proba face testul să pice |
| 2026-12-18 | Revizuire M2 | Auditul editării (`request.update`) nota doar numele câmpurilor | Un critic AI, rulat pe tot M2, a observat că istoricul conținutului nu poate fi refăcut: nu se vede ce a citit evaluatorul înainte de editarea de la clarificări | Jurnalul păstrează `{ before, after }` pentru fiecare câmp schimbat; un câmp trimis cu aceeași valoare nu mai apare ca schimbare. 2 teste noi |
| 2026-12-18 | Revizuire M2 | `requireRole` răspundea 403 fără să noteze nimic | Același critic: un solicitant care încearcă să-și aprobe singur cererea nu lasă nicio urmă, deși refuzurile 404 se notau | `requireRole` scrie `access.denied` (metoda, adresa fără query, rolurile cerute). 7 teste de integrare + 2 de unitate; probele „fără audit”, „cu query” și „notez și accesul permis” sunt prinse |

## 3. Cazuri tehnice (câte unul per student)

Fiecare caz respectă structura cerută: **cerință → ce a propus agentul → cum am inspectat → defect / limitare găsită → remediere → rezultat**.

### Caz 1 — Membru A — _[nume]_

_De completat._

### Caz 2 — Membru B — _[nume]_

_De completat._

### Caz 3 — Membru C — _[nume]_

_De completat._
