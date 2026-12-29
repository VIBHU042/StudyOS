const path = require('path');
const fs = require('fs');

// Load root .env if present (and dotenv is installed)
const rootEnv = path.resolve(__dirname, '../../../.env');
const localEnv = path.resolve(__dirname, '../../.env');
try {
  const dotenv = require('dotenv');
  if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
  if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });
} catch (_) {
  // dotenv optional during lightweight unit tests
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 3000,
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:3000',
  databaseUrl: process.env.DATABASE_URL || '',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'studyos_session',
  sessionTtlDays: Math.max(1, Number(process.env.SESSION_TTL_DAYS) || 30),
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret-change-in-production-32bytes',
  resetTokenDebug: process.env.RESET_TOKEN_DEBUG === 'true' || process.env.NODE_ENV !== 'production',
  freeLlmBaseUrl: (process.env.FREELLMAPI_BASE_URL || 'http://127.0.0.1:3001/v1').replace(/\/+$/, ''),
  freeLlmApiKey: process.env.FREELLMAPI_API_KEY || '',
  freeLlmModel: process.env.FREELLMAPI_MODEL || 'auto'
};

module.exports = env;
