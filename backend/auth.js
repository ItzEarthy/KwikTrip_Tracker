// Session handling: a signed token in an httpOnly cookie.
// The token carries the user id plus a fingerprint of the password hash, so
// changing a password signs out every other session for that user.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const config = require("./config");

const COOKIE = "kt_session";

function loadSecret() {
  if (config.SESSION_SECRET) return config.SESSION_SECRET;
  const file = path.join(config.DATA_DIR, "session.secret");
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const secret = crypto.randomBytes(48).toString("hex");
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");

function createAuth(db) {
  const secret = loadSecret();
  const sign = (data) => crypto.createHmac("sha256", secret).update(data).digest("base64url");
  const fingerprint = (hash) => crypto.createHash("sha256").update(String(hash)).digest("hex").slice(0, 16);

  function issueToken(user) {
    const now = Math.floor(Date.now() / 1000);
    const payload = b64url(
      JSON.stringify({ uid: user.id, pf: fingerprint(user.password), iat: now, exp: now + config.SESSION_DAYS * 86400 })
    );
    return `${payload}.${sign(payload)}`;
  }

  function readToken(token) {
    if (!token || typeof token !== "string" || !token.includes(".")) return null;
    const [payload, sig] = token.split(".");
    const expected = sign(payload);
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    let data;
    try {
      data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    const user = db.prepare("SELECT id, username, nickname, password, isAdmin FROM users WHERE id = ?").get(data.uid);
    if (!user || fingerprint(user.password) !== data.pf) return null;
    return user;
  }

  function getCookie(req, name) {
    const header = req.headers.cookie || "";
    for (const part of header.split(";")) {
      const idx = part.indexOf("=");
      if (idx > -1 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
    }
    return null;
  }

  function setSessionCookie(req, res, user) {
    res.cookie(COOKIE, issueToken(user), {
      httpOnly: true,
      sameSite: "lax",
      secure: req.secure,
      maxAge: config.SESSION_DAYS * 86400 * 1000,
      path: "/",
    });
  }

  function clearSessionCookie(res) {
    res.clearCookie(COOKIE, { path: "/" });
  }

  // Attaches req.user (fresh from the DB) when a valid session exists.
  function attachUser(req, res, next) {
    let token = getCookie(req, COOKIE);
    const authHeader = req.headers.authorization || "";
    if (!token && authHeader.startsWith("Bearer ")) token = authHeader.slice(7);
    const user = readToken(token);
    if (user) {
      req.user = { id: user.id, username: user.username, nickname: user.nickname, isAdmin: user.isAdmin === 1 };
    }
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Please log in." });
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Please log in." });
    if (!req.user.isAdmin) return res.status(403).json({ error: "Admin access required." });
    next();
  }

  return { setSessionCookie, clearSessionCookie, attachUser, requireAuth, requireAdmin };
}

// Very small in-memory limiter for login/register attempts.
function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    const entry = hits.get(key) || { count: 0, reset: now + windowMs };
    if (now > entry.reset) {
      entry.count = 0;
      entry.reset = now + windowMs;
    }
    entry.count++;
    hits.set(key, entry);
    if (entry.count > max) {
      return res.status(429).json({ error: "Too many attempts. Please wait a few minutes and try again." });
    }
    next();
  };
}

module.exports = { createAuth, createRateLimiter };
