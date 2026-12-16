# Capacitate și performanță

## 1. Model de sarcină (presupuneri M1)

Fișa temei impune volumul de date (minimum 200 de cereri, 3 roluri, cel puțin 4 stări), dar **nu** fixează utilizatori simultani sau latență. Valorile de mai jos sunt **presupunerile noastre**, propuse spre aprobare.

| Parametru | Valoare propusă | Justificare |
|---|---|---|
| Cereri în baza de date | 240 (seed) | peste minimumul de 200, distribuite pe toate cele 6 stări |
| Utilizatori | 2 admini, 8 evaluatori, 60 de solicitanți | proporție realistă pentru un secretariat de facultate |
| Utilizatori simultani (vârf) | **50** | perioada de depunere a cererilor de bursă |
| Mix de operații | 60% citiri listă, 20% detalii cerere / cronologie, 15% creare / editare / depunere, 5% decizii | majoritatea utilizatorilor doar verifică starea |
| Obiectiv de latență | **p95 < 500 ms** | aplicație interactivă |
| Obiectiv de erori | **< 1%** (excluzând 4xx intenționate) | |

## 2. Niveluri de încărcare (M3)

Test k6 reproductibil în `load/`, cu trei niveluri: **10, 25 și 50** de utilizatori virtuali, câte 1 minut fiecare, după seed.

Se raportează: throughput (req/s), p50 și p95, rata erorilor, CPU și memoria procesului Node (din Task Manager sau `process.memoryUsage`).

## 3. Mediu de test

_Se completează în M3: procesor, memorie RAM, sistem de operare, versiunea Node, faptul că serverul și k6 rulează pe același calculator._

> Conform specificației, **nu** comparăm RPS-ul între calculatoare diferite.

## 4. Blocaj probabil (ipoteză M1)

SQLite permite **un singur scriitor** la un moment dat. La multe depuneri și decizii simultane, scrierile se pun la coadă. Prin urmare, ne așteptăm ca operațiile de scriere (care conțin tranzacția stare + audit) să fie primele care cresc p95. Verificăm în M3.

**Confirmat în M2.** Pentru corectitudine, toate tranzacțiile de scriere trec printr-o coadă din proces (`withTransaction` în `server/src/db.js`), deci rulează strict una după alta. Consecințe:
- scrierile nu mai eșuează cu `SQLITE_BUSY`, dar timpul lor de așteptare crește odată cu numărul de utilizatori simultani care scriu;
- citirile nu trec prin coadă, iar modul WAL le permite să ruleze în paralel cu scrierea;
- soluția e valabilă pentru **un singur proces Node**. Cu mai multe procese (cluster) ar fi nevoie de un SGBD cu mai mulți scriitori (de exemplu PostgreSQL).

## 5. Rezultate

_Se completează în M3._
