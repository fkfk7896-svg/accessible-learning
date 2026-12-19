# Test Report - Accessible Learning (Stage II)

**Date:** 2026-12-19  
**Script:** `server/test-api.js` (`cd server && npm test`)  
**Database Mode:** `In-process SQL test pool (PostgreSQL dialect)` (also runs against live PostgreSQL when `DATABASE_URL` is set in `server/.env`)  
**Runtime:** Node.js `v24.21.0`, Express 5, `pg`, `bcrypt` (10 rounds), `jsonwebtoken` (`1h`, `HS256`)

> **Notes:** All 23 tests run over local HTTP against the Express app. Tests `T10`, `T15`, and `T16` use `mockFetch` and `mockSimplifier` so dictionary and AI route logic can be verified quickly and reliably without external network calls or model downloads.

---

## Summary

- **Total:** 23
- **Passed:** 23
- **Failed:** 0

---

## Results

| ID | Area | Case | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| **T01** | Health | `GET /api/status` | `200` with `status: "ok"`, `database: "connected"` | `HTTP 200, status="ok", database="connected"` | PASS |
| **T02** | Register | `POST /api/auth/register` with valid username, email, password (8+ chars, A-Z, a-z, 0-9) | `201`, role `"student"`, JWT issued, no `password_hash` | `HTTP 201, role="student", JWT issued` | PASS |
| **T03** | Register | `POST /api/auth/register` with duplicate email | `409 Conflict` | `HTTP 409, error="Email is already registered."` | PASS |
| **T04** | Register | `POST /api/auth/register` with weak password `"123"` | `400` enforcing 8+ chars, uppercase, lowercase, digit | `HTTP 400, error="Password must be at least 8 characters and include uppercase, lowercase, and a number."` | PASS |
| **T05** | Login | `POST /api/auth/login` as seeded Admin | `200` with `role: "admin"` | `HTTP 200, user="admin@test.com", role="admin"` | PASS |
| **T06** | Login | `POST /api/auth/login` as seeded Student | `200` with `role: "student"` | `HTTP 200, user="student@test.com", role="student"` | PASS |
| **T07** | Login | `POST /api/auth/login` with wrong password | `401 Unauthorized` | `HTTP 401, error="Invalid email or password."` | PASS |
| **T08** | Auth | `POST /api/ai/simplify` without `Authorization` header | `401 Unauthorized` | `HTTP 401, error="Authentication required. Provide a valid Bearer token."` | PASS |
| **T09** | Auth | `POST /api/ai/simplify` with `Bearer invalid.jwt.token` | `401 Unauthorized` | `HTTP 401, error="Invalid authentication token."` | PASS |
| **T10** | AI (Mocked) | `POST /api/ai/simplify` with valid Student JWT (`mockSimplifier`) | `200` with `simplifiedText` | `HTTP 200, simplifiedText="Use bigger text and clear spacing so reading feels easier."` | PASS |
| **T11** | RBAC | `POST /api/items` with Student JWT | `403 Forbidden` | `HTTP 403, error="Forbidden. Requires one of the following roles: admin."` | PASS |
| **T12** | Validation | `POST /api/ai/simplify` with blank `description` | `400 Bad Request` | `HTTP 400, error="Description text is required for AI simplification."` | PASS |
| **T13** | Validation | `GET /api/items/abc` and `GET /api/items/999999` | `400` for non-numeric ID; `404` for missing ID | `Invalid ID => HTTP 400 ("Invalid resource ID."); Missing ID => HTTP 404 ("Item not found")` | PASS |
| **T14** | CRUD | Admin `POST` (invalid `400` + valid `201`) -> `GET` (`200`) -> `PATCH` (`200`) -> `DELETE` (`204`) -> `GET` (`404`) | Full CRUD lifecycle passes | `POST 400 (invalid) -> POST 201 (id=4) -> GET 200 -> PATCH 200 -> DELETE 204 -> GET 404` | PASS |
| **T15** | Dictionary (Mocked) | `GET /api/dictionary/apple` via `mockFetch` (first phonetic entry has empty audio) | `200` with first non-empty `audioUrl` | `HTTP 200, audioUrl="https://api.dictionaryapi.dev/media/pronunciations/en/apple-uk.mp3"` | PASS |
| **T16** | Failures (Mocked) | Upstream Dictionary `503` (`mockFetch`) and AI error (`mockSimplifier`) | `502` for Dictionary outage; `500` for AI failure | `Dictionary outage => HTTP 502 ("Dictionary service is temporarily unavailable."); AI failure => HTTP 500 ("Failed to run AI simplification.")` | PASS |
| **T17** | Filtering | `GET /api/items?search=AUDIO` | `200` with case-insensitive substring matches | `HTTP 200, matched 1 item(s) for search="AUDIO"` | PASS |
| **T18** | Filtering | `GET /api/items?category=reading%20tools` | `200` with case-insensitive category matches | `HTTP 200, matched 1 item(s) for category="reading tools"` | PASS |
| **T19** | Filtering | Combined `?search=spacing&category=Reading%20Tools` and non-matching query | `200` with matching row(s) and `[]` when unmatched | `Combined => 1 match(es); No-match query => []` | PASS |
| **T20** | CRUD (`PUT`) | Admin `PUT /api/items/:id` missing required fields (`400`), then full 3-field `PUT` (`200`) | `400` on partial body; `200` replacing all 3 fields | `Incomplete PUT => HTTP 400; Full PUT => HTTP 200 (all 3 fields replaced)` | PASS |
| **T21** | Validation | Array body `[]`; `description > 5000`; `email > 254`; `password > 72` UTF-8 bytes | `400` for all invalid inputs | `Array => 400; description>5000 => 400; email>254 => 400; password>72B => 400` | PASS |
| **T22** | Auth | `GET /api/auth/me` with lowercase `bearer <token>` and expired HS256 JWT | `200` for lowercase `bearer`; `401` for expired JWT | `lowercase bearer => HTTP 200; expired JWT => HTTP 401 ("Session expired. Please log in again.")` | PASS |
| **T23** | Auth Config | `GET /api/auth/me` with `Bearer <token>` when `JWT_SECRET` is unset | `500` configuration error (not `401`) | `HTTP 500, error="Server authentication configuration error."` | PASS |

---

## How to Run

```bash
cd server
npm test
```

Set `DATABASE_URL` and `JWT_SECRET` in `server/.env` to run against live PostgreSQL; otherwise the built-in SQL test pool is used automatically.
