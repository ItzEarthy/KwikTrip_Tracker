FROM node:26-bookworm-slim

# sqlite3 CLI is handy for manual backups: docker compose exec backend sqlite3 /app/data/data.db .backup /app/data/manual.db
RUN apt-get update \
 && apt-get install -y --no-install-recommends sqlite3 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/app/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Runs as root on purpose: the existing data folder on the NAS is root-owned (700).
CMD ["node", "index.js"]
