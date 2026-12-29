const http = require('http');
const env = require('./config/env');
const { createApp } = require('./app');
const { getPrisma } = require('./db/prisma');
const { attachSocketServer } = require('./realtime/socketServer');

const app = createApp();
const server = http.createServer(app);
const io = attachSocketServer(server);
app.set('io', io);

server.listen(env.port, () => {
  console.log(`StudyOS v4 server running on http://localhost:${env.port} (${env.nodeEnv})`);
  if (io) console.log('Socket.IO real-time server attached.');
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
