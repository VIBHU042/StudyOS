// StudyOS v4 Routes: Google OAuth, Onboarding, Profiles, Privacy, Friends, Notifications
const express = require('express');
const { z } = require('zod');
const env = require('../config/env');
const { getPrisma } = require('../db/prisma');
const { generateToken, hashToken } = require('../utils/crypto');
const { normalizeUsername, isValidUsername, orderedPair } = require('../utils/id');
const { badRequest, conflict } = require('../utils/errors');
const { requireAuth } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const googleAuth = require('../services/googleAuthService');
const social = require('../services/socialService');

const router = express.Router();

const cookieOpts = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.isProd,
  path: '/',
  maxAge: env.sessionTtlDays * 24 * 60 * 60 * 1000
});

async function issueSession(prisma, userId, req, res) {
  const rawToken = generateToken(32);
  await prisma.authSession.create({
    data: {
      tokenHash: hashToken(rawToken),
      userId,
      expiresAt: new Date(Date.now() + env.sessionTtlDays * 86400000),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ip: String(req.ip || '').slice(0, 64)
    }
  });
  res.cookie(env.sessionCookieName, rawToken, cookieOpts());
}

// 1. Google OAuth / OpenID Connect
router.get('/auth/google/status', (_req, res) => {
  res.json({ configured: googleAuth.isGoogleConfigured(), callbackUrl: env.googleCallbackUrl });
});

router.get('/auth/google', authLimiter, (_req, res, next) => {
  try {
    const state = generateToken(16);
    res.cookie('studyos_oauth_state', state, { httpOnly: true, sameSite: 'lax', secure: env.isProd, maxAge: 600000 });
    res.redirect(googleAuth.getGoogleAuthUrl(state));
  } catch (err) { next(err); }
});

router.get('/auth/google/callback', authLimiter, asyncHandler(async (req, res) => {
  const { code, state } = req.query;
  const expectedState = req.cookies?.studyos_oauth_state;
  if (!state || !expectedState || state !== expectedState) {
    throw badRequest('Invalid OAuth state. Please try signing in again.');
  }
  res.clearCookie('studyos_oauth_state');
  const profile = await googleAuth.exchangeGoogleCode(String(code || ''));
  const prisma = getPrisma();
  const { user, isNew } = await googleAuth.findOrCreateGoogleUser(prisma, profile);
  await issueSession(prisma, user.id, req, res);
  res.redirect(`${env.appOrigin}/?auth=ok${isNew || !user.onboarded ? '&onboarding=1' : ''}`);
}));

router.post('/auth/google/token', authLimiter, asyncHandler(async (req, res) => {
  const profile = await googleAuth.verifyGoogleIdToken(req.body?.idToken);
  const prisma = getPrisma();
  const { user, isNew } = await googleAuth.findOrCreateGoogleUser(prisma, profile);
  await issueSession(prisma, user.id, req, res);
  res.json({
    user: { id: user.id, name: user.name, email: user.email, username: user.username, studyOsId: user.studyOsId, role: user.role, onboarded: user.onboarded },
    needsOnboarding: isNew || !user.onboarded
  });
}));

// 2. Onboarding (multi-exam selection e.g. JEE Paper 2 + NATA)
const onboardingSchema = z.object({
  displayName: z.string().min(1).max(60),
  username: z.string().min(3).max(24),
  avatarUrl: z.string().max(500).optional(),
  examTrackIds: z.array(z.string()).min(1).max(5),
  targetYear: z.string().max(10).default('2027'),
  timezone: z.string().max(64).default('Asia/Kolkata'),
  dailyGoalHours: z.number().min(1).max(16).optional(),
  themeSlug: z.string().max(60).optional()
});

router.post('/onboarding', requireAuth, validateBody(onboardingSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const username = normalizeUsername(req.body.username);
  if (!isValidUsername(username)) throw badRequest('Username must be 3–24 lowercase letters, numbers, or underscores.');
  const taken = await prisma.user.findUnique({ where: { username } });
  if (taken && taken.id !== req.user.id) throw conflict('That username is already taken.');
  const user = await googleAuth.completeOnboarding(prisma, { userId: req.user.id, ...req.body, username });
  res.json({
    user: {
      id: user.id, name: user.name, email: user.email, username: user.username,
      studyOsId: user.studyOsId, role: user.role, timezone: user.timezone, onboarded: user.onboarded
    }
  });
}));

// 3. Profiles & Privacy Settings
router.get('/profile/me', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const profile = await social.getPublicProfile(prisma, req.user.id, req.user.id);
  const [privacy, ranking] = await Promise.all([
    prisma.privacySettings.findUnique({ where: { userId: req.user.id } }),
    prisma.rankingPreference.findUnique({ where: { userId: req.user.id } })
  ]);
  res.json({ user: req.user, profile, privacy, rankingPreferences: ranking || { optInGlobal: false, optInFriend: true, optInExam: false } });
}));

router.get('/users/search', requireAuth, asyncHandler(async (req, res) => {
  const users = await social.searchUsers(getPrisma(), req.user.id, req.query.q);
  res.json({ users });
}));

router.get('/profiles/:identifier', requireAuth, asyncHandler(async (req, res) => {
  const profile = await social.getPublicProfile(getPrisma(), req.user.id, req.params.identifier);
  res.json({ profile });
}));

router.patch('/profile/me', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const { displayName, bio, avatarUrl, avatarFrame, examTrackIds, targetYear } = req.body || {};
  const profile = await prisma.userProfile.upsert({
    where: { userId: req.user.id },
    update: {
      ...(displayName !== undefined ? { displayName: String(displayName).trim().slice(0, 60) } : {}),
      ...(bio !== undefined ? { bio: String(bio).slice(0, 300) } : {}),
      ...(avatarUrl !== undefined ? { avatarUrl: String(avatarUrl).slice(0, 500) } : {}),
      ...(avatarFrame !== undefined ? { avatarFrame: String(avatarFrame).slice(0, 60) } : {}),
      ...(Array.isArray(examTrackIds) ? { examTrackIds } : {}),
      ...(targetYear !== undefined ? { targetYear: String(targetYear).slice(0, 10) } : {})
    },
    create: {
      userId: req.user.id,
      displayName: String(displayName || req.user.name),
      bio: String(bio || '')
    }
  });
  res.json({ profile });
}));

router.get('/privacy', requireAuth, asyncHandler(async (req, res) => {
  const privacy = await getPrisma().privacySettings.findUnique({ where: { userId: req.user.id } });
  res.json({ privacy });
}));

router.put('/privacy', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const b = req.body || {};
  const data = {};
  if (['public', 'friends', 'private'].includes(b.profileVisibility)) data.profileVisibility = b.profileVisibility;
  ['showStudyHours', 'showDailyGoals', 'showSubjectBreakdown', 'showHabits', 'showActivityTimeline', 'showCurrentTimer', 'showExamTargets', 'showXpLevel'].forEach(k => {
    if (typeof b[k] === 'boolean') data[k] = b[k];
  });
  const privacy = await prisma.privacySettings.upsert({
    where: { userId: req.user.id },
    update: data,
    create: { userId: req.user.id, ...data }
  });
  res.json({ privacy });
}));

// 4. Friends & Blocking
router.get('/friends', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [friendships, incoming, outgoing, blocked] = await Promise.all([
    prisma.friendship.findMany({
      where: { OR: [{ userAId: req.user.id }, { userBId: req.user.id }] },
      include: {
        userA: { select: { id: true, name: true, username: true, studyOsId: true, isOnline: true, profile: true } },
        userB: { select: { id: true, name: true, username: true, studyOsId: true, isOnline: true, profile: true } }
      }
    }),
    prisma.friendRequest.findMany({
      where: { receiverId: req.user.id, status: 'pending' },
      include: { sender: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } } }
    }),
    prisma.friendRequest.findMany({
      where: { senderId: req.user.id, status: 'pending' },
      include: { receiver: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } } }
    }),
    prisma.blockedUser.findMany({
      where: { blockerId: req.user.id },
      include: { blocked: { select: { id: true, name: true, username: true, studyOsId: true } } }
    })
  ]);
  const friends = friendships.map(f => (f.userAId === req.user.id ? f.userB : f.userA));
  res.json({ friends, incoming, outgoing, blocked: blocked.map(b => b.blocked) });
}));

router.post('/friends/requests', requireAuth, asyncHandler(async (req, res) => {
  const request = await social.sendFriendRequest(getPrisma(), req.user.id, req.body?.target);
  const io = req.app.get('io');
  if (io && request?.receiverId) {
    io.to(`user:${request.receiverId}`).emit('notification:new', { type: 'friend_request', requestId: request.id });
  }
  res.status(201).json({ request });
}));

router.post('/friends/requests/:requestId/:action', requireAuth, asyncHandler(async (req, res) => {
  const result = await social.respondFriendRequest(getPrisma(), req.user.id, req.params.requestId, req.params.action);
  const io = req.app.get('io');
  if (io && req.params.action === 'accept' && result?.senderId) {
    io.to(`user:${result.senderId}`).emit('notification:new', { type: 'friend_accepted', requestId: result.id });
  }
  res.json({ request: result });
}));

router.delete('/friends/:friendId', requireAuth, asyncHandler(async (req, res) => {
  res.json(await social.removeFriend(getPrisma(), req.user.id, req.params.friendId));
}));

router.post('/blocks', requireAuth, asyncHandler(async (req, res) => {
  res.json(await social.blockUser(getPrisma(), req.user.id, req.body?.userId));
}));

router.delete('/blocks/:userId', requireAuth, asyncHandler(async (req, res) => {
  res.json(await social.unblockUser(getPrisma(), req.user.id, req.params.userId));
}));

// 5. Notifications
router.get('/notifications', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.notification.count({ where: { userId: req.user.id, readAt: null } })
  ]);
  res.json({ notifications, unreadCount });
}));

router.post('/notifications/:id/read', requireAuth, asyncHandler(async (req, res) => {
  await getPrisma().notification.updateMany({ where: { id: req.params.id, userId: req.user.id }, data: { readAt: new Date() } });
  res.json({ ok: true });
}));

router.post('/notifications/read-all', requireAuth, asyncHandler(async (req, res) => {
  await getPrisma().notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
}));

module.exports = router;
