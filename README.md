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

Comanda șterge și recreează baza de date, cu **240 de cereri** sintetice în toate stările, plus istoricul lor complet de audit. Datele sunt generate cu un seed fix, deci sunt identice la fiecare rulare, și nu conțin persoane reale.

Conturi de test create de seed (parolă comună: `Parola123!`):

| Rol | Email |
|---|---|
| Administrator | `admin1@exemplu.test` |
| Evaluator | `evaluator1@exemplu.test` … `evaluator8@exemplu.test` |
| Solicitant | `solicitant1@exemplu.test` … `solicitant60@exemplu.test` |

## Rulare în dezvoltare

În trei terminale separate:

```bash
npm run dev:notifier   # serviciul de email simulat  → http://localhost:4100
npm run dev:server     # API                         → http://localhost:3000/api/health
npm run dev:client     # interfața                   → http://localhost:5173
```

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
| M2: backend, teste, primul pachet | în lucru |
| M3: SPA, E2E, ZAP, încărcare | planificat |
