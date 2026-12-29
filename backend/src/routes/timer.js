const express = require('express');
const { z } = require('zod');
const { getPrisma } = require('../db/prisma');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const timerService = require('../services/timerService');

const router = express.Router({ mergeParams: true });
router.use(requireAuth, requireWorkspace);

const startSchema = z.object({
  clientId: z.string().min(1).max(100),
  tabId: z.string().max(100).optional(),
  roomId: z.string().max(100).nullable().optional(),
  mode: z.enum(['stopwatch', 'countdown', 'pomodoro']).default('pomodoro'),
  targetSec: z.number().int().min(60).max(43200).optional(),
  totalRounds: z.number().int().min(1).max(12).optional(),
  subjectId: z.string().nullable().optional(),
  goalNote: z.string().max(200).optional()
});

const lapSchema = z.object({
  idempotencyKey: z.string().min(1).max(120),
  subjectId: z.string().nullable().optional()
});

const saveLapSchema = z.object({
  subjectId: z.string().nullable().optional(),
  chapterId: z.string().nullable().optional(),
  activity: z.string().max(60).optional(),
  questions: z.number().int().min(0).max(500).optional(),
  correct: z.number().int().min(0).max(500).optional(),
  lectureStartSec: z.number().int().min(0).nullable().optional(),
  lectureEndSec: z.number().int().min(0).nullable().optional(),
  notes: z.string().max(2000).optional()
});

function emitOwnerTimerEvent(req, event, payload) {
  const io = req.app.get('io');
  if (io) io.to(`user:${req.user.id}`).emit(event, payload);
}

router.get('/timer/active', asyncHandler(async (req, res) => {
  const timer = await timerService.getActiveTimer(getPrisma(), req.workspace.id);
  res.json({ timer });
}));

router.post('/timer/start', validateBody(startSchema), asyncHandler(async (req, res) => {
  const result = await timerService.startTimer(getPrisma(), {
    workspaceId: req.workspace.id,
    ...req.body
  });
  emitOwnerTimerEvent(req, 'timer:self_sync', { timer: result.timer, serverNow: new Date().toISOString() });
  res.status(result.existing ? 200 : 201).json(result);
}));

router.post('/timer/:timerId/pause', asyncHandler(async (req, res) => {
  const timer = await timerService.pauseTimer(getPrisma(), { workspaceId: req.workspace.id, timerId: req.params.timerId });
  emitOwnerTimerEvent(req, 'timer:self_sync', { timer, serverNow: new Date().toISOString() });
  res.json({ timer });
}));

router.post('/timer/:timerId/resume', asyncHandler(async (req, res) => {
  const timer = await timerService.resumeTimer(getPrisma(), {
    workspaceId: req.workspace.id,
    timerId: req.params.timerId,
    tabId: req.body?.tabId
  });
  emitOwnerTimerEvent(req, 'timer:self_sync', { timer, serverNow: new Date().toISOString() });
  res.json({ timer });
}));

router.post('/timer/:timerId/heartbeat', asyncHandler(async (req, res) => {
  const timer = await timerService.heartbeat(getPrisma(), {
    workspaceId: req.workspace.id,
    timerId: req.params.timerId,
    tabId: req.body?.tabId
  });
  res.json({ timer });
}));

router.post('/timer/:timerId/resolve-sleep', asyncHandler(async (req, res) => {
  const timer = await timerService.resolveSleepGap(getPrisma(), {
    workspaceId: req.workspace.id,
    timerId: req.params.timerId,
    countGap: Boolean(req.body?.countGap)
  });
  res.json({ timer });
}));

router.post('/timer/:timerId/laps', validateBody(lapSchema), asyncHandler(async (req, res) => {
  const result = await timerService.createLap(getPrisma(), {
    workspaceId: req.workspace.id,
    timerId: req.params.timerId,
    idempotencyKey: req.body.idempotencyKey,
    subjectId: req.body.subjectId,
    timezone: req.user.timezone
  });
  res.status(result.deduplicated ? 200 : 201).json(result);
}));

router.get('/timer/laps/pending', asyncHandler(async (req, res) => {
  const laps = await getPrisma().timerLap.findMany({
    where: { workspaceId: req.workspace.id, status: 'pending' },
    include: { subject: true, chapter: true },
    orderBy: { createdAt: 'desc' }
  });
  res.json({ laps });
}));

router.post('/timer/laps/:lapId/save', validateBody(saveLapSchema), asyncHandler(async (req, res) => {
  const result = await timerService.saveLap(getPrisma(), {
    workspaceId: req.workspace.id,
    lapId: req.params.lapId,
    payload: req.body,
    timezone: req.user.timezone
  });
  // Emit only to the owner's personal channel so private routine/XP never leaks into study rooms
  emitOwnerTimerEvent(req, 'timer:lap_saved', {
    workspaceId: req.workspace.id,
    lapId: result.lap?.id,
    sessionId: result.session?.id,
    xpAwarded: result.xpAwarded || 0,
    deduplicated: Boolean(result.deduplicated)
  });
  res.json(result);
}));

router.delete('/timer/laps/:lapId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  await prisma.timerLap.updateMany({
    where: { id: req.params.lapId, workspaceId: req.workspace.id, status: 'pending' },
    data: { status: 'discarded' }
  });
  res.json({ ok: true });
}));

router.post('/timer/:timerId/finish', asyncHandler(async (req, res) => {
  const result = await timerService.finishTimer(getPrisma(), {
    workspaceId: req.workspace.id,
    timerId: req.params.timerId,
    idempotencyKey: req.body?.idempotencyKey,
    discard: Boolean(req.body?.discard),
    timezone: req.user.timezone
  });
  emitOwnerTimerEvent(req, 'timer:self_sync', { timer: result.timer, serverNow: new Date().toISOString() });
  res.json(result);
}));

module.exports = router;
