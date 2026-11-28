const fs = require("fs");
const express = require("express");
const config = require("./config");
const { openDatabase } = require("./db");
const { createAuth } = require("./auth");
const { createRouter } = require("./routes");

function createApp({ db, locations }) {
  const app = express();
  // Behind nginx (and possibly a tunnel): trust X-Forwarded-* so req.secure / req.ip are right.
  app.set("trust proxy", process.env.TRUST_PROXY || "loopback, uniquelocal");
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  const auth = createAuth(db);
  app.use(auth.attachUser);
  app.use("/api", createRouter({ db, auth, locations }));

  app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.name === "MulterError" ? 400 : 500);
    if (status >= 500) console.error("Unhandled error:", err);
    let message = err.message || "Internal server error";
    if (err.code === "LIMIT_FILE_SIZE") message = `Each photo must be under ${config.MAX_UPLOAD_MB} MB.`;
    res.status(status).json({ error: message });
  });

  return app;
}

if (require.main === module) {
  const db = openDatabase();
  const locations = JSON.parse(fs.readFileSync(config.LOCATIONS_FILE, "utf8"));
  createApp({ db, locations }).listen(config.PORT, "0.0.0.0", () => {
    console.log(`🚀 API listening on port ${config.PORT} (data: ${config.DATA_DIR})`);
  });
}

module.exports = { createApp };
