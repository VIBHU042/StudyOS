const path = require('path');
const fs = require('fs');

const rootEnv = path.resolve(__dirname, '../../../.env');
const localEnv = path.resolve(__dirname, '../../.env');
try {
  const dotenv = require('dotenv');
  if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
  if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });
} catch (_) {}

const { normalizeOrigin, parseOriginList } = require('../utils/origins');

const adminEmails = String(process.env.ADMIN_EMAILS || '')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean);

const renderExternalUrl = normalizeOrigin(process.env.RENDER_EXTERNAL_URL || '');
const allowedOrigins = parseOriginList(
  process.env.APP_ORIGIN || 'http://localhost:3000',
  renderExternalUrl
);
const socketAllowedOrigins = parseOriginList(
  process.env.SOCKET_CORS_ORIGIN || '',
  allowedOrigins
);
const primaryAppOrigin = allowedOrigins[0] || renderExternalUrl || 'http://localhost:3000';

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 3000,
  renderExternalUrl,
  appOrigin: primaryAppOrigin,
  allowedOrigins,
  socketCorsOrigin: socketAllowedOrigins[0] || primaryAppOrigin,
  socketAllowedOrigins,
  databaseUrl: process.env.DATABASE_URL || '',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'studyos_session',
  adminCookieName: process.env.ADMIN_COOKIE_NAME || 'studyos_admin_session',
  sessionTtlDays: Math.max(1, Number(process.env.SESSION_TTL_DAYS) || 30),
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret-change-in-production-32bytes',
  resetTokenDebug: process.env.RESET_TOKEN_DEBUG === 'true' || process.env.NODE_ENV !== 'production',
  adminEmails,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleCallbackUrl: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/api/auth/google/callback',
  freeLlmBaseUrl: (process.env.FREELLMAPI_BASE_URL || 'http://127.0.0.1:3001/v1').replace(/\/+$/, ''),
  freeLlmApiKey: process.env.FREELLMAPI_API_KEY || '',
  freeLlmModel: process.env.FREELLMAPI_MODEL || 'auto'
};

module.exports = env;
