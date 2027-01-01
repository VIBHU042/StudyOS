const path = require('path');
const express = require('express');
const env = require('./config/env');
const { apiLimiter } = require('./middleware/rateLimit');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { isOriginAllowed } = require('./utils/origins');

const authRoutes = require('./routes/auth');
const workspaceRoutes = require('./routes/workspaces');
const studyRoutes = require('./routes/study');
const timerRoutes = require('./routes/timer');
const assessmentRoutes = require('./routes/assessments');
const analyticsRoutes = require('./routes/analytics');
const socialRoutes = require('./routes/social');
const platformRoutes = require('./routes/platform');
const supportRoutes = require('./routes/support');
const adminPortalRoutes = require('./routes/admin');
const focusBlockerRoutes = require('./routes/focusBlocker');
const motivationRoutes = require('./routes/motivation');

function createCsrfMiddleware({ isProd = env.isProd, allowedOrigins = env.allowedOrigins } = {}) {
  return (req, res, next) => {
    if (isProd && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers?.origin;
      if (origin && !isOriginAllowed(origin, allowedOrigins, req)) {
        const host = req.headers?.['x-forwarded-host'] || (typeof req.get === 'function' ? req.get('host') : '') || req.headers?.host || '';
        console.warn(`[CSRF] Blocked cross-origin ${req.method} ${req.originalUrl || req.path || ''} — origin=${origin} host=${host}`);
        return res.status(403).json({ error: { code: 'CSRF_FORBIDDEN', message: 'Cross-origin request blocked.' } });
      }
    }
    next();
  };
}

function createApp() {
  const app = express();

  // Trust Render's reverse proxy before CORS, CSRF, cookies, rate limits, and routes
  app.set('trust proxy', 1);

  // Security headers (graceful fallback if optional package unavailable)
  try {
    const helmet = require('helmet');
    app.use(helmet({ contentSecurityPolicy: false }));
  } catch (_) {}

  try {
    const cors = require('cors');
    app.use(cors({
      origin(origin, callback) {
        if (!origin || isOriginAllowed(origin, env.allowedOrigins)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true
    }));
  } catch (_) {}

  try {
    const cookieParser = require('cookie-parser');
    app.use(cookieParser());
  } catch (_) {}

  app.use(express.json({ limit: '10mb' }));

  // Health & version checks (Render healthCheckPath uses /api/health)
  const UI_VERSION = '4.11.2-screentime-dashboard-xp';
  const healthPayload = (_req, res) => {
    res.json({ status: 'ok', service: 'studyos-v4', uiVersion: UI_VERSION, realtime: 'socket.io', time: new Date().toISOString() });
  };
  app.get('/api/health', healthPayload);
  app.get('/health', healthPayload);
  app.get('/api/version', (_req, res) => {
    res.json({ uiVersion: UI_VERSION, time: new Date().toISOString() });
  });

  // CSRF defense-in-depth: allow configured origins, RENDER_EXTERNAL_URL, and genuine same-origin requests behind proxy
  app.use('/api', createCsrfMiddleware());

  // REST API (v3 preserved + v4 social platform + v4.1 support & private admin portal + v4.5 focus blocker + v4.7 motivation)
  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/admin-portal', adminPortalRoutes);
  app.use('/api', socialRoutes);
  app.use('/api', platformRoutes);
  app.use('/api', focusBlockerRoutes);
  app.use('/api', motivationRoutes);
  app.use('/api', workspaceRoutes);
  app.use('/api/workspaces/:workspaceId', studyRoutes);
  app.use('/api/workspaces/:workspaceId', timerRoutes);
  app.use('/api/workspaces/:workspaceId', assessmentRoutes);
  app.use('/api/workspaces/:workspaceId', analyticsRoutes);

  // Serve preserved StudyOS frontend + standalone Private Admin Portal page
  const frontendDir = path.resolve(__dirname, '../../frontend');
  app.use(express.static(frontendDir, {
    maxAge: env.isProd ? '7d' : 0,
    setHeaders(res, filePath) {
      const lower = filePath.toLowerCase();
      if (
        lower.endsWith('sw.js') ||
        lower.endsWith('.js') ||
        lower.endsWith('.css') ||
        lower.endsWith('.html') ||
        lower.endsWith('.webmanifest')
      ) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      } else if (
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp') ||
        lower.endsWith('.svg') ||
        lower.endsWith('.woff2') ||
        lower.endsWith('.ico')
      ) {
        res.setHeader('Cache-Control', env.isProd ? 'public, max-age=604800, immutable' : 'no-cache');
      }
      if (lower.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json');
      }
    }
  }));
  app.get('/admin', (_req, res) => {
    res.sendFile(path.join(frontendDir, 'admin.html'));
  });
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(frontendDir, 'index.html'));
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp, createCsrfMiddleware };
