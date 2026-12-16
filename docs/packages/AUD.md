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

**Acțiuni înregistrate:** `auth.register`, `auth.login`, `auth.login_failed`, `request.create`, `request.update`, `request.submit`, `request.assign`, `request.reassign`, `request.approve`, `request.reject`, `request.request_clarification`, `request.respond_clarification`, `attachment.upload`, `access.denied` (încercări refuzate pe o cerere) și `notification.sent` / `notification.failed`.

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

## Cum se demonstrează

_Se completează în M2 cu comenzile exacte (vezi README, secțiunea „Demonstrație AUD”)._

## Limite

_Se completează în ADR._
