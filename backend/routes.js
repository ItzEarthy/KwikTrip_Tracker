const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const config = require("./config");
const { rateLimit } = require("express-rate-limit");

const RATING_FIELDS = ["Overall", "Clean", "Staff", "Hotspot", "Bathroom", "Vibe"];
const IMAGE_TYPES = { "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp" };
const SAFE_FILENAME = /^[A-Za-z0-9_-]+\.(jpe?g|png|gif|webp)$/i;

function createRouter({ db, auth, locations }) {
  const router = express.Router();
  const { requireAuth, requireAdmin } = auth;
  const storeNumbers = new Set(locations.map((l) => String(l.storeNumber)));
  const limitMessage = { error: "Too many requests. Please wait a few minutes and try again." };
  // Generous overall limit (a map load is only a handful of requests) plus a strict one for logins.
  router.use(
    rateLimit({ windowMs: 60 * 1000, limit: config.RATE_LIMIT_PER_MIN, standardHeaders: "draft-8", legacyHeaders: false, message: limitMessage })
  );
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: limitMessage });

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, config.UPLOAD_DIR),
      filename: (req, file, cb) =>
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${IMAGE_TYPES[file.mimetype] || ".jpg"}`),
    }),
    limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 10 },
    fileFilter: (req, file, cb) => {
      if (IMAGE_TYPES[file.mimetype]) return cb(null, true);
      cb(Object.assign(new Error("Only JPG, PNG, GIF or WEBP images are allowed."), { status: 400 }));
    },
  });

  // ------------------------------------------------------------------ helpers

  const toInt = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
  };

  const getSettings = () => {
    const out = { max_photos: "3", allow_photos: "1" };
    db.prepare("SELECT key, value FROM app_settings").all().forEach((s) => (out[s.key] = s.value));
    return out;
  };

  const friendIdsOf = (userId) =>
    db
      .prepare(
        `SELECT CASE WHEN userId = ? THEN friendId ELSE userId END AS fid
         FROM friends WHERE (userId = ? OR friendId = ?) AND status = 'accepted'`
      )
      .all(userId, userId, userId)
      .map((r) => Number(r.fid));

  const areFriends = (a, b) =>
    !!db
      .prepare(
        `SELECT 1 FROM friends WHERE status = 'accepted'
         AND ((userId = ? AND friendId = ?) OR (userId = ? AND friendId = ?))`
      )
      .get(a, b, b, a);

  // Can `viewer` see `targetId`'s visits, stats and private review content?
  const canView = (viewer, targetId) =>
    viewer.isAdmin || Number(viewer.id) === Number(targetId) || areFriends(viewer.id, targetId);

  const unlinkUpload = (filePath) => {
    const name = path.basename(String(filePath));
    const full = path.join(config.UPLOAD_DIR, name);
    const safeLogName = name.replace(/[\r\n\t\x00-\x1F\x7F]/g, "_");
    try {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } catch (e) {
      console.error("Could not delete upload:", safeLogName, e.code || "error");
    }
  };

  const discardUploads = (files) => (files || []).forEach((f) => unlinkUpload(f.filename));

  // Deletes a visit plus its review and photos. Returns the photo files to remove.
  const deleteVisitRows = (visitId) => {
    const reviewIds = db.prepare("SELECT id FROM reviews WHERE visitId = ?").all(visitId).map((r) => r.id);
    const files = [];
    for (const rid of reviewIds) {
      db.prepare("SELECT filePath FROM photos WHERE reviewId = ?").all(rid).forEach((p) => files.push(p.filePath));
      db.prepare("DELETE FROM photos WHERE reviewId = ?").run(rid);
    }
    db.prepare("DELETE FROM reviews WHERE visitId = ?").run(visitId);
    db.prepare("DELETE FROM visits WHERE id = ?").run(visitId);
    return files;
  };

  const reviewWithPhotos = (r) => ({
    id: r.id,
    visitId: r.visitId,
    userId: r.userId,
    storeNumber: r.storeNumber,
    nickname: r.nickname,
    ratings: {
      overall: r.ratingOverall,
      clean: r.ratingClean,
      staff: r.ratingStaff,
      hotspot: r.ratingHotspot,
      bathroom: r.ratingBathroom,
      vibe: r.ratingVibe,
    },
    comment: r.comment,
    // Skip photos whose file is gone (older versions lost uploads on rebuild); the DB rows are kept.
    photos: db
      .prepare("SELECT id, filePath, uploadedAt FROM photos WHERE reviewId = ? ORDER BY id")
      .all(r.id)
      .filter((p) => fs.existsSync(path.join(config.UPLOAD_DIR, path.basename(p.filePath)))),
    createdAt: r.createdAt,
  });

  const validUsername = (u) => typeof u === "string" && /^[A-Za-z0-9_.-]{3,32}$/.test(u);
  const validPassword = (p) => typeof p === "string" && p.length >= 6 && p.length <= 200;
  const cleanNickname = (n) => (typeof n === "string" ? n.trim().slice(0, 40) : "");

  const publicUser = (u) => ({ id: u.id, username: u.username, nickname: u.nickname, isAdmin: !!u.isAdmin });

  // --------------------------------------------------------------- public

  router.get("/health", (req, res) => res.json({ ok: true }));

  router.get("/locations", (req, res) => res.json(locations));

  router.post("/register", authLimiter, async (req, res) => {
    const { username, password } = req.body || {};
    const nickname = cleanNickname(req.body?.nickname) || username;
    if (!validUsername(username)) {
      return res.status(400).json({ error: "Username must be 3-32 characters: letters, numbers, . _ or -" });
    }
    if (!validPassword(password)) return res.status(400).json({ error: "Password must be at least 6 characters." });

    const exists = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(username);
    if (exists) return res.status(400).json({ error: "That username is taken." });

    const hash = await bcrypt.hash(password, 10);
    const result = db
      .prepare("INSERT INTO users (username, password, nickname, isAdmin) VALUES (?, ?, ?, 0)")
      .run(username, hash, nickname);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid);
    auth.setSessionCookie(req, res, user);
    res.status(201).json(publicUser(user));
  });

  router.post("/login", authLimiter, async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Username and password are required." });
    }
    const user = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username.trim());
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: "Invalid username or password." });
    }
    auth.setSessionCookie(req, res, user);
    // Nudge anyone still on a well-known default password to change it.
    const mustChangePassword = password === "admin" || password.toLowerCase() === user.username.toLowerCase();
    res.json({ ...publicUser(user), mustChangePassword });
  });

  router.post("/logout", (req, res) => {
    auth.clearSessionCookie(res);
    res.json({ success: true });
  });

  // ------------------------------------------------------- everything below needs a session
  router.use(requireAuth);

  router.get("/me", (req, res) => res.json(req.user));

  router.put("/me", (req, res) => {
    const nickname = cleanNickname(req.body?.nickname);
    if (!nickname) return res.status(400).json({ error: "Nickname is required." });
    db.prepare("UPDATE users SET nickname = ? WHERE id = ?").run(nickname, req.user.id);
    res.json({ ...req.user, nickname });
  });

  router.post("/me/password", async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (!(await bcrypt.compare(String(currentPassword || ""), user.password))) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }
    if (!validPassword(newPassword)) return res.status(400).json({ error: "Password must be at least 6 characters." });
    const hash = await bcrypt.hash(newPassword, 10);
    db.prepare("UPDATE users SET password = ?, sessionVersion = COALESCE(sessionVersion, 0) + 1 WHERE id = ?").run(hash, req.user.id);
    // Keep this device signed in with a fresh session.
    auth.setSessionCookie(req, res, db.prepare("SELECT id, sessionVersion FROM users WHERE id = ?").get(req.user.id));
    res.json({ success: true });
  });

  // Location history left over from the old always-on GPS logging.
  router.get("/me/location-history", (req, res) => {
    const n = db.prepare("SELECT count(*) AS n FROM user_locations WHERE userId = ?").get(String(req.user.id)).n;
    res.json({ count: n });
  });

  router.delete("/me/location-history", (req, res) => {
    const r = db.prepare("DELETE FROM user_locations WHERE userId = ?").run(String(req.user.id));
    res.json({ success: true, deleted: r.changes });
  });

  router.get("/settings", (req, res) => {
    const s = getSettings();
    res.json({ max_photos: toInt(s.max_photos) || 3, allow_photos: s.allow_photos === "1" });
  });

  router.get("/users/search", (req, res) => {
    const q = String(req.query.query || "").trim();
    const params = [req.user.id];
    let sql = "SELECT id, nickname FROM users WHERE id != ?";
    if (q) {
      sql += " AND (nickname LIKE ? OR username LIKE ?)";
      params.push(`%${q}%`, `%${q}%`);
    }
    sql += " ORDER BY nickname COLLATE NOCASE LIMIT 100";
    const linked = new Set(
      db
        .prepare("SELECT friendId AS id FROM friends WHERE userId = ? UNION SELECT userId FROM friends WHERE friendId = ?")
        .all(req.user.id, req.user.id)
        .map((r) => Number(r.id))
    );
    res.json(db.prepare(sql).all(...params).filter((u) => !linked.has(Number(u.id))));
  });

  // All reviews written by a user (self, friend or admin), keyed by visitId.
  router.get("/users/:id/reviews", (req, res) => {
    const targetId = toInt(req.params.id);
    if (!targetId || !canView(req.user, targetId)) return res.status(403).json({ error: "Not allowed." });
    const rows = db
      .prepare("SELECT r.*, u.nickname FROM reviews r JOIN users u ON u.id = r.userId WHERE r.userId = ?")
      .all(targetId);
    const out = {};
    rows.forEach((r) => (out[r.visitId] = reviewWithPhotos(r)));
    res.json(out);
  });

  router.get("/users/:id", (req, res) => {
    const u = db.prepare("SELECT id, nickname FROM users WHERE id = ?").get(toInt(req.params.id));
    if (!u) return res.status(404).json({ error: "User not found." });
    res.json(u);
  });

  // ---------------------------------------------------------------- visits

  router.get("/visits/:userId", (req, res) => {
    const targetId = toInt(req.params.userId);
    if (!targetId || !canView(req.user, targetId)) return res.status(403).json({ error: "Not allowed." });
    const visits = db
      .prepare(
        `SELECT v.id, v.storeNumber, v.visitDate,
                (SELECT id FROM reviews r WHERE r.visitId = v.id) AS reviewId
         FROM visits v WHERE v.userId = ? ORDER BY v.visitDate DESC, v.id DESC`
      )
      .all(String(targetId));
    res.json(visits);
  });

  router.post("/visits", (req, res) => {
    const storeNumber = String(req.body?.storeNumber || "");
    if (!storeNumbers.has(storeNumber)) return res.status(400).json({ error: "Unknown store." });
    const result = db
      .prepare("INSERT INTO visits (userId, storeNumber, visitDate) VALUES (?, ?, ?)")
      .run(String(req.user.id), storeNumber, new Date().toISOString());
    res.status(201).json({ success: true, id: result.lastInsertRowid });
  });

  router.delete("/visits/:visitId", (req, res) => {
    const visit = db.prepare("SELECT * FROM visits WHERE id = ?").get(toInt(req.params.visitId));
    if (!visit) return res.status(404).json({ error: "Visit not found." });
    if (Number(visit.userId) !== Number(req.user.id) && !req.user.isAdmin) {
      return res.status(403).json({ error: "Not allowed." });
    }
    const files = db.transaction(() => deleteVisitRows(visit.id))();
    files.forEach(unlinkUpload);
    res.json({ success: true });
  });

  router.get("/stats/:userId", (req, res) => {
    const targetId = toInt(req.params.userId);
    if (!targetId || !canView(req.user, targetId)) return res.status(403).json({ error: "Not allowed." });
    const row = db
      .prepare("SELECT COUNT(DISTINCT storeNumber) AS stores, COUNT(*) AS visits FROM visits WHERE userId = ?")
      .get(String(targetId));
    const total = locations.length;
    res.json({
      total,
      visited: row.stores,
      totalVisits: row.visits,
      percent: total ? Math.round((row.stores / total) * 1000) / 10 : 0,
    });
  });

  // --------------------------------------------------------------- friends

  router.get("/friends", (req, res) => {
    const me = req.user.id;
    const rows = db
      .prepare(
        `SELECT u.id, u.nickname, f.requestedAt, f.id AS friendshipId,
                (SELECT COUNT(DISTINCT storeNumber) FROM visits v WHERE v.userId = CAST(u.id AS TEXT)) AS visited,
                (SELECT COUNT(*) FROM visits v WHERE v.userId = CAST(u.id AS TEXT)) AS totalVisits,
                (SELECT MAX(visitDate) FROM visits v WHERE v.userId = CAST(u.id AS TEXT)) AS lastVisit
         FROM friends f
         JOIN users u ON u.id = CASE WHEN f.userId = ? THEN f.friendId ELSE f.userId END
         WHERE (f.userId = ? OR f.friendId = ?) AND f.status = 'accepted'
         ORDER BY u.nickname COLLATE NOCASE`
      )
      .all(me, me, me);
    res.json(rows);
  });

  router.get("/friend-requests", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT u.id, u.nickname, f.requestedAt, f.id AS friendshipId
           FROM friends f JOIN users u ON u.id = f.userId
           WHERE f.friendId = ? AND f.status = 'pending' ORDER BY f.requestedAt DESC`
        )
        .all(req.user.id)
    );
  });

  router.get("/friend-requests/sent", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT u.id, u.nickname, f.requestedAt, f.id AS friendshipId
           FROM friends f JOIN users u ON u.id = f.friendId
           WHERE f.userId = ? AND f.status = 'pending' ORDER BY f.requestedAt DESC`
        )
        .all(req.user.id)
    );
  });

  router.post("/friend-request", (req, res) => {
    const me = req.user.id;
    const friendId = toInt(req.body?.friendId);
    if (!friendId || friendId === me) return res.status(400).json({ error: "Pick someone else to add." });
    if (!db.prepare("SELECT id FROM users WHERE id = ?").get(friendId)) {
      return res.status(404).json({ error: "User not found." });
    }
    const existing = db
      .prepare("SELECT * FROM friends WHERE (userId = ? AND friendId = ?) OR (userId = ? AND friendId = ?)")
      .get(me, friendId, friendId, me);
    if (existing) {
      // They already asked us: treat this as accepting.
      if (existing.status === "pending" && existing.friendId === me) {
        db.prepare("UPDATE friends SET status = 'accepted' WHERE id = ?").run(existing.id);
        return res.json({ success: true, accepted: true });
      }
      return res.status(400).json({ error: existing.status === "accepted" ? "You're already friends." : "Request already sent." });
    }
    const result = db
      .prepare("INSERT INTO friends (userId, friendId, status, requestedAt) VALUES (?, ?, 'pending', ?)")
      .run(me, friendId, new Date().toISOString());
    res.status(201).json({ success: true, id: result.lastInsertRowid });
  });

  router.put("/friend-request/:id", (req, res) => {
    const me = req.user.id;
    const row = db.prepare("SELECT * FROM friends WHERE id = ? AND status = 'pending'").get(toInt(req.params.id));
    if (!row) return res.status(404).json({ error: "Request not found." });
    const action = req.body?.action;
    if (action === "accept") {
      if (row.friendId !== me) return res.status(403).json({ error: "Only the recipient can accept." });
      db.prepare("UPDATE friends SET status = 'accepted' WHERE id = ?").run(row.id);
      return res.json({ success: true });
    }
    if (action === "decline") {
      if (row.friendId !== me && row.userId !== me) return res.status(403).json({ error: "Not allowed." });
      db.prepare("DELETE FROM friends WHERE id = ?").run(row.id);
      return res.json({ success: true });
    }
    res.status(400).json({ error: "Invalid action. Use 'accept' or 'decline'." });
  });

  router.delete("/friends/:friendshipId", (req, res) => {
    const me = req.user.id;
    const row = db.prepare("SELECT * FROM friends WHERE id = ?").get(toInt(req.params.friendshipId));
    if (!row) return res.status(404).json({ error: "Friendship not found." });
    if (row.userId !== me && row.friendId !== me) return res.status(403).json({ error: "Not allowed." });
    db.prepare("DELETE FROM friends WHERE id = ?").run(row.id);
    res.json({ success: true });
  });

  // Recent visits by friends, each with that friend's own review (if any).
  router.get("/friends/activity", (req, res) => {
    const ids = friendIdsOf(req.user.id);
    if (!ids.length) return res.json([]);
    const limit = Math.min(toInt(req.query.limit) || 15, 50);
    const ph = ids.map(() => "?").join(",");
    const visits = db
      .prepare(
        `SELECT v.id AS visitId, v.storeNumber, v.visitDate, u.id AS friendId, u.nickname AS friendNickname,
                (SELECT COUNT(*) FROM visits v2 WHERE v2.userId = v.userId AND v2.id <= v.id) AS visitNumber
         FROM visits v JOIN users u ON u.id = v.userId
         WHERE v.userId IN (${ph})
         ORDER BY v.visitDate DESC, v.id DESC LIMIT ?`
      )
      .all(...ids.map(String), limit);
    const reviewStmt = db.prepare(
      "SELECT r.*, u.nickname FROM reviews r JOIN users u ON u.id = r.userId WHERE r.visitId = ?"
    );
    res.json(
      visits.map((v) => {
        const r = reviewStmt.get(v.visitId);
        return { ...v, isFirst: v.visitNumber === 1, review: r ? reviewWithPhotos(r) : null };
      })
    );
  });

  // --------------------------------------------------------------- reviews

  router.get("/visits/:visitId/review", (req, res) => {
    const visit = db.prepare("SELECT * FROM visits WHERE id = ?").get(toInt(req.params.visitId));
    if (!visit) return res.status(404).json({ error: "Visit not found." });
    if (!canView(req.user, visit.userId)) return res.status(403).json({ error: "Not allowed." });
    const r = db
      .prepare("SELECT r.*, u.nickname FROM reviews r JOIN users u ON u.id = r.userId WHERE r.visitId = ?")
      .get(visit.id);
    res.json(r ? reviewWithPhotos(r) : null);
  });

  router.post("/visits/:visitId/review", upload.array("photos", 10), (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    const fail = (status, error) => {
      discardUploads(files);
      res.status(status).json({ error });
    };

    const visit = db.prepare("SELECT * FROM visits WHERE id = ?").get(toInt(req.params.visitId));
    if (!visit) return fail(404, "Visit not found.");
    if (Number(visit.userId) !== Number(req.user.id)) return fail(403, "You can only review your own visits.");

    const settings = getSettings();
    const allowPhotos = settings.allow_photos === "1";
    const maxPhotos = toInt(settings.max_photos) || 3;
    if (!allowPhotos && files.length) return fail(400, "Photo uploads are currently disabled.");

    const ratings = {};
    for (const f of RATING_FIELDS) {
      const raw = req.body[`rating${f}`];
      if (raw === undefined || raw === "" || raw === null) {
        ratings[f] = null;
        continue;
      }
      const n = toInt(raw);
      if (!n || n < 1 || n > 5) return fail(400, `Rating "${f}" must be 1-5.`);
      ratings[f] = n;
    }
    const comment = typeof req.body.comment === "string" ? req.body.comment.trim().slice(0, 2000) || null : null;
    const removeIds = String(req.body.removePhotoIds || "")
      .split(",")
      .map(toInt)
      .filter(Boolean);

    let reviewId;
    let removedFiles = [];
    let skipped = 0;
    db.transaction(() => {
      const existing = db.prepare("SELECT id FROM reviews WHERE visitId = ?").get(visit.id);
      const values = RATING_FIELDS.map((f) => ratings[f]);
      if (existing) {
        db.prepare(
          `UPDATE reviews SET comment = ?, ratingOverall = ?, ratingClean = ?, ratingStaff = ?,
                  ratingHotspot = ?, ratingBathroom = ?, ratingVibe = ? WHERE id = ?`
        ).run(comment, ...values, existing.id);
        reviewId = existing.id;
      } else {
        reviewId = db
          .prepare(
            `INSERT INTO reviews (visitId, userId, storeNumber, comment, ratingOverall, ratingClean,
                                  ratingStaff, ratingHotspot, ratingBathroom, ratingVibe, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(visit.id, req.user.id, visit.storeNumber, comment, ...values, new Date().toISOString()).lastInsertRowid;
      }

      for (const pid of removeIds) {
        const p = db.prepare("SELECT * FROM photos WHERE id = ? AND reviewId = ?").get(pid, reviewId);
        if (p) {
          db.prepare("DELETE FROM photos WHERE id = ?").run(pid);
          removedFiles.push(p.filePath);
        }
      }

      const have = db.prepare("SELECT COUNT(*) AS n FROM photos WHERE reviewId = ?").get(reviewId).n;
      const slots = Math.max(0, maxPhotos - have);
      const insert = db.prepare("INSERT INTO photos (reviewId, filePath, uploadedAt) VALUES (?, ?, ?)");
      files.slice(0, slots).forEach((f) => insert.run(reviewId, f.filename, new Date().toISOString()));
      skipped = Math.max(0, files.length - slots);
    })();

    discardUploads(files.slice(files.length - skipped));
    removedFiles.forEach(unlinkUpload);
    res.json({ success: true, reviewId, skippedPhotos: skipped });
  });

  const deletePhoto = (req, res) => {
    const p = db
      .prepare("SELECT p.*, r.userId FROM photos p JOIN reviews r ON r.id = p.reviewId WHERE p.id = ?")
      .get(toInt(req.params.photoId));
    if (!p) return res.status(404).json({ error: "Photo not found." });
    if (Number(p.userId) !== Number(req.user.id) && !req.user.isAdmin) {
      return res.status(403).json({ error: "Not allowed." });
    }
    db.prepare("DELETE FROM photos WHERE id = ?").run(p.id);
    unlinkUpload(p.filePath);
    res.json({ success: true });
  };
  router.delete("/photos/:photoId", deletePhoto);

  router.get("/locations/:storeNumber/stats", (req, res) => {
    const { storeNumber } = req.params;
    const s = db
      .prepare(
        `SELECT COUNT(*) AS totalReviews, AVG(ratingOverall) AS overall, AVG(ratingClean) AS clean,
                AVG(ratingStaff) AS staff, AVG(ratingHotspot) AS hotspot, AVG(ratingBathroom) AS bathroom,
                AVG(ratingVibe) AS vibe
         FROM reviews WHERE storeNumber = ? AND COALESCE(ratingOverall, ratingClean, ratingStaff,
               ratingHotspot, ratingBathroom, ratingVibe) IS NOT NULL`
      )
      .get(storeNumber);
    const round = (v) => (v == null ? null : Math.round(v * 100) / 100);
    res.json({
      storeNumber,
      totalReviews: s.totalReviews || 0,
      ratings: {
        overall: round(s.overall),
        clean: round(s.clean),
        staff: round(s.staff),
        hotspot: round(s.hotspot),
        bathroom: round(s.bathroom),
        vibe: round(s.vibe),
      },
    });
  });

  // Reviews for a store. Ratings are public; comments and photos only for the author and their friends.
  router.get("/locations/:storeNumber/activity", (req, res) => {
    const { storeNumber } = req.params;
    const me = req.user.id;
    const friends = new Set(friendIdsOf(me));
    const rows = db
      .prepare(
        `SELECT r.*, u.nickname FROM reviews r JOIN users u ON u.id = r.userId
         WHERE r.storeNumber = ? ORDER BY r.createdAt DESC`
      )
      .all(storeNumber);
    const reviews = rows.map((r) => {
      const full = reviewWithPhotos(r);
      const canSee = Number(r.userId) === Number(me) || friends.has(Number(r.userId)) || req.user.isAdmin;
      const hasPrivate = !!full.comment || full.photos.length > 0;
      return {
        ...full,
        comment: canSee ? full.comment : null,
        photos: canSee ? full.photos : [],
        isPrivate: !canSee && hasPrivate,
        isMine: Number(r.userId) === Number(me),
      };
    });
    res.json({ storeNumber, reviews });
  });

  router.post("/locations/activity-batch", (req, res) => {
    const raw = req.body?.storeNumbers;
    // Only real store numbers are accepted, so user input never becomes an arbitrary object key.
    const stores = [
      ...new Set(
        (Array.isArray(raw) ? raw : String(raw || "").split(","))
          .map((s) => String(s).trim())
          .filter((s) => storeNumbers.has(s))
      ),
    ].slice(0, 2000);
    if (!stores.length) return res.json({});
    const me = String(req.user.id);
    const friends = new Set(friendIdsOf(req.user.id).map(String));
    const result = new Map(stores.map((s) => [s, { reviewedByUser: false, friendReviewed: false }]));
    const ph = stores.map(() => "?").join(",");
    db.prepare(`SELECT storeNumber, userId FROM reviews WHERE storeNumber IN (${ph})`)
      .all(...stores)
      .forEach((r) => {
        const entry = result.get(String(r.storeNumber));
        if (!entry) return;
        if (String(r.userId) === me) entry.reviewedByUser = true;
        if (friends.has(String(r.userId))) entry.friendReviewed = true;
      });
    res.json(Object.fromEntries(result));
  });

  // Photos are only served to the author, their friends, and admins.
  router.get("/uploads/:filename", (req, res) => {
    const name = String(req.params.filename);
    if (!SAFE_FILENAME.test(name)) return res.status(400).json({ error: "Bad file name." });
    const photo = db
      .prepare("SELECT p.filePath, r.userId FROM photos p JOIN reviews r ON r.id = p.reviewId WHERE p.filePath = ?")
      .get(name);
    if (!photo) return res.status(404).json({ error: "File not found." });
    if (!canView(req.user, photo.userId)) return res.status(403).json({ error: "Not allowed." });
    // Serve the name stored in the database, confined to the upload folder.
    const stored = path.basename(photo.filePath);
    res.set("Cache-Control", "private, max-age=86400");
    res.sendFile(stored, { root: config.UPLOAD_DIR, dotfiles: "deny" }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "File not found." });
    });
  });

  // ----------------------------------------------------------------- admin

  router.get("/admin/users", requireAdmin, (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT u.id, u.username, u.nickname, u.isAdmin,
                  (SELECT COUNT(*) FROM visits v WHERE v.userId = CAST(u.id AS TEXT)) AS totalVisits,
                  (SELECT COUNT(*) FROM reviews r WHERE r.userId = u.id) AS reviews
           FROM users u ORDER BY u.id`
        )
        .all()
        .map((u) => ({ ...u, isAdmin: u.isAdmin === 1 }))
    );
  });

  router.put("/admin/users/:id", requireAdmin, async (req, res) => {
    const id = toInt(req.params.id);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    if (!user) return res.status(404).json({ error: "User not found." });
    const { username, nickname, password, isAdmin } = req.body || {};

    if (username !== undefined && username !== user.username) {
      if (!validUsername(username)) return res.status(400).json({ error: "Invalid username." });
      const taken = db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?").get(username, id);
      if (taken) return res.status(400).json({ error: "That username is taken." });
      db.prepare("UPDATE users SET username = ? WHERE id = ?").run(username, id);
    }
    if (nickname !== undefined) {
      const n = cleanNickname(nickname);
      if (!n) return res.status(400).json({ error: "Nickname can't be empty." });
      db.prepare("UPDATE users SET nickname = ? WHERE id = ?").run(n, id);
    }
    if (password) {
      if (!validPassword(password)) return res.status(400).json({ error: "Password must be at least 6 characters." });
      db.prepare("UPDATE users SET password = ?, sessionVersion = COALESCE(sessionVersion, 0) + 1 WHERE id = ?").run(await bcrypt.hash(password, 10), id);
    }
    if (isAdmin !== undefined) {
      if (id === req.user.id && !isAdmin) return res.status(400).json({ error: "You can't demote yourself." });
      db.prepare("UPDATE users SET isAdmin = ? WHERE id = ?").run(isAdmin ? 1 : 0, id);
    }
    res.json({ success: true });
  });

  router.delete("/admin/users/:id", requireAdmin, (req, res) => {
    const id = toInt(req.params.id);
    if (id === req.user.id) return res.status(400).json({ error: "You can't delete your own account here." });
    if (!db.prepare("SELECT id FROM users WHERE id = ?").get(id)) return res.status(404).json({ error: "User not found." });
    const files = db.transaction(() => {
      const out = [];
      db.prepare("SELECT id FROM visits WHERE userId = ?")
        .all(String(id))
        .forEach((v) => out.push(...deleteVisitRows(v.id)));
      // Reviews whose visit was already gone
      db.prepare("SELECT id FROM reviews WHERE userId = ?")
        .all(id)
        .forEach((r) => {
          db.prepare("SELECT filePath FROM photos WHERE reviewId = ?").all(r.id).forEach((p) => out.push(p.filePath));
          db.prepare("DELETE FROM photos WHERE reviewId = ?").run(r.id);
        });
      db.prepare("DELETE FROM reviews WHERE userId = ?").run(id);
      db.prepare("DELETE FROM friends WHERE userId = ? OR friendId = ?").run(id, id);
      db.prepare("DELETE FROM user_locations WHERE userId = ?").run(String(id));
      db.prepare("DELETE FROM users WHERE id = ?").run(id);
      return out;
    })();
    files.forEach(unlinkUpload);
    res.json({ success: true });
  });

  router.get("/admin/settings", requireAdmin, (req, res) => res.json(getSettings()));

  router.put("/admin/settings", requireAdmin, (req, res) => {
    const { key, value } = req.body || {};
    if (key === "allow_photos" && (value === "0" || value === "1" || typeof value === "boolean")) {
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('allow_photos', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(value === true || value === "1" ? "1" : "0");
      return res.json({ success: true });
    }
    if (key === "max_photos") {
      const n = toInt(value);
      if (!n || n < 1 || n > 10) return res.status(400).json({ error: "max_photos must be 1-10." });
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('max_photos', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(String(n));
      return res.json({ success: true });
    }
    res.status(400).json({ error: "Invalid setting." });
  });

  router.delete("/admin/photos/:photoId", requireAdmin, deletePhoto);

  return router;
}

module.exports = { createRouter };
