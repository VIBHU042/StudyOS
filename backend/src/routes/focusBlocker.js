const express = require('express');
const { getPrisma } = require('../db/prisma');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/validate');
const blockerService = require('../services/focusBlockerService');

const router = express.Router();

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

module.exports = router;
