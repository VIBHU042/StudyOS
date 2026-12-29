# StudyOS v4 — Production Deployment & Google OAuth Guide

This guide describes how to deploy **StudyOS v4** as a live public HTTPS website without modifying your local Windows database.

---

## 1. Architecture Summary

StudyOS v4 runs as **one Node.js process** that serves:
1. The static frontend (`frontend/`)
2. The REST API (`/api/*`)
3. The Socket.IO WebSocket gateway (`/socket.io/*`)

This means you should deploy it to a **persistent Node.js host with WebSocket support** (NOT a static-only host like plain Netlify):
- Recommended options: **Railway**, **Render (Web Service)**, **Fly.io**, or a **VPS** with Docker + Nginx/Caddy.
- Database: Managed **PostgreSQL 16** (same provider, or Neon/Supabase/RDS).

---

## 2. Production Environment Variables

Configure these in your hosting dashboard (never commit `.env` to Git):

| Variable | Example (Production) | Required |
|---|---|---|
| `NODE_ENV` | `production` | Yes |
| `PORT` | `3000` (or host-assigned) | Yes |
| `APP_ORIGIN` | `https://studyos.yourdomain.com` | Yes |
| `SOCKET_CORS_ORIGIN` | `https://studyos.yourdomain.com` | Yes |
| `DATABASE_URL` | `postgresql://USER:PASS@HOST:5432/studyos?sslmode=require` | Yes |
| `SESSION_SECRET` | `64-char random secret` | Yes |
| `SESSION_COOKIE_NAME` | `studyos_session` | Yes |
| `SESSION_TTL_DAYS` | `30` | Yes |
| `RESET_TOKEN_DEBUG` | `false` | Yes (must be `false` in prod) |
| `ADMIN_EMAILS` | `you@yourdomain.com` | Recommended |
| `GOOGLE_CLIENT_ID` | `xxx.apps.googleusercontent.com` | For Google OAuth |
| `GOOGLE_CLIENT_SECRET` | `GOCSPX-xxx` | For Google OAuth |
| `GOOGLE_CALLBACK_URL` | `https://studyos.yourdomain.com/api/auth/google/callback` | For Google OAuth |
| `FREELLMAPI_BASE_URL` | Optional AI endpoint | Optional |
| `FREELLMAPI_API_KEY` | Optional AI key | Optional |

---

## 3. Google OAuth Setup (Local & Production)

1. Go to https://console.cloud.google.com/apis/credentials
2. Configure **OAuth Consent Screen** (External, add test users while in Testing mode).
3. Create **OAuth 2.0 Client ID → Web application**.
4. Add **Authorized JavaScript origins**:
   - `http://localhost:3000`
   - `https://studyos.yourdomain.com`
5. Add **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://studyos.yourdomain.com/api/auth/google/callback`
6. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` in your environment. Restart the server.

---

## 4. Build, Migration & Startup Commands

```bash
cd backend
npm ci
npm run prisma:generate
npm run prisma:migrate
npm run seed
npm start
```

- Always use `prisma migrate deploy` (`npm run prisma:migrate`) in production — **never** `migrate dev` or `migrate reset`.

---

## 5. Safe Migration of Your Local Windows PostgreSQL Database

1. Back up local DB on Windows (port `2306`):
   ```powershell
   pg_dump -h 127.0.0.1 -p 2306 -U postgres -d studyos -Fc -f studyos_backup.dump
   ```
2. Restore into your production PostgreSQL DB:
   ```bash
   pg_restore --no-owner --no-acl -d "$PRODUCTION_DATABASE_URL" studyos_backup.dump
   ```
3. Run `npm run prisma:migrate` and `npm run seed` (both are idempotent).

---

## 6. HTTPS, Domain, Security & Backups

- **HTTPS**: Automatic on Railway/Render/Fly.io (or Caddy/Let's Encrypt on a VPS). Required so `Secure` HTTP-only session cookies work.
- **CORS & CSRF**: Setting `NODE_ENV=production` and exact `APP_ORIGIN` / `SOCKET_CORS_ORIGIN` enables strict cookie flags (`HttpOnly`, `SameSite=Lax`, `Secure`) and cross-origin CSRF rejection on mutating `/api/*` routes.
- **WebSockets**: Ensure your host/proxy forwards `Upgrade` and `Connection: upgrade` headers for `/socket.io/*`.
- **Backups**: Enable automated daily PostgreSQL snapshots on your database host and keep a local `.dump` backup before major upgrades.
- **Logging & Monitoring**: Monitor `/api/health` (`{ status: "ok" }`) with an uptime check.
