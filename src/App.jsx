import { useState, useEffect } from 'react';
import Header from './components/Header';
import MainContent from './components/MainContent';
import Footer from './components/Footer';
import {
  API_URL,
  getStoredAuth,
  saveStoredAuth,
  clearStoredAuth,
  buildAuthHeaders
} from './api';

const LARGE_TEXT_KEY = 'accessible_large_text';

function getInitialLargeText() {
  try {
    return localStorage.getItem(LARGE_TEXT_KEY) === 'true';
  } catch {
    return false;
  }
}

function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [isLargeText, setIsLargeText] = useState(() => getInitialLargeText());

  useEffect(() => {
    document.body.classList.toggle('large-text-mode', isLargeText);
    try {
      localStorage.setItem(LARGE_TEXT_KEY, String(isLargeText));
    } catch {
      // Storage may be unavailable in restricted contexts.
    }

    return () => {
      document.body.classList.remove('large-text-mode');
    };
  }, [isLargeText]);

  useEffect(() => {
    if (!auth.token) {
      return;
    }

    let cancelled = false;

    async function verifySession() {
      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          headers: buildAuthHeaders(auth.token)
        });

        if (response.status === 401) {
          if (!cancelled) {
            clearStoredAuth();
            setAuth({ token: '', user: null });
          }
          return;
        }

        if (response.ok) {
          const data = await response.json();
          if (!cancelled && data.user) {
            saveStoredAuth(auth.token, data.user);
            setAuth({ token: auth.token, user: data.user });
          }
        }
      } catch {
        // Keep stored state if server is temporarily unreachable
      }
    }

    verifySession();
    return () => {
      cancelled = true;
    };
  }, [auth.token]);

  const handleAuthSuccess = (token, user) => {
    saveStoredAuth(token, user);
    setAuth({ token, user });
  };

  const handleLogout = () => {
    clearStoredAuth();
    setAuth({ token: '', user: null });
  };

  const handleToggleLargeText = () => {
    setIsLargeText((prev) => !prev);
  };

  return (
    <div className={isLargeText ? 'app-shell large-text-mode' : 'app-shell'}>
      <Header user={auth.user} onLogout={handleLogout} />
      <MainContent
        token={auth.token}
        user={auth.user}
        onAuthSuccess={handleAuthSuccess}
        onLogout={handleLogout}
        isLargeText={isLargeText}
        onToggleLargeText={handleToggleLargeText}
      />
      <Footer />
    </div>
  );
}

export default App;
