# StudyOS v4 — Windows Local-Testing Guide

This guide matches the actual files in this repository (`backend/package.json`, `.env.example`, `docker-compose.yml`, and `prisma/schema.prisma`). It does **not** assume Docker or PostgreSQL is already installed on your laptop.

---

## 1. Prerequisites

1. **Node.js 22 LTS** — https://nodejs.org (check with `node -v` and `npm -v`)
2. **Git for Windows** — https://git-scm.com
3. **PostgreSQL 16** — choose **Option A** OR **Option B**:
   - **Option A (No Docker):** Download PostgreSQL 16 for Windows from https://www.postgresql.org/download/windows/ (remember the password you set for the `postgres` user). Create a database named `studyos`.
   - **Option B (Docker Desktop):** Install Docker Desktop for Windows from https://www.docker.com/products/docker-desktop/ and run `docker compose up -d db`.

---

## 2. Clone and Create `.env`

Open **PowerShell**:

```powershell
git clone https://github.com/VIBHU042/StudyOS.git
cd StudyOS
Copy-Item .env.example .env
```

Open `.env` in Notepad / VS Code and configure these values (actual keys from `.env.example`):

| Variable | Default in `.env.example` | What to set |
|---|---|---|
| `NODE_ENV` | `development` | Keep `development` locally |
| `PORT` | `3000` | Keep `3000` |
| `APP_ORIGIN` | `http://localhost:3000` | Keep `http://localhost:3000` |
| `SOCKET_CORS_ORIGIN` | `http://localhost:3000` | Keep `http://localhost:3000` |
| `SESSION_COOKIE_NAME` | `studyos_session` | Keep default |
| `SESSION_TTL_DAYS` | `30` | Keep default |
| `SESSION_SECRET` | placeholder | Replace with a random string (`32+` characters) |
| `RESET_TOKEN_DEBUG` | `false` | Optional: `true` for local password-reset token testing |
| `ADMIN_EMAILS` | empty | Your email if you want admin access on signup/login |
| `DATABASE_URL` | `postgresql://studyos:studyos_dev_password@127.0.0.1:5432/studyos?schema=public` | Use this for Docker (Option B), or replace user/password for native Postgres (Option A) |
| `GOOGLE_CLIENT_ID` | empty | Optional (leave blank to use email/password sign-in) |
| `GOOGLE_CLIENT_SECRET` | empty | Optional |
| `GOOGLE_CALLBACK_URL` | `http://localhost:3000/api/auth/google/callback` | Optional |
| `FREELLMAPI_BASE_URL` | `http://127.0.0.1:3001/v1` | Optional |
| `FREELLMAPI_API_KEY` | empty | Optional |
| `FREELLMAPI_MODEL` | `auto` | Optional |

> Never commit your `.env` file to GitHub (it is ignored by `.gitignore`).

---

## 3. Start PostgreSQL

- **If using Option A (native PostgreSQL):** ensure the PostgreSQL Windows service is running, and confirm `DATABASE_URL` in `.env` points to your `studyos` database.
- **If using Option B (Docker Desktop):** from the `StudyOS` root folder:
  ```powershell
  docker compose up -d db
  ```

---

## 4. Install Dependencies, Migrate, Seed & Start

From the `StudyOS` root folder (exact scripts from `backend/package.json`):

```powershell
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate:dev -- --name init
npm run seed
npm run dev
```

You should see:
```text
StudyOS v4 server running on http://localhost:3000 (development)
Socket.IO real-time server attached.
```

---

## 5. Run Automated Unit Tests (Mocked)

In a second PowerShell window inside `StudyOS/backend`:

```powershell
npm test
```

*(Runs `node --test ../tests/*.test.js` — note these unit tests use in-memory mocks, not your live PostgreSQL database.)*

---

## 6. Local End-to-End Test Checklist (Real PostgreSQL)

Open **two separate browser sessions**:
- Window 1 (Normal): **User A** → `http://localhost:3000`
- Window 2 (Incognito / separate profile): **User B** → `http://localhost:3000`

1. **Auth & Onboarding:** Register/sign in as User A and User B with different emails (or Google OAuth if configured). Pick different exam tracks.
2. **Original StudyOS Tabs:** In User A, log a session, add a chapter, toggle a habit, log a test report, refresh the page, and verify all data persists from PostgreSQL. Confirm User B does NOT see User A's data.
3. **Safe `studyos.v1` Migration:** In **Account → Import v2 Backup**, load `studyos.v1` (or upload a JSON backup), click **1. Download Backup (JSON)**, review preview & conflicts, check confirmation, and import. Import the **same** backup a second time and verify `0` duplicate records/XP are added and your `localStorage` is untouched.
4. **Friends & Privacy:** Copy User B's `SOS-XXXXXX` ID from **Profile & Privacy**. Search & send a friend request from User A, accept in User B. Open User B's **Activity** and confirm hidden fields stay hidden.
5. **Study Rooms, Chat & Timers:** User A creates a private room and invites User B. Both join, start Focus Center timers, confirm both timers tick live, send text + SVG stickers, refresh the page, and verify chat history persists.
6. **Rankings (Opt-in):** Open **Community → Rankings**. Switch between `Friends` / `Global` / `Exam Track` and `Weekly` / `Monthly` / `XP` / `Consistency`. Toggle opt-out in **Profile & Privacy** and verify the user disappears from that leaderboard.
