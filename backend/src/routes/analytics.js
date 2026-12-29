const express = require('express');
const { getPrisma } = require('../db/prisma');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/validate');
const { aiLimiter } = require('../middleware/rateLimit');
const { getDashboard, getAnalytics } = require('../services/analyticsService');
const { previewImport, executeImport, exportWorkspace } = require('../services/migrationService');
const { getAiStatus, askFreeLlm } = require('../services/aiService');

const router = express.Router({ mergeParams: true });
router.use(requireAuth, requireWorkspace);

router.get('/dashboard', asyncHandler(async (req, res) => {
  const dashboard = await getDashboard(getPrisma(), req.workspace, req.user.timezone);
  res.json({ dashboard });
}));

router.get('/analytics', asyncHandler(async (req, res) => {
  const days = req.query.days !== undefined ? Number(req.query.days) : 14;
  const analytics = await getAnalytics(
    getPrisma(),
    req.workspace,
    { days, from: req.query.from || null, to: req.query.to || null },
    req.user.timezone
  );
  res.json({ analytics });
}));

// Data Migration (v2/v1 JSON backup -> PostgreSQL)
router.post('/migration/preview', asyncHandler(async (req, res) => {
  const preview = await previewImport(getPrisma(), {
    workspaceId: req.workspace.id,
    backup: req.body.backup
  });
  res.json({ preview });
}));

router.post('/migration/import', asyncHandler(async (req, res) => {
  const summary = await executeImport(getPrisma(), {
    workspaceId: req.workspace.id,
    backup: req.body.backup,
    timezone: req.user.timezone,
    applySettings: Boolean(req.body.applySettings)
  });
  res.json({ summary });
}));

router.get('/export', asyncHandler(async (req, res) => {
  const exported = await exportWorkspace(getPrisma(), req.workspace);
  res.json(exported);
}));

// AI Study Coach via FreeLLMAPI (server-side proxy — zero keys in browser!)
router.get('/ai/status', (_req, res) => {
  res.json({ ai: getAiStatus() });
});

router.post('/ai/coach', aiLimiter, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const dashboard = await getDashboard(prisma, req.workspace, req.user.timezone);
  const question = String(req.body.prompt || 'Give me a focused study plan for today based on my progress.').slice(0, 1200);
  const systemPrompt = `You are StudyOS Coach, a concise, practical mentor for exam aspirants (${req.workspace.trackName}). Give actionable advice in short bullet points. No fluff.`;
  const userPrompt = `Student: ${req.workspace.name}
Today's study: ${dashboard.todayMinutes} min / ${dashboard.dailyGoalMinutes} min goal
7-day accuracy: ${dashboard.weekAccuracy ?? 'N/A'}%
Streak: ${dashboard.streak.current} days (best ${dashboard.streak.best})
Open mistakes: ${dashboard.openMistakes}
Pending laps: ${dashboard.pendingLaps}

Question: ${question}`;

  const result = await askFreeLlm({ systemPrompt, userPrompt, model: req.body.model });
  res.json(result);
}));

module.exports = router;
