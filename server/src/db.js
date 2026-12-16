// Conexiunea la baza de date SQLite prin Sequelize.
// Sequelize e un ORM: ne lasă să lucrăm cu tabelele ca și cu obiecte JavaScript
// și construiește singur interogări parametrizate (protecție împotriva SQL injection).
import fs from 'node:fs';
import path from 'node:path';
import { Sequelize } from 'sequelize';
import { config } from './config.js';

if (config.databaseFile !== ':memory:') {
  fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
}

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: config.databaseFile,
  logging: false,
  // Sequelize pornește automat PRAGMA foreign_keys = ON pentru SQLite,
  // deci cheile străine sunt verificate de baza de date.
  // Plasă de siguranță: dacă totuși baza e ocupată o clipă, reîncercăm de câteva ori.
  retry: { match: [/SQLITE_BUSY/], max: 5 },
});

// COADA DE SCRIERI
// SQLite acceptă un singur scriitor la un moment dat. Dacă două cereri HTTP pornesc tranzacții
// în același timp, a doua primește eroare (SQLITE_BUSY pe fișier, sau „cannot start a transaction
// within a transaction” în memorie, unde Sequelize folosește o singură conexiune).
// Soluția: în interiorul procesului Node, tranzacțiile de scriere rulează una după alta.
// Limită: funcționează pentru UN singur proces Node (vezi docs/capacity.md și ADR 0001).
let tail = Promise.resolve();

/**
 * Rulează `work(transaction)` într-o tranzacție, după ce s-au terminat tranzacțiile de dinainte.
 * Dacă `work` aruncă o eroare, tranzacția se anulează (rollback) și eroarea ajunge la apelant.
 */
export function withTransaction(work) {
  const run = tail.then(() => sequelize.transaction(work));
  // Următoarea tranzacție așteaptă după aceasta, indiferent dacă a reușit sau nu.
  tail = run.catch(() => {});
  return run;
}

/** Setări pentru fișierul bazei de date (nu se aplică bazei în memorie din teste). */
export async function configureStorage() {
  if (config.databaseFile === ':memory:') return;
  // WAL: cititorii nu mai așteaptă după scriitor, iar scrierile sunt mai rapide.
  await sequelize.query('PRAGMA journal_mode = WAL');
}
