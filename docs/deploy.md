# Deploying Chhanni

The app is one Node server that serves the API, the built web app and runs the Python audit engine, plus a Postgres database. It runs the same way on the stage laptop and on a host (decisions.md D41).

## What it needs

| Setting | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres 16 or 17. Add `?sslmode=require` if your host asks for SSL. |
| `DEMO_TOKEN` | yes, when public | 16+ characters. Guards reset, tampering, audit, flags, fast-forward and receipts (D32). The server refuses `HOST=0.0.0.0` without it. Type it once in the app under Operator (the sliders icon). Not real sign-in. |
| `HOST` | `0.0.0.0` on a host | `127.0.0.1` by default (this machine only). The Dockerfile sets `0.0.0.0`. |
| `PORT` | optional | `4000` by default; most hosts set it for you. |
| `GEMINI_API_KEY` | for real photo scans | Without it, camera and upload scans fail fast with a message and the illustrated samples still work (D31). Free-tier uploads may be used by Google to improve its products. |
| `PHOTO_UPLOAD=off` | optional | Offline stage mode: camera and upload off, samples only (D30). |
| `CLEANUP_CREDITS=off` | optional | Hides cleanup credits (D40). |

Everything shown is synthetic or simulated, on any host. A public link lets anyone scan photos (using your Gemini quota) and read the synthetic ledger; only the operator token changes demo state.

## The camera needs https

Browsers only open the camera on a secure page: `https://…`, or `http://localhost` on the machine itself. So:

- **Stage laptop:** `http://localhost:4000` works with the laptop's webcam.
- **A phone on the same Wi-Fi** opening `http://<laptop-ip>:4000` gets no live camera. The **Upload** button still works there and opens the phone's own camera app.
- **A host with https** (most give you one) gets the live camera on phones and laptops.

## Option A: Docker (any container host, or locally)

```sh
docker build -t chhanni .
docker run -p 4000:4000 \
  -e DATABASE_URL=postgresql://user:pass@host:5432/chhanni \
  -e DEMO_TOKEN=change-me-to-16-plus-chars \
  -e GEMINI_API_KEY=... \
  chhanni
```

On start it applies migrations, seeds the synthetic city if the database is empty (about 15 s the first time; a seeded database is left alone), then serves on `PORT`.

Locally with the bundled database: `DEMO_TOKEN=change-me-to-16-plus-chars docker compose --profile app up --build`, then open http://localhost:4000.

## Option B: without Docker

Node 22.9+ and Python 3.11+ on the machine.

```sh
cd audit-engine && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && cd ..
cd frontend && npm ci && npm run build && cd ..
cd backend && npm ci --omit=dev
node scripts/migrate.js && node scripts/seed.js   # seed once
HOST=0.0.0.0 DEMO_TOKEN=... DATABASE_URL=... node src/server.js
```

On Windows the engine is found at `audit-engine/.venv/Scripts/python.exe`; elsewhere `audit-engine/.venv/bin/python`. `AUDIT_ENGINE_PYTHON` overrides it.

## After deploying

1. Open the site, click the sliders icon (Operator), paste the token, then **Reset demo data**.
2. Scan a sample lot, run the audit, open Credits. If a step says "operator token required", the token is missing in this browser.
3. With `GEMINI_API_KEY` set, take one real photo on the Scan page to check the vision call works from the host.
