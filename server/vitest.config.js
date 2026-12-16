// Configurarea testelor (Vitest).
// - environment 'node': testăm cod de server, nu de browser
// - coverage: măsurăm ce procent din codul nostru (src/) e executat de teste
// - thresholds: dacă acoperirea scade sub pragurile din specificație, comanda eșuează
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    // Fișierele de test rulează pe rând, ca fiecare să-și aibă propria bază de date în memorie
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      // Excluderi justificate (vezi docs/testing.md, secțiunea Coverage):
      exclude: [
        'src/index.js', // doar pornește serverul pe un port
        'src/seed/**', // generatorul de date: verificat de test/integration/seed.test.js prin rezultat (reguli, consistență), nu prin linii acoperite
        'src/config.js', // doar citește variabile de mediu cu valori implicite (configurare)
      ],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        statements: 70,
        branches: 60,
      },
    },
  },
});
