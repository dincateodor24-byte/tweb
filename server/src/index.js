// Punctul de pornire al serverului: verifică configurația, pregătește baza de date și ascultă pe port.
import { config, assertConfig } from './config.js';
import { initDatabase } from './models/index.js';
import { createApp } from './app.js';

assertConfig();
// Creează tabelele și regulile (triggerele) dacă nu există; datele existente rămân.
await initDatabase();

const app = createApp();
app.listen(config.port, () => {
  console.log(`API pornit pe http://localhost:${config.port} (mediu: ${config.env}, emailuri: ${config.notifierMode})`);
});
