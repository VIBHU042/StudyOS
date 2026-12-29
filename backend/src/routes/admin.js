// Completely Separate Private Admin Portal API (/api/admin-portal/*)
// Uses its own AdminAccount + AdminSession cookie (studyos_admin_session), distinct from normal users.
const express = require('express');
const { z } = require('zod');
const env = require('../config/env');
const { getPrisma } = require('../db/prisma');
const { hashPassword, verifyPassword, generateToken, hashToken } = require('../utils/crypto');
const { badRequest, unauthorized, forbidden, notFound, conflict } = require('../utils/errors');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const { requireAdminSession, requirePasswordChanged, extractAdminToken } = require('../middleware/adminAuth');
const { computeStreak, getXpSummary } = require('../services/gamificationService');
const { toLocalYMD, addDaysYMD } = require('../utils/dates');

const router = express.Router();

const adminCookieOpts = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.isProd,
  path: '/',
  maxAge: 24 * 60 * 60 * 1000 // 24h admin session
});

const userCookieOpts = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.isProd,
  path: '/',
  maxAge: env.sessionTtlDays * 24 * 60 * 60 * 1000
});

async function logAction(prisma, { adminId, action, targetType, targetId = null, details = {} }) {
  try {
    await prisma.adminActionLog.create({
      data: { adminId, action, targetType, targetId, detailsJson: details }
    });
  } catch (_) {}
}

// ============================================================
// 1. PRIVATE ADMIN AUTHENTICATION
// ============================================================
router.post('/login', authLimiter, validateBody(z.object({
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(128)
})), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const username = req.body.username.trim().toLowerCase();
  const admin = await prisma.adminAccount.findUnique({ where: { username } });
  if (!admin || !admin.isActive || !verifyPassword(req.body.password, admin.passwordHash)) {
    throw unauthorized('Invalid admin credentials.');
  }

  const rawToken = generateToken(32);
  await prisma.adminSession.create({
    data: {
      tokenHash: hashToken(rawToken),
      adminId: admin.id,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ip: String(req.ip || '').slice(0, 64)
    }
  });
  await prisma.adminAccount.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  await logAction(prisma, { adminId: admin.id, action: 'ADMIN_LOGIN', targetType: 'AdminAccount', targetId: admin.id });

  res.cookie(env.adminCookieName, rawToken, adminCookieOpts());
  res.json({
    admin: {
      id: admin.id,
      username: admin.username,
      mustChangePassword: admin.mustChangePassword,
      lastLoginAt: admin.lastLoginAt
    }
  });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const rawToken = extractAdminToken(req);
  if (rawToken) {
    await getPrisma().adminSession.deleteMany({ where: { tokenHash: hashToken(rawToken) } }).catch(() => {});
  }
  res.clearCookie(env.adminCookieName, { httpOnly: true, sameSite: 'lax', secure: env.isProd, path: '/' });
  res.json({ ok: true });
}));

router.get('/me', requireAdminSession, (req, res) => {
  res.json({ admin: req.admin });
});

router.post('/change-password', requireAdminSession, authLimiter, validateBody(z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128)
})), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const admin = await prisma.adminAccount.findUnique({ where: { id: req.admin.id } });
  if (!admin || !verifyPassword(req.body.currentPassword, admin.passwordHash)) {
    throw badRequest('Current admin password is incorrect.');
  }
  if (req.body.currentPassword === req.body.newPassword) {
    throw badRequest('Choose a new password different from the current password.');
  }
  await prisma.adminAccount.update({
    where: { id: admin.id },
    data: { passwordHash: hashPassword(req.body.newPassword), mustChangePassword: false }
  });
  await prisma.adminSession.deleteMany({
    where: { adminId: admin.id, id: { not: req.adminSession.id } }
  });
  await logAction(prisma, { adminId: admin.id, action: 'ADMIN_PASSWORD_CHANGED', targetType: 'AdminAccount', targetId: admin.id });
  res.json({ ok: true, mustChangePassword: false });
}));

// Enforce password change BEFORE any dashboard endpoints can be accessed
router.use(requireAdminSession, requirePasswordChanged);

// ============================================================
// 2. OVERVIEW (Real DB Stats Only)
// ============================================================
router.get('/overview', asyncHandler(async (_req, res) => {
  const prisma = getPrisma();
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const [
    totalUsers,
    onlineUsers,
    activeStudySessions,
    allSessions,
    newRegistrations7d,
    pendingReports,
    resolvedReports,
    activeRooms
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isOnline: true } }),
    prisma.timerSession.count({ where: { status: 'active' } }),
    prisma.studySession.findMany({ select: { minutes: true } }),
    prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.supportTicket.count({ where: { status: { in: ['Open', 'In Progress', 'Waiting for User'] } } }),
    prisma.supportTicket.count({ where: { status: 'Resolved' } }),
    prisma.studyRoom.count({ where: { isActive: true } })
  ]);

  const totalMinutes = allSessions.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
  res.json({
    overview: {
      totalUsers,
      onlineUsers,
      offlineUsers: Math.max(0, totalUsers - onlineUsers),
      activeStudySessions,
      totalStudyHours: Number((totalMinutes / 60).toFixed(1)),
      newRegistrations7d,
      pendingReports,
      resolvedReports,
      activeRooms
    }
  });
}));

// ============================================================
// 3. USER MANAGEMENT (Search, Filter, Pagination, Suspend/Reactivate)
// ============================================================
router.get('/users', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const q = String(req.query.q || '').trim().toLowerCase();
  const status = String(req.query.status || 'all');
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 20));

  const where = {};
  if (q) {
    where.OR = [
      { username: { contains: q } },
      { email: { contains: q } },
      { name: { contains: q } },
      { studyOsId: { contains: q.toUpperCase() } }
    ];
  }
  if (status === 'online') where.isOnline = true;
  if (status === 'offline') where.isOnline = false;
  if (status === 'suspended') where.suspended = true;
  if (status === 'active') where.suspended = false;

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        username: true,
        studyOsId: true,
        isOnline: true,
        lastSeenAt: true,
        suspended: true,
        suspendedReason: true,
        timezone: true,
        createdAt: true,
        profile: { select: { examTrackIds: true, displayName: true } },
        workspaces: { take: 1, select: { id: true, trackName: true } },
        _count: { select: { supportTickets: true } }
      }
    })
  ]);

  const enriched = [];
  for (const u of users) {
    const ws = u.workspaces[0];
    let totalHours = 0;
    let currentStreak = 0;
    if (ws) {
      const ses = await prisma.studySession.findMany({ where: { workspaceId: ws.id }, select: { minutes: true } });
      totalHours = Number((ses.reduce((a, b) => a + b.minutes, 0) / 60).toFixed(1));
      const st = await computeStreak(prisma, ws.id, u.timezone || 'Asia/Kolkata');
      currentStreak = st.current;
    }
    // NEVER return passwordHash, resetTokens, or session tokens!
    enriched.push({
      id: u.id,
      name: u.name,
      username: u.username || '',
      email: u.email,
      studyOsId: u.studyOsId || '',
      isOnline: u.isOnline,
      lastSeenAt: u.lastSeenAt,
      suspended: u.suspended,
      suspendedReason: u.suspendedReason,
      examTrack: ws?.trackName || (u.profile?.examTrackIds || []).join(', ') || 'Unset',
      totalStudyHours: totalHours,
      currentStreak,
      supportTicketCount: u._count.supportTickets,
      createdAt: u.createdAt
    });
  }

  res.json({ users: enriched, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
}));

router.post('/users/:userId/suspend', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  if (!reason) throw badRequest('A suspension reason is required.');
  const user = await prisma.user.findUnique({ where: { id: req.params.userId } });
  if (!user) throw notFound('User not found.');
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { suspended: true, suspendedReason: reason, suspendedAt: new Date(), isOnline: false }
    }),
    prisma.authSession.deleteMany({ where: { userId: user.id } })
  ]);
  await logAction(prisma, { adminId: req.admin.id, action: 'USER_SUSPENDED', targetType: 'User', targetId: user.id, details: { reason, email: user.email } });
  res.json({ ok: true });
}));

router.post('/users/:userId/reactivate', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { id: req.params.userId } });
  if (!user) throw notFound('User not found.');
  await prisma.user.update({
    where: { id: user.id },
    data: { suspended: false, suspendedReason: '', suspendedAt: null }
  });
  await logAction(prisma, { adminId: req.admin.id, action: 'USER_REACTIVATED', targetType: 'User', targetId: user.id, details: { email: user.email } });
  res.json({ ok: true });
}));

// ============================================================
// 4. ACTIVITY MONITORING
// ============================================================
router.get('/activity', asyncHandler(async (_req, res) => {
  const prisma = getPrisma();
  const today = toLocalYMD(new Date(), 'UTC');
  const start = addDaysYMD(today, -13);

  const [onlineUsers, activeTimers, recentUsers, recentEvents] = await Promise.all([
    prisma.user.findMany({
      where: { isOnline: true },
      select: { name: true, username: true, studyOsId: true, lastSeenAt: true },
      take: 30
    }),
    prisma.timerSession.findMany({
      where: { status: 'active' },
      include: {
        workspace: { select: { user: { select: { name: true, username: true, studyOsId: true } } } },
        subject: { select: { name: true } }
      },
      take: 30
    }),
    prisma.user.findMany({
      where: { createdAt: { gte: new Date(`${start}T00:00:00Z`) } },
      select: { createdAt: true }
    }),
    prisma.event.findMany({ where: { active: true }, orderBy: { createdAt: 'desc' }, take: 10 })
  ]);

  const trendMap = {};
  for (let i = 13; i >= 0; i--) trendMap[addDaysYMD(today, -i)] = 0;
  for (const u of recentUsers) {
    const d = u.createdAt.toISOString().slice(0, 10);
    if (trendMap[d] !== undefined) trendMap[d]++;
  }

  res.json({
    onlineUsers,
    activeTimers: activeTimers.map(t => ({
      user: t.workspace?.user?.name || 'User',
      username: t.workspace?.user?.username || '',
      subject: t.subject?.name || 'General',
      mode: t.mode,
      startedAt: t.startedAt
    })),
    registrationTrend: Object.entries(trendMap).map(([date, count]) => ({ date, count })),
    recentEvents
  });
}));

// ============================================================
// 5. SUPPORT INBOX & CONSENT-BASED TEMPORARY ACCESS
// ============================================================
router.get('/tickets', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const status = String(req.query.status || 'all');
  const category = String(req.query.category || 'all');
  const q = String(req.query.q || '').trim().toLowerCase();

  const where = {};
  if (status !== 'all') where.status = status;
  if (category !== 'all') where.category = category;
  if (q) {
    where.OR = [
      { title: { contains: q } },
      { description: { contains: q } }
    ];
  }

  const tickets = await prisma.supportTicket.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    include: {
      user: { select: { id: true, name: true, username: true, email: true, studyOsId: true } },
      _count: { select: { messages: true } }
    },
    take: 100
  });
  res.json({ tickets });
}));

router.get('/tickets/:ticketId', asyncHandler(async (req, res) => {
  const ticket = await getPrisma().supportTicket.findUnique({
    where: { id: req.params.ticketId },
    include: {
      user: { select: { id: true, name: true, username: true, email: true, studyOsId: true } },
      messages: { orderBy: { createdAt: 'asc' } },
      consents: { orderBy: { createdAt: 'desc' } }
    }
  });
  if (!ticket) throw notFound('Support ticket not found.');
  res.json({ ticket });
}));

router.post('/tickets/:ticketId/reply', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const body = String(req.body?.body || '').trim().slice(0, 3000);
  const isInternalNote = Boolean(req.body?.isInternalNote);
  if (!body) throw badRequest('Message body is required.');

  const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.ticketId } });
  if (!ticket) throw notFound('Support ticket not found.');

  const msg = await prisma.supportMessage.create({
    data: {
      ticketId: ticket.id,
      senderType: 'admin',
      senderName: req.admin.username,
      body,
      isInternalNote
    }
  });

  if (!isInternalNote) {
    await prisma.notification.create({
      data: {
        userId: ticket.userId,
        type: 'announcement',
        title: `Support reply: ${ticket.title}`,
        body: body.slice(0, 180),
        payloadJson: { ticketId: ticket.id }
      }
    });
    const io = req.app.get('io');
    if (io) io.to(`user:${ticket.userId}`).emit('notification:new', { type: 'support_reply', ticketId: ticket.id });
  }

  await logAction(prisma, {
    adminId: req.admin.id,
    action: isInternalNote ? 'SUPPORT_INTERNAL_NOTE' : 'SUPPORT_REPLY',
    targetType: 'SupportTicket',
    targetId: ticket.id
  });
  res.status(201).json({ message: msg });
}));

router.patch('/tickets/:ticketId/status', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const status = String(req.body?.status || '');
  if (!['Open', 'In Progress', 'Waiting for User', 'Resolved'].includes(status)) {
    throw badRequest('Invalid ticket status.');
  }
  const ticket = await prisma.supportTicket.update({
    where: { id: req.params.ticketId },
    data: { status }
  });
  await logAction(prisma, { adminId: req.admin.id, action: 'SUPPORT_STATUS_CHANGE', targetType: 'SupportTicket', targetId: ticket.id, details: { status } });
  res.json({ ticket });
}));

router.post('/tickets/:ticketId/consent-request', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.ticketId } });
  if (!ticket) throw notFound('Support ticket not found.');
  const scope = String(req.body?.scope || 'study_summary');
  if (!['study_summary', 'xp_ledger', 'exam_tracks'].includes(scope)) throw badRequest('Invalid consent scope.');
  const reason = String(req.body?.reason || '').trim().slice(0, 400);
  if (!reason) throw badRequest('Explain why you need temporary access.');
  const hours = Math.min(24, Math.max(1, Number(req.body?.hours) || 2));

  const grant = await prisma.supportConsentGrant.create({
    data: {
      ticketId: ticket.id,
      userId: ticket.userId,
      requestedByAdminId: req.admin.id,
      scope,
      reason,
      status: 'pending',
      expiresAt: new Date(Date.now() + hours * 3600000)
    }
  });
  await prisma.notification.create({
    data: {
      userId: ticket.userId,
      type: 'announcement',
      title: 'Support access consent requested',
      body: `Admin requested temporary (${hours}h) access to "${scope}" for ticket "${ticket.title}".`,
      payloadJson: { ticketId: ticket.id, consentId: grant.id }
    }
  });
  await logAction(prisma, { adminId: req.admin.id, action: 'CONSENT_REQUESTED', targetType: 'SupportConsentGrant', targetId: grant.id, details: { scope, hours } });
  res.status(201).json({ consent: grant });
}));

// Strictly consent-gated, auto-expiring, audit-logged read of ONLY the approved scope
router.get('/tickets/:ticketId/consent-data', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const grant = await prisma.supportConsentGrant.findFirst({
    where: { ticketId: req.params.ticketId, status: 'granted' },
    orderBy: { grantedAt: 'desc' }
  });
  if (!grant) throw forbidden('No active user consent granted for this ticket.');
  if (grant.expiresAt <= new Date()) {
    await prisma.supportConsentGrant.update({ where: { id: grant.id }, data: { status: 'expired' } });
    throw forbidden('User consent has expired.');
  }

  const ws = await prisma.studentWorkspace.findFirst({ where: { userId: grant.userId }, orderBy: { createdAt: 'asc' } });
  const data = { scope: grant.scope, expiresAt: grant.expiresAt };
  if (ws) {
    if (grant.scope === 'study_summary') {
      const ses = await prisma.studySession.findMany({ where: { workspaceId: ws.id }, select: { minutes: true, localDate: true } });
      data.sessionCount = ses.length;
      data.totalMinutes = ses.reduce((a, b) => a + b.minutes, 0);
    } else if (grant.scope === 'xp_ledger') {
      data.xp = await getXpSummary(prisma, ws.id, ws.xpPerLevel);
    } else if (grant.scope === 'exam_tracks') {
      data.trackName = ws.trackName;
      data.targetYear = ws.targetYear;
    }
  }

  await logAction(prisma, { adminId: req.admin.id, action: 'CONSENT_DATA_ACCESSED', targetType: 'SupportConsentGrant', targetId: grant.id, details: { scope: grant.scope, userId: grant.userId } });
  res.json({ consentData: data });
}));

// ============================================================
// 6. MY ACCOUNT MANAGEMENT (Max 2 Personally Owned Accounts, Verified via Normal Auth)
// ============================================================
router.get('/linked-accounts', asyncHandler(async (req, res) => {
  const links = await getPrisma().adminLinkedAccount.findMany({
    where: { adminId: req.admin.id },
    orderBy: { slot: 'asc' },
    include: {
      user: { select: { id: true, name: true, username: true, email: true, studyOsId: true, isOnline: true } }
    }
  });
  res.json({ links });
}));

router.post('/linked-accounts/link', authLimiter, validateBody(z.object({
  identifier: z.string().min(1).max(160),
  password: z.string().min(1).max(128),
  label: z.string().max(40).optional()
})), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const count = await prisma.adminLinkedAccount.count({ where: { adminId: req.admin.id } });
  if (count >= 2) throw conflict('You can link at most 2 personally owned StudyOS accounts.');

  const rawId = req.body.identifier.trim().toLowerCase().replace(/^@+/, '');
  const user = rawId.includes('@')
    ? await prisma.user.findUnique({ where: { email: rawId } })
    : await prisma.user.findFirst({ where: { OR: [{ username: rawId }, { email: rawId }] } });

  // Mandatory normal password ownership verification — NEVER bypasses auth!
  if (!user || !verifyPassword(req.body.password, user.passwordHash)) {
    throw unauthorized('Account verification failed. Enter your valid username/email and password.');
  }

  const existing = await prisma.adminLinkedAccount.findUnique({
    where: { adminId_userId: { adminId: req.admin.id, userId: user.id } }
  });
  if (existing) throw conflict('This account is already linked.');

  const link = await prisma.adminLinkedAccount.create({
    data: {
      adminId: req.admin.id,
      userId: user.id,
      slot: count + 1,
      label: String(req.body.label || `Account ${count + 1}`).trim(),
      isActive: count === 0
    },
    include: { user: { select: { id: true, name: true, username: true, email: true, studyOsId: true } } }
  });
  await logAction(prisma, { adminId: req.admin.id, action: 'LINKED_ACCOUNT_ADDED', targetType: 'User', targetId: user.id, details: { slot: link.slot } });
  res.status(201).json({ link });
}));

router.post('/linked-accounts/:linkId/switch', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const link = await prisma.adminLinkedAccount.findFirst({
    where: { id: req.params.linkId, adminId: req.admin.id },
    include: { user: true }
  });
  if (!link) throw notFound('Linked account not found.');

  // Update active slot marker and issue a separate normal AuthSession cookie (keeps admin session isolated!)
  await prisma.$transaction([
    prisma.adminLinkedAccount.updateMany({ where: { adminId: req.admin.id }, data: { isActive: false } }),
    prisma.adminLinkedAccount.update({ where: { id: link.id }, data: { isActive: true } })
  ]);

  const rawUserToken = generateToken(32);
  await prisma.authSession.create({
    data: {
      tokenHash: hashToken(rawUserToken),
      userId: link.user.id,
      expiresAt: new Date(Date.now() + env.sessionTtlDays * 86400000),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ip: String(req.ip || '').slice(0, 64)
    }
  });
  res.cookie(env.sessionCookieName, rawUserToken, userCookieOpts());

  await logAction(prisma, { adminId: req.admin.id, action: 'LINKED_ACCOUNT_SWITCHED', targetType: 'User', targetId: link.user.id, details: { slot: link.slot } });
  res.json({ ok: true, activeUser: { name: link.user.name, username: link.user.username, studyOsId: link.user.studyOsId } });
}));

router.delete('/linked-accounts/:linkId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const link = await prisma.adminLinkedAccount.findFirst({
    where: { id: req.params.linkId, adminId: req.admin.id }
  });
  if (!link) throw notFound('Linked account not found.');
  await prisma.adminLinkedAccount.delete({ where: { id: link.id } });
  await logAction(prisma, { adminId: req.admin.id, action: 'LINKED_ACCOUNT_REMOVED', targetType: 'User', targetId: link.userId });
  res.json({ ok: true });
}));

// ============================================================
// 7. ACTIVITY / AUDIT LOGS
// ============================================================
router.get('/audit-logs', asyncHandler(async (_req, res) => {
  const logs = await getPrisma().adminActionLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { admin: { select: { username: true } } }
  });
  res.json({ logs });
}));

module.exports = router;
