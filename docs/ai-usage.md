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

## 3. Cazuri tehnice (câte unul per student)

Fiecare caz respectă structura cerută: **cerință → ce a propus agentul → cum am inspectat → defect / limitare găsită → remediere → rezultat**.

### Caz 1 — Membru A — _[nume]_

_De completat._

### Caz 2 — Membru B — _[nume]_

_De completat._

### Caz 3 — Membru C — _[nume]_

_De completat._
