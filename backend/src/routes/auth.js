const express = require('express');
const { z } = require('zod');
const env = require('../config/env');
const { getPrisma } = require('../db/prisma');
const { hashPassword, verifyPassword, generateToken, hashToken } = require('../utils/crypto');
const { badRequest, unauthorized, conflict } = require('../utils/errors');
const { requireAuth, extractToken } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const { createWorkspaceFromTrack } = require('../services/workspaceService');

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
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.sessionTtlDays * 86400000);
  await prisma.authSession.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ip: String(req.ip || '').slice(0, 64)
    }
  });
  res.cookie(env.sessionCookieName, rawToken, cookieOpts());
  return { expiresAt };
}

const registerSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  username: z.string().min(3).max(24).optional(),
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  timezone: z.string().max(64).optional(),
  trackId: z.string().max(40).optional()
});

const loginSchema = z.object({
  identifier: z.string().min(1).max(160).optional(),
  email: z.string().min(1).max(160).optional(),
  username: z.string().min(1).max(60).optional(),
  password: z.string().min(1)
});

const forgotSchema = z.object({ email: z.string().email() });
const resetSchema = z.object({ token: z.string().min(16), password: z.string().min(8).max(128) });
const updateMeSchema = z.object({ name: z.string().min(1).max(80).optional(), timezone: z.string().max(64).optional() });
const changePwSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128) });

router.post('/register', authLimiter, validateBody(registerSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const email = req.body.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw conflict('An account with this email already exists.');

  const { generateStudyOsId, normalizeUsername, isValidUsername } = require('../utils/id');
  let cleanUsername = null;
  if (req.body.username) {
    cleanUsername = normalizeUsername(req.body.username);
    if (!isValidUsername(cleanUsername)) {
      throw badRequest('Username must be 3–24 lowercase letters, numbers, or underscores.');
    }
    const taken = await prisma.user.findUnique({ where: { username: cleanUsername } });
    if (taken) throw conflict('That username is already taken.');
  }

  const displayName = String(req.body.name || cleanUsername || email.split('@')[0]).trim();
  const isAdmin = env.adminEmails.includes(email);

  const user = await prisma.user.create({
    data: {
      name: displayName,
      email,
      username: cleanUsername,
      passwordHash: hashPassword(req.body.password),
      timezone: req.body.timezone || 'Asia/Kolkata',
      role: isAdmin ? 'admin' : 'user',
      studyOsId: generateStudyOsId(),
      onboarded: false
    },
    select: { id: true, name: true, email: true, timezone: true, role: true, studyOsId: true, username: true, onboarded: true, createdAt: true }
  });

  await Promise.all([
    prisma.userProfile.create({
      data: { userId: user.id, displayName: user.name, examTrackIds: req.body.trackId ? [req.body.trackId] : [] }
    }).catch(() => {}),
    prisma.privacySettings.create({
      data: {
        userId: user.id,
        profileVisibility: 'friends',
        showStudyHours: true,
        showDailyGoals: true,
        showSubjectBreakdown: false,
        showHabits: false,
        showActivityTimeline: false,
        showCurrentTimer: true,
        showExamTargets: true,
        showXpLevel: true
      }
    }).catch(() => {}),
    prisma.userSettings.create({ data: { userId: user.id } }).catch(() => {}),
    prisma.rankingPreference.create({ data: { userId: user.id } }).catch(() => {})
  ]);

  // Automatically create a starter student workspace so new accounts land straight in a working app
  const workspace = await createWorkspaceFromTrack(prisma, {
    userId: user.id,
    name: user.name,
    trackId: req.body.trackId || 'jee_main_adv',
    timezone: user.timezone
  });

  await issueSession(prisma, user.id, req, res);
  res.status(201).json({ user, defaultWorkspaceId: workspace.id, needsOnboarding: !user.onboarded });
}));

router.post('/login', authLimiter, validateBody(loginSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const rawId = String(req.body.identifier || req.body.email || req.body.username || '').trim().toLowerCase().replace(/^@+/, '');
  if (!rawId) throw badRequest('Email or username is required.');

  const user = rawId.includes('@')
    ? await prisma.user.findUnique({ where: { email: rawId } })
    : await prisma.user.findFirst({ where: { OR: [{ username: rawId }, { email: rawId }] } });

  if (!user || !verifyPassword(req.body.password, user.passwordHash)) {
    throw unauthorized('Invalid username/email or password.');
  }
  if (user.suspended) {
    throw unauthorized(user.suspendedReason ? `Account suspended: ${user.suspendedReason}` : 'Your account has been suspended.');
  }
  await issueSession(prisma, user.id, req, res);
  res.json({
    user: { id: user.id, name: user.name, email: user.email, timezone: user.timezone, role: user.role, studyOsId: user.studyOsId, username: user.username, onboarded: user.onboarded, createdAt: user.createdAt }
  });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const rawToken = extractToken(req);
  if (rawToken) {
    const prisma = getPrisma();
    await prisma.authSession.deleteMany({ where: { tokenHash: hashToken(rawToken) } }).catch(() => {});
  }
  res.clearCookie(env.sessionCookieName, { httpOnly: true, sameSite: 'lax', path: '/' });
  res.json({ ok: true });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  res.json({ user: req.user });
}));

router.patch('/me', requireAuth, validateBody(updateMeSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      ...(req.body.name ? { name: req.body.name.trim() } : {}),
      ...(req.body.timezone ? { timezone: req.body.timezone } : {})
    },
    select: { id: true, name: true, email: true, timezone: true, createdAt: true }
  });
  res.json({ user });
}));

router.post('/change-password', requireAuth, authLimiter, validateBody(changePwSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || !verifyPassword(req.body.currentPassword, user.passwordHash)) {
    throw badRequest('Current password is incorrect.');
  }
  await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordHash: hashPassword(req.body.newPassword) }
  });
  // Invalidate all other active sessions for security
  await prisma.authSession.deleteMany({
    where: { userId: req.user.id, id: { not: req.authSession.id } }
  });
  res.json({ ok: true });
}));

router.post('/forgot-password', authLimiter, validateBody(forgotSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const email = req.body.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  let debugResetToken = null;
  if (user) {
    const raw = generateToken(24);
    await prisma.passwordResetToken.create({
      data: {
        tokenHash: hashToken(raw),
        userId: user.id,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000) // 30 minutes
      }
    });
    if (env.resetTokenDebug) debugResetToken = raw;
  }
  res.json({
    ok: true,
    message: 'If an account matches that email, a password reset token has been generated.',
    ...(debugResetToken ? { debugResetToken } : {})
  });
}));

router.post('/reset-password', authLimiter, validateBody(resetSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(req.body.token) }
  });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw badRequest('Invalid or expired password reset token.');
  }
  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash: hashPassword(req.body.password) }
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() }
    }),
    prisma.authSession.deleteMany({ where: { userId: record.userId } })
  ]);
  res.json({ ok: true, message: 'Password reset successfully. Please sign in.' });
}));

module.exports = router;
