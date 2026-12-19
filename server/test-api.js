// API end-to-end test suite (uses DATABASE_URL if reachable, otherwise an in-process SQL pool).
const path = require("node:path");
const crypto = require("node:crypto");
require("dotenv").config({ path: path.join(__dirname, ".env") });
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { createPool, initDb } = require("./db");
const { createApp } = require("./server");

function createSqlTestPool() {
  let userSeq = 1;
  let resourceSeq = 1;
  const users = [];
  const resources = [];

  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim();

      if (/^SELECT 1$/i.test(normalized)) {
        return { rows: [{ "?column?": 1 }] };
      }

      if (/^CREATE TABLE IF NOT EXISTS/i.test(normalized)) {
        return { rows: [] };
      }

      if (/^SELECT COUNT\(\*\)::int AS count FROM users$/i.test(normalized)) {
        return { rows: [{ count: users.length }] };
      }

      if (/^SELECT COUNT\(\*\)::int AS count FROM resources$/i.test(normalized)) {
        return { rows: [{ count: resources.length }] };
      }

      if (/^SELECT id FROM users WHERE role = 'admin'/i.test(normalized)) {
        const admin = users.find((u) => u.role === "admin");
        return { rows: admin ? [{ id: admin.id }] : [] };
      }

      if (/^SELECT id, username, email FROM users WHERE LOWER\(email\) = LOWER\(\$1\) OR LOWER\(username\) = LOWER\(\$2\)/i.test(normalized)) {
        const [email, username] = params;
        const found = users.find(
          (u) =>
            u.email.toLowerCase() === String(email).toLowerCase() ||
            u.username.toLowerCase() === String(username).toLowerCase()
        );
        return {
          rows: found
            ? [{ id: found.id, username: found.username, email: found.email }]
            : []
        };
      }

      if (/^INSERT INTO users \(username, email, password_hash, role\)/i.test(normalized)) {
        const [username, email, password_hash, roleParam] = params;
        const role = roleParam || "student";
        const dup = users.find(
          (u) =>
            u.email.toLowerCase() === email.toLowerCase() ||
            u.username.toLowerCase() === username.toLowerCase()
        );
        if (dup) {
          const err = new Error("duplicate key value violates unique constraint");
          err.code = "23505";
          throw err;
        }
        const row = {
          id: userSeq++,
          username,
          email,
          password_hash,
          role,
          created_at: new Date().toISOString()
        };
        users.push(row);
        return {
          rows: [
            {
              id: row.id,
              username: row.username,
              email: row.email,
              role: row.role,
              created_at: row.created_at
            }
          ]
        };
      }

      if (/^SELECT id, username, email, password_hash, role, created_at FROM users WHERE LOWER\(email\) = LOWER\(\$1\)/i.test(normalized)) {
        const [email] = params;
        const found = users.find(
          (u) => u.email.toLowerCase() === String(email).toLowerCase()
        );
        return { rows: found ? [{ ...found }] : [] };
      }

      if (/^SELECT id, username, email, role, created_at FROM users WHERE id = \$1/i.test(normalized)) {
        const [id] = params;
        const found = users.find((u) => u.id === Number(id));
        return {
          rows: found
            ? [
                {
                  id: found.id,
                  username: found.username,
                  email: found.email,
                  role: found.role,
                  created_at: found.created_at
                }
              ]
            : []
        };
      }

      if (/^INSERT INTO resources \(title, category, description, created_by\)/i.test(normalized)) {
        const [title, category, description, created_by] = params;
        const row = {
          id: resourceSeq++,
          title,
          category,
          description,
          created_by: created_by ?? null,
          created_at: new Date().toISOString()
        };
        resources.push(row);
        return { rows: [{ ...row }] };
      }

      const listItemsMatch = normalized.match(
        /^SELECT r\.id, r\.title, r\.category, r\.description, r\.created_by, r\.created_at, u\.username AS author_username FROM resources r LEFT JOIN users u ON r\.created_by = u\.id(?: WHERE (.+))? ORDER BY r\.id ASC$/i
      );
      if (listItemsMatch) {
        let filtered = resources.slice();
        const whereClause = listItemsMatch[1] || "";

        if (whereClause) {
          const searchMatch = whereClause.match(
            /\(r\.title ILIKE \$(\d+) OR r\.description ILIKE \$\1 OR r\.category ILIKE \$\1\)/i
          );
          if (searchMatch) {
            const rawPattern = String(params[Number(searchMatch[1]) - 1] ?? "");
            const needle = rawPattern.replace(/^%|%$/g, "").toLowerCase();
            filtered = filtered.filter(
              (r) =>
                r.title.toLowerCase().includes(needle) ||
                r.description.toLowerCase().includes(needle) ||
                r.category.toLowerCase().includes(needle)
            );
          }

          const categoryMatch = whereClause.match(
            /LOWER\(r\.category\) = LOWER\(\$(\d+)\)/i
          );
          if (categoryMatch) {
            const expectedCategory = String(
              params[Number(categoryMatch[1]) - 1] ?? ""
            ).toLowerCase();
            filtered = filtered.filter(
              (r) => r.category.toLowerCase() === expectedCategory
            );
          }
        }

        const rows = filtered
          .sort((a, b) => a.id - b.id)
          .map((r) => ({
            ...r,
            author_username: users.find((u) => u.id === r.created_by)?.username || null
          }));
        return { rows };
      }

      if (/^SELECT r\.id, r\.title, r\.category, r\.description, r\.created_by, r\.created_at, u\.username AS author_username FROM resources r LEFT JOIN users u ON r\.created_by = u\.id WHERE r\.id = \$1$/i.test(normalized)) {
        const [id] = params;
        const found = resources.find((r) => r.id === Number(id));
        if (!found) return { rows: [] };
        return {
          rows: [
            {
              ...found,
              author_username:
                users.find((u) => u.id === found.created_by)?.username || null
            }
          ]
        };
      }

      if (/^UPDATE resources SET /i.test(normalized)) {
        const id = Number(params[params.length - 1]);
        const target = resources.find((r) => r.id === id);
        if (!target) return { rows: [] };

        const setMatch = normalized.match(/SET (.+) WHERE id = \$\d+/i);
        const assignments = setMatch[1].split(",").map((s) => s.trim());
        assignments.forEach((assign) => {
          const [col, placeholder] = assign.split("=").map((s) => s.trim());
          const idx = Number(placeholder.replace("$", "")) - 1;
          target[col] = params[idx];
        });
        return { rows: [{ ...target }] };
      }

      if (/^DELETE FROM resources WHERE id = \$1 RETURNING id$/i.test(normalized)) {
        const [id] = params;
        const idx = resources.findIndex((r) => r.id === Number(id));
        if (idx === -1) return { rows: [] };
        const [removed] = resources.splice(idx, 1);
        return { rows: [{ id: removed.id }] };
      }

      if (/^DELETE FROM users WHERE email = \$1$/i.test(normalized)) {
        const [email] = params;
        const idx = users.findIndex((u) => u.email === email);
        if (idx !== -1) users.splice(idx, 1);
        return { rows: [] };
      }

      throw new Error(`Unhandled SQL in test pool: ${normalized}`);
    },
    async end() {}
  };
}

async function runTests() {
  let pool;
  let dbMode = "PostgreSQL (live DATABASE_URL)";

  if (process.env.DATABASE_URL) {
    try {
      pool = createPool(process.env.DATABASE_URL);
      await initDb(pool);
    } catch (err) {
      console.warn(
        `Could not reach live PostgreSQL (${err.message}). Falling back to SQL test pool.`
      );
      pool = createSqlTestPool();
      await initDb(pool);
      dbMode = "In-process SQL test pool (PostgreSQL dialect)";
    }
  } else {
    pool = createSqlTestPool();
    await initDb(pool);
    dbMode = "In-process SQL test pool (PostgreSQL dialect)";
  }

  // Mocked external dictionary and AI handlers for deterministic, offline-safe tests.
  let failExternalDict = false;
  let failAiModel = false;

  const mockFetch = async (url) => {
    if (failExternalDict) {
      return { ok: false, status: 503, async json() { return {}; } };
    }
    if (url.endsWith("/apple")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return [
            {
              word: "apple",
              phonetics: [
                { text: "/ˈæp.əl/", audio: "" },
                {
                  text: "/ˈæp.əl/",
                  audio: "https://api.dictionaryapi.dev/media/pronunciations/en/apple-uk.mp3"
                }
              ],
              meanings: [
                {
                  partOfSpeech: "noun",
                  definitions: [
                    {
                      definition: "A common, round fruit produced by the tree Malus domestica.",
                      example: "She ate a crisp red apple."
                    }
                  ]
                }
              ]
            }
          ];
        }
      };
    }
    return { ok: false, status: 404, async json() { return { title: "No Definitions Found" }; } };
  };

  const mockSimplifier = async (prompt) => {
    if (failAiModel) {
      throw new Error("Simulated AI inference failure");
    }
    assert.ok(prompt.includes("Rewrite this study note"));
    return "Use bigger text and clear spacing so reading feels easier.";
  };

  const app = createApp({
    db: pool,
    fetchFn: mockFetch,
    runSimplifier: mockSimplifier
  });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const results = [];
  const testEmail = `newlearner_${Date.now()}@test.com`;
  const testUsername = `learner_${Date.now()}`;

  async function runCase(id, name, fn) {
    try {
      const actual = await fn();
      results.push({ id, name, status: "PASS", actual });
      console.log(`[PASS] ${id} - ${name} => ${actual}`);
    } catch (err) {
      results.push({ id, name, status: "FAIL", actual: err.message });
      console.error(`[FAIL] ${id} - ${name} => ${err.message}`);
    }
  }

  let adminToken = "";
  let studentToken = "";
  let createdItemId = null;

  try {
    await runCase("T01", "Server & Database health check (GET /api/status)", async () => {
      const res = await fetch(`${baseUrl}/status`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.status, "ok");
      assert.equal(body.database, "connected");
      return `HTTP ${res.status}, status="${body.status}", database="${body.database}"`;
    });

    await runCase("T02", "User registration (POST /api/auth/register)", async () => {
      const res = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: testUsername,
          email: testEmail,
          password: "Password123!"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 201);
      assert.ok(body.token);
      assert.equal(body.user.role, "student");
      assert.equal(body.user.email, testEmail);
      assert.equal(body.user.password_hash, undefined);
      return `HTTP ${res.status}, role="${body.user.role}", JWT issued`;
    });

    await runCase("T03", "Duplicate registration rejected (409 Conflict)", async () => {
      const res = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: `${testUsername}_2`,
          email: testEmail,
          password: "Password123!"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 409);
      assert.match(body.error, /already registered/i);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T04", "Registration validation error: weak password (400)", async () => {
      const res = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "shortpw",
          email: "shortpw@test.com",
          password: "123"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.match(body.error, /at least 8 characters/i);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T05", "Valid Admin login (POST /api/auth/login)", async () => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: "Admin123!"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(body.token);
      assert.equal(body.user.role, "admin");
      adminToken = body.token;
      return `HTTP ${res.status}, user="${body.user.email}", role="${body.user.role}"`;
    });

    await runCase("T06", "Valid Student login (POST /api/auth/login)", async () => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "student@test.com",
          password: "Student123!"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(body.token);
      assert.equal(body.user.role, "student");
      studentToken = body.token;
      return `HTTP ${res.status}, user="${body.user.email}", role="${body.user.role}"`;
    });

    await runCase("T07", "Wrong password rejected (401 Unauthorized)", async () => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: "WrongPassword999"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 401);
      assert.match(body.error, /invalid email or password/i);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T08", "Missing token rejected on POST /api/ai/simplify (401)", async () => {
      const res = await fetch(`${baseUrl}/ai/simplify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Test", description: "Complex study material text." })
      });
      const body = await res.json();
      assert.equal(res.status, 401);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T09", "Invalid JWT rejected on POST /api/ai/simplify (401)", async () => {
      const res = await fetch(`${baseUrl}/ai/simplify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer invalid.jwt.token"
        },
        body: JSON.stringify({ title: "Test", description: "Complex study material text." })
      });
      const body = await res.json();
      assert.equal(res.status, 401);
      assert.match(body.error, /invalid/i);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T10", "Protected AI Simplify with valid Student JWT (200)", async () => {
      const res = await fetch(`${baseUrl}/ai/simplify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({
          title: "Dyslexia Guide",
          description: "Tips on spacing, font size, and contrast for comfortable reading."
        })
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(body.simplifiedText.length > 0);
      return `HTTP ${res.status}, simplifiedText="${body.simplifiedText}"`;
    });

    await runCase("T11", "RBAC: Student forbidden from POST /api/items (403)", async () => {
      const res = await fetch(`${baseUrl}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({
          title: "Unauthorized Resource",
          category: "Reading",
          description: "Should be blocked by RBAC"
        })
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.match(body.error, /forbidden/i);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T12", "Validation error: empty AI description (400)", async () => {
      const res = await fetch(`${baseUrl}/ai/simplify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({ title: "Empty", description: "   " })
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      return `HTTP ${res.status}, error="${body.error}"`;
    });

    await runCase("T13", "Validation error: non-numeric ID (400) & missing ID (404)", async () => {
      const badRes = await fetch(`${baseUrl}/items/abc`);
      const badBody = await badRes.json();
      assert.equal(badRes.status, 400);

      const missingRes = await fetch(`${baseUrl}/items/999999`);
      const missingBody = await missingRes.json();
      assert.equal(missingRes.status, 404);

      return `Invalid ID => HTTP ${badRes.status} ("${badBody.error}"); Missing ID => HTTP ${missingRes.status} ("${missingBody.error}")`;
    });

    await runCase("T14", "Full SQL CRUD flow as Admin (POST -> GET -> PATCH -> DELETE -> 404)", async () => {
      const invalidCreate = await fetch(`${baseUrl}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ title: "", category: "Reading" })
      });
      assert.equal(invalidCreate.status, 400);

      const createRes = await fetch(`${baseUrl}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          title: "Audio Flashcards",
          category: "Audio Support",
          description: "Spoken flashcards for phonics practice."
        })
      });
      const created = await createRes.json();
      assert.equal(createRes.status, 201);
      assert.ok(created.id);
      assert.ok(created.created_by);
      createdItemId = created.id;

      const getRes = await fetch(`${baseUrl}/items/${createdItemId}`);
      const fetched = await getRes.json();
      assert.equal(getRes.status, 200);
      assert.equal(fetched.title, "Audio Flashcards");

      const patchRes = await fetch(`${baseUrl}/items/${createdItemId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          title: "Audio Flashcards (Updated)",
          description: "Spoken flashcards with adjustable playback speed."
        })
      });
      const updated = await patchRes.json();
      assert.equal(patchRes.status, 200);
      assert.equal(updated.title, "Audio Flashcards (Updated)");

      const deleteRes = await fetch(`${baseUrl}/items/${createdItemId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(deleteRes.status, 204);

      const afterDelete = await fetch(`${baseUrl}/items/${createdItemId}`);
      assert.equal(afterDelete.status, 404);

      return `POST 400 (invalid) -> POST 201 (id=${createdItemId}) -> GET 200 -> PATCH 200 -> DELETE 204 -> GET 404`;
    });

    // T15 and T16 use mockFetch and mockSimplifier to test handlers without external network or model weights.
    await runCase("T15", "External Dictionary API audio lookup via mockFetch (GET /api/dictionary/apple)", async () => {
      const res = await fetch(`${baseUrl}/dictionary/apple`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.word, "apple");
      assert.ok(body.audioUrl.endsWith("apple-uk.mp3"));
      return `HTTP ${res.status}, audioUrl="${body.audioUrl}"`;
    });

    await runCase("T16", "External Dictionary outage (502) & AI failure (500) via mocks", async () => {
      failExternalDict = true;
      const dictFail = await fetch(`${baseUrl}/dictionary/apple`);
      const dictFailBody = await dictFail.json();
      assert.equal(dictFail.status, 502);
      failExternalDict = false;

      failAiModel = true;
      const aiFail = await fetch(`${baseUrl}/ai/simplify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({
          title: "Test",
          description: "Trigger simulated AI error."
        })
      });
      const aiFailBody = await aiFail.json();
      assert.equal(aiFail.status, 500);
      failAiModel = false;

      return `Dictionary outage => HTTP ${dictFail.status} ("${dictFailBody.error}"); AI failure => HTTP ${aiFail.status} ("${aiFailBody.error}")`;
    });

    await runCase("T17", "Case-insensitive resource search (GET /api/items?search=...)", async () => {
      const res = await fetch(`${baseUrl}/items?search=AUDIO`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(body));
      assert.ok(body.length >= 1);
      assert.ok(
        body.every(
          (item) =>
            item.title.toLowerCase().includes("audio") ||
            item.description.toLowerCase().includes("audio") ||
            item.category.toLowerCase().includes("audio")
        )
      );
      return `HTTP ${res.status}, matched ${body.length} item(s) for search="AUDIO"`;
    });

    await runCase("T18", "Case-insensitive category filter (GET /api/items?category=...)", async () => {
      const res = await fetch(`${baseUrl}/items?category=${encodeURIComponent("reading tools")}`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(body));
      assert.ok(body.length >= 1);
      assert.ok(body.every((item) => item.category.toLowerCase() === "reading tools"));
      return `HTTP ${res.status}, matched ${body.length} item(s) for category="reading tools"`;
    });

    await runCase("T19", "Combined search + category filter & empty result (GET /api/items)", async () => {
      const combinedRes = await fetch(
        `${baseUrl}/items?search=spacing&category=${encodeURIComponent("Reading Tools")}`
      );
      const combinedBody = await combinedRes.json();
      assert.equal(combinedRes.status, 200);
      assert.ok(combinedBody.length >= 1);
      assert.ok(
        combinedBody.every(
          (item) =>
            item.category.toLowerCase() === "reading tools" &&
            `${item.title} ${item.description} ${item.category}`.toLowerCase().includes("spacing")
        )
      );

      const emptyRes = await fetch(
        `${baseUrl}/items?search=nonexistent_xyz_token_999&category=${encodeURIComponent("Reading Tools")}`
      );
      const emptyBody = await emptyRes.json();
      assert.equal(emptyRes.status, 200);
      assert.deepEqual(emptyBody, []);

      return `Combined => ${combinedBody.length} match(es); No-match query => []`;
    });

    await runCase("T20", "PUT requires all fields (400 on missing) and performs full replacement (200)", async () => {
      const createRes = await fetch(`${baseUrl}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          title: "PUT Test Initial",
          category: "Reading Tools",
          description: "Initial description before PUT."
        })
      });
      const created = await createRes.json();
      assert.equal(createRes.status, 201);

      try {
        const incompletePut = await fetch(`${baseUrl}/items/${created.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            title: "Missing Description and Category"
          })
        });
        const incompleteBody = await incompletePut.json();
        assert.equal(incompletePut.status, 400);
        assert.match(incompleteBody.error, /category|description/i);

        const fullPut = await fetch(`${baseUrl}/items/${created.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            title: "PUT Replaced Title",
            category: "Audio Support",
            description: "Completely replaced description."
          })
        });
        const replaced = await fullPut.json();
        assert.equal(fullPut.status, 200);
        assert.equal(replaced.title, "PUT Replaced Title");
        assert.equal(replaced.category, "Audio Support");
        assert.equal(replaced.description, "Completely replaced description.");

        return `Incomplete PUT => HTTP ${incompletePut.status}; Full PUT => HTTP ${fullPut.status} (all 3 fields replaced)`;
      } finally {
        await fetch(`${baseUrl}/items/${created.id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` }
        });
      }
    });

    await runCase("T21", "Reject array payload and excessive field lengths (400)", async () => {
      const arrayRes = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([])
      });
      assert.equal(arrayRes.status, 400);

      const longDescRes = await fetch(`${baseUrl}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          title: "Long Description Check",
          category: "Reading Tools",
          description: "a".repeat(5001)
        })
      });
      assert.equal(longDescRes.status, 400);

      const longEmail = `${"a".repeat(250)}@test.com`;
      const longEmailRes = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "longemailuser",
          email: longEmail,
          password: "Password123!"
        })
      });
      assert.equal(longEmailRes.status, 400);

      // 73 UTF-8 bytes exceeds the 72-byte bcrypt limit.
      const longPassword = `Aa1${"x".repeat(70)}`;
      const longPwRes = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "longpwuser",
          email: "longpw@test.com",
          password: longPassword
        })
      });
      assert.equal(longPwRes.status, 400);

      return `Array => 400; description>5000 => 400; email>254 => 400; password>72B => 400`;
    });

    await runCase("T22", "Case-insensitive 'bearer' scheme (200) & expired JWT rejected (401)", async () => {
      const lowerRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `bearer ${studentToken}` }
      });
      const lowerBody = await lowerRes.json();
      assert.equal(lowerRes.status, 200);
      assert.equal(lowerBody.user.role, "student");

      const expiredToken = jwt.sign(
        { userId: 1, role: "student" },
        process.env.JWT_SECRET,
        { expiresIn: -10, algorithm: "HS256" }
      );
      const expiredRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${expiredToken}` }
      });
      const expiredBody = await expiredRes.json();
      assert.equal(expiredRes.status, 401);
      assert.match(expiredBody.error, /expired/i);

      return `lowercase bearer => HTTP ${lowerRes.status}; expired JWT => HTTP ${expiredRes.status} ("${expiredBody.error}")`;
    });

    await runCase("T23", "Missing JWT_SECRET returns 500 configuration error instead of 401", async () => {
      const savedSecret = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
      try {
        const res = await fetch(`${baseUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${studentToken}` }
        });
        const body = await res.json();
        assert.equal(res.status, 500);
        assert.match(body.error, /configuration/i);
        return `HTTP ${res.status}, error="${body.error}"`;
      } finally {
        process.env.JWT_SECRET = savedSecret;
      }
    });
  } finally {
    try {
      await pool.query("DELETE FROM users WHERE email = $1", [testEmail]);
    } catch {
      // No-op if test user was not persisted.
    }
    server.close();
    await pool.end();
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log("\n==========================================");
  console.log(`Test Mode: ${dbMode}`);
  console.log(`Summary: ${passed}/${results.length} passed, ${failed} failed`);
  console.log("==========================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
