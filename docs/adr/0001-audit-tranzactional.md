# ADR 0001 — Audit tranzacțional, imutabil la nivel de bază de date

- **Stare:** Acceptat (M2)
- **Pachet:** AUD

## Problemă

Fișa temei cere ca auditul să se producă **împreună** cu schimbarea de stare, ca deciziile și motivele să nu poată fi șterse prin editarea cererii și ca istoria unei cereri să poată fi reconstituită. Dacă auditul e scris separat, un crash între cele două scrieri lasă o cerere aprobată fără urmă în jurnal, sau o urmă fără aprobare.

## Alternative

1. Audit în aceeași tranzacție de bază de date cu schimbarea de stare.
2. Hook-uri automate Sequelize (`afterUpdate`).
3. Event sourcing (starea calculată din evenimente).
4. Fișier de log separat.

Comparația detaliată e în `docs/packages/AUD.md`.

## Decizie

**Varianta 1.** Fiecare operație de business din `server/src/services/` rulează într-un `sequelize.transaction()`. În aceeași tranzacție:
1. se face actualizarea condiționată a cererii (`WHERE status = <starea așteptată>`);
2. se scrie decizia în `decisions` (dacă e cazul);
3. se scrie intrarea în `audit_logs`;
4. se scrie notificarea în `notifications` (outbox).

Dacă oricare pas aruncă o eroare, SQLite anulează tot. Imutabilitatea e protejată de triggere `BEFORE UPDATE` / `BEFORE DELETE` care apelează `RAISE(ABORT)` pe `audit_logs`, `decisions` și `clarification_replies`. API-ul nu expune nicio rută de modificare a acestora.

Încercările **refuzate** (de exemplu un evaluator nerepartizat care încearcă să decidă) se scriu cu `outcome = denied`, în afara tranzacției, pentru că acolo nu există o schimbare de stare.

## Experiment / test

- `test/integration/audit.test.js`, testul „rollback”: se înlocuiește temporar scrierea auditului cu o funcție care aruncă eroare, se apelează `approve`, apoi se verifică faptul că cererea a rămas `in_review` și nu există nicio decizie nouă.
- Testul „imutabilitate”: `UPDATE audit_logs ...` și `DELETE FROM decisions ...` direct prin SQL, ambele respinse de triggere.
- Testul „reconstrucție”: un flux complet (creare → depunere → repartizare → clarificare → răspuns → aprobare) produce o cronologie de exact 6 evenimente, în ordine.

## Limite

- Triggerele protejează împotriva aplicației și a utilizatorilor, dar **nu** împotriva cuiva care are acces direct la fișierul `.sqlite` și poate șterge triggerele. O soluție ar fi un lanț de hash-uri (fiecare intrare conține hash-ul celei anterioare) sau exportul periodic către un sistem extern. Nu le implementăm, dar le menționăm.
- SQLite are un singur scriitor la un moment dat. Tranzacțiile trec printr-o coadă din proces (`withTransaction`, `server/src/db.js`), altfel două cereri simultane dau eroare (descoperit de testul de concurență, vezi `docs/ai-usage.md`). Soluția e valabilă pentru un singur proces Node (vezi `docs/capacity.md`).
- Ceasul e cel al serverului; nu folosim marcaje temporale certificate.
