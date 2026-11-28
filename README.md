# 🚗 KwikTrip Tracker

A small self-hosted web app for tracking which Kwik Trip / Kwik Star stores you and your friends have visited.

- **Map** of every store, with clustering, search (store #, city, address), filters and per-state progress
- **Check in** at a store (revisits allowed; progress counts unique stores), undo a check-in
- **Reviews**: six star ratings (public) plus a comment and photos that only your friends can see
- **Friends**: requests, a leaderboard, an activity feed, and read-only views of friends' maps
- **Locate me** (opt-in): centers the map on you and finds the nearest store you haven't visited. Your location stays in your browser and is never sent to the server.
- **Visit history** with CSV export
- **Admin portal**: manage users and photo settings
- Installable on your phone's home screen

## Architecture

```
browser ──► nginx (frontend container, port 80)
              ├─ /        React + Vite single-page app
              └─ /api/ ─► Express API (backend container, port 3001, not exposed)
                            └─ SQLite + photos in /app/data (host volume)
```

| Path | What it is |
|---|---|
| `backend/index.js` | Express app setup and error handling |
| `backend/routes.js` | Every API route |
| `backend/auth.js` | Sessions: a signed, httpOnly cookie |
| `backend/db.js` | Schema, additive migrations, backup on startup |
| `backend/locations.json` | Store list (generated from `stores.csv`) |
| `backend/test/` | API tests (`npm test`) |
| `frontend/src/components/` | React pages and components |
| `frontend/nginx.conf` | Static hosting + `/api` proxy |

## Data and backups

Everything that matters lives in the backend's data folder (`/app/data` in the container, `./backend/data` on the host by default):

```
data/
  data.db          SQLite database
  uploads/         review photos
  backups/         copy of data.db taken at every startup (newest 10 kept)
  session.secret   key used to sign login cookies (auto-generated)
```

The database schema only ever changes additively: tables and columns are never dropped. A backup is written before any migration runs.

Manual backup while running:

```bash
docker compose exec backend sqlite3 /app/data/data.db ".backup /app/data/backups/manual.db"
```

## Running it

### Docker (recommended)

```bash
docker compose up -d --build
# open http://localhost:5173
```

On a brand-new, empty database a bootstrap account `admin` / `admin` is created, and you'll be required to change the password on first login.

Optional settings go in a `.env` file next to `docker-compose.yml` (or in your Portainer/Dockge stack's environment):

| Variable | Default | Purpose |
|---|---|---|
| `KT_DATA_DIR` | `./backend/data` | Host folder for the database, photos and backups |
| `KT_PORT` | `5173` | Port the site is served on |
| `MAP_TILE_URL` | OpenStreetMap | Tile URL template, e.g. a Jawg/Mapbox URL with your token (baked in at build time) |
| `MAP_ATTRIBUTION` | OSM credit | Attribution HTML for your tile provider |
| `SESSION_SECRET` | auto | Key for signing login cookies; auto-generated and saved in the data folder if unset |

If you put the site behind HTTPS (Cloudflare Tunnel, a reverse proxy, etc.), make sure the proxy sends `X-Forwarded-Proto` so login cookies are marked secure.

### Local development

Requires Node.js 22.12 or newer.

```bash
# terminal 1: API on :3001 (data goes to backend/data)
cd backend && npm install && npm run dev

# terminal 2: Vite dev server on :5173, proxies /api to :3001
cd frontend && npm install && npm run dev
```

Checks:

```bash
cd backend && npm test        # API tests, run against a throwaway database
cd frontend && npm run lint && npm run build
```

GitHub Actions runs these, plus a Docker build and a store-list check, on every push and pull request. Dependabot opens weekly dependency updates.

### Updating the store list

Replace `stores.csv` with a fresh export, then:

```bash
npm install
npm run update-stores   # adds new stores to backend/locations.json (never removes)
```

## API overview

All routes are under `/api`. Everything except `register`, `login`, `logout`, `locations` and `health` needs a logged-in session. The server takes "who you are" from the session only; user IDs sent by the client are never trusted.

| Area | Routes |
|---|---|
| Auth | `POST /register`, `POST /login`, `POST /logout`, `GET /me`, `PUT /me`, `POST /me/password` |
| Stores | `GET /locations`, `GET /locations/:store/stats`, `GET /locations/:store/activity`, `POST /locations/activity-batch` |
| Visits | `GET /visits/:userId` (self/friends), `POST /visits`, `DELETE /visits/:visitId`, `GET /stats/:userId` |
| Reviews | `GET/POST /visits/:visitId/review` (multipart, photos), `DELETE /photos/:id`, `GET /users/:id/reviews`, `GET /uploads/:file` (friends only) |
| Friends | `GET /friends`, `GET /friends/activity`, `GET /friend-requests`, `GET /friend-requests/sent`, `POST /friend-request`, `PUT /friend-request/:id`, `DELETE /friends/:id`, `GET /users/search` |
| Privacy | `GET/DELETE /me/location-history` (clears location data stored by older versions) |
| Admin | `GET /admin/users`, `PUT/DELETE /admin/users/:id`, `GET/PUT /admin/settings`, `DELETE /admin/photos/:id` |
| Settings | `GET /settings` (photo limits for the review form) |

## License

Personal project, not affiliated with Kwik Trip, Inc. Store data comes from Kwik Trip's public store list. Map data © OpenStreetMap contributors.
