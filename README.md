# StudyOS v3 — Full-Stack Web App

Production-ready full-stack upgrade of **StudyOS v2** built with:

- **Frontend:** Preserved StudyOS v2 HTML, CSS & modular JavaScript (`frontend/`) — Light & Dark themes, Cobalt accent, Zen Fullscreen Studio, custom `3h / 1h` Pomodoro, offline sync queue (`Saved / Saving / Offline / Pending sync / Sync failed`).
- **Backend:** Node.js + Express REST API (`backend/`) — cookie-based server-managed sessions, `scrypt` password hashing, Zod validation, Helmet security headers, rate limiting, and atomic database transactions.
- **Database:** PostgreSQL 16 + Prisma ORM (`prisma/schema.prisma`).
- **AI Study Coach (Optional):** Integrated with **[FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi)** (`POST ${FREELLMAPI_BASE_URL}/chat/completions`) via server-side proxy — zero API keys exposed to the browser.

## Project Structure

```text
studyos/
├── frontend/
│   ├── index.html
│   ├── css/                  # tokens.css, app.css (preserved StudyOS v2 design)
│   ├── js/                   # api.js, offline.js, timer-engine.js, bridge.js, views.js, app.js, charts.js, tracks.js, icons.js
│   └── assets/
├── backend/
│   ├── package.json
│   └── src/
│       ├── config/env.js
│       ├── db/prisma.js
│       ├── middleware/       # auth, errorHandler, rateLimit, validate
│       ├── routes/           # auth, workspaces, study, timer, assessments, analytics (incl. migration & AI)
│       ├── services/         # gamification, workspace, timer, analytics, migration, ai (FreeLLMAPI)
│       ├── utils/            # crypto, dates, errors, tracks
│       ├── app.js
│       └── server.js
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.js
├── tests/
│   └── api.test.js
├── docker-compose.yml
├── Dockerfile
├── .env.example
└── StudyOS-v2.html           # Original standalone build preserved as reference
```

## Quick Start (Local Development)

1. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
2. **Start PostgreSQL 16 (Docker):**
   ```bash
   docker compose up -d db
   ```
3. **Install dependencies, run migrations & seed exam tracks:**
   ```bash
   cd backend
   npm install
   npx prisma migrate dev --schema=../prisma/schema.prisma --name init
   node ../prisma/seed.js
   ```
4. **Start the server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Enable AI Study Coach via FreeLLMAPI

1. Run FreeLLMAPI (either via Docker profile `docker compose --profile ai up -d` or following [tashfeenahmed/freellmapi](https://github.com/tashfeenahmed/freellmapi)).
2. Create a unified API key in the FreeLLMAPI dashboard.
3. Add to `.env`:
   ```env
   FREELLMAPI_BASE_URL=http://127.0.0.1:3001/v1
   FREELLMAPI_API_KEY=freellmapi-your-unified-key
   FREELLMAPI_MODEL=auto
   ```
4. Restart the backend and click **AI Coach** in the StudyOS top bar.

## Run Automated Tests

The test suite uses Node.js 22's built-in test runner (`node:test`) and validates password hashing, tokens, timezone dates, authoritative server-side XP & weekly freeze limits, multi-tab active timer locking, sleep-gap detection, atomic idempotent lap-to-routine sync, lecture timestamp memory, streak calculation, and StudyOS v2 → v3 backup migration:

```bash
node --test tests/api.test.js
```

## Migrating Existing StudyOS v2 Data

1. In StudyOS v2, open **Settings & Data → Export Student JSON**.
2. In StudyOS v3 (signed in), call `POST /api/workspaces/:workspaceId/migration/preview` (dry-run duplicate check) and then `POST /api/workspaces/:workspaceId/migration/import`.
