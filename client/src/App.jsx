import { useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate} from 'react-router';
import { api } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import RequestsPage from './pages/RequestsPage.jsx';
import RequestDetailPage from './pages/RequestDetailPage.jsx';
import './App.css';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
    const navigate = useNavigate();

  // La deschiderea paginii întrebăm serverul: „sunt deja logat?”
  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch((err) => {
        // 401 = nu ești logat. E normal, deci nu afișăm eroare.
        if (err.status !== 401) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleLogout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
      navigate('/'); // următorul utilizator începe de la listă
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="container">
      <h1>Aprobări administrative</h1>

      {loading && <p>Se încarcă…</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {!loading && !user && <LoginPage onLogin={setUser} />}

      {user && (
        <>
          <header className="topbar">
            <span>
              {user.fullName} ({user.role})
            </span>
            <button onClick={handleLogout}>Ieși din cont</button>
          </header>
                    <Routes>
            <Route path="/" element={<RequestsPage user={user} />} />
            <Route path="/requests/:id" element={<RequestDetailPage />} />
            <Route
              path="*"
              element={
                <p>
                  Pagina nu există. <Link to="/">Înapoi la listă</Link>
                </p>
              }
            />
          </Routes>
        </>
      )}
    </main>
  );
}