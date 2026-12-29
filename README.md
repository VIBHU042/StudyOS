# StudyOS v4 — Multiplayer Social Study Platform

An all-in-one academic workspace combining a clean study planner, Focus Center (with custom `3h / 1h` Pomodoro & Zen Fullscreen Studio), **Google Sign-In**, **18-preset Theme Studio**, **Friend Activity Dashboards**, **real-time multiplayer Study Rooms (Socket.IO)**, **WhatsApp/Discord-style Chat + 20 Original SVG Stickers**, **Events & XP Economy**, **Admin Dashboard**, and an optional **AI Study Coach via FreeLLMAPI**.

## What's Inside

- **Frontend (`frontend/`)**: Preserved StudyOS v2/v3 visual identity + Theme Engine (`themes.css`, `theme-studio.js`), Socket.IO client wrapper (`realtime-client.js`), offline sync queue (`offline.js`), timestamp timer engine (`timer-engine.js`), and AI Coach / Auth bridge (`bridge.js`, `platform-ui.js`).
- **Backend (`backend/`)**: Express REST API + authenticated **Socket.IO** server (`realtime/socketServer.js`), **Google OAuth / OpenID Connect** (`googleAuthService.js`), mutual friends & privacy controls (`socialService.js`), Study Rooms with owner/moderator/member RBAC (`roomService.js`), direct/group messaging & stickers (`messagingService.js`), verified events & admin audit logging (`eventsService.js`), authoritative server-side XP & streaks (`gamificationService.js`), v2→v3/v4 migration (`migrationService.js`), and **FreeLLMAPI** AI proxy (`aiService.js`).
- **Database (`prisma/schema.prisma`)**: Additive PostgreSQL + Prisma schema preserving all v3 models plus 24+ new social, room, chat, sticker, theme, event, badge, notification, and admin audit models.
- **Seed Data (`prisma/seed.js`)**: Seeds 8 exam tracks, **18 original inspired theme presets**, **5 original SVG sticker packs (20 vector stickers)**, starter badges, XP store items, and 2 events.

## Local Development Setup

1. **Copy environment template and fill values:**
   ```bash
   cp .env.example .env
   ```
2. **Start PostgreSQL 16:**
   ```bash
   docker compose up -d db
   ```
3. **Install backend dependencies, migrate & seed:**
   ```bash
   cd backend
   npm install
   npx prisma migrate dev --schema=../prisma/schema.prisma --name v4_social_platform
   node ../prisma/seed.js
   ```
4. **Start the server (Express + Socket.IO):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Manual Configuration Checklist (Before Going Live)

1. **Google Sign-In (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`)**
   - Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
   - Create an **OAuth 2.0 Client ID** (Web application).
   - Add authorized redirect URI: `https://<your-domain>/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback` for local dev).
2. **Secrets & Domain**
   - Set a strong random `SESSION_SECRET` (32+ chars).
   - Set `APP_ORIGIN` and `SOCKET_CORS_ORIGIN` to your public HTTPS URL.
   - Set `ADMIN_EMAILS=you@gmail.com` to unlock the protected `/api/admin/*` dashboard routes.
3. **Database Backup**
   ```bash
   pg_dump "$DATABASE_URL" > studyos_backup_$(date +%Y%m%d).sql
   ```
4. **Optional AI Study Coach (FreeLLMAPI)**
   - Run `docker compose --profile ai up -d` (locked to `127.0.0.1:3001`), add provider keys in its dashboard, and paste the unified key into `FREELLMAPI_API_KEY`.

## Running Tests

```bash
node --test tests/*.test.js
```
