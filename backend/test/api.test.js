// API tests. Run with: npm test
// Uses a throwaway DATA_DIR so it never touches real data.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kt-test-"));
process.env.DATA_DIR = DATA_DIR;

const { openDatabase } = require("../db");
const { createApp } = require("../index");

const locations = [
  { storeNumber: "100", name: "KWIK TRIP #100", latitude: 44, longitude: -92, city: "A", state: "WI" },
  { storeNumber: "200", name: "KWIK TRIP #200", latitude: 45, longitude: -93, city: "B", state: "MN" },
  { storeNumber: "300", name: "KWIK STAR #300", latitude: 42, longitude: -91, city: "C", state: "IA" },
  { storeNumber: "400", name: "KWIK TRIP #400", latitude: 43, longitude: -90, city: "D", state: "WI" },
];

let server;
let base;
let db;

// Tiny cookie-keeping client
function client() {
  let cookie = "";
  const call = async (method, url, body, isForm = false) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    let payload;
    if (body !== undefined) {
      if (isForm) payload = body;
      else {
        headers["content-type"] = "application/json";
        payload = JSON.stringify(body);
      }
    }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data };
  };
  return {
    get: (u) => call("GET", u),
    post: (u, b) => call("POST", u, b),
    put: (u, b) => call("PUT", u, b),
    del: (u) => call("DELETE", u),
    form: (u, fd) => call("POST", u, fd, true),
    get cookie() {
      return cookie;
    },
  };
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

before(async () => {
  db = openDatabase();
  server = createApp({ db, locations }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

const admin = client();
const alice = client();
const bob = client();
const carol = client();
let aliceId, bobId, carolId;

test("bootstrap admin logs in and is told to change the default password", async () => {
  const r = await admin.post("/login", { username: "admin", password: "admin" });
  assert.equal(r.status, 200);
  assert.equal(r.data.isAdmin, true);
  assert.equal(r.data.mustChangePassword, true);
});

test("register validates input and starts a session", async () => {
  assert.equal((await client().post("/register", { username: "x", password: "123456" })).status, 400);
  assert.equal((await client().post("/register", { username: "valid", password: "123" })).status, 400);
  aliceId = (await alice.post("/register", { username: "alice", password: "alicepw", nickname: "Alice" })).data.id;
  bobId = (await bob.post("/register", { username: "bob", password: "bobpass" })).data.id;
  carolId = (await carol.post("/register", { username: "carol", password: "carolpw" })).data.id;
  assert.ok(aliceId && bobId && carolId);
  assert.equal((await alice.post("/register", { username: "ALICE", password: "whatever1" })).status, 400);
  const me = await alice.get("/me");
  assert.equal(me.data.nickname, "Alice");
});

test("protected routes need a session", async () => {
  const anon = client();
  assert.equal((await anon.get("/me")).status, 401);
  assert.equal((await anon.get(`/visits/${aliceId}`)).status, 401);
  assert.equal((await anon.get("/locations")).status, 200);
});

test("old ?userId= trick no longer grants admin", async () => {
  assert.equal((await alice.get("/admin/users?userId=1")).status, 403);
  assert.equal((await alice.put("/admin/users/1?userId=1", { password: "hacked123" })).status, 403);
});

test("check-in validates stores and stats count unique stores", async () => {
  assert.equal((await alice.post("/visits", { storeNumber: "999" })).status, 400);
  await alice.post("/visits", { storeNumber: "100" });
  await alice.post("/visits", { storeNumber: "100" });
  await alice.post("/visits", { storeNumber: "200" });
  const s = await alice.get(`/stats/${aliceId}`);
  assert.deepEqual(s.data, { total: 4, visited: 2, totalVisits: 3, percent: 50 });
});

test("visits are private until users are friends", async () => {
  assert.equal((await bob.get(`/visits/${aliceId}`)).status, 403);
  const req = await bob.post("/friend-request", { friendId: aliceId });
  assert.equal(req.status, 201);
  // Bob can't accept his own request; Carol can't touch it.
  assert.equal((await bob.put(`/friend-request/${req.data.id}`, { action: "accept" })).status, 403);
  assert.equal((await carol.put(`/friend-request/${req.data.id}`, { action: "decline" })).status, 403);
  assert.equal((await alice.put(`/friend-request/${req.data.id}`, { action: "accept" })).status, 200);
  const v = await bob.get(`/visits/${aliceId}`);
  assert.equal(v.status, 200);
  assert.equal(v.data.length, 3);
  const friends = await bob.get("/friends");
  assert.equal(friends.data[0].visited, 2);
});

let visitId, photoName, photoId;

test("reviews with photos; photos only visible to friends", async () => {
  visitId = (await alice.get(`/visits/${aliceId}`)).data[0].id;
  // Bob can't review Alice's visit
  const nope = new FormData();
  nope.append("ratingOverall", "5");
  assert.equal((await bob.form(`/visits/${visitId}/review`, nope)).status, 403);

  const fd = new FormData();
  fd.append("ratingOverall", "4");
  fd.append("ratingClean", "5");
  fd.append("comment", "Great glazers");
  fd.append("photos", new Blob([PNG], { type: "image/png" }), "a.png");
  const r = await alice.form(`/visits/${visitId}/review`, fd);
  assert.equal(r.status, 200, JSON.stringify(r.data));

  const act = await bob.get("/locations/200/activity");
  const review = act.data.reviews.find((x) => x.visitId === visitId) || (await bob.get("/locations/100/activity")).data.reviews[0];
  assert.equal(review.comment, "Great glazers");
  photoName = review.photos[0].filePath;
  photoId = review.photos[0].id;
  assert.ok(fs.existsSync(path.join(DATA_DIR, "uploads", photoName)), "photo is stored in DATA_DIR/uploads");

  assert.equal((await bob.get(`/uploads/${photoName}`)).status, 200);
  assert.equal((await carol.get(`/uploads/${photoName}`)).status, 403);
  const carolView = (await carol.get(`/locations/${review.storeNumber}/activity`)).data.reviews[0];
  assert.equal(carolView.comment, null);
  assert.equal(carolView.isPrivate, true);
  assert.equal(carolView.ratings.overall, 4);
});

test("path traversal in uploads is rejected", async () => {
  const r = await alice.get("/uploads/..%2F..%2Fdata%2Fdata.db");
  assert.ok([400, 404].includes(r.status));
  assert.equal((await alice.get("/uploads/..%2Fdata.db")).status, 400);
});

test("non-admins see public settings; admin settings are admin-only", async () => {
  const s = await alice.get("/settings");
  assert.deepEqual(s.data, { max_photos: 3, allow_photos: true });
  assert.equal((await alice.put("/admin/settings", { key: "max_photos", value: "9" })).status, 403);
  assert.equal((await admin.put("/admin/settings", { key: "max_photos", value: "1" })).status, 200);
  assert.equal((await alice.get("/settings")).data.max_photos, 1);
});

test("editing a review can remove an existing photo", async () => {
  const fd = new FormData();
  fd.append("ratingOverall", "3");
  fd.append("removePhotoIds", String(photoId));
  const r = await alice.form(`/visits/${visitId}/review`, fd);
  assert.equal(r.status, 200);
  assert.equal(fs.existsSync(path.join(DATA_DIR, "uploads", photoName)), false);
  const review = (await alice.get(`/visits/${visitId}/review`)).data;
  assert.equal(review.photos.length, 0);
  assert.equal(review.ratings.overall, 3);
  assert.equal(review.comment, null);
});

test("deleting a visit removes its review and photos; others can't delete it", async () => {
  const fd = new FormData();
  fd.append("photos", new Blob([PNG], { type: "image/png" }), "b.png");
  await alice.form(`/visits/${visitId}/review`, fd);
  const name = (await alice.get(`/visits/${visitId}/review`)).data.photos[0].filePath;
  assert.equal((await bob.del(`/visits/${visitId}`)).status, 403);
  assert.equal((await alice.del(`/visits/${visitId}`)).status, 200);
  assert.equal(fs.existsSync(path.join(DATA_DIR, "uploads", name)), false);
  assert.equal(db.prepare("SELECT count(*) n FROM reviews WHERE visitId = ?").get(visitId).n, 0);
});

test("friend activity feed shows the friend's own visits", async () => {
  const feed = await bob.get("/friends/activity");
  assert.equal(feed.status, 200);
  assert.ok(feed.data.length >= 1);
  assert.ok(feed.data.every((x) => x.friendId === aliceId));
});

test("changing password needs the current one and signs out other sessions", async () => {
  const other = client();
  await other.post("/login", { username: "alice", password: "alicepw" });
  assert.equal((await alice.post("/me/password", { currentPassword: "wrong", newPassword: "newpass1" })).status, 400);
  assert.equal((await alice.post("/me/password", { currentPassword: "alicepw", newPassword: "newpass1" })).status, 200);
  assert.equal((await alice.get("/me")).status, 200, "current device stays signed in");
  assert.equal((await other.get("/me")).status, 401, "other device is signed out");
});

test("location history can be cleared by its owner only", async () => {
  db.prepare("INSERT INTO user_locations (userId, latitude, longitude, timestamp) VALUES (?, 1, 2, 'x')").run(String(bobId));
  db.prepare("INSERT INTO user_locations (userId, latitude, longitude, timestamp) VALUES (?, 1, 2, 'x')").run(String(carolId));
  assert.equal((await bob.get("/me/location-history")).data.count, 1);
  assert.equal((await bob.del("/me/location-history")).data.deleted, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM user_locations").get().n, 1);
});

test("admin can edit and delete users; deletion cleans up their data", async () => {
  assert.equal((await admin.put(`/admin/users/${carolId}`, { username: "carol2", nickname: "Caz" })).status, 200);
  assert.equal((await client().post("/login", { username: "carol2", password: "carolpw" })).status, 200);
  await carol.post("/visits", { storeNumber: "300" });
  await carol.post("/friend-request", { friendId: aliceId });
  assert.equal((await admin.del(`/admin/users/${carolId}`)).status, 200);
  assert.equal(db.prepare("SELECT count(*) n FROM visits WHERE userId = ?").get(String(carolId)).n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM friends WHERE userId = ? OR friendId = ?").get(carolId, carolId).n, 0);
  assert.equal((await carol.get("/me")).status, 401);
});

test("a startup backup was written", () => {
  // The first open happens on an empty DB (nothing to back up); reopening creates one.
  openDatabase().close();
  const files = fs.readdirSync(path.join(DATA_DIR, "backups"));
  assert.ok(files.some((f) => /^data-.*\.db$/.test(f)));
});
