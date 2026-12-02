// Built-in SQLite (Node 22.13+). No native compile step needed.
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.env.DB_FILE || "portal.db");
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('student','admin')), pw_hash TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS profiles(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  dob TEXT, aadhaar_last4 TEXT, state TEXT, category TEXT, income INTEGER,
  level TEXT, percentage REAL, risk INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS applications(
  id INTEGER PRIMARY KEY, ref TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id),
  scheme_id TEXT NOT NULL, stage INTEGER DEFAULT 0, risk INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, scheme_id));
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, detail TEXT,
  at TEXT DEFAULT CURRENT_TIMESTAMP);
`);
module.exports = db;
