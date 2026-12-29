const http = require('http');
const env = require('./config/env');
const { createApp } = require('./app');
const { getPrisma } = require('./db/prisma');
const { attachSocketServer } = require('./realtime/socketServer');
const { hashPassword } = require('./utils/crypto');

const app = createApp();
const server = http.createServer(app);
const io = attachSocketServer(server);
app.set('io', io);

async function maybeBootstrapAdmin() {
  const username = String(process.env.ADMIN_BOOTSTRAP_USERNAME || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_BOOTSTRAP_PASSWORD || '');
  if (!username || !password || password.length < 8) return;
  try {
    const prisma = getPrisma();
    const count = await prisma.adminAccount.count();
    if (count === 0) {
      await prisma.adminAccount.create({
        data: { username, passwordHash: hashPassword(password), mustChangePassword: true, isActive: true }
      });
      console.log(`[Admin Bootstrap] Initial admin account "${username}" created. Password change required on first login.`);
    }
  } catch (err) {
    console.warn('[Admin Bootstrap] Skipped:', err.message);
  }
}

server.listen(env.port, () => {
  console.log(`StudyOS v4 server running on http://localhost:${env.port} (${env.nodeEnv})`);
  if (io) console.log('Socket.IO real-time server attached.');
  maybeBootstrapAdmin();
});

async function shutdown(signal) {
  console.log(`\n${signal} received. Shutting down gracefully…`);
  if (io) io.close();
  server.close(async () => {
    try { await getPrisma().$disconnect(); } catch (_) {}
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
