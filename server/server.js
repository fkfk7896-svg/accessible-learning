const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const { getPool, initDb, SALT_ROUNDS } = require("./db");
const {
  getJwtSecret,
  signAccessToken,
  authenticateToken,
  authorizeRole
} = require("./middleware/auth");
const {
  parsePositiveIntId,
  validateRegisterInput,
  validateLoginInput,
  validateCreateResource,
  validateUpdateResource,
  validateReplaceResource
} = require("./validators");

const LOCALHOST_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function buildCorsOptions() {
  const rawAllowed = process.env.ALLOWED_ORIGIN || "";
  const allowedOrigins = rawAllowed
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const isProduction =
    process.env.NODE_ENV === "production" || process.env.RENDER === "true";

  if (isProduction && allowedOrigins.length === 0) {
    console.warn(
      "[CORS] WARNING: ALLOWED_ORIGIN is not set in production. " +
        "Set ALLOWED_ORIGIN (comma-separated frontend URLs, e.g. https://accessible-learning-one.vercel.app) " +
        "in your Render environment variables."
    );
  }

  return {
    origin(origin, callback) {
      // Allow non-browser requests (curl, Postman, tests) without an Origin header.
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.replace(/\/+$/, "");

      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      if (LOCALHOST_ORIGIN_REGEX.test(normalizedOrigin)) {
        return callback(null, true);
      }

      return callback(null, false);
    }
  };
}

let simplifierPipeline = null;

const SIMPLE_WORD_MAP = [
  [/\beducational\b/gi, "learning"],
  [/\binformation\b/gi, "facts"],
  [/\bcomfortable\b/gi, "easy"],
  [/\bstructured\b/gi, "clear"],
  [/\bcomprehension\b/gi, "understanding"],
  [/\beffectively\b/gi, "well"],
  [/\bconvert\b/gi, "turn"],
  [/\butilize\b/gi, "use"],
  [/\bdifficult\b/gi, "hard"],
  [/\bmanageable\b/gi, "easy to handle"],
  [/\badditional\b/gi, "more"],
  [/\bapproximately\b/gi, "about"]
];

function simplifyEasyRead(title, description) {
  let text = String(description || "").trim();
  for (const [pattern, replacement] of SIMPLE_WORD_MAP) {
    text = text.replace(pattern, replacement);
  }

  const parts = text
    .split(/(?<=[.!?])\s+|,\s+(?=[a-zA-Z]{4,})/)
    .map((part) => part.trim().replace(/^[a-z]/, (c) => c.toUpperCase()))
    .filter(Boolean)
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`));

  const prefix = title ? `${title.trim()}: ` : "";
  return `${prefix}${parts.join(" ")}`.trim();
}

async function callHuggingFaceInference(prompt) {
  const token = process.env.HF_TOKEN;
  if (!token || token.trim() === "") {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(
      "https://router.huggingface.co/hf-inference/models/google/flan-t5-base",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ inputs: prompt }),
        signal: controller.signal
      }
    );

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    const generated = Array.isArray(data)
      ? data[0]?.generated_text
      : data?.generated_text;
    return typeof generated === "string" && generated.trim()
      ? generated.trim()
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function defaultSimplifier(prompt, meta = {}) {
  const hfText = await callHuggingFaceInference(prompt);
  if (hfText) {
    return {
      simplifiedText: hfText,
      model: "google/flan-t5-base (Hugging Face Inference)"
    };
  }

  // Render free tier (512 MB RAM) skips local ONNX weights to avoid OOM 502 errors.
  if (process.env.RENDER === "true") {
    return {
      simplifiedText: simplifyEasyRead(meta.title, meta.description),
      model: "Easy-Read Simplifier (Render 512MB safe mode)"
    };
  }

  try {
    if (!simplifierPipeline) {
      const { pipeline } = await import("@huggingface/transformers");
      simplifierPipeline = await pipeline(
        "text2text-generation",
        "Xenova/flan-t5-small",
        { dtype: "q8" }
      );
    }
    const output = await simplifierPipeline(prompt, {
      max_new_tokens: 60,
      do_sample: false
    });
    const text = output?.[0]?.generated_text?.trim() || "";
    if (text) {
      return {
        simplifiedText: text,
        model: "Xenova/flan-t5-small (Transformers.js)"
      };
    }
  } catch (err) {
    console.warn("Local Transformers.js fallback triggered:", err.message);
  }

  return {
    simplifiedText: simplifyEasyRead(meta.title, meta.description),
    model: "Easy-Read Simplifier (Fallback)"
  };
}

function createApp(options = {}) {
  const db = options.db || getPool();
  const fetchFn = options.fetchFn || global.fetch;
  const runSimplifier = options.runSimplifier || defaultSimplifier;

  const app = express();
  app.use(cors(buildCorsOptions()));
  app.use(express.json());
  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
  });
  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Invalid JSON payload." });
    }
    return next(err);
  });

  app.get("/api/status", async (req, res) => {
    try {
      await db.query("SELECT 1");
      return res.status(200).json({ status: "ok", database: "connected" });
    } catch (err) {
      console.error("Database status check failed:", err);
      return res.status(503).json({
        status: "degraded",
        database: "disconnected",
        error: "Database connection unavailable."
      });
    }
  });

  app.post("/api/auth/register", async (req, res) => {
    const { error, data } = validateRegisterInput(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    try {
      const existing = await db.query(
        "SELECT id, username, email FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2) LIMIT 1",
        [data.email, data.username]
      );

      if (existing.rows.length > 0) {
        const conflictField =
          existing.rows[0].email.toLowerCase() === data.email
            ? "Email"
            : "Username";
        return res.status(409).json({
          error: `${conflictField} is already registered.`
        });
      }

      const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
      const result = await db.query(
        `INSERT INTO users (username, email, password_hash, role)
         VALUES ($1, $2, $3, 'student')
         RETURNING id, username, email, role, created_at`,
        [data.username, data.email, passwordHash]
      );

      const user = result.rows[0];
      const token = signAccessToken(user);

      return res.status(201).json({
        token,
        user
      });
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({
          error: "Email or username is already registered."
        });
      }
      console.error("Register error:", err);
      return res.status(500).json({ error: "Failed to register user." });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const { error, data } = validateLoginInput(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    try {
      const result = await db.query(
        `SELECT id, username, email, password_hash, role, created_at
         FROM users
         WHERE LOWER(email) = LOWER($1)
         LIMIT 1`,
        [data.email]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const userRow = result.rows[0];
      const passwordMatches = await bcrypt.compare(
        data.password,
        userRow.password_hash
      );

      if (!passwordMatches) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const user = {
        id: userRow.id,
        username: userRow.username,
        email: userRow.email,
        role: userRow.role,
        created_at: userRow.created_at
      };

      const token = signAccessToken(user);

      return res.status(200).json({
        token,
        user
      });
    } catch (err) {
      console.error("Login error:", err);
      return res.status(500).json({ error: "Failed to log in." });
    }
  });

  app.get("/api/auth/me", authenticateToken, async (req, res) => {
    try {
      const result = await db.query(
        `SELECT id, username, email, role, created_at
         FROM users
         WHERE id = $1
         LIMIT 1`,
        [req.user.userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "User not found." });
      }

      return res.status(200).json({ user: result.rows[0] });
    } catch (err) {
      console.error("Fetch profile error:", err);
      return res.status(500).json({ error: "Failed to load user profile." });
    }
  });

  app.get("/api/items", async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";

    try {
      const conditions = [];
      const values = [];

      if (search) {
        values.push(`%${search}%`);
        const idx = values.length;
        conditions.push(
          `(r.title ILIKE $${idx} OR r.description ILIKE $${idx} OR r.category ILIKE $${idx})`
        );
      }

      if (category && category.toLowerCase() !== "all") {
        values.push(category);
        conditions.push(`LOWER(r.category) = LOWER($${values.length})`);
      }

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const result = await db.query(
        `SELECT r.id, r.title, r.category, r.description, r.created_by, r.created_at,
                u.username AS author_username
         FROM resources r
         LEFT JOIN users u ON r.created_by = u.id
         ${whereClause}
         ORDER BY r.id ASC`,
        values
      );
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("GET /api/items error:", err);
      return res.status(500).json({ error: "Failed to fetch learning resources." });
    }
  });

  app.get("/api/items/:id", async (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid resource ID." });
    }

    try {
      const result = await db.query(
        `SELECT r.id, r.title, r.category, r.description, r.created_by, r.created_at,
                u.username AS author_username
         FROM resources r
         LEFT JOIN users u ON r.created_by = u.id
         WHERE r.id = $1`,
        [id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Item not found" });
      }

      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error("GET /api/items/:id error:", err);
      return res.status(500).json({ error: "Failed to fetch learning resource." });
    }
  });

  app.post(
    "/api/items",
    authenticateToken,
    authorizeRole("admin"),
    async (req, res) => {
      const { error, data } = validateCreateResource(req.body);
      if (error) {
        return res.status(400).json({ error });
      }

      try {
        const result = await db.query(
          `INSERT INTO resources (title, category, description, created_by)
           VALUES ($1, $2, $3, $4)
           RETURNING id, title, category, description, created_by, created_at`,
          [data.title, data.category, data.description, req.user.userId]
        );
        return res.status(201).json(result.rows[0]);
      } catch (err) {
        console.error("POST /api/items error:", err);
        return res.status(500).json({ error: "Failed to create learning resource." });
      }
    }
  );

  const handlePatchResource = async (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid resource ID." });
    }

    const { error, updates } = validateUpdateResource(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    try {
      const setClauses = [];
      const values = [];
      let paramIndex = 1;

      if (updates.title !== undefined) {
        setClauses.push(`title = $${paramIndex++}`);
        values.push(updates.title);
      }
      if (updates.category !== undefined) {
        setClauses.push(`category = $${paramIndex++}`);
        values.push(updates.category);
      }
      if (updates.description !== undefined) {
        setClauses.push(`description = $${paramIndex++}`);
        values.push(updates.description);
      }

      values.push(id);

      const result = await db.query(
        `UPDATE resources
         SET ${setClauses.join(", ")}
         WHERE id = $${paramIndex}
         RETURNING id, title, category, description, created_by, created_at`,
        values
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Item not found" });
      }

      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error("PATCH /api/items/:id error:", err);
      return res.status(500).json({ error: "Failed to update learning resource." });
    }
  };

  const handleReplaceResource = async (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid resource ID." });
    }

    const { error, data } = validateReplaceResource(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    try {
      const result = await db.query(
        `UPDATE resources
         SET title = $1, category = $2, description = $3
         WHERE id = $4
         RETURNING id, title, category, description, created_by, created_at`,
        [data.title, data.category, data.description, id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Item not found" });
      }

      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error("PUT /api/items/:id error:", err);
      return res.status(500).json({ error: "Failed to replace learning resource." });
    }
  };

  app.patch(
    "/api/items/:id",
    authenticateToken,
    authorizeRole("admin"),
    handlePatchResource
  );

  app.put(
    "/api/items/:id",
    authenticateToken,
    authorizeRole("admin"),
    handleReplaceResource
  );

  app.delete(
    "/api/items/:id",
    authenticateToken,
    authorizeRole("admin"),
    async (req, res) => {
      const id = parsePositiveIntId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid resource ID." });
      }

      try {
        const result = await db.query(
          "DELETE FROM resources WHERE id = $1 RETURNING id",
          [id]
        );

        if (result.rows.length === 0) {
          return res.status(404).json({ error: "Item not found" });
        }

        return res.status(204).send();
      } catch (err) {
        console.error("DELETE /api/items/:id error:", err);
        return res.status(500).json({ error: "Failed to delete learning resource." });
      }
    }
  );

  const POS_MAP = {
    n: "noun",
    v: "verb",
    adj: "adjective",
    adv: "adverb"
  };

  app.get("/api/dictionary/:word", async (req, res) => {
    const word = req.params.word.trim().toLowerCase();

    if (!word || !/^[a-z-]+$/.test(word)) {
      return res.status(400).json({ error: "Please enter a valid English word." });
    }

    try {
      const response = await fetchFn(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
        {
          headers: {
            Accept: "application/json",
            "User-Agent": "AccessibleLearningApp/1.0"
          }
        }
      );

      if (response.status === 404) {
        return res.status(404).json({ error: `Word "${word}" not found in dictionary.` });
      }

      if (response.ok) {
        const data = await response.json();
        const entry = data[0];
        const firstMeaning = entry.meanings?.[0];
        const firstDef = firstMeaning?.definitions?.[0];
        const audioEntry = entry.phonetics?.find(
          (p) => p.audio && p.audio.trim() !== ""
        );
        const phoneticEntry = entry.phonetics?.find(
          (p) => p.text && p.text.trim() !== ""
        );

        return res.status(200).json({
          word: entry.word,
          phonetic: entry.phonetic || audioEntry?.text || phoneticEntry?.text || "",
          audioUrl: audioEntry?.audio || "",
          partOfSpeech: firstMeaning?.partOfSpeech || "",
          definition: firstDef?.definition || "No definition available.",
          example: firstDef?.example || ""
        });
      }

      // Fall back to Datamuse if Free Dictionary API fails or rate-limits cloud IPs.
      const fallbackRes = await fetchFn(
        `https://api.datamuse.com/words?sp=${encodeURIComponent(word)}&md=d&max=1`
      );

      if (!fallbackRes.ok) {
        return res.status(502).json({ error: "Dictionary service is temporarily unavailable." });
      }

      const fallbackData = await fallbackRes.json();
      const match = Array.isArray(fallbackData)
        ? fallbackData.find((item) => item.word?.toLowerCase() === word && Array.isArray(item.defs) && item.defs.length > 0)
        : null;

      if (!match) {
        return res.status(404).json({ error: `Word "${word}" not found in dictionary.` });
      }

      const [rawPos, ...rest] = match.defs[0].split("\t");
      const definitionText = rest.join("\t").trim() || match.defs[0].trim();

      return res.status(200).json({
        word: match.word,
        phonetic: "",
        audioUrl: "",
        partOfSpeech: POS_MAP[rawPos] || rawPos || "",
        definition: definitionText,
        example: ""
      });
    } catch (err) {
      console.error("Dictionary API error:", err);
      return res.status(502).json({ error: "Failed to fetch word definition." });
    }
  });

  app.post(
    "/api/ai/simplify",
    authenticateToken,
    authorizeRole("student", "admin"),
    async (req, res) => {
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({ error: "Invalid request body." });
      }

      const { title, description } = req.body;

      if (!description || typeof description !== "string" || description.trim() === "") {
        return res
          .status(400)
          .json({ error: "Description text is required for AI simplification." });
      }

      try {
        const prompt = `Rewrite this study note in very simple, short words so it is easy to read: ${
          title ? title + ". " : ""
        }${description.trim()}`;

        const result = await runSimplifier(prompt, { title, description });
        const simplifiedText =
          typeof result === "string"
            ? result.trim()
            : result?.simplifiedText?.trim() || "";
        const model =
          typeof result === "object" && result?.model
            ? result.model
            : "Xenova/flan-t5-small (Transformers.js)";

        if (!simplifiedText) {
          return res.status(502).json({ error: "AI returned an empty response." });
        }

        return res.status(200).json({
          simplifiedText,
          model
        });
      } catch (err) {
        console.error("Transformers.js AI error:", err);
        return res.status(500).json({ error: "Failed to run AI simplification." });
      }
    }
  );

  app.use("/api", (req, res) => {
    return res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    console.error("Unhandled server error:", err);
    return res.status(500).json({ error: "Internal server error." });
  });

  return app;
}

async function startServer() {
  const PORT = process.env.PORT || 5000;
  try {
    getJwtSecret();
    const pool = getPool();
    await initDb(pool);
    const app = createApp({ db: pool });
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
