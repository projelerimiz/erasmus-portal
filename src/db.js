const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./auth');

const TABLES_WITH_SERIAL_ID = new Set([
  'countries',
  'schools',
  'users',
  'students',
  'activities',
  'activity_comments',
  'categories',
]);

function convertPlaceholdersToPg(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function maybeAddReturningId(sql) {
  const trimmed = sql.trim();
  const match = trimmed.match(/^INSERT\s+INTO\s+([a-zA-Z0-9_]+)/i);
  if (!match) return { sql: trimmed, hasReturning: false };
  const table = match[1].toLowerCase();
  if (!TABLES_WITH_SERIAL_ID.has(table) || /\bRETURNING\b/i.test(trimmed)) {
    return { sql: trimmed, hasReturning: false };
  }
  return { sql: `${trimmed} RETURNING id`, hasReturning: true };
}

function createSqliteAdapter(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec('PRAGMA journal_mode = WAL;');
  raw.exec('PRAGMA busy_timeout = 5000;');

  return {
    dialect: 'sqlite',
    location: dbPath,
    async exec(sql) {
      raw.exec(sql);
    },
    async query(sql, params = []) {
      return raw.prepare(sql).all(...params);
    },
    async get(sql, params = []) {
      const row = raw.prepare(sql).get(...params);
      return row === undefined ? null : row;
    },
    async run(sql, params = []) {
      const info = raw.prepare(sql).run(...params);
      return {
        changes: Number(info.changes || 0),
        lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
      };
    },
    async close() {
      raw.close();
    },
  };
}

function createPostgresAdapter(connectionString) {
  const pg = require('pg');
  // Parse PostgreSQL BIGINT (COUNT(*)) as JS integer
  pg.types.setTypeParser(20, (val) => parseInt(val, 10));

  const useSsl =
    !connectionString.includes('localhost') &&
    !connectionString.includes('127.0.0.1') &&
    !connectionString.includes('sslmode=disable');

  const pool = new pg.Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  return {
    dialect: 'postgres',
    location: 'Supabase / PostgreSQL (DATABASE_URL)',
    async exec(sql) {
      await pool.query(sql);
    },
    async query(sql, params = []) {
      const res = await pool.query(convertPlaceholdersToPg(sql), params);
      return res.rows;
    },
    async get(sql, params = []) {
      const res = await pool.query(convertPlaceholdersToPg(sql), params);
      return res.rows[0] || null;
    },
    async run(sql, params = []) {
      const { sql: withReturning, hasReturning } = maybeAddReturningId(sql);
      const res = await pool.query(convertPlaceholdersToPg(withReturning), params);
      return {
        changes: Number(res.rowCount || 0),
        lastInsertRowid:
          hasReturning && res.rows[0] && res.rows[0].id !== undefined
            ? Number(res.rows[0].id)
            : null,
      };
    },
    async close() {
      await pool.end();
    },
  };
}

const SQLITE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS countries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL,
    flag_emoji TEXT NOT NULL,
    capital TEXT NOT NULL,
    language TEXT NOT NULL,
    population TEXT DEFAULT '',
    summary TEXT NOT NULL,
    culture_notes TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS schools (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id INTEGER NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    coordinator_name TEXT DEFAULT '',
    student_count INTEGER DEFAULT 0,
    founded_year INTEGER,
    website TEXT DEFAULT '',
    description TEXT NOT NULL,
    image_url TEXT DEFAULT '',
    created_by INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    email TEXT UNIQUE,
    password_hash TEXT,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'teacher')),
    auth_provider TEXT NOT NULL DEFAULT 'local' CHECK(auth_provider IN ('local', 'google')),
    google_sub TEXT UNIQUE,
    avatar_url TEXT DEFAULT '',
    school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
    bio TEXT DEFAULT '',
    is_approved INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    grade TEXT NOT NULL,
    age INTEGER,
    hobbies TEXT DEFAULT '',
    languages TEXT DEFAULT '',
    bio TEXT NOT NULL,
    erasmus_quote TEXT DEFAULT '',
    photo_url TEXT DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    event_date TEXT NOT NULL,
    location TEXT DEFAULT '',
    summary TEXT NOT NULL,
    content TEXT NOT NULL,
    image_url TEXT DEFAULT '',
    video_url TEXT DEFAULT '',
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS activity_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    data_base64 TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name_tr TEXT NOT NULL UNIQUE,
    name_en TEXT NOT NULL,
    icon TEXT DEFAULT '✨',
    color TEXT DEFAULT '#1d4ed8',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`;

const POSTGRES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS countries (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL,
    flag_emoji TEXT NOT NULL,
    capital TEXT NOT NULL,
    language TEXT NOT NULL,
    population TEXT DEFAULT '',
    summary TEXT NOT NULL,
    culture_notes TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS schools (
    id SERIAL PRIMARY KEY,
    country_id INTEGER NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    coordinator_name TEXT DEFAULT '',
    student_count INTEGER DEFAULT 0,
    founded_year INTEGER,
    website TEXT DEFAULT '',
    description TEXT NOT NULL,
    image_url TEXT DEFAULT '',
    created_by INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE,
    email TEXT UNIQUE,
    password_hash TEXT,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'teacher')),
    auth_provider TEXT NOT NULL DEFAULT 'local' CHECK(auth_provider IN ('local', 'google')),
    google_sub TEXT UNIQUE,
    avatar_url TEXT DEFAULT '',
    school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
    bio TEXT DEFAULT '',
    is_approved INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS students (
    id SERIAL PRIMARY KEY,
    school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    grade TEXT NOT NULL,
    age INTEGER,
    hobbies TEXT DEFAULT '',
    languages TEXT DEFAULT '',
    bio TEXT NOT NULL,
    erasmus_quote TEXT DEFAULT '',
    photo_url TEXT DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS activities (
    id SERIAL PRIMARY KEY,
    school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    event_date TEXT NOT NULL,
    location TEXT DEFAULT '',
    summary TEXT NOT NULL,
    content TEXT NOT NULL,
    image_url TEXT DEFAULT '',
    video_url TEXT DEFAULT '',
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS activity_comments (
    id SERIAL PRIMARY KEY,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    data_base64 TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name_tr TEXT NOT NULL UNIQUE,
    name_en TEXT NOT NULL,
    icon TEXT DEFAULT '✨',
    color TEXT DEFAULT '#1d4ed8',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_schools_country_id ON schools(country_id);
  CREATE INDEX IF NOT EXISTS idx_users_school_id ON users(school_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_students_school_id ON students(school_id);
  CREATE INDEX IF NOT EXISTS idx_students_created_by ON students(created_by);
  CREATE INDEX IF NOT EXISTS idx_activities_school_id ON activities(school_id);
  CREATE INDEX IF NOT EXISTS idx_activities_author_id ON activities(author_id);
  CREATE INDEX IF NOT EXISTS idx_activity_comments_activity_id ON activity_comments(activity_id);

  ALTER TABLE countries ENABLE ROW LEVEL SECURITY;
  ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
  ALTER TABLE users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE students ENABLE ROW LEVEL SECURITY;
  ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
  ALTER TABLE activity_comments ENABLE ROW LEVEL SECURITY;
  ALTER TABLE media_files ENABLE ROW LEVEL SECURITY;
  ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
`;

async function initDatabase(rootDir, customDataDir) {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  let db;

  if (databaseUrl) {
    db = createPostgresAdapter(databaseUrl);
    await db.exec(POSTGRES_SCHEMA);
  } else {
    const dataDir = customDataDir ? path.resolve(customDataDir) : path.join(rootDir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'erasmus.db');
    db = createSqliteAdapter(dbPath);
    await db.exec(SQLITE_SCHEMA);
  }

  await ensureMigrations(db);
  await ensureDefaultCategories(db);
  await ensureAdminAccount(db);
  return db;
}

const DEFAULT_CATEGORIES = [
  ['Hareketlilik', 'Mobility', '✈️', '#1d4ed8'],
  ['Atölye', 'Workshop', '🎨', '#4f46e5'],
  ['Kültürel Etkinlik', 'Cultural Event', '🎭', '#d97706'],
  ['Çevre & Doğa', 'Environment & Nature', '🌿', '#059669'],
  ['Sunum', 'Presentation', '🎤', '#0284c7'],
  ['Duyuru', 'Announcement', '📢', '#475569'],
];

async function ensureDefaultCategories(db) {
  const row = await db.get('SELECT COUNT(*) AS count FROM categories');
  if (Number(row.count) > 0) return;
  for (const [nameTr, nameEn, icon, color] of DEFAULT_CATEGORIES) {
    await db.run(
      'INSERT INTO categories (name_tr, name_en, icon, color) VALUES (?, ?, ?, ?)',
      [nameTr, nameEn, icon, color]
    );
  }
}

async function ensureMigrations(db) {
  if (db.dialect === 'postgres') {
    await db.exec("ALTER TABLE activities ADD COLUMN IF NOT EXISTS video_url TEXT DEFAULT '';");
  } else {
    const cols = await db.query('PRAGMA table_info(activities)');
    if (!cols.some((col) => col.name === 'video_url')) {
      await db.exec("ALTER TABLE activities ADD COLUMN video_url TEXT DEFAULT '';");
    }
  }
}

async function ensureAdminAccount(db) {
  const existingAdmin = await db.get(
    "SELECT id FROM users WHERE role = 'admin' AND username = 'admin'"
  );
  if (!existingAdmin) {
    await db.run(
      `INSERT INTO users (username, email, password_hash, full_name, role, auth_provider, is_approved)
       VALUES (?, ?, ?, ?, 'admin', 'local', 1)`,
      ['admin', 'admin@erasmusportal.local', hashPassword('silifke1'), 'Admin']
    );
  }
}

module.exports = { initDatabase, convertPlaceholdersToPg };
