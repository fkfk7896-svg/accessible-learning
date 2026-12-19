const { Pool } = require("pg");
const bcrypt = require("bcrypt");

const SALT_ROUNDS = 10;

const INITIAL_RESOURCES = [
  {
    title: "Dyslexia-Friendly Reading Guide",
    category: "Reading Tools",
    description:
      "Tips on spacing, font size, and contrast for comfortable reading."
  },
  {
    title: "Text-to-Speech Audio Helper",
    category: "Audio Support",
    description:
      "Convert study notes into clear, paced audio lessons."
  },
  {
    title: "Simplified Study Notes",
    category: "Learning Materials",
    description:
      "Structured summaries broken into short, easy-to-scan blocks."
  }
];

function shouldUseSsl(connectionString) {
  if (process.env.DB_SSL === "false") {
    return false;
  }
  if (process.env.DB_SSL === "true") {
    return true;
  }
  if (!connectionString) {
    return false;
  }
  if (/sslmode=(require|verify-ca|verify-full)/i.test(connectionString)) {
    return true;
  }
  const isLocal = /@(localhost|127\.0\.0\.1|::1)(:|\/|$)/i.test(connectionString);
  return !isLocal;
}

function shouldRejectUnauthorizedSsl() {
  const raw = (process.env.DATABASE_SSL_REJECT_UNAUTHORIZED || "").trim().toLowerCase();
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  // Default to false for Render/Neon compatibility; set true when CA verification is configured.
  return false;
}

function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Configure PostgreSQL connection string in server/.env"
    );
  }

  const useSsl = shouldUseSsl(connectionString);
  const rejectUnauthorized = shouldRejectUnauthorizedSsl();

  return new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized } : false
  });
}

let defaultPool = null;

function getPool() {
  if (!defaultPool) {
    defaultPool = createPool();
  }
  return defaultPool;
}

async function initDb(pool = getPool()) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'student',
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS resources (
      id SERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL DEFAULT 'General',
      description TEXT NOT NULL DEFAULT 'No description provided.',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  const userCountResult = await pool.query("SELECT COUNT(*)::int AS count FROM users");
  const userCount = Number(userCountResult.rows[0]?.count || 0);

  let adminId;

  // Demo accounts for academic deployment; disable auto-seeding in production.
  if (userCount === 0) {
    const adminHash = await bcrypt.hash("Admin123!", SALT_ROUNDS);
    const studentHash = await bcrypt.hash("Student123!", SALT_ROUNDS);

    const adminInsert = await pool.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      ["admin", "admin@test.com", adminHash, "admin"]
    );
    adminId = adminInsert.rows[0].id;

    await pool.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, $4)`,
      ["student", "student@test.com", studentHash, "student"]
    );

    console.log("Seeded default users: admin@test.com (admin) and student@test.com (student)");
  } else {
    const adminResult = await pool.query(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1"
    );
    adminId = adminResult.rows[0]?.id || null;
  }

  const resourceCountResult = await pool.query(
    "SELECT COUNT(*)::int AS count FROM resources"
  );
  const resourceCount = Number(resourceCountResult.rows[0]?.count || 0);

  if (resourceCount === 0) {
    for (const resource of INITIAL_RESOURCES) {
      await pool.query(
        `INSERT INTO resources (title, category, description, created_by)
         VALUES ($1, $2, $3, $4)`,
        [resource.title, resource.category, resource.description, adminId]
      );
    }
    console.log("Seeded initial learning resources into PostgreSQL.");
  }

  return pool;
}

module.exports = {
  SALT_ROUNDS,
  INITIAL_RESOURCES,
  shouldUseSsl,
  shouldRejectUnauthorizedSsl,
  createPool,
  getPool,
  initDb
};
