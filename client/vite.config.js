import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// În dezvoltare, cererile către /api sunt trimise de Vite mai departe către serverul Express.
// Astfel browserul vede o singură origine (localhost:5173), iar cookie-ul de sesiune
// funcționează fără reguli CORS complicate.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
});
