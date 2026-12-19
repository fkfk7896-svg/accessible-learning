# Defense Notes - Accessible Learning

Quick technical reference for the **Accessible Learning** Stage II defense and live coding exercises.

---

## 1. Project Architecture by File

### Frontend (`src/` - React 19 + Vite, deployed on Vercel)
- **`src/main.jsx`** - Entry point that imports `index.css` and renders `<App />` into `#root`.
- **`src/App.jsx`** - Root component. Holds auth state (`token`, `user`) and app-wide `isLargeText` state (persisted to `localStorage` inside `try/catch` and applied to `document.body` and the root wrapper). Verifies stored tokens on load via `GET /api/auth/me` and clears the session on `401`.
- **`src/api.js`** - Shared API helper:
  - normalizes `VITE_API_URL` (defaults to `http://localhost:5000`);
  - reads, saves, and clears `auth_token`, `auth_user`, and `auth_role` in `localStorage` inside `try/catch`;
  - `buildAuthHeaders(token)` adds `Authorization: Bearer <token>`;
  - `fetchWithTimeout(url, options, timeoutMs)` wraps `fetch` with `AbortController` to handle Render free-tier wake-up delays (45-60 seconds).
- **`src/components/Header.jsx`** - Sticky header with a `<a href="#top" className="logo-link">` brand link (no `<h2>` before the main `<h1>`), `<Navigation />`, safe `user.role` badge rendering, and Login/Logout control.
- **`src/components/Navigation.jsx`** - Clean anchor navigation: `Home` (`#top`), `Dictionary` (`#dictionary-section`), `Resources` (`#resources-section`), `About` (`#about-section`), and `Account` (`#auth-section`).
- **`src/components/AuthPanel.jsx`** - Login and registration panel with full ARIA tabs (`role="tablist"`, `role="tab"`, `aria-controls`, `role="tabpanel"`, `aria-labelledby`), `noValidate`, password visibility toggle with `aria-pressed`, client validation aligned with `server/validators.js`, automatic reset of `showPassword` and `authMessage` on tab switch/logout/login, and optional demo account buttons controlled by `VITE_SHOW_DEMO_ACCOUNTS`.
- **`src/components/MainContent.jsx`** - Main workspace:
  - Large Text toggle button (`aria-pressed={isLargeText}`) that scales header, main content, controls, and footer;
  - **Word Helper (Dictionary API):** `GET /api/dictionary/:word` with explicit `<label htmlFor>`, audio playback, and a browser `speechSynthesis` support check with a user-facing notice when unavailable;
  - **Learning Resources (CRUD + AI):** loads `/status` and `/items` independently with `Promise.allSettled` so a `/status` error does not block the resource list; `useMemo` for case-insensitive category deduplication and `filteredItems` (auto-resetting `selectedCategory` to `'All'` if a category disappears); resets editing/delete/feedback state on logout or role change; clears stale `aiResults`/`aiErrors` after `PATCH`/`DELETE`; locks the **Add New Resource** form (`fieldset disabled`) for guests and students; prevents double-clicks with `isAdding`, `savingId`, and `deletingId`; uses two-step inline delete confirmation instead of `window.confirm`; associates explicit `<label htmlFor>` with every input, textarea, and select.
- **`src/components/Footer.jsx`** - Footer with a "Back to top" link.
- **`src/index.css`** - Responsive layout, `:focus-visible` outlines on interactive elements, `.sr-only`, locked form and inline delete confirmation styles, and app-wide `.large-text-mode` rules.

### Backend (`server/` - Node.js + Express 5 + PostgreSQL, deployed on Render)
- **`server/server.js`** - Express app factory (`createApp`) and startup (`startServer`):
  - restricts CORS via `ALLOWED_ORIGIN` (comma-separated origins), while keeping `localhost`/`127.0.0.1` and requests without an `Origin` header working (logs a warning in production if `ALLOWED_ORIGIN` is unset);
  - parses JSON with a clean `400` handler for malformed JSON, a `404` handler for unknown `/api/*` routes, and a `500` fallback;
  - exposes `/api/status`, `/api/auth/register` (hardcoded `'student'` role), `/api/auth/login`, `/api/auth/me`, `/api/items` (with parameterized `?search=` and `?category=` filters), `/api/items/:id` (`GET`, partial `PATCH`, full-replacement `PUT`, `DELETE`), `/api/dictionary/:word` (Free Dictionary API + Datamuse fallback on non-`404` errors), and `/api/ai/simplify`;
  - verifies `JWT_SECRET` at startup inside `startServer()` (fail-fast without breaking test imports).
- **`server/db.js`** - PostgreSQL pool and schema initializer:
  - connects using `DATABASE_URL` with automatic SSL for non-local hosts and configurable `DATABASE_SSL_REJECT_UNAUTHORIZED` (defaults to `false` for Render/Neon compatibility; set `true` with a trusted CA bundle);
  - creates `users` and `resources` tables with `created_by REFERENCES users(id) ON DELETE SET NULL`;
  - seeds demo accounts (`admin@test.com` / `Admin123!`, `student@test.com` / `Student123!`) and 3 starter resources when tables are empty (for academic evaluation; disable in real production).
- **`server/middleware/auth.js`** - JWT and RBAC middleware:
  - signs and verifies tokens strictly with `HS256` (`expiresIn: "1h"`);
  - checks `getJwtSecret()` before `jwt.verify` and returns `500` on missing `JWT_SECRET` rather than a misleading `401`;
  - parses `Authorization` with case-insensitive `Bearer` matching (`/^Bearer\s+(.+)$/i`);
  - safely checks `req.user.role` in `authorizeRole(...roles)` (`401` when unauthenticated, `403` when role is not allowed).
- **`server/validators.js`** - Rejects `null`, non-objects, and arrays (`Array.isArray(body)`), enforces max field lengths (`email <= 254`, `password <= 72` UTF-8 bytes on register due to `bcrypt` truncation, `password <= 128` chars on login, `title <= 255`, `category <= 100`, `description <= 5000`), enforces the strong registration password rule (8+ chars, uppercase, lowercase, digit), keeps `validateUpdateResource` strict against empty strings for `PATCH`, and provides `validateReplaceResource` requiring all 3 non-empty fields for `PUT`.
- **`server/test-api.js`** - Automated HTTP test suite (**23/23 passed**, `T01-T23`). Supports live PostgreSQL via `DATABASE_URL` or falls back to an in-process PostgreSQL-dialect SQL pool (including `WHERE` filtering for `?search=` and `?category=`). Tests `T10`, `T15`, and `T16` use `mockFetch` and `mockSimplifier` for fast, offline-safe verification.

### Archived Prototype (`legacy/`)
- Early static HTML/CSS/JS prototype moved out of the root into `legacy/` (with `legacy/README.md`). Fixed card grid class alignment (`.card-container` / `.cards`), responsive header specificity at `<= 850px`, duplicate comments, and broken references to the removed empty `profile.html`.

---

## 2. Key Improvements Summary

1. **Auth & Security Hardening:** `HS256`-only JWT verification, `500` response for missing `JWT_SECRET` (no false `401`), case-insensitive `Bearer` header parsing, `ALLOWED_ORIGIN` CORS allowlist, configurable `DATABASE_SSL_REJECT_UNAUTHORIZED`, array-body rejection, and length limits (`email <= 254`, `password <= 72` UTF-8 bytes on register / `<= 128` on login, `description <= 5000`).
2. **REST Semantics & Filtering:** Separated `PUT /api/items/:id` (full replacement requiring `title`, `category`, and `description`) from `PATCH /api/items/:id` (partial update), and tested parameterized `GET /api/items?search=...&category=...`.
3. **AI & External API Resilience:** Three-tier AI simplification (`HF_TOKEN` -> `google/flan-t5-base`; `RENDER === "true"` -> rule-based `simplifyEasyRead`; locally -> `Xenova/flan-t5-small` quantized `q8` with `simplifyEasyRead` fallback) and Datamuse fallback for Dictionary outages/rate limits.
4. **Frontend Reliability & RBAC:** Independent `/status` and `/items` loading (`Promise.allSettled`), edit/delete/feedback state reset on logout or role switch, clearing stale AI outputs on `PATCH`/`DELETE`, locked Add Resource form for non-admins, double-click guards, and two-step inline delete confirmation.
5. **Accessibility (a11y):** Persistent app-wide `.large-text-mode`, explicit `<label htmlFor>` on all inputs, full ARIA tablist/tabpanel on `AuthPanel`, clear `:focus-visible` rings, semantic logo link, clean non-duplicated navigation, and `speechSynthesis` fallback notice.
6. **Automated Coverage:** Expanded `server/test-api.js` from 16 to **23/23 passing** tests (`T01-T23`).

---

## 3. Common Defense Questions & Answers

1. **How does authentication work and what are the security trade-offs?**  
   Passwords are validated (8+ chars with uppercase, lowercase, digit, max 72 UTF-8 bytes for `bcrypt`), hashed with `bcrypt` (10 rounds), and stored in `users.password_hash`. On login, `bcrypt.compare` verifies the password and the server issues an `HS256` JWT (`{ userId, role }`, `1h` expiry). The frontend stores the JWT in `localStorage` for simple cross-domain Vercel-to-Render requests; in a same-site production app, `httpOnly` cookies reduce XSS risk, and short-lived tokens + refresh rotation or a revocation list handle instant role revocation before `1h` expiry.

2. **What is the difference between `401`, `403`, and `500` in auth middleware?**  
   - `401 Unauthorized`: missing, malformed, invalid, or expired Bearer token (`authenticateToken`).  
   - `403 Forbidden`: valid token, but the user's role is not allowed on that route (for example, a `student` calling `POST /api/items` in `authorizeRole("admin")`).  
   - `500 Internal Server Error`: server misconfiguration such as a missing `JWT_SECRET`.

3. **How do `PUT /api/items/:id` and `PATCH /api/items/:id` differ?**  
   `PATCH` performs a partial update via `validateUpdateResource` (at least one non-empty field among `title`, `category`, `description`). `PUT` performs a full replacement via `validateReplaceResource` and returns `400` if any of the three fields is missing or blank.

4. **How does AI simplification avoid running out of memory on Render's free tier?**  
   If `HF_TOKEN` is configured, the server calls Hugging Face Hosted Inference (`google/flan-t5-base`). On Render (`RENDER === "true"`) without `HF_TOKEN`, it runs the lightweight rule-based `simplifyEasyRead` (`Render 512MB safe mode`) so the 512 MB container does not crash with OOM `502`. Locally, it runs `Xenova/flan-t5-small` (`dtype: "q8"`) with an automatic fallback to `simplifyEasyRead`.

5. **Why proxy the Dictionary API through Express instead of calling it from React?**  
   The backend validates the word parameter, extracts only the needed fields (including the first non-empty pronunciation audio URL), and falls back to the Datamuse API if Free Dictionary API fails or rate-limits cloud IPs.

6. **Which environment variables matter for deployment?**  
   - **Render (Backend):** `DATABASE_URL`, `JWT_SECRET`, `ALLOWED_ORIGIN` (comma-separated frontend URLs), optional `DATABASE_SSL_REJECT_UNAUTHORIZED`, optional `DB_SSL`, optional `HF_TOKEN`.  
   - **Vercel (Frontend):** `VITE_API_URL`, optional `VITE_SHOW_DEMO_ACCOUNTS` (`"false"` hides demo chips).

---

## 4. Three Short Practice Coding Tasks

### Task 1: React Form + Validation + `useState`
Build a short note form (input + button). Show an error if blank; otherwise add the trimmed note to the list and clear the input.

```jsx
import { useState } from 'react';

function QuickNotes() {
  const [text, setText] = useState('');
  const [notes, setNotes] = useState([]);
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!text.trim()) {
      setError('Note text is required.');
      return;
    }
    setNotes((prev) => [...prev, { id: Date.now(), text: text.trim() }]);
    setText('');
    setError('');
  };

  return (
    <section>
      <form onSubmit={handleSubmit}>
        <label htmlFor="quick-note">Study note</label>
        <input
          id="quick-note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a study note..."
        />
        <button type="submit">Add</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul>
        {notes.map((n) => (
          <li key={n.id}>{n.text}</li>
        ))}
      </ul>
    </section>
  );
}
```

### Task 2: Category Filter + Large Text Toggle
Filter an array of resources by category (`All`, `Reading Tools`, `Audio Support`) and toggle a `.large-text-mode` class.

```jsx
import { useState } from 'react';

function ResourceFilter({ items }) {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [largeText, setLargeText] = useState(false);

  const visibleItems =
    selectedCategory === 'All'
      ? items
      : items.filter(
          (item) => item.category.toLowerCase() === selectedCategory.toLowerCase()
        );

  return (
    <div className={largeText ? 'large-text-mode' : ''}>
      <button
        type="button"
        aria-pressed={largeText}
        onClick={() => setLargeText((prev) => !prev)}
      >
        {largeText ? 'Normal Font' : 'Large Font'}
      </button>

      <div>
        {['All', 'Reading Tools', 'Audio Support'].map((cat) => (
          <button key={cat} type="button" onClick={() => setSelectedCategory(cat)}>
            {cat}
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <p>No resources in this category.</p>
      ) : (
        visibleItems.map((item) => <p key={item.id}>{item.title}</p>)
      )}
    </div>
  );
}
```

### Task 3: Express Route Validation + Frontend `fetch`
Create `POST /api/feedback` returning `400` on invalid/blank `message` and `201` on success, plus a React `fetch` call.

```js
// Backend (Express)
app.post('/api/feedback', (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const { message } = req.body;
  if (typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ error: 'Feedback message is required.' });
  }

  return res.status(201).json({
    id: Date.now(),
    message: message.trim()
  });
});
```

```js
// Frontend
async function sendFeedback(message) {
  try {
    const res = await fetch(`${API_URL}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  } catch (err) {
    console.error('Error:', err.message);
    return null;
  }
}
```
