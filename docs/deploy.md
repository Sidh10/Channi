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
- **A host with https** (most give you one), or the laptop behind a tunnel (Option C), gets the live camera on phones and laptops.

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

## Option C: a live https link to the stage laptop (Windows)

The backend, database and Gemini key stay on the laptop; a free Cloudflare quick tunnel gives it a public `https://….trycloudflare.com` link, so phones get the live camera too. No account needed. The link changes every time the tunnel restarts, quick tunnels allow at most 200 requests at once and have no uptime guarantee (fine for a demo, not for production).

**Once:**

```powershell
winget install --id Cloudflare.cloudflared
git fetch origin
git checkout claude/project-thread-uzk7c7   # until PR 16 is merged; then: git checkout main; git pull
cd frontend; npm install; npm run build; cd ..
```

**Set an operator token** (the link is public, so this is not optional here). Make one:

```powershell
-join ((48..57) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
```

and add `DEMO_TOKEN=<that value>` to `.env` in the repo root, next to `GEMINI_API_KEY`. Without it anyone with the link could reset the demo or confirm flags.

**Every time, three PowerShell windows from the repo root:**

| # | Command | Leave running |
|---|---|---|
| 1 | `cd backend; npm run db:start` | yes (Postgres) |
| 2 | `cd backend; npm start` | yes (API + built app on http://localhost:4000) |
| 3 | `cloudflared tunnel --url http://127.0.0.1:4000` | yes; it prints the `https://….trycloudflare.com` link |

Use `127.0.0.1`, not `localhost`, in window 3: on Windows `localhost` can resolve to `::1`, where the API is not listening. The API keeps listening on this laptop only; the tunnel is what reaches it.

**Then:** open the link on the phone, tap the sliders icon (Operator), paste the token, Save. On Scan, tap Start camera and allow it; the phone uses its rear camera (Flip switches). On the laptop itself only its front camera exists, so take real photos on the phone.

**Keep in mind:**
- The laptop must stay awake and online; closing window 3 kills the link.
- A printed QR label holds the link it was printed from, so it stops opening once the tunnel restarts.
- Photo scans are open to anyone with the link and use your Gemini free-tier quota; don't post the link publicly.
- For a link that doesn't change, use a named Cloudflare tunnel on a domain you own (needs a Cloudflare account), or host with Option A.

**If the link opens on the laptop but not on the phone:**
- **"127.0.0.1 refused to connect" or "localhost refused to connect"**: the phone was given the laptop's own address. `127.0.0.1` and `localhost` always mean the device itself, so on a phone they point at the phone. Use the `https://….trycloudflare.com` link that window 3 prints.
- **Nothing loads, or "site can't be reached"**: usually the phone's network, not the app. Some mobile networks and DNS settings don't resolve `trycloudflare.com` links. Put the phone on the same Wi-Fi as the laptop, or on Android set Settings → Network → Private DNS to `one.one.one.one`, then reload.
- **Typed the link by hand**: copy it exactly, it must start with `https://`. Send it to yourself (WhatsApp, email) and tap it.
- **Blank white page**: open the link in Chrome (Android) or Safari (iPhone), not an in-app browser, and update the browser. Then reload.
- **Page loads, camera doesn't start**: allow camera for the site (tap the lock icon by the address → Permissions → Camera), then tap Start camera again. If it still fails, Upload opens the phone's own camera.
- **Upload says "Vision model request failed (400)" and there is no camera viewfinder**: the laptop is running an old checkout from before Gemini support (it still calls Claude). Check out PR 16's branch (or `main` once merged), run `npm install` in `backend` and `frontend`, rebuild the frontend and restart `npm start`.
- **Buttons say "operator token required"**: paste the token under the sliders icon on the phone too; each browser keeps its own copy.

**Why not Vercel:** Vercel runs short-lived functions and static files. This app needs a long-running Node server that starts the Python audit engine, plus Postgres, so the frontend alone on Vercel would still need this backend somewhere. The tunnel keeps everything on the laptop as it is on stage.

## After deploying

1. Open the site, click the sliders icon (Operator), paste the token, then **Reset demo data**.
2. Scan a sample lot, run the audit, open Credits. If a step says "operator token required", the token is missing in this browser.
3. With `GEMINI_API_KEY` set, take one real photo on the Scan page to check the vision call works from the host.
