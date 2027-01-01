const fs = require('fs');
const path = require('path');
const express = require('express');
const { getPrisma } = require('../db/prisma');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/validate');
const blockerService = require('../services/focusBlockerService');
const activeTimerService = require('../services/activeTimerService');
const onboardingService = require('../services/focusOnboardingService');

const router = express.Router();
const EXTENSION_ZIP_PATH = path.resolve(__dirname, '../../../frontend/downloads/studyos-focus-blocker.zip');

// Public download for the StudyOS Focus Blocker MV3 browser extension (.zip)
router.get('/focus/extension/download', (_req, res) => {
  if (!fs.existsSync(EXTENSION_ZIP_PATH)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Extension package is not available yet.' } });
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="studyos-focus-blocker.zip"');
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(EXTENSION_ZIP_PATH);
});

router.get('/focus/blocker', requireAuth, asyncHandler(async (req, res) => {
  const blocker = await blockerService.getBlockerConfig(getPrisma(), req.user.id);
  const nowMs = Date.now();
  const active = Boolean(
    blocker.enabled &&
    blocker.activeFocusUntil &&
    new Date(blocker.activeFocusUntil).getTime() > nowMs
  );
  res.json({
    blocker,
    active,
    serverNow: new Date(nowMs).toISOString()
  });
}));

router.put('/focus/blocker', requireAuth, asyncHandler(async (req, res) => {
  const allowClearStrict = Boolean(req.body?.sessionCompleted);
  const blocker = await blockerService.updateBlockerConfig(
    getPrisma(),
    req.user.id,
    req.body || {},
    { allowClearStrict }
  );
  const nowMs = Date.now();
  const active = Boolean(
    blocker.enabled &&
    blocker.activeFocusUntil &&
    new Date(blocker.activeFocusUntil).getTime() > nowMs
  );

  // Push real-time sync to all of the user's open tabs, APK, and future Windows .exe
  const io = req.app.get('io');
  if (io) {
    io.to(`user:${req.user.id}`).emit('blocker:updated', {
      blocker,
      active,
      serverNow: new Date(nowMs).toISOString()
    });
  }

  res.json({
    blocker,
    active,
    serverNow: new Date(nowMs).toISOString()
  });
}));

// Cross-Device Live Focus Timer Sync (zero breaking Prisma migrations)
router.get('/focus/timer', requireAuth, asyncHandler(async (req, res) => {
  const timer = await activeTimerService.getActiveFocusTimer(getPrisma(), req.user.id);
  res.json({
    timer,
    serverNow: new Date().toISOString()
  });
}));

router.put('/focus/timer', requireAuth, asyncHandler(async (req, res) => {
  const timer = await activeTimerService.updateActiveFocusTimer(getPrisma(), req.user.id, req.body || {});
  const serverNow = new Date().toISOString();
  const io = req.app.get('io');
  activeTimerService.emitFocusTimerSync(io, req.user.id, timer, serverNow);
  res.json({ timer, serverNow });
}));

// Screen Time Reality Check ("Guilt Trap") Onboarding — zero breaking Prisma migrations
router.get('/focus/onboarding', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  let workspaceId = req.query.workspaceId ? String(req.query.workspaceId) : null;
  if (!workspaceId && prisma.studentWorkspace?.findFirst) {
    const ws = await prisma.studentWorkspace.findFirst({ where: { userId: req.user.id }, orderBy: { createdAt: 'asc' } });
    workspaceId = ws?.id || null;
  }
  const result = await onboardingService.getFocusOnboarding(prisma, req.user.id, {
    workspaceId,
    localDate: req.query.localDate || null,
    timezone: req.user.timezone || 'Asia/Kolkata'
  });
  res.json(result);
}));

router.put('/focus/onboarding', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const result = await onboardingService.saveFocusOnboarding(prisma, req.user.id, req.body || {});
  if (result.blockerUpdated) {
    const io = req.app.get('io');
    if (io) {
      const blocker = await blockerService.getBlockerConfig(prisma, req.user.id);
      io.to(`user:${req.user.id}`).emit('blocker:updated', {
        blocker,
        active: Boolean(blocker.enabled && blocker.activeFocusUntil && new Date(blocker.activeFocusUntil).getTime() > Date.now()),
        serverNow: new Date().toISOString()
      });
    }
  }
  res.json(result);
}));

router.post('/focus/onboarding/check-xp', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  let workspaceId = req.body?.workspaceId ? String(req.body.workspaceId) : null;
  if (workspaceId && prisma.studentWorkspace?.findFirst) {
    const owned = await prisma.studentWorkspace.findFirst({ where: { id: workspaceId, userId: req.user.id } });
    workspaceId = owned?.id || null;
  }
  if (!workspaceId && prisma.studentWorkspace?.findFirst) {
    const ws = await prisma.studentWorkspace.findFirst({ where: { userId: req.user.id }, orderBy: { createdAt: 'asc' } });
    workspaceId = ws?.id || null;
  }
  const bonus = await onboardingService.awardBeatScreenTimeBonusIfEligible(prisma, {
    userId: req.user.id,
    workspaceId,
    localDate: req.body?.localDate || null,
    timezone: req.user.timezone || 'Asia/Kolkata'
  });
  res.json(bonus);
}));

module.exports = router;
