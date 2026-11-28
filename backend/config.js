const path = require("path");

// Everything that must survive a container rebuild lives under DATA_DIR,
// which docker-compose mounts as a volume (./backend/data -> /app/data).
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));

module.exports = {
  PORT: parseInt(process.env.PORT, 10) || 3001,
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, "data.db"),
  UPLOAD_DIR: path.join(DATA_DIR, "uploads"),
  BACKUP_DIR: path.join(DATA_DIR, "backups"),
  // Old builds stored photos inside the image at /app/uploads (lost on rebuild).
  LEGACY_UPLOAD_DIR: path.join(__dirname, "uploads"),
  LOCATIONS_FILE: path.join(__dirname, "locations.json"),
  BACKUPS_TO_KEEP: parseInt(process.env.BACKUPS_TO_KEEP, 10) || 10,
  // Optional: if unset, a random secret is generated once and saved in DATA_DIR.
  SESSION_SECRET: process.env.SESSION_SECRET || null,
  SESSION_DAYS: parseInt(process.env.SESSION_DAYS, 10) || 30,
  RATE_LIMIT_PER_MIN: parseInt(process.env.RATE_LIMIT_PER_MIN, 10) || 300,
  MAX_UPLOAD_MB: parseInt(process.env.MAX_UPLOAD_MB, 10) || 8,
};
