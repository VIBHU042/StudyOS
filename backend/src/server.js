const env = require('./config/env');
const { createApp } = require('./app');
const { getPrisma } = require('./db/prisma');

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`StudyOS v3 server running on http://localhost:${env.port} (${env.nodeEnv})`);
});

async function shutdown(signal) {
  console.log(`\n${signal} received. Shutting down gracefully…`);
  server.close(async () => {
    try {
      await getPrisma().$disconnect();
    } catch (_) {}
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
