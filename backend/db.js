// Database setup.
//
// Data-safety rules for this file:
//   * Never DROP or rewrite existing tables/columns. Changes are additive only
//     (CREATE ... IF NOT EXISTS, ADD COLUMN, CREATE INDEX).
//   * A copy of data.db is written to DATA_DIR/backups on every startup,
//     before any migration runs.
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const config = require("./config");

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function backupOnStartup(db) {
  ensureDir(config.BACKUP_DIR);
  const hasData = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n > 0;
  if (!hasData) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(config.BACKUP_DIR, `data-${stamp}.db`);
  fs.writeFileSync(target, db.serialize());
  console.log(`💾 Startup backup written: ${target}`);

  // Keep only the newest N startup backups.
  const old = fs
    .readdirSync(config.BACKUP_DIR)
    .filter((f) => /^data-.*\.db$/.test(f))
    .sort()
    .reverse()
    .slice(config.BACKUPS_TO_KEEP);
  old.forEach((f) => fs.unlinkSync(path.join(config.BACKUP_DIR, f)));
}

function createTables(db) {
  // These match the schema already in production; IF NOT EXISTS makes them no-ops there.
  db.exec(`
    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId TEXT NOT NULL,
      storeNumber TEXT NOT NULL,
      visitDate TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      nickname TEXT
    );

    -- Legacy: the old app silently logged every user's GPS here. Nothing writes to
    -- it any more; rows are kept until each user clears their own history.
    CREATE TABLE IF NOT EXISTS user_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      friendId INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requestedAt TEXT NOT NULL,
      UNIQUE(userId, friendId)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitId INTEGER NOT NULL,
      userId INTEGER NOT NULL,
      storeNumber TEXT NOT NULL,
      comment TEXT,
      ratingOverall INTEGER CHECK(ratingOverall IS NULL OR (ratingOverall >= 1 AND ratingOverall <= 5)),
      ratingClean INTEGER CHECK(ratingClean IS NULL OR (ratingClean >= 1 AND ratingClean <= 5)),
      ratingStaff INTEGER CHECK(ratingStaff IS NULL OR (ratingStaff >= 1 AND ratingStaff <= 5)),
      ratingHotspot INTEGER CHECK(ratingHotspot IS NULL OR (ratingHotspot >= 1 AND ratingHotspot <= 5)),
      ratingBathroom INTEGER CHECK(ratingBathroom IS NULL OR (ratingBathroom >= 1 AND ratingBathroom <= 5)),
      ratingVibe INTEGER CHECK(ratingVibe IS NULL OR (ratingVibe >= 1 AND ratingVibe <= 5)),
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (visitId) REFERENCES visits(id) ON DELETE CASCADE,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(visitId)
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reviewId INTEGER NOT NULL,
      filePath TEXT NOT NULL,
      uploadedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (reviewId) REFERENCES reviews(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL
    );
  `);

  const userCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
  if (!userCols.includes("isAdmin")) {
    db.exec("ALTER TABLE users ADD COLUMN isAdmin INTEGER DEFAULT 0");
  }
}

// Numbered, additive migrations tracked with PRAGMA user_version.
const MIGRATIONS = [
  // 1: indexes for the common lookups
  (db) => {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_visits_user ON visits(userId);
      CREATE INDEX IF NOT EXISTS idx_visits_store ON visits(storeNumber);
      CREATE INDEX IF NOT EXISTS idx_reviews_store ON reviews(storeNumber);
      CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews(userId);
      CREATE INDEX IF NOT EXISTS idx_photos_review ON photos(reviewId);
      CREATE INDEX IF NOT EXISTS idx_friends_friend ON friends(friendId);
    `);
  },
  // 2: per-user session version, bumped on password change to sign out other devices
  (db) => {
    const cols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
    if (!cols.includes("sessionVersion")) db.exec("ALTER TABLE users ADD COLUMN sessionVersion INTEGER NOT NULL DEFAULT 0");
  },
];

function runMigrations(db) {
  const current = db.pragma("user_version", { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      MIGRATIONS[v](db);
      db.pragma(`user_version = ${v + 1}`);
    })();
    console.log(`🛠️ Applied migration ${v + 1}`);
  }
}

function seedDefaults(db) {
  const setDefault = db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)");
  setDefault.run("max_photos", "3");
  setDefault.run("allow_photos", "1");

  // Only create the bootstrap admin on a brand-new, empty database.
  // (The old code re-created admin/admin whenever no user was literally named "admin".)
  const userCount = db.prepare("SELECT count(*) AS n FROM users").get().n;
  if (userCount === 0) {
    db.prepare("INSERT INTO users (username, password, nickname, isAdmin) VALUES (?, ?, ?, 1)").run(
      "admin",
      bcrypt.hashSync("admin", 10),
      "Admin"
    );
    console.log("✅ Created bootstrap admin (admin / admin) - you will be asked to change it on first login.");
  }
}

function migrateLegacyUploads() {
  ensureDir(config.UPLOAD_DIR);
  if (!fs.existsSync(config.LEGACY_UPLOAD_DIR)) return;
  let copied = 0;
  for (const f of fs.readdirSync(config.LEGACY_UPLOAD_DIR)) {
    const dest = path.join(config.UPLOAD_DIR, f);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(path.join(config.LEGACY_UPLOAD_DIR, f), dest);
      copied++;
    }
  }
  if (copied) console.log(`📸 Copied ${copied} photo(s) from legacy upload folder into ${config.UPLOAD_DIR}`);
}

function openDatabase(file = config.DB_FILE) {
  ensureDir(path.dirname(file));
  const db = new Database(file);
  db.pragma("busy_timeout = 5000");
  backupOnStartup(db);
  createTables(db);
  runMigrations(db);
  seedDefaults(db);
  migrateLegacyUploads();
  return db;
}

module.exports = { openDatabase };
