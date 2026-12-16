// Punctul de pornire al serverului: citește configurația și ascultă pe port.
import { config, assertConfig } from './config.js';
import { createApp } from './app.js';

assertConfig();
const app = createApp();
app.listen(config.port, () => {
  console.log(`API pornit pe http://localhost:${config.port} (mediu: ${config.env})`);
});
