// Real-time Socket.IO gateway: Presence, Study Rooms, Live Timers, Chat, Typing Indicators & Notifications
const env = require('../config/env');
const { getPrisma } = require('../db/prisma');
const { hashToken } = require('../utils/crypto');
const roomService = require('../services/roomService');
const messagingService = require('../services/messagingService');

function parseCookieHeader(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function attachSocketServer(httpServer) {
  let Server;
  try {
    ({ Server } = require('socket.io'));
  } catch (_) {
    console.warn('[Socket.IO] Package not installed yet. Run npm install inside backend/ to enable real-time rooms.');
    return null;
  }

  const { isOriginAllowed } = require('../utils/origins');
  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || isOriginAllowed(origin, env.socketAllowedOrigins)) {
          return callback(null, true);
        }
        return callback(new Error('CORS_ORIGIN_NOT_ALLOWED'));
      },
      credentials: true
    },
    pingTimeout: 20000,
    pingInterval: 25000
  });

  // Authenticate every WebSocket connection using the same server-managed session cookie
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers?.cookie || '');
      const rawToken = cookies[env.sessionCookieName] || socket.handshake.auth?.token;
      if (!rawToken) return next(new Error('UNAUTHORIZED'));

      const prisma = getPrisma();
      const session = await prisma.authSession.findUnique({
        where: { tokenHash: hashToken(rawToken) },
        include: { user: { select: { id: true, name: true, username: true, studyOsId: true, role: true } } }
      });
      if (!session || session.expiresAt < new Date()) return next(new Error('SESSION_EXPIRED'));

      socket.user = session.user;
      next();
    } catch (err) {
      next(err);
    }
  });

  io.on('connection', async (socket) => {
    const prisma = getPrisma();
    const userId = socket.user.id;

    // Personal notification & multi-tab sync channel
    socket.join(`user:${userId}`);
    await prisma.user.update({ where: { id: userId }, data: { isOnline: true, lastSeenAt: new Date() } }).catch(() => {});
    io.emit('presence:update', { studyOsId: socket.user.studyOsId, isOnline: true });

    socket.on('room:join', async ({ roomId }, ack) => {
      try {
        await messagingService.assertRoomAccess(prisma, roomId, userId);
        socket.join(`room:${roomId}`);
        socket.to(`room:${roomId}`).emit('room:presence', { roomId, user: socket.user, status: 'online' });
        if (ack) ack({ ok: true });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:leave', ({ roomId }) => {
      socket.leave(`room:${roomId}`);
      socket.to(`room:${roomId}`).emit('room:presence', { roomId, user: socket.user, status: 'left' });
    });

    // Server-authoritative timestamp sync — NEVER sends 1s network ticks!
    socket.on('timer:sync', async (payload, ack) => {
      try {
        if (payload.roomId) {
          const updated = await roomService.syncRoomMemberTimer(prisma, { userId, ...payload });
          io.to(`room:${payload.roomId}`).emit('room:timer_update', {
            roomId: payload.roomId,
            userId,
            studyOsId: socket.user.studyOsId,
            ...updated,
            serverNow: new Date().toISOString()
          });
        }
        // Mirror timer state across this user's own open tabs/devices
        socket.to(`user:${userId}`).emit('timer:self_sync', { ...payload, serverNow: new Date().toISOString() });
        if (ack) ack({ ok: true });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('chat:typing', ({ roomId, conversationId, isTyping }) => {
      const target = roomId ? `room:${roomId}` : conversationId ? `conv:${conversationId}` : null;
      if (target) {
        socket.to(target).emit('chat:typing', {
          roomId, conversationId, user: socket.user, isTyping: Boolean(isTyping)
        });
      }
    });

    socket.on('dm:typing', ({ conversationId }) => {
      if (!conversationId) return;
      const payload = { conversationId, user: socket.user, isTyping: true };
      socket.to(`conv:${conversationId}`).emit('dm:typing', payload);
      socket.to(`conv:${conversationId}`).emit('chat:typing', payload);
    });

    socket.on('dm:stop_typing', ({ conversationId }) => {
      if (!conversationId) return;
      const payload = { conversationId, user: socket.user, isTyping: false };
      socket.to(`conv:${conversationId}`).emit('dm:stop_typing', payload);
      socket.to(`conv:${conversationId}`).emit('chat:typing', payload);
    });

    socket.on('conv:join', async ({ conversationId }, ack) => {
      try {
        await messagingService.assertConversationAccess(prisma, conversationId, userId);
        socket.join(`conv:${conversationId}`);
        if (ack) ack({ ok: true });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('conv:read', async ({ conversationId }, ack) => {
      try {
        const res = await messagingService.markConversationRead(prisma, { conversationId, userId });
        io.to(`conv:${conversationId}`).emit('conv:read', res);
        if (ack) ack({ ok: true, ...res });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('message:send', async (payload, ack) => {
      try {
        const msg = await messagingService.sendMessage(prisma, { senderId: userId, ...payload });
        const channel = payload.roomId ? `room:${payload.roomId}` : `conv:${payload.conversationId}`;
        io.to(channel).emit('message:new', msg);
        if (payload.conversationId && prisma.conversationMember?.findMany) {
          const members = await prisma.conversationMember.findMany({ where: { conversationId: payload.conversationId } }).catch(() => []);
          for (const m of members) {
            if (m.userId !== userId) {
              io.to(`user:${m.userId}`).emit('conv:updated', {
                conversationId: payload.conversationId,
                lastMessage: {
                  id: msg.id,
                  body: msg.body || '',
                  senderId: msg.senderId,
                  stickerId: msg.stickerId || null,
                  createdAt: msg.createdAt
                }
              });
            }
          }
        }
        if (ack) ack({ ok: true, message: msg });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('message:react', async ({ messageId, emoji, roomId, conversationId }, ack) => {
      try {
        const res = await messagingService.toggleReaction(prisma, { messageId, userId, emoji });
        const channel = roomId ? `room:${roomId}` : `conv:${conversationId}`;
        if (channel) io.to(channel).emit('message:reaction', { messageId, userId, ...res });
        if (ack) ack({ ok: true, ...res });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message });
      }
    });

    socket.on('disconnect', async () => {
      const remaining = io.sockets.adapter.rooms.get(`user:${userId}`);
      if (!remaining || remaining.size === 0) {
        await prisma.user.update({ where: { id: userId }, data: { isOnline: false, lastSeenAt: new Date() } }).catch(() => {});
        io.emit('presence:update', { studyOsId: socket.user.studyOsId, isOnline: false });
      }
    });
  });

  return io;
}

module.exports = { attachSocketServer };
