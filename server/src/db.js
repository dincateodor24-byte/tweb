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
});
