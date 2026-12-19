# Accessible Learning - Stage II

Full-stack **React + Express + PostgreSQL (Neon)** app that helps students with dyslexia through adjustable text size, an English pronunciation helper (Free Dictionary API with Datamuse fallback), JWT authentication with role-based access control (RBAC), and AI text simplification.

---

## Links

- **Frontend (Vercel):** https://accessible-learning-one.vercel.app
- **Backend API (Render):** https://accessible-learning.onrender.com
- **Repository:** https://github.com/gigac5803-design/accessible-learning
- **Defense Notes:** [`DEFENSE_NOTES.md`](./DEFENSE_NOTES.md)

> **Render Free Tier Note:** After 15+ minutes of inactivity, the first request may take 30-50 seconds while Render wakes up. The frontend handles this with `fetchWithTimeout`, a loading notice, independent `/status` and `/items` loading, and a **Retry Connection** button.

---

## Features

- **PostgreSQL (`pg` + Neon):** Auto-creates `users` and `resources` (`resources.created_by -> users.id`) and seeds demo accounts/resources when tables are empty.
- **JWT Auth & Passwords:** `bcrypt` hashing (10 salt rounds), `HS256` JWTs (`1h` expiry), registration password rule (**8+ characters, uppercase, lowercase, digit, max 72 UTF-8 bytes**; login max 128 chars), and `authenticateToken` / `authorizeRole` middleware.
- **RBAC:**
  - **Guest:** Browse and filter resources (`GET /api/items`), check health (`GET /api/status`), and look up words (`GET /api/dictionary/:word`).
  - **Student (`student`):** Guest features plus AI simplification (`POST /api/ai/simplify`) and profile lookup (`GET /api/auth/me`). Admin routes return `403`.
  - **Admin (`admin`):** Student features plus full resource CRUD (`POST`, `PATCH`, `PUT`, `DELETE /api/items`).
  - **UI & Server Alignment:** Non-admins do not see `Edit`/`Delete` buttons and see the **Add New Resource** form disabled with a hint. The backend enforces `401`/`403` on all mutation endpoints.
- **Dictionary Helper (`GET /api/dictionary/:word`):** Queries Free Dictionary API for a definition and the first non-empty pronunciation audio URL, falling back to Datamuse API on non-`404` upstream errors.
- **AI Simplification (`POST /api/ai/simplify`):**
  1. Hugging Face Hosted Inference (`google/flan-t5-base`) when `HF_TOKEN` is set;
  2. Rule-based `simplifyEasyRead` (`Render 512MB safe mode`) when `RENDER === "true"` without `HF_TOKEN`;
  3. Local `@huggingface/transformers` (`Xenova/flan-t5-small`, `dtype: "q8"`) with fallback to `simplifyEasyRead` on error.
- **Accessibility:** App-wide Large Text mode saved in `localStorage`, ARIA tablist/tabpanel on login/register, explicit `<label htmlFor>` on every form control, `:focus-visible` outlines, two-step inline delete confirmation, and browser `speechSynthesis` feature detection.

---

## Project Structure

- `src/` - React 19 + Vite frontend (`App.jsx`, `api.js`, `index.css`, `components/`).
- `server/` - Express 5 + PostgreSQL backend (`server.js`, `db.js`, `validators.js`, `middleware/auth.js`, `test-api.js`).
- `legacy/` - Archived static HTML/CSS/JS prototype from before the React/Express/PostgreSQL migration (see [`legacy/README.md`](./legacy/README.md)).

---

## Tech Stack

- **Frontend:** React 19, Vite 8, CSS (Vercel)
- **Backend:** Node.js, Express 5, `pg`, `bcrypt`, `jsonwebtoken`, `cors`, `dotenv` (Render)
- **Database:** Neon PostgreSQL (`DB_SSL`, `DATABASE_SSL_REJECT_UNAUTHORIZED`)
- **AI:** Hugging Face Inference (`google/flan-t5-base`), `@huggingface/transformers` (`Xenova/flan-t5-small`), and `simplifyEasyRead`

---

## Demo Accounts

Seeded on startup if `users` is empty (see `server/db.js`):

| Role | Username | Email | Password | Permissions |
| --- | --- | --- | --- | --- |
| **Admin** | `admin` | `admin@test.com` | `Admin123!` | Full CRUD (`POST`, `PATCH`, `PUT`, `DELETE /api/items`) + AI Simplify |
| **Student** | `student` | `student@test.com` | `Student123!` | Browse + Dictionary + AI Simplify (`403` on resource mutations) |

---

## Environment Variables

Copy `.env.example` and `server/.env.example` to local `.env` files. Never commit real `.env` files or secrets.

### Frontend (`.env` in root)
| Variable | Required | Description | Example |
| --- | --- | --- | --- |
| `VITE_API_URL` | Yes (Prod) | Backend base URL without trailing slash (default: `http://localhost:5000`) | `https://accessible-learning.onrender.com` |
| `VITE_SHOW_DEMO_ACCOUNTS` | No | Set to `"false"` to hide demo quick-fill chips on the login form | `true` |

### Backend (`server/.env`)
| Variable | Required | Description | Example |
| --- | --- | --- | --- |
| `PORT` | No | Express port (default: `5000`) | `5000` |
| `ALLOWED_ORIGIN` | Recommended (Prod) | Comma-separated frontend origins allowed by CORS (localhost and non-browser requests stay allowed) | `http://localhost:5173,https://accessible-learning-one.vercel.app` |
| `DATABASE_URL` | Yes | PostgreSQL connection string | `postgresql://<user>:<password>@<host>/<db>?sslmode=require` |
| `JWT_SECRET` | Yes | HS256 JWT signing secret (checked at startup; missing secret returns `500` in auth middleware) | `<strong_random_secret_key>` |
| `DB_SSL` | No | Force SSL `"true"` or `"false"` (auto-enabled for non-local URLs) | `true` |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | No | Controls TLS certificate verification when SSL is enabled (default `"false"` for Render/Neon; set `"true"` with a trusted CA) | `false` |
| `HF_TOKEN` | No | Enables hosted `google/flan-t5-base` inference for `/api/ai/simplify` | `<optional_hf_token>` |

---

## Local Setup & Commands

```bash
git clone https://github.com/gigac5803-design/accessible-learning.git
cd accessible-learning

npm install
cd server && npm install && cd ..
```

Configure `.env` and `server/.env`, then run in two terminals:

```bash
# Terminal 1 (Backend, port 5000)
cd server
npm start

# Terminal 2 (Frontend, port 5173)
npm run dev
```

Tests, lint, and build:

```bash
cd server && npm test
cd .. && npm run lint && npm run build
```

---

## API Routes

| Method | Path | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/api/status` | Public | Server and PostgreSQL health check | `200`, `503` |
| `POST` | `/api/auth/register` | Public | Register a `student` account (8+ chars, A-Z, a-z, 0-9, <= 72 UTF-8 bytes) | `201`, `400`, `409`, `500` |
| `POST` | `/api/auth/login` | Public | Verify credentials (`password <= 128` chars) and return 1h HS256 JWT | `200`, `400`, `401`, `500` |
| `GET` | `/api/auth/me` | JWT (`student`, `admin`) | Return current user profile from PostgreSQL | `200`, `401`, `404`, `500` |
| `GET` | `/api/items` | Public | List resources with optional `?search=...` (`ILIKE`) and `?category=...` (case-insensitive) | `200`, `500` |
| `GET` | `/api/items/:id` | Public | Get one resource by positive integer ID | `200`, `400`, `404`, `500` |
| `POST` | `/api/items` | JWT (`admin`) | Create a resource (`created_by` from JWT) | `201`, `400`, `401`, `403`, `500` |
| `PATCH` | `/api/items/:id` | JWT (`admin`) | Partial update (one or more non-empty fields: `title`, `category`, `description`) | `200`, `400`, `401`, `403`, `404`, `500` |
| `PUT` | `/api/items/:id` | JWT (`admin`) | Full replacement (requires non-empty `title`, `category`, and `description`) | `200`, `400`, `401`, `403`, `404`, `500` |
| `DELETE` | `/api/items/:id` | JWT (`admin`) | Delete a resource | `204`, `400`, `401`, `403`, `404`, `500` |
| `GET` | `/api/dictionary/:word` | Public | Free Dictionary API lookup with Datamuse fallback on non-`404` errors | `200`, `400`, `404`, `502` |
| `POST` | `/api/ai/simplify` | JWT (`student`, `admin`) | Simplify study text (`HF_TOKEN` -> Render safe mode -> local `flan-t5-small` -> fallback) | `200`, `400`, `401`, `403`, `500`, `502` |

---

## Security & Architecture Notes

- **Demo Seeding:** `server/db.js` seeds `admin@test.com` and `student@test.com` on an empty database for academic grading. Disable auto-seeding in real production and provision admins separately.
- **JWT in `localStorage` vs. `httpOnly` Cookies:** `localStorage` avoids cross-site cookie issues between Vercel and Render, though `httpOnly` cookies better protect tokens against XSS on a shared domain.
- **Stateless `1h` JWTs:** Role changes or logout do not revoke already-issued tokens on the server before the 1-hour expiry. Production apps can add short-lived tokens with refresh rotation or a revocation list.
- **PostgreSQL SSL:** `DATABASE_SSL_REJECT_UNAUTHORIZED` defaults to `false` for Render/Neon compatibility without a custom CA bundle; set `true` when CA verification is configured.
- **CORS Allowlist:** Configure `ALLOWED_ORIGIN` in Render with your Vercel URL so only approved browser origins can call the API.

---

## Test Summary

`server/test-api.js` passes **23/23** tests (`0` failed) using `In-process SQL test pool (PostgreSQL dialect)` (and also supports live PostgreSQL via `DATABASE_URL`). Full table and mock notes are in [`TEST_REPORT.md`](./TEST_REPORT.md).

- **Auth & Security (`T02–T09`, `T22`, `T23`):** Registration, duplicate `409`, weak password `400` (8+ chars, A-Z, a-z, 0-9), login, wrong password `401`, missing/invalid/expired JWT `401`, case-insensitive `bearer` `200`, missing `JWT_SECRET` `500`.
- **CRUD, Filtering & RBAC (`T01`, `T11`, `T13`, `T14`, `T17–T21`):** Health check, Student `403` on admin routes, full CRUD, `?search=` and `?category=` filters, `PUT` full replacement vs. `PATCH`, array payload `[]` rejection, and length limits (`description > 5000`, `email > 254`, `password > 72` UTF-8 bytes).
- **Dictionary & AI Handlers (`T10`, `T12`, `T15`, `T16`):** Validated with `mockFetch` and `mockSimplifier` for fast, offline-safe verification of success (`200`), blank input (`400`), dictionary outage (`502`), and AI failure (`500`).

---

## Cloud Deployment (Neon + Render + Vercel)

1. **Neon:** Managed PostgreSQL database configured via `DATABASE_URL`.
2. **Render (`server/`):** Build `npm install`, start `npm start`, env vars `DATABASE_URL`, `JWT_SECRET`, and `ALLOWED_ORIGIN`.
3. **Vercel (`./`):** Build `npm run build`, output `dist`, env var `VITE_API_URL=https://accessible-learning.onrender.com`.
