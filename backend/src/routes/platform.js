// StudyOS v4 Routes: Study Rooms, Direct/Group Messages, Stickers, Themes, Events, Rankings Pref & Admin Dashboard
const express = require('express');
const { getPrisma } = require('../db/prisma');
const { THEME_PRESETS } = require('../utils/themes');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/requireAdmin');
const { asyncHandler } = require('../middleware/validate');
const { forbidden, notFound, badRequest } = require('../utils/errors');
const roomService = require('../services/roomService');
const msgService = require('../services/messagingService');
const { computeEventProgress, claimEventReward, logAdminAction } = require('../services/eventsService');

const router = express.Router();

// ============================================================
// THEMES (Public catalog + User custom Theme Studio)
// ============================================================
router.get('/themes/presets', (_req, res) => {
  res.json({ presets: THEME_PRESETS });
});

router.get('/themes/me', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [active, custom] = await Promise.all([
    prisma.userTheme.findUnique({ where: { userId: req.user.id }, include: { theme: true } }),
    prisma.theme.findMany({ where: { ownerId: req.user.id }, orderBy: { updatedAt: 'desc' } })
  ]);
  res.json({ activeTheme: active?.theme || null, customThemes: custom });
}));

router.post('/themes/custom', requireAuth, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const theme = await getPrisma().theme.create({
    data: {
      ownerId: req.user.id,
      name: String(b.name || 'Custom Theme').trim().slice(0, 60),
      category: 'custom',
      appearance: b.appearance === 'light' ? 'light' : 'dark',
      primaryColor: String(b.primaryColor || '#1f4db8'),
      secondaryColor: String(b.secondaryColor || '#0f766e'),
      bgColor: String(b.bgColor || '#0f1216'),
      surfaceColor: String(b.surfaceColor || '#161b22'),
      sidebarColor: String(b.sidebarColor || '#12161c'),
      gradientCss: String(b.gradientCss || ''),
      cardOpacity: Math.min(1, Math.max(0.4, Number(b.cardOpacity) || 0.95)),
      glassBlurPx: Math.min(32, Math.max(0, Math.round(Number(b.glassBlurPx) || 0))),
      borderRadiusPx: Math.min(28, Math.max(0, Math.round(Number(b.borderRadiusPx) || 14))),
      accentGlow: Math.min(0.6, Math.max(0, Number(b.accentGlow) || 0)),
      bgImageUrl: String(b.bgImageUrl || '').slice(0, 500),
      animationIntensity: ['none', 'subtle', 'normal'].includes(b.animationIntensity) ? b.animationIntensity : 'subtle',
      isSystem: false
    }
  });
  res.status(201).json({ theme });
}));

router.put('/themes/active', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const { themeId, slug } = req.body || {};
  const theme = themeId
    ? await prisma.theme.findUnique({ where: { id: themeId } })
    : await prisma.theme.findUnique({ where: { slug } });
  if (!theme) throw notFound('Theme not found.');
  if (!theme.isSystem && theme.ownerId !== req.user.id) throw forbidden('Cannot apply another user\'s private theme.');
  const userTheme = await prisma.userTheme.upsert({
    where: { userId: req.user.id },
    update: { themeId: theme.id },
    create: { userId: req.user.id, themeId: theme.id }
  });
  res.json({ activeTheme: theme, userTheme });
}));

router.delete('/themes/custom/:id', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const t = await prisma.theme.findFirst({ where: { id: req.params.id, ownerId: req.user.id } });
  if (!t) throw notFound('Custom theme not found.');
  await prisma.theme.delete({ where: { id: t.id } });
  res.json({ ok: true });
}));

// ============================================================
// STUDY ROOMS
// ============================================================
router.get('/rooms', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const rooms = await prisma.studyRoom.findMany({
    where: {
      isActive: true,
      OR: [
        { visibility: 'public' },
        { ownerId: req.user.id },
        { members: { some: { userId: req.user.id } } },
        { invitations: { some: { inviteeId: req.user.id, status: 'pending' } } }
      ]
    },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, username: true, studyOsId: true, isOnline: true, profile: true } } }
      }
    },
    orderBy: { updatedAt: 'desc' }
  });
  res.json({ rooms });
}));

router.get('/rooms/invitations', requireAuth, asyncHandler(async (req, res) => {
  const invitations = await getPrisma().roomInvitation.findMany({
    where: { inviteeId: req.user.id, status: 'pending' },
    include: {
      room: { select: { id: true, name: true, description: true, visibility: true, inviteOnly: true, maxParticipants: true } },
      inviter: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.json({ invitations });
}));

router.post('/rooms/invitations/:inviteId/reject', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const inv = await prisma.roomInvitation.findFirst({ where: { id: req.params.inviteId, inviteeId: req.user.id } });
  if (!inv) throw notFound('Invitation not found.');
  await prisma.roomInvitation.update({ where: { id: inv.id }, data: { status: 'rejected' } });
  res.json({ ok: true });
}));

router.post('/rooms', requireAuth, asyncHandler(async (req, res) => {
  const room = await roomService.createRoom(getPrisma(), { ownerId: req.user.id, ...req.body });
  res.status(201).json({ room });
}));

router.post('/rooms/:roomId/join', requireAuth, asyncHandler(async (req, res) => {
  const member = await roomService.joinRoom(getPrisma(), { roomId: req.params.roomId, userId: req.user.id, password: req.body?.password });
  const io = req.app.get('io');
  if (io) io.to(`room:${req.params.roomId}`).emit('room:member_update', { roomId: req.params.roomId, action: 'join', userId: req.user.id });
  res.json({ member });
}));

router.post('/rooms/:roomId/invite', requireAuth, asyncHandler(async (req, res) => {
  const invite = await roomService.inviteToRoom(getPrisma(), { roomId: req.params.roomId, inviterId: req.user.id, inviteeId: req.body?.userId });
  const io = req.app.get('io');
  if (io && invite?.inviteeId) {
    io.to(`user:${invite.inviteeId}`).emit('notification:new', { type: 'room_invite', roomId: req.params.roomId, inviteId: invite.id });
    io.to(`user:${invite.inviteeId}`).emit('room:invite', { roomId: req.params.roomId, inviteId: invite.id });
  }
  res.status(201).json({ invite });
}));

router.post('/rooms/:roomId/timer-sync', requireAuth, asyncHandler(async (req, res) => {
  const member = await roomService.syncRoomMemberTimer(getPrisma(), { userId: req.user.id, roomId: req.params.roomId, ...req.body });
  const io = req.app.get('io');
  if (io && member) {
    io.to(`room:${req.params.roomId}`).emit('room:timer_update', {
      roomId: req.params.roomId,
      userId: req.user.id,
      studyOsId: req.user.studyOsId,
      ...member,
      serverNow: new Date().toISOString()
    });
  }
  res.json({ member });
}));

router.patch('/rooms/:roomId/members/:userId/role', requireAuth, asyncHandler(async (req, res) => {
  const member = await roomService.updateMemberRole(getPrisma(), { roomId: req.params.roomId, actorId: req.user.id, targetUserId: req.params.userId, role: req.body?.role });
  const io = req.app.get('io');
  if (io) io.to(`room:${req.params.roomId}`).emit('room:member_update', { roomId: req.params.roomId, action: 'role', userId: req.params.userId, role: req.body?.role });
  res.json({ member });
}));

router.delete('/rooms/:roomId/members/:userId', requireAuth, asyncHandler(async (req, res) => {
  const out = await roomService.removeRoomMember(getPrisma(), { roomId: req.params.roomId, actorId: req.user.id, targetUserId: req.params.userId });
  const io = req.app.get('io');
  if (io) io.to(`room:${req.params.roomId}`).emit('room:member_update', { roomId: req.params.roomId, action: 'remove', userId: req.params.userId });
  res.json(out);
}));

router.delete('/rooms/:roomId', requireAuth, asyncHandler(async (req, res) => {
  const out = await roomService.deleteRoom(getPrisma(), { roomId: req.params.roomId, actorId: req.user.id });
  const io = req.app.get('io');
  if (io) io.to(`room:${req.params.roomId}`).emit('room:member_update', { roomId: req.params.roomId, action: 'deleted' });
  res.json(out);
}));

router.get('/rooms/:roomId/messages', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  await msgService.assertRoomAccess(prisma, req.params.roomId, req.user.id);
  const take = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
  const messages = await prisma.message.findMany({
    where: { roomId: req.params.roomId, deletedAt: null },
    include: { sender: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } }, sticker: true, reactions: true },
    orderBy: { createdAt: 'desc' },
    take
  });
  res.json({ messages: messages.reverse() });
}));

// ============================================================
// DIRECT & GROUP MESSAGES + STICKERS
// ============================================================
router.get('/conversations', requireAuth, asyncHandler(async (req, res) => {
  try {
    const conversations = await msgService.listConversationsForUser(getPrisma(), req.user.id);
    res.json({ conversations });
  } catch (err) {
    console.error('[DM] GET /conversations failed:', err?.name, err?.code, err?.message);
    throw err;
  }
}));

router.get('/conversations/unread-summary', requireAuth, asyncHandler(async (req, res) => {
  try {
    const summary = await msgService.getUnreadSummaryForUser(getPrisma(), req.user.id);
    res.json(summary);
  } catch (err) {
    console.error('[DM] GET /conversations/unread-summary failed:', err?.name, err?.code, err?.message);
    throw err;
  }
}));

router.post('/conversations/direct', requireAuth, asyncHandler(async (req, res) => {
  const conversation = await msgService.getOrCreateDirectConversation(getPrisma(), req.user.id, req.body?.userId);
  res.json({ conversation });
}));

router.post('/conversations/group', requireAuth, asyncHandler(async (req, res) => {
  const conversation = await msgService.createGroupConversation(getPrisma(), { ownerId: req.user.id, ...req.body });
  res.status(201).json({ conversation });
}));

router.get('/conversations/:conversationId/messages', requireAuth, asyncHandler(async (req, res) => {
  try {
    const prisma = getPrisma();
    await msgService.assertConversationAccess(prisma, req.params.conversationId, req.user.id);
    const take = Math.min(100, Math.max(10, Number(req.query.limit) || 60));
    const beforeRaw = req.query.before ? new Date(String(req.query.before)) : null;
    const where = {
      conversationId: req.params.conversationId,
      deletedAt: null,
      ...(beforeRaw && !Number.isNaN(beforeRaw.getTime()) ? { createdAt: { lt: beforeRaw } } : {})
    };
    const rawMessages = await prisma.message.findMany({
      where,
      include: { sender: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } }, sticker: true, reactions: true },
      orderBy: { createdAt: 'desc' },
      take: take + 1
    });
    const hasMore = rawMessages.length > take;
    const messages = (hasMore ? rawMessages.slice(0, take) : rawMessages).reverse();

    let readStates = [];
    let otherMemberLastReadAt = null;
    if (!beforeRaw) {
      const receipt = await msgService.markConversationRead(prisma, {
        conversationId: req.params.conversationId,
        userId: req.user.id
      }).catch(() => null);
      const io = req.app.get('io');
      if (io && receipt) msgService.emitReadReceipt(io, receipt);
    }
    const readMeta = await msgService.getConversationReadStates(prisma, req.params.conversationId, req.user.id).catch(() => null);
    if (readMeta) {
      readStates = readMeta.readStates || [];
      otherMemberLastReadAt = readMeta.otherMemberLastReadAt || null;
    }
    res.json({ messages, hasMore, readStates, otherMemberLastReadAt });
  } catch (err) {
    console.error('[DM] GET /conversations/:id/messages failed:', err?.name, err?.code, err?.message);
    throw err;
  }
}));

const markReadHandler = asyncHandler(async (req, res) => {
  try {
    const result = await msgService.markConversationRead(getPrisma(), {
      conversationId: req.params.conversationId,
      userId: req.user.id
    });
    const io = req.app.get('io');
    if (io) msgService.emitReadReceipt(io, result);
    res.json(result);
  } catch (err) {
    console.error('[DM] markConversationRead failed:', err?.name, err?.code, err?.message);
    throw err;
  }
});
router.post('/conversations/:conversationId/read', requireAuth, markReadHandler);
router.patch('/conversations/:conversationId/read', requireAuth, markReadHandler);

router.post('/messages', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const message = await msgService.sendMessage(prisma, { senderId: req.user.id, ...req.body });
  const io = req.app.get('io');
  if (io) {
    const channel = message.roomId ? `room:${message.roomId}` : message.conversationId ? `conv:${message.conversationId}` : null;
    if (channel) io.to(channel).emit('message:new', message);
    if (message.conversationId && prisma.conversationMember?.findMany) {
      const members = await prisma.conversationMember.findMany({ where: { conversationId: message.conversationId } }).catch(() => []);
      for (const m of members) {
        if (m.userId !== req.user.id) {
          io.to(`user:${m.userId}`).emit('conv:updated', {
            conversationId: message.conversationId,
            lastMessage: {
              id: message.id,
              body: message.body || '',
              senderId: message.senderId,
              stickerId: message.stickerId || null,
              createdAt: message.createdAt
            }
          });
        }
      }
    }
  }
  res.status(201).json({ message });
}));

router.patch('/messages/:messageId', requireAuth, asyncHandler(async (req, res) => {
  const message = await msgService.editMessage(getPrisma(), { messageId: req.params.messageId, userId: req.user.id, body: req.body?.body });
  const io = req.app.get('io');
  if (io && message) {
    const channel = message.roomId ? `room:${message.roomId}` : message.conversationId ? `conv:${message.conversationId}` : null;
    if (channel) io.to(channel).emit('message:updated', message);
  }
  res.json({ message });
}));

router.delete('/messages/:messageId', requireAuth, asyncHandler(async (req, res) => {
  const message = await msgService.deleteMessage(getPrisma(), { messageId: req.params.messageId, userId: req.user.id });
  const io = req.app.get('io');
  if (io && message) {
    const channel = message.roomId ? `room:${message.roomId}` : message.conversationId ? `conv:${message.conversationId}` : null;
    if (channel) io.to(channel).emit('message:deleted', { id: message.id, roomId: message.roomId, conversationId: message.conversationId });
  }
  res.json({ message });
}));

router.post('/messages/:messageId/pin', requireAuth, asyncHandler(async (req, res) => {
  const message = await msgService.pinMessage(getPrisma(), { messageId: req.params.messageId, userId: req.user.id, pinned: req.body?.pinned });
  const io = req.app.get('io');
  if (io && message?.roomId) io.to(`room:${message.roomId}`).emit('message:updated', message);
  res.json({ message });
}));

router.post('/messages/:messageId/reactions', requireAuth, asyncHandler(async (req, res) => {
  const out = await msgService.toggleReaction(getPrisma(), { messageId: req.params.messageId, userId: req.user.id, emoji: req.body?.emoji });
  const io = req.app.get('io');
  if (io) {
    const msg = await getPrisma().message.findUnique({ where: { id: req.params.messageId } });
    const channel = msg?.roomId ? `room:${msg.roomId}` : msg?.conversationId ? `conv:${msg.conversationId}` : null;
    if (channel) io.to(channel).emit('message:reaction', { messageId: req.params.messageId, userId: req.user.id, ...out });
  }
  res.json(out);
}));

router.get('/stickers/packs', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [packs, favorites, recents] = await Promise.all([
    prisma.stickerPack.findMany({ where: { active: true }, include: { stickers: true } }),
    prisma.userFavoriteSticker.findMany({ where: { userId: req.user.id }, include: { sticker: true } }),
    prisma.userRecentSticker.findMany({ where: { userId: req.user.id }, orderBy: { usedAt: 'desc' }, take: 12, include: { sticker: true } })
  ]);
  res.json({ packs, favorites: favorites.map(f => f.sticker), recents: recents.map(r => r.sticker) });
}));

router.post('/stickers/:stickerId/favorite', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const existing = await prisma.userFavoriteSticker.findUnique({ where: { userId_stickerId: { userId: req.user.id, stickerId: req.params.stickerId } } });
  if (existing) {
    await prisma.userFavoriteSticker.delete({ where: { id: existing.id } });
    return res.json({ favorited: false });
  }
  await prisma.userFavoriteSticker.create({ data: { userId: req.user.id, stickerId: req.params.stickerId } });
  res.json({ favorited: true });
}));

// ============================================================
// EVENTS & REWARDS + FUTURE RANKING PREFERENCES
// ============================================================
router.get('/events', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [events, userBadges] = await Promise.all([
    prisma.event.findMany({ where: { active: true }, include: { badge: true }, orderBy: { startAt: 'desc' } }),
    prisma.userBadge.findMany({ where: { userId: req.user.id }, include: { badge: true }, orderBy: { unlockedAt: 'desc' } })
  ]);
  const enriched = [];
  for (const ev of events) {
    const progress = await computeEventProgress(prisma, ev, req.user.id, req.user.timezone);
    const part = await prisma.eventParticipation.findUnique({ where: { eventId_userId: { eventId: ev.id, userId: req.user.id } } });
    enriched.push({
      ...ev,
      progressValue: progress,
      progressPct: Math.min(100, Math.round((progress / Math.max(1, ev.targetValue)) * 100)),
      completed: progress >= ev.targetValue,
      rewardClaimed: Boolean(part?.rewardClaimedAt)
    });
  }
  res.json({ events: enriched, earnedBadges: userBadges.map(ub => ({ ...ub.badge, unlockedAt: ub.unlockedAt })) });
}));

router.post('/events/:eventId/claim', requireAuth, asyncHandler(async (req, res) => {
  res.json(await claimEventReward(getPrisma(), { eventId: req.params.eventId, userId: req.user.id, timezone: req.user.timezone }));
}));

router.get('/rankings/preferences', requireAuth, asyncHandler(async (req, res) => {
  const pref = await getPrisma().rankingPreference.findUnique({ where: { userId: req.user.id } });
  res.json({ preferences: pref || { optInGlobal: false, optInFriend: true, optInExam: false } });
}));

router.put('/rankings/preferences', requireAuth, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const pref = await getPrisma().rankingPreference.upsert({
    where: { userId: req.user.id },
    update: { optInGlobal: Boolean(b.optInGlobal), optInFriend: Boolean(b.optInFriend), optInExam: Boolean(b.optInExam) },
    create: { userId: req.user.id, optInGlobal: Boolean(b.optInGlobal), optInFriend: Boolean(b.optInFriend), optInExam: Boolean(b.optInExam) }
  });
  res.json({ preferences: pref });
}));

router.get('/rankings/leaderboard', requireAuth, asyncHandler(async (req, res) => {
  const { getLeaderboard } = require('../services/leaderboardService');
  const data = await getLeaderboard(getPrisma(), {
    viewerId: req.user.id,
    scope: String(req.query.scope || 'friends'),
    metric: String(req.query.metric || 'weekly'),
    examTrackId: req.query.examTrackId ? String(req.query.examTrackId) : null,
    limit: req.query.limit ? Number(req.query.limit) : 50
  });
  res.json(data);
}));

// ============================================================
// ADMIN DASHBOARD (Strict RBAC + Audit Logs)
// ============================================================
router.get('/admin/stats', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
  const prisma = getPrisma();
  const [totalUsers, activeUsers, totalSessions, totalRooms, totalEvents, recentAudit] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isOnline: true } }),
    prisma.studySession.count(),
    prisma.studyRoom.count({ where: { isActive: true } }),
    prisma.event.count({ where: { active: true } }),
    prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 30, include: { admin: { select: { name: true, email: true } } } })
  ]);
  res.json({ stats: { totalUsers, activeUsers, totalSessions, totalRooms, totalEvents }, auditLogs: recentAudit });
}));

router.get('/admin/users', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
  const users = await getPrisma().user.findMany({
    select: { id: true, name: true, email: true, username: true, studyOsId: true, role: true, isOnline: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 100
  });
  res.json({ users });
}));

router.post('/admin/events', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const b = req.body || {};
  if (!b.name || !b.targetValue) throw badRequest('Event name and targetValue are required.');
  const slug = String(b.slug || b.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) + '-' + Date.now().toString(36).slice(-4);
  const event = await prisma.event.create({
    data: {
      slug,
      name: String(b.name).trim(),
      description: String(b.description || ''),
      bannerColor: String(b.bannerColor || '#1f4db8'),
      startAt: b.startAt ? new Date(b.startAt) : new Date(),
      endAt: b.endAt ? new Date(b.endAt) : new Date(Date.now() + 30 * 86400000),
      metric: b.metric || 'study_minutes',
      targetValue: Math.max(1, Number(b.targetValue)),
      rewardXp: Math.max(0, Number(b.rewardXp) || 250),
      active: true
    }
  });
  await logAdminAction(prisma, { adminId: req.user.id, action: 'CREATE_EVENT', targetType: 'Event', targetId: event.id, details: { name: event.name } });
  res.status(201).json({ event });
}));

router.post('/admin/announcements', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const { title, body } = req.body || {};
  if (!title) throw badRequest('Announcement title required.');
  const users = await prisma.user.findMany({ select: { id: true } });
  for (const u of users) {
    await prisma.notification.create({
      data: { userId: u.id, type: 'announcement', title: String(title).trim(), body: String(body || '') }
    });
  }
  await logAdminAction(prisma, { adminId: req.user.id, action: 'BROADCAST_ANNOUNCEMENT', targetType: 'Notification', details: { title, recipients: users.length } });
  const io = req.app.get('io');
  if (io) io.emit('notification:new', { type: 'announcement', title: String(title).trim() });
  res.status(201).json({ sent: users.length });
}));

module.exports = router;
