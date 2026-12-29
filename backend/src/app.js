const path = require('path');
const express = require('express');
const env = require('./config/env');
const { apiLimiter } = require('./middleware/rateLimit');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth');
const workspaceRoutes = require('./routes/workspaces');
const studyRoutes = require('./routes/study');
const timerRoutes = require('./routes/timer');
const assessmentRoutes = require('./routes/assessments');
const analyticsRoutes = require('./routes/analytics');
const socialRoutes = require('./routes/social');
const platformRoutes = require('./routes/platform');

function createApp() {
  const app = express();

  // Security headers (graceful fallback if optional package unavailable)
  try {
    const helmet = require('helmet');
    app.use(helmet({ contentSecurityPolicy: false }));
  } catch (_) {}

  try {
    const cors = require('cors');
    app.use(cors({ origin: env.appOrigin, credentials: true }));
  } catch (_) {}

  try {
    const cookieParser = require('cookie-parser');
    app.use(cookieParser());
  } catch (_) {}

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'studyos-v4', realtime: 'socket.io', time: new Date().toISOString() });
  });

  // REST API (v3 preserved + v4 social platform)
  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api', socialRoutes);
  app.use('/api', platformRoutes);
  app.use('/api', workspaceRoutes);
  app.use('/api/workspaces/:workspaceId', studyRoutes);
  app.use('/api/workspaces/:workspaceId', timerRoutes);
  app.use('/api/workspaces/:workspaceId', assessmentRoutes);
  app.use('/api/workspaces/:workspaceId', analyticsRoutes);

  // Serve preserved StudyOS frontend
  const frontendDir = path.resolve(__dirname, '../../frontend');
  app.use(express.static(frontendDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(frontendDir, 'index.html'));
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
