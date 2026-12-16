# Cerințe — Aprobări administrative și conformitate

> Tema 10 · Tehnologii Web 2026–2027 · Pachete obligatorii: **AUD** (jurnalizare și reconstrucție) + **SEC** (evaluare securitate cu OWASP ZAP)

## 1. Pe scurt

Aplicația funcționează ca un secretariat online:

- **solicitanții** depun cereri (de exemplu bursă, cazare, echivalare de credite), cu atașamente;
- **evaluatorii** verifică cererile repartizate lor: le aprobă, le resping sau cer clarificări;
- **administratorii** repartizează cererile evaluatorilor, văd rapoarte și auditează orice decizie.

Fiecare schimbare importantă rămâne înregistrată într-un jurnal de audit care nu poate fi modificat. Din jurnal se poate reconstitui oricând istoria completă a unei cereri.

## 2. Echipa și responsabilități

| Membru | Responsabilitate principală | Documente / teste proprii |
|---|---|---|
| Membru A — _[nume]_ | Backend: modele, mașina de stări, audit (pachet **AUD**), seed, rapoarte | `docs/packages/AUD.md`, `docs/adr/0001-*`, teste workflow + audit |
| Membru B — _[nume]_ | Frontend SPA, test end-to-end, integrarea cu serviciul de notificări | teste E2E, `docs/architecture.md` (partea client) |
| Membru C — _[nume]_ | Autentificare, autorizare, pachet **SEC** (ZAP, IDOR), test de încărcare, coverage | `docs/packages/SEC.md`, `docs/adr/0002-*`, `docs/capacity.md`, teste de securitate |

Fiecare membru își scrie cazul de utilizare AI în `docs/ai-usage.md` și trebuie să poată explica fluxurile esențiale.

## 3. Actori (roluri)

| Rol | Cod în aplicație | Ce poate face |
|---|---|---|
| Solicitant | `applicant` | își creează cont, creează și editează cereri proprii (doar în ciornă sau când i se cer clarificări), încarcă atașamente, depune cererea, răspunde la clarificări, își vede cererile și istoria lor |
| Evaluator | `reviewer` | vede **doar** cererile repartizate lui, le aprobă / respinge / cere clarificări, cu motiv obligatoriu |
| Administrator | `admin` | vede toate cererile, repartizează și re-repartizează evaluatori, vede jurnalul de audit complet și rapoartele |

Contul nou creat prin înregistrare are întotdeauna rolul `applicant`. Rolurile `reviewer` și `admin` există doar din seed (sau sunt create de un administrator în M3), ca nimeni să nu-și poată da singur drepturi.

## 4. Stările unei cereri

```
                      ┌──────────────────────────────┐
                      │ (admin re-repartizează)      │
                      ▼                              │
draft ──submit──► submitted ──assign──► in_review ───┘
 (solicitant)                 (admin)      │  ▲
                                           │  │ respond_clarification
                  request_clarification    │  │ (solicitant)
                  (evaluator) ─────────────┘  │
                                 ▼            │
                     clarification_requested ─┘
                                           │
                      approve / reject     ▼
                      (evaluator) ──► approved | rejected   (stări finale)
```

| Stare | Sens |
|---|---|
| `draft` | ciornă, vizibilă doar solicitantului |
| `submitted` | depusă, așteaptă repartizarea la un evaluator |
| `in_review` | în evaluare la evaluatorul repartizat |
| `clarification_requested` | evaluatorul a cerut clarificări; solicitantul poate edita și răspunde |
| `approved` | aprobată (finală) |
| `rejected` | respinsă (finală) |

**Etape și roluri desemnate:** etapa de *repartizare* o decide doar un `admin`, iar etapa de *evaluare* o decide doar evaluatorul repartizat pe acea cerere.

## 5. Fluxuri utilizator cu criterii de acceptare

### F1 — Solicitantul depune o cerere
1. Se autentifică, creează o cerere (titlu, categorie, descriere) și obține o ciornă.
2. Poate edita ciorna și încărca atașamente (PDF, PNG sau JPG, maximum 5 MB).
3. Apasă „Depune”, iar cererea trece în `submitted`.

**Criterii de acceptare:**
- câmpurile invalide (titlu sub 5 caractere, categorie inexistentă, descriere sub 20 de caractere) sunt respinse cu 400 și mesaje pe câmp;
- o cerere deja depusă nu mai poate fi editată (409);
- dacă se încearcă depunerea a doua oară, starea nu se schimbă și răspunsul e 409;
- se creează o intrare de audit `request.submit` în aceeași tranzacție cu schimbarea de stare.

### F2 — Administratorul repartizează, evaluatorul decide
1. Administratorul vede cererile `submitted` (cu filtru) și alege un evaluator, iar cererea trece în `in_review`.
2. Evaluatorul vede cererea în lista lui și o aprobă sau o respinge, cu un motiv de minimum 10 caractere.

**Criterii de acceptare:**
- un evaluator care **nu** e repartizat pe cerere primește 404 (nu află nici măcar că cererea există);
- un solicitant care încearcă să aprobe primește 403;
- decizia și motivul se salvează într-un tabel separat (`decisions`), în care nu se pot modifica sau șterge înregistrări;
- o a doua decizie pe aceeași cerere primește 409 (starea finală nu se schimbă);
- solicitantul primește o notificare email (prin serviciul simulat).

### F3 — Ciclu de clarificări
1. Evaluatorul cere clarificări cu o întrebare, iar cererea trece în `clarification_requested`.
2. Solicitantul își editează cererea și/sau încarcă un document nou, apoi răspunde, iar cererea revine în `in_review`.

**Criterii de acceptare:**
- editarea cererii **nu** șterge și nu modifică întrebarea evaluatorului (stă în `decisions`);
- răspunsul solicitantului e salvat separat (`clarification_replies`) și apare în cronologie.

### F4 — Administratorul reconstituie istoria unei cereri (pachet AUD)
1. Administratorul deschide cronologia unei cereri.
2. Vede în ordine toate evenimentele: cine, ce acțiune, când, starea dinainte și de după, rezultatul.

**Criterii de acceptare:**
- cronologia conține creare → depunere → repartizare → decizii, în ordine;
- un solicitant nu poate accesa jurnalul general `/api/audit` (403);
- nicio operație nu poate modifica sau șterge o intrare de audit, nici prin API, nici direct în baza de date (triggere SQLite).

### F5 — Listă cu filtrare, sortare, paginare
- Lista `/api/requests` acceptă filtre după stare, categorie, evaluator (doar admin) și căutare în titlu, sortare după câmpuri permise și paginare.
- Fiecare rol vede **doar** ce are voie: solicitantul cererile proprii, evaluatorul cererile repartizate, adminul toate.

## 6. Invariante (reguli care nu se încalcă niciodată)

| Cod | Regulă | Unde e protejată |
|---|---|---|
| **I1** | O etapă o poate decide doar rolul desemnat: repartizarea doar `admin`, decizia doar evaluatorul repartizat | server (mașina de stări + verificarea obiectului) |
| **I2** | Deciziile și motivele nu pot fi șterse sau modificate prin editarea cererii | tabel separat `decisions` + triggere SQLite care blochează UPDATE și DELETE |
| **I3** | Auditul se scrie **împreună** cu schimbarea de stare: ori ambele, ori niciuna | tranzacție de bază de date |
| **I4** | Jurnalul de audit nu poate fi modificat sau șters de utilizatori | fără endpoint de modificare + triggere SQLite |
| **I5** | Tranzițiile de stare sunt doar cele din tabelul mașinii de stări; stările finale nu se mai schimbă | server + actualizare condiționată (`WHERE status = ...`) |
| **I6** | Un utilizator accesează doar obiectele permise (cereri, atașamente, cronologii) | server, filtrare centralizată pe rol |

## 7. Cerințe nefuncționale

- **Date:** minimum 200 de cereri seed, 3 roluri și 6 stări; date sintetice generate cu un seed fix (aceleași date la fiecare rulare), fără persoane reale.
- **Securitate:** parole hash-uite (bcrypt), sesiune în cookie `httpOnly`, validarea tuturor intrărilor pe server, interogări parametrizate, fără scurgeri de date sensibile în răspunsuri sau loguri.
- **Performanță:** vezi `docs/capacity.md` (obiectiv propus: p95 < 500 ms la 50 de utilizatori simultani, sub 1% erori).
- **Interfață:** responsivă, cu stări de încărcare și eroare.
- **Integrare externă:** serviciu de notificări email simulat local (`notifier/`), cu timeout, reîncercări limitate și idempotență.

## 8. Extensie opțională (nu e obligatorie)

Escaladare simulată: dacă o cerere stă în `in_review` mai mult de N zile (configurabil), adminul primește o notificare. Această extensie nu înlocuiește cerințele obligatorii.
