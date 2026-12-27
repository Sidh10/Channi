# One container: the API, the built web app and the Python audit engine (decisions.md D41).
# Postgres is separate: pass DATABASE_URL. See docs/deploy.md.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY audit-engine/requirements.txt audit-engine/requirements.txt
RUN python3 -m venv audit-engine/.venv \
 && audit-engine/.venv/bin/pip install --no-cache-dir -r audit-engine/requirements.txt

COPY backend/package.json backend/package-lock.json backend/
RUN cd backend && npm ci --omit=dev

COPY frontend/package.json frontend/package-lock.json frontend/
RUN cd frontend && npm ci

COPY . .
RUN cd frontend && npm run build

# HOST=0.0.0.0 is refused without DEMO_TOKEN (D32), so the container won't start unguarded.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
EXPOSE 4000
WORKDIR /app/backend
# Migrate, seed the synthetic city on first start (a seeded database is left as it is), then serve.
CMD ["sh", "-c", "node scripts/migrate.js && (node scripts/seed.js || echo 'seed skipped') && exec node src/server.js"]
