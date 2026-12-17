# Aprobări administrative și conformitate

[![CI](https://github.com/dincateodor24-byte/tweb/actions/workflows/ci.yml/badge.svg)](https://github.com/dincateodor24-byte/tweb/actions/workflows/ci.yml)

Proiect **Tehnologii Web 2026–2027**, tema 10. Pachete arhitecturale obligatorii: **AUD** (jurnalizare și reconstrucție) și **SEC** (evaluare securitate cu OWASP ZAP).

Solicitanții depun cereri, evaluatorii le verifică pe etape, iar administratorii auditează deciziile.

| Folder | Ce conține |
|---|---|
| `server/` | API REST: Node.js + Express + Sequelize + SQLite |
| `client/` | interfața SPA: React + Vite |
| `notifier/` | serviciu extern **simulat** de notificări email |
| `docs/` | cerințe, arhitectură, teste, capacitate, ADR-uri, pachete, utilizarea AI |

## Cerințe de sistem

- Node.js 22 LTS sau mai nou (testat pe Node 24)
- npm 10+
- Git

Nu e nevoie de niciun serviciu plătit, de Docker sau de o bază de date instalată separat: SQLite e un fișier.

## Instalare

```bash
git clone <url-repo>
cd aprobari-administrative
npm run install:all
```

Apoi configurați serverul:

```bash
cp server/.env.example server/.env
# editați server/.env și puneți un JWT_SECRET aleatoriu:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Date seed (date sintetice)

```bash
npm run seed
```

Comanda șterge și recreează baza de date (`server/data/app.sqlite`), cu **240 de cereri** sintetice în toate cele 6 stări și toate categoriile, plus istoricul lor complet de audit (aproximativ 900 de intrări). Durează câteva secunde.

- Datele sunt generate cu un seed fix (`faker`, locale română), deci sunt **identice la fiecare rulare**, și nu conțin persoane reale.
- Cererile **nu** se scriu direct în tabele: trec prin aceleași funcții ca API-ul (creare, depunere, repartizare, decizie, clarificări). De aceea respectă mașina de stări, au decizii cu motiv, iar cronologia fiecărei cereri e consistentă (`consistent: true`).
- Există și istorii mai complicate: clarificări cu răspuns, re-repartizări, editări de ciornă.
- Seed-ul **nu** pune emailuri în coadă, deci nu trimite nimic, nici cu Gmail activ.
- În producție (`NODE_ENV=production`) comanda refuză să ruleze fără `--force`.

Conturi de test create de seed (parolă comună: `Parola123!`):

| Rol | Email |
|---|---|
| Administrator | `admin1@exemplu.test`, `admin2@exemplu.test` |
| Evaluator | `evaluator1@exemplu.test` … `evaluator8@exemplu.test` |
| Solicitant | `solicitant1@exemplu.test` … `solicitant60@exemplu.test` |

## Rulare în dezvoltare

În trei terminale separate:

```bash
npm run dev:notifier   # serviciul de email simulat  → http://localhost:4100
npm run dev:server     # API                         → http://localhost:3000/api/health
npm run dev:client     # interfața                   → http://localhost:5173
```

## Demonstrație M2 (fără interfață)

M2 se demonstrează prin teste și prin API. Interfața completă vine în M3.

```bash
npm run seed           # 240 de cereri, 911 intrări de audit
npm run dev:server     # într-un terminal
npm run demo:aud       # în alt terminal
```

`demo:aud` face login ca `admin1`, alege o cerere aprobată cu re-repartizare și clarificări și afișează:
- **cronologia** ei (cine, ce, când, din ce stare în ce stare);
- starea refăcută doar din jurnal, comparată cu starea din tabel (`Consistent: DA`);
- un solicitant străin care încearcă să o citească, **404**, și încercarea lui găsită în jurnal (`access.denied`, cu IP).

Testele pachetelor: `npm test` (toate) sau comenzile din `docs/packages/AUD.md`.

## Email real (Gmail)

Implicit, emailurile merg la serviciul **simulat** (`npm run dev:notifier`), care le ține în memorie (`GET http://localhost:4100/messages`). Testele și CI folosesc **întotdeauna** simulatorul.

Pentru emailuri **reale** prin Gmail (gratuit, aproximativ 500 pe zi):

1. Pe contul Google al proiectului (recomandat un cont separat, nu cel personal): **Securitate → Verificare în doi pași**, activată.
2. Tot acolo, **Parole pentru aplicații**: creați una (de exemplu „tweb”) și copiați cele 16 litere.
3. În `server/.env` (fișierul care **nu** intră în Git) completați:
   ```
   NOTIFIER_MODE=smtp
   SMTP_USER=adresa-proiectului@gmail.com
   SMTP_PASS=cele16literefarapauze
   MAIL_REDIRECT_TO=adresa-unde-vreti-sa-primiti-emailurile@gmail.com
   ```
4. Verificați setările:
   ```
   npm run mail:test
   ```
   Trebuie să primiți un email „Test: aprobări administrative” (uitați-vă și în Spam).

**De ce `MAIL_REDIRECT_TO`:** conturile din seed au adrese `@exemplu.test`, care nu există. Toate emailurile reale merg la această singură adresă, iar destinatarul original apare pe primul rând al emailului.

Dacă `NOTIFIER_MODE=smtp` și lipsește una dintre setări, serverul refuză să pornească și spune ce lipsește, fără să afișeze valorile.

## Teste și coverage

```bash
npm test           # toate testele serverului
npm run coverage   # teste + raport (server/coverage/index.html)
```

Pragurile de coverage (≥ 70% statements, ≥ 60% branches) sunt impuse în `server/vitest.config.js`. Detalii în `docs/testing.md`.

La fiecare push pe `main` și la fiecare pull request, GitHub Actions (`.github/workflows/ci.yml`) instalează proiectul de la zero, rulează testele cu coverage și construiește clientul. Rezultatul se vede în tab-ul **Actions** al repo-ului, iar raportul de coverage se poate descărca de acolo (artefactul `coverage-server`).

## Build și rulare în producție

```bash
npm run build                               # construiește client/dist
NODE_ENV=production npm start --prefix server   # serverul servește și interfața din client/dist
```

## Test de încărcare și ZAP

Se adaugă în M3 (`load/`, `zap/`). Vezi `docs/capacity.md` și `docs/packages/SEC.md`.

## Documentație

- [Cerințe](docs/requirements.md): actori, fluxuri, invariante
- [Arhitectură](docs/architecture.md): schema, API, mașina de stări, securitate, integrare
- [Plan de teste](docs/testing.md)
- [Capacitate](docs/capacity.md)
- [Pachet AUD](docs/packages/AUD.md) și [ADR 0001](docs/adr/0001-audit-tranzactional.md)
- [Pachet SEC](docs/packages/SEC.md) și [ADR 0002](docs/adr/0002-sesiune-si-autorizare.md)
- [Utilizarea AI](docs/ai-usage.md)

## Stadiu

| Etapă | Stare |
|---|---|
| M1: analiză, design, schelet | gata |
| M2: backend, teste, primul pachet (AUD) | gata: 262 de teste, coverage 96% / 89%, seed, email simulat + Gmail |
| M3: SPA, E2E, ZAP, încărcare | planificat |

Rezultatele detaliate: `docs/testing.md` (teste, coverage, lacune), `docs/packages/AUD.md`, `docs/packages/SEC.md`.
