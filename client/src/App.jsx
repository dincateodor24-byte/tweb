import { useEffect, useState } from 'react';
import './App.css';

// Schelet M1: pagina verifică doar că frontend-ul vorbește cu backend-ul.
// Ecranele complete pentru cele trei roluri vin în M3.
export default function App() {
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => setState({ loading: false, data, error: null }))
      .catch((error) => setState({ loading: false, data: null, error: error.message }));
  }, []);

  return (
    <main className="container">
      <h1>Aprobări administrative</h1>
      <p>Depunere, evaluare și auditare a cererilor.</p>
      <section className="status" aria-live="polite">
        {state.loading && <p>Se verifică legătura cu serverul…</p>}
        {state.error && <p className="error">Serverul nu răspunde ({state.error}). Pornește API-ul cu „npm run dev” în folderul server.</p>}
        {state.data && <p className="ok">Server conectat — {state.data.status} ({state.data.time})</p>}
      </section>
    </main>
  );
}
