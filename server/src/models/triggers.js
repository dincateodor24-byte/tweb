// Triggere SQLite: reguli verificate de BAZA DE DATE la fiecare scriere.
// Chiar dacă cineva ocolește codul nostru (scrie SQL direct), aceste reguli tot se aplică.
import { ROLES, STATUSES, CATEGORIES } from '../domain/constants.js';

// Transformă ['a','b'] în "'a','b'" pentru SQL. Valorile sunt constante din cod, nu date de la utilizator.
const sqlList = (values) => values.map((v) => `'${v}'`).join(',');

function appendOnlyTriggers(table) {
  return [
    `CREATE TRIGGER IF NOT EXISTS trg_${table}_no_update BEFORE UPDATE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${table} este append-only'); END;`,
    `CREATE TRIGGER IF NOT EXISTS trg_${table}_no_delete BEFORE DELETE ON ${table}
     BEGIN SELECT RAISE(ABORT, '${table} este append-only'); END;`,
  ];
}

// Echivalentul unui CHECK: SQLite nu permite adăugarea unui CHECK pe un tabel existent,
// așa că folosim un trigger care verifică valoarea la INSERT și la UPDATE.
function allowedValuesTriggers(table, column, values, message) {
  return ['INSERT', 'UPDATE'].map(
    (op) => `CREATE TRIGGER IF NOT EXISTS trg_${table}_${column}_check_${op.toLowerCase()}
     BEFORE ${op} ON ${table}
     WHEN NEW.${column} NOT IN (${sqlList(values)})
     BEGIN SELECT RAISE(ABORT, '${message}'); END;`,
  );
}

export const TRIGGERS = [
  ...appendOnlyTriggers('audit_logs'),
  ...appendOnlyTriggers('decisions'),
  ...appendOnlyTriggers('clarification_replies'),
  ...allowedValuesTriggers('users', 'role', ROLES, 'rol invalid'),
  ...allowedValuesTriggers('requests', 'status', STATUSES, 'stare invalida'),
  ...allowedValuesTriggers('requests', 'category', CATEGORIES, 'categorie invalida'),
];

export async function createTriggers(sequelize) {
  for (const sql of TRIGGERS) {
    await sequelize.query(sql);
  }
}
