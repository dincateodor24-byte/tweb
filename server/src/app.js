// Construiește aplicația Express. E separată de pornirea serverului (index.js)
// ca testele să poată folosi aplicația fără să deschidă un port real.
import express from 'express';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  return app;
}
