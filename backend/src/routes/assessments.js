const express = require('express');
const { z } = require('zod');
const { getPrisma } = require('../db/prisma');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { purchaseStoreItem, getXpSummary, computeStreak } = require('../services/gamificationService');
const { toLocalYMD } = require('../utils/dates');
const { notFound, badRequest } = require('../utils/errors');

const router = express.Router({ mergeParams: true });
router.use(requireAuth, requireWorkspace);

// Tests
const testSchema = z.object({
  name: z.string().min(1).max(120),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  subjectId: z.string().nullable().optional(),
  totalQ: z.number().int().min(1).max(1000),
  correct: z.number().int().min(0).max(1000),
  incorrect: z.number().int().min(0).max(1000),
  minutes: z.number().int().min(0).max(600).default(0),
  notes: z.string().max(2000).optional()
});

router.get('/tests', asyncHandler(async (req, res) => {
  const tests = await getPrisma().test.findMany({
    where: { workspaceId: req.workspace.id },
    include: { subject: true, results: true },
    orderBy: { localDate: 'desc' }
  });
  res.json({ tests });
}));

router.post('/tests', validateBody(testSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const mc = req.workspace.markCorrect;
  const mi = req.workspace.markIncorrect;
  const score = Number((req.body.correct * mc + req.body.incorrect * mi).toFixed(2));
  const maxScore = Number((req.body.totalQ * mc).toFixed(2));
  const test = await prisma.test.create({
    data: {
      workspaceId: req.workspace.id,
      subjectId: req.body.subjectId || null,
      name: req.body.name.trim(),
      localDate: req.body.localDate || toLocalYMD(new Date(), req.user.timezone),
      totalQ: req.body.totalQ,
      attempted: Math.min(req.body.totalQ, req.body.correct + req.body.incorrect),
      correct: req.body.correct,
      incorrect: req.body.incorrect,
      minutes: req.body.minutes,
      score,
      maxScore,
      notes: req.body.notes || ''
    }
  });
  res.status(201).json({ test });
}));

router.delete('/tests/:testId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const existing = await prisma.test.findFirst({ where: { id: req.params.testId, workspaceId: req.workspace.id } });
  if (!existing) throw notFound('Test not found');
  await prisma.test.delete({ where: { id: existing.id } });
  res.json({ ok: true });
}));

// Mistakes
const mistakeSchema = z.object({
  subjectId: z.string().nullable().optional(),
  testId: z.string().nullable().optional(),
  tag: z.enum(['Conceptual', 'Silly Mistake', 'Time Pressure', 'Unattempted']).default('Conceptual'),
  prompt: z.string().min(1).max(2000),
  resolution: z.string().max(2000).optional()
});

router.get('/mistakes', asyncHandler(async (req, res) => {
  const where = { workspaceId: req.workspace.id };
  if (req.query.reviewed === 'true') where.reviewed = true;
  if (req.query.reviewed === 'false') where.reviewed = false;
  const mistakes = await getPrisma().mistake.findMany({ where, include: { subject: true }, orderBy: { createdAt: 'desc' } });
  res.json({ mistakes });
}));

router.post('/mistakes', validateBody(mistakeSchema), asyncHandler(async (req, res) => {
  const mistake = await getPrisma().mistake.create({
    data: {
      workspaceId: req.workspace.id,
      subjectId: req.body.subjectId || null,
      testId: req.body.testId || null,
      localDate: toLocalYMD(new Date(), req.user.timezone),
      tag: req.body.tag,
      prompt: req.body.prompt.trim(),
      resolution: req.body.resolution || ''
    }
  });
  res.status(201).json({ mistake });
}));

router.patch('/mistakes/:mistakeId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const m = await prisma.mistake.findFirst({ where: { id: req.params.mistakeId, workspaceId: req.workspace.id } });
  if (!m) throw notFound('Mistake not found');
  const reviewed = typeof req.body.reviewed === 'boolean' ? req.body.reviewed : m.reviewed;
  const updated = await prisma.mistake.update({
    where: { id: m.id },
    data: { reviewed, reviewedAt: reviewed ? new Date() : null, ...(req.body.resolution !== undefined ? { resolution: String(req.body.resolution) } : {}) }
  });
  res.json({ mistake: updated });
}));

router.delete('/mistakes/:mistakeId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const m = await prisma.mistake.findFirst({ where: { id: req.params.mistakeId, workspaceId: req.workspace.id } });
  if (!m) throw notFound('Mistake not found');
  await prisma.mistake.delete({ where: { id: m.id } });
  res.json({ ok: true });
}));

// Habits & Milestones
router.get('/habits', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [habits, logs] = await Promise.all([
    prisma.habit.findMany({ where: { workspaceId: req.workspace.id, archived: false } }),
    prisma.habitLog.findMany({ where: { workspaceId: req.workspace.id } })
  ]);
  res.json({
    habits: habits.map(h => ({
      ...h,
      logs: Object.fromEntries(logs.filter(l => l.habitId === h.id).map(l => [l.localDate, l.value]))
    }))
  });
}));

router.post('/habits', asyncHandler(async (req, res) => {
  const habit = await getPrisma().habit.create({
    data: {
      workspaceId: req.workspace.id,
      name: String(req.body.name || 'Habit').trim(),
      target: Math.max(1, Number(req.body.target) || 1),
      unit: String(req.body.unit || 'session').trim()
    }
  });
  res.status(201).json({ habit });
}));

router.put('/habits/:habitId/log', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const habit = await prisma.habit.findFirst({ where: { id: req.params.habitId, workspaceId: req.workspace.id } });
  if (!habit) throw notFound('Habit not found');
  const localDate = req.body.localDate || toLocalYMD(new Date(), req.user.timezone);
  const log = await prisma.habitLog.upsert({
    where: { habitId_localDate: { habitId: habit.id, localDate } },
    update: { value: Math.max(0, Number(req.body.value) || 0) },
    create: { habitId: habit.id, workspaceId: req.workspace.id, localDate, value: Math.max(0, Number(req.body.value) || 0) }
  });
  res.json({ log });
}));

router.patch('/habits/:habitId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const habit = await prisma.habit.findFirst({ where: { id: req.params.habitId, workspaceId: req.workspace.id } });
  if (!habit) throw notFound('Habit not found');
  const updated = await prisma.habit.update({
    where: { id: habit.id },
    data: {
      ...(req.body.name ? { name: String(req.body.name).trim() } : {}),
      ...(req.body.target != null ? { target: Math.max(1, Number(req.body.target) || 1) } : {}),
      ...(req.body.unit ? { unit: String(req.body.unit).trim() } : {}),
      ...(typeof req.body.archived === 'boolean' ? { archived: req.body.archived } : {})
    }
  });
  res.json({ habit: updated });
}));

// Soft-delete preserves HabitLog history, study sessions & XP ledger untouched
router.delete('/habits/:habitId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const habit = await prisma.habit.findFirst({ where: { id: req.params.habitId, workspaceId: req.workspace.id } });
  if (!habit) throw notFound('Habit not found');
  await prisma.habit.update({ where: { id: habit.id }, data: { archived: true } });
  res.json({ ok: true, id: habit.id, archived: true });
}));

router.get('/milestones', asyncHandler(async (req, res) => {
  const milestones = await getPrisma().milestone.findMany({
    where: { workspaceId: req.workspace.id },
    orderBy: { targetDate: 'asc' }
  });
  res.json({ milestones });
}));

router.post('/milestones', asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const targetDate = String(req.body.targetDate || req.body.date || '').trim();
  if (!name) throw badRequest('Milestone name is required.');
  if (!targetDate) throw badRequest('Milestone target date is required.');
  const milestone = await getPrisma().milestone.create({
    data: {
      workspaceId: req.workspace.id,
      name: name.slice(0, 120),
      targetDate,
      phaseOrder: Number.isFinite(Number(req.body.phaseOrder)) ? Number(req.body.phaseOrder) : 0,
      completed: Boolean(req.body.completed),
      completedAt: req.body.completed ? new Date() : null
    }
  });
  res.status(201).json({ milestone });
}));

router.patch('/milestones/:milestoneId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ms = await prisma.milestone.findFirst({ where: { id: req.params.milestoneId, workspaceId: req.workspace.id } });
  if (!ms) throw notFound('Milestone not found');
  const data = {};
  if (req.body.name !== undefined) {
    const trimmed = String(req.body.name || '').trim();
    if (!trimmed) throw badRequest('Milestone name cannot be empty.');
    data.name = trimmed.slice(0, 120);
  }
  if (req.body.targetDate !== undefined || req.body.date !== undefined) {
    const td = String(req.body.targetDate ?? req.body.date ?? '').trim();
    if (!td) throw badRequest('Milestone target date cannot be empty.');
    data.targetDate = td;
  }
  if (typeof req.body.completed === 'boolean') {
    data.completed = req.body.completed;
    data.completedAt = req.body.completed ? new Date() : null;
  }
  if (req.body.phaseOrder !== undefined && Number.isFinite(Number(req.body.phaseOrder))) {
    data.phaseOrder = Number(req.body.phaseOrder);
  }
  const updated = await prisma.milestone.update({
    where: { id: ms.id },
    data
  });
  res.json({ milestone: updated });
}));

router.delete('/milestones/:milestoneId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ms = await prisma.milestone.findFirst({ where: { id: req.params.milestoneId, workspaceId: req.workspace.id } });
  if (!ms) throw notFound('Milestone not found');
  await prisma.milestone.delete({ where: { id: ms.id } });
  res.json({ ok: true, id: ms.id });
}));

// XP Ledger & Store (authoritative server-side)
router.get('/xp', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [summary, streak, ledger, freezes] = await Promise.all([
    getXpSummary(prisma, req.workspace.id, req.workspace.xpPerLevel),
    computeStreak(prisma, req.workspace.id, req.user.timezone),
    prisma.xpLedger.findMany({ where: { workspaceId: req.workspace.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.streakFreeze.findMany({ where: { workspaceId: req.workspace.id }, orderBy: { createdAt: 'desc' } })
  ]);
  res.json({ summary, streak, ledger, freezes });
}));

router.post('/xp/purchase', asyncHandler(async (req, res) => {
  const result = await purchaseStoreItem(getPrisma(), {
    workspace: req.workspace,
    itemType: req.body.itemType,
    targetDate: req.body.targetDate,
    idempotencyKey: String(req.body.idempotencyKey || `${req.workspace.id}:${req.body.itemType}:${Date.now()}`),
    timezone: req.user.timezone
  });
  res.status(result.deduplicated ? 200 : 201).json(result);
}));

module.exports = router;
