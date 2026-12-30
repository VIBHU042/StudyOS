const express = require('express');
const { z } = require('zod');
const { getPrisma } = require('../db/prisma');
const { EXAM_TRACKS } = require('../utils/tracks');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { createWorkspaceFromTrack } = require('../services/workspaceService');
const { previewImport, executeImport } = require('../services/migrationService');
const { badRequest } = require('../utils/errors');
const { emitWorkspaceSync } = require('../services/activeTimerService');

const router = express.Router();

router.get('/tracks', asyncHandler(async (_req, res) => {
  try {
    const dbTracks = await getPrisma().examTrack.findMany({ orderBy: { createdAt: 'asc' } });
    if (Array.isArray(dbTracks) && dbTracks.length > 0) {
      return res.json({
        tracks: dbTracks.map(t => ({
          id: t.id,
          name: t.name,
          shortName: t.shortName,
          description: t.description || '',
          markCorrect: t.markCorrect,
          markIncorrect: t.markIncorrect,
          defaultDailyHours: t.defaultDailyHours,
          subjects: Array.isArray(t.subjectsJson) ? t.subjectsJson : [],
          milestones: Array.isArray(t.milestonesJson) ? t.milestonesJson : [],
          habits: Array.isArray(t.habitsJson) ? t.habitsJson : []
        }))
      });
    }
  } catch (_) {}
  res.json({ tracks: EXAM_TRACKS });
}));

router.use('/workspaces', requireAuth);

const createSchema = z.object({
  name: z.string().min(1).max(80),
  trackId: z.string().max(40).default('jee_main_adv'),
  targetYear: z.string().max(10).optional(),
  dailyGoalHours: z.number().min(0.5).max(18).optional()
});

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  targetYear: z.string().max(10).optional(),
  dailyGoalHours: z.number().min(0.5).max(18).optional(),
  markCorrect: z.number().min(0).max(100).optional(),
  markIncorrect: z.number().min(-100).max(100).optional(),
  gamificationEnabled: z.boolean().optional(),
  xpPerLevel: z.number().int().min(100).max(50000).optional()
});

const focusSettingsSchema = z.object({
  mode: z.enum(['stopwatch', 'countdown', 'pomodoro']).optional(),
  focusMin: z.number().int().min(1).max(720).optional(),
  breakMin: z.number().int().min(0).max(360).optional(),
  rounds: z.number().int().min(1).max(12).optional(),
  autoStart: z.boolean().optional(),
  sound: z.boolean().optional()
});

router.get('/workspaces', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const workspaces = await prisma.studentWorkspace.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'asc' },
    include: { settings: true, focusSettings: true }
  });
  res.json({ workspaces });
}));

router.post('/workspaces', validateBody(createSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const workspace = await createWorkspaceFromTrack(prisma, {
    userId: req.user.id,
    name: req.body.name,
    trackId: req.body.trackId,
    targetYear: req.body.targetYear,
    dailyGoalHours: req.body.dailyGoalHours,
    timezone: req.user.timezone
  });
  res.status(201).json({ workspace });
}));

router.get('/workspaces/:workspaceId', requireWorkspace, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const workspace = await prisma.studentWorkspace.findUnique({
    where: { id: req.workspace.id },
    include: { settings: true, focusSettings: true }
  });
  res.json({ workspace });
}));

router.patch('/workspaces/:workspaceId', requireWorkspace, validateBody(patchSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const workspace = await prisma.studentWorkspace.update({
    where: { id: req.workspace.id },
    data: req.body
  });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'workspace_updated'
  });
  res.json({ workspace });
}));

router.delete('/workspaces/:workspaceId', requireWorkspace, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const count = await prisma.studentWorkspace.count({ where: { userId: req.user.id } });
  if (count <= 1) throw badRequest('Keep at least one student workspace.');
  await prisma.studentWorkspace.delete({ where: { id: req.workspace.id } });
  res.json({ ok: true });
}));

router.put('/workspaces/:workspaceId/focus-settings', requireWorkspace, validateBody(focusSettingsSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const focusSettings = await prisma.focusTimerSettings.upsert({
    where: { workspaceId: req.workspace.id },
    update: req.body,
    create: { workspaceId: req.workspace.id, ...req.body }
  });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'focus_settings_updated'
  });
  res.json({ focusSettings });
}));

// Convenience endpoints: POST /api/backup/preview & POST /api/backup/import
// Resolves workspaceId from body or defaults to the authenticated user's primary workspace.
async function resolveUserWorkspace(prisma, userId, requestedId) {
  if (requestedId) {
    const ws = await prisma.studentWorkspace.findFirst({ where: { id: requestedId, userId } });
    if (!ws) throw badRequest('Workspace not found or not owned by your account.');
    return ws;
  }
  const ws = await prisma.studentWorkspace.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
  if (!ws) throw badRequest('No student workspace found for your account.');
  return ws;
}

router.post('/backup/preview', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ws = await resolveUserWorkspace(prisma, req.user.id, req.body?.workspaceId);
  const backup = req.body?.backup !== undefined ? req.body.backup : req.body;
  const preview = await previewImport(prisma, { workspaceId: ws.id, backup });
  res.json({ preview, workspaceId: ws.id });
}));

router.post('/backup/import', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ws = await resolveUserWorkspace(prisma, req.user.id, req.body?.workspaceId);
  const backup = req.body?.backup !== undefined ? req.body.backup : req.body;
  const summary = await executeImport(prisma, {
    workspaceId: ws.id,
    backup,
    timezone: req.user.timezone || 'Asia/Kolkata',
    applySettings: Boolean(req.body?.applySettings)
  });
  res.json({ summary, workspaceId: ws.id });
}));

module.exports = router;
