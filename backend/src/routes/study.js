const express = require('express');
const { z } = require('zod');
const { getPrisma } = require('../db/prisma');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { calculateSessionXp } = require('../services/gamificationService');
const { slugify, toLocalYMD } = require('../utils/dates');
const { badRequest, notFound } = require('../utils/errors');
const { emitWorkspaceSync } = require('../services/activeTimerService');
const { awardBeatScreenTimeBonusIfEligible } = require('../services/focusOnboardingService');

const router = express.Router({ mergeParams: true });
router.use(requireAuth, requireWorkspace);

// Subjects
const subjectSchema = z.object({
  name: z.string().min(1).max(80),
  color: z.string().max(20).optional(),
  dailyMinutes: z.number().int().min(5).max(720).optional(),
  dailyQuestions: z.number().int().min(0).max(500).optional()
});

router.get('/subjects', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const [subjects, chapters, sessions] = await Promise.all([
    prisma.subject.findMany({ where: { workspaceId: req.workspace.id }, orderBy: { sortOrder: 'asc' } }),
    prisma.chapter.findMany({ where: { workspaceId: req.workspace.id } }),
    prisma.studySession.findMany({ where: { workspaceId: req.workspace.id } })
  ]);
  const enriched = subjects.map(sub => {
    const subSessions = sessions.filter(s => s.subjectId === sub.id);
    const totalMinutes = subSessions.reduce((a, b) => a + b.minutes, 0);
    const totalQ = subSessions.reduce((a, b) => a + b.questions, 0);
    const totalCor = subSessions.reduce((a, b) => a + b.correct, 0);
    const subChapters = chapters.filter(c => c.subjectId === sub.id);
    return {
      ...sub,
      totalMinutes,
      totalQuestions: totalQ,
      accuracy: totalQ > 0 ? Math.round((totalCor / totalQ) * 100) : null,
      chapterCount: subChapters.length,
      masteredCount: subChapters.filter(c => c.status === 'Mastered' || c.status === 'Revised').length
    };
  });
  res.json({ subjects: enriched });
}));

router.post('/subjects', validateBody(subjectSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const slug = `${slugify(req.body.name)}_${Date.now().toString(36).slice(-4)}`;
  const subject = await prisma.subject.create({
    data: {
      workspaceId: req.workspace.id,
      slug,
      name: req.body.name.trim(),
      color: req.body.color || '#1f4db8',
      dailyMinutes: req.body.dailyMinutes || 60,
      dailyQuestions: req.body.dailyQuestions || 15
    }
  });
  res.status(201).json({ subject });
}));

router.patch('/subjects/:subjectId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const sub = await prisma.subject.findFirst({ where: { id: req.params.subjectId, workspaceId: req.workspace.id } });
  if (!sub) throw notFound('Subject not found');
  const updated = await prisma.subject.update({
    where: { id: sub.id },
    data: {
      ...(req.body.name ? { name: String(req.body.name).trim() } : {}),
      ...(typeof req.body.archived === 'boolean' ? { archived: req.body.archived } : {}),
      ...(req.body.color ? { color: String(req.body.color) } : {}),
      ...(req.body.dailyMinutes ? { dailyMinutes: Math.max(5, Number(req.body.dailyMinutes)) } : {}),
      ...(req.body.dailyQuestions != null ? { dailyQuestions: Math.max(0, Number(req.body.dailyQuestions)) } : {})
    }
  });
  res.json({ subject: updated });
}));

// Chapters (with lecture timestamp tracking)
const chapterSchema = z.object({
  subjectId: z.string().min(1),
  name: z.string().min(1).max(120),
  status: z.enum(['Not Started', 'In Progress', 'Revised', 'Mastered']).optional(),
  confidence: z.number().int().min(1).max(5).optional(),
  lectureTotalMin: z.number().int().min(0).optional(),
  lastVideoTimestampSec: z.number().int().min(0).optional(),
  practiceTarget: z.number().int().min(0).optional(),
  notes: z.string().max(2000).optional(),
  resourceUrl: z.string().max(500).optional()
});

router.get('/chapters', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const where = { workspaceId: req.workspace.id, ...(req.query.subjectId ? { subjectId: String(req.query.subjectId) } : {}) };
  const chapters = await prisma.chapter.findMany({ where, include: { subject: true }, orderBy: { createdAt: 'desc' } });
  res.json({ chapters });
}));

router.post('/chapters', validateBody(chapterSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const sub = await prisma.subject.findFirst({ where: { id: req.body.subjectId, workspaceId: req.workspace.id } });
  if (!sub) throw badRequest('Selected subject does not belong to this workspace.');
  const chapter = await prisma.chapter.create({
    data: {
      workspaceId: req.workspace.id,
      subjectId: sub.id,
      name: req.body.name.trim(),
      status: req.body.status || 'In Progress',
      confidence: req.body.confidence || 3,
      lectureTotalMin: req.body.lectureTotalMin || 0,
      lastVideoTimestampSec: req.body.lastVideoTimestampSec || 0,
      practiceTarget: req.body.practiceTarget || 0,
      notes: req.body.notes || '',
      resourceUrl: req.body.resourceUrl || ''
    }
  });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'chapter_created'
  });
  res.status(201).json({ chapter });
}));

router.patch('/chapters/:chapterId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ch = await prisma.chapter.findFirst({ where: { id: req.params.chapterId, workspaceId: req.workspace.id } });
  if (!ch) throw notFound('Chapter not found');
  const allowed = {};
  ['name', 'status', 'confidence', 'lectureTotalMin', 'lastVideoTimestampSec', 'practiceTarget', 'notes', 'resourceUrl'].forEach(k => {
    if (req.body[k] !== undefined) {
      if (['confidence', 'lectureTotalMin', 'lastVideoTimestampSec', 'practiceTarget'].includes(k)) {
        allowed[k] = Math.max(0, Math.round(Number(req.body[k]) || 0));
      } else {
        allowed[k] = req.body[k];
      }
    }
  });
  const chapter = await prisma.chapter.update({ where: { id: ch.id }, data: allowed });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'chapter_updated'
  });
  res.json({ chapter });
}));

router.delete('/chapters/:chapterId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const ch = await prisma.chapter.findFirst({ where: { id: req.params.chapterId, workspaceId: req.workspace.id } });
  if (!ch) throw notFound('Chapter not found');
  await prisma.chapter.delete({ where: { id: ch.id } });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'chapter_deleted'
  });
  res.json({ ok: true });
}));

// Study Sessions (manual + offline sync with clientId idempotency)
const sessionSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object') return raw;
  const o = { ...raw };
  if (!o.clientId && o.idempotencyKey) o.clientId = String(o.idempotencyKey);
  if (o.minutes === undefined && o.durationMin !== undefined) o.minutes = Number(o.durationMin);
  if (o.notes === undefined && o.note !== undefined) o.notes = String(o.note);
  return o;
}, z.object({
  clientId: z.string().max(100).optional(),
  idempotencyKey: z.string().max(100).optional(),
  subjectId: z.string().nullable().optional(),
  chapterId: z.string().nullable().optional(),
  chapterName: z.string().max(120).optional(),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  activity: z.string().min(1).max(60).default('Study'),
  minutes: z.number().int().min(1).max(720),
  questions: z.number().int().min(0).max(500).default(0),
  correct: z.number().int().min(0).max(500).default(0),
  incorrect: z.number().int().min(0).max(500).optional(),
  unanswered: z.number().int().min(0).max(500).optional(),
  lectureStartSec: z.number().int().min(0).nullable().optional(),
  lectureEndSec: z.number().int().min(0).nullable().optional(),
  notes: z.string().max(2000).optional(),
  source: z.string().max(40).optional()
}));

const patchSessionSchema = z.object({
  subjectId: z.string().nullable().optional(),
  chapterId: z.string().nullable().optional(),
  chapterName: z.string().max(120).optional(),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  activity: z.string().min(1).max(60).optional(),
  minutes: z.number().int().min(1).max(720).optional(),
  questions: z.number().int().min(0).max(500).optional(),
  correct: z.number().int().min(0).max(500).optional(),
  incorrect: z.number().int().min(0).max(500).optional(),
  unanswered: z.number().int().min(0).max(500).optional(),
  lectureStartSec: z.number().int().min(0).nullable().optional(),
  lectureEndSec: z.number().int().min(0).nullable().optional(),
  notes: z.string().max(2000).optional()
});

router.get('/sessions', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const where = { workspaceId: req.workspace.id };
  if (req.query.date) where.localDate = String(req.query.date);
  if (req.query.subjectId) where.subjectId = String(req.query.subjectId);
  const sessions = await prisma.studySession.findMany({
    where,
    include: { subject: true },
    orderBy: [{ localDate: 'desc' }, { createdAt: 'desc' }]
  });
  res.json({ sessions });
}));

router.post('/sessions', validateBody(sessionSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const localDate = req.body.localDate || toLocalYMD(new Date(), req.user.timezone);

  if (req.body.lectureStartSec != null && req.body.lectureEndSec != null && req.body.lectureEndSec < req.body.lectureStartSec) {
    throw badRequest('Video end time must be at or after video start time.');
  }

  const result = await prisma.$transaction(async (tx) => {
    if (req.body.clientId) {
      const existing = await tx.studySession.findUnique({
        where: { workspaceId_clientId: { workspaceId: req.workspace.id, clientId: req.body.clientId } }
      });
      if (existing) return { session: existing, deduplicated: true };
    }

    const correct = Math.min(req.body.questions, req.body.correct);
    const incorrect = req.body.incorrect != null
      ? Math.max(0, Math.min(req.body.questions, req.body.incorrect))
      : Math.max(0, req.body.questions - correct);
    const unanswered = req.body.unanswered != null ? Math.max(0, req.body.unanswered) : 0;
    const source = ['manual', 'focus', 'timer', 'migration'].includes(req.body.source) ? req.body.source : 'manual';
    const xpAwarded = calculateSessionXp({
      minutes: req.body.minutes,
      questions: req.body.questions,
      correct,
      source
    });

    let validSubjectId = null;
    if (req.body.subjectId && tx.subject?.findFirst) {
      const sub = await tx.subject.findFirst({ where: { id: req.body.subjectId, workspaceId: req.workspace.id } }).catch(() => null);
      if (sub) validSubjectId = sub.id;
    }

    let validChapterId = null;
    let chapterName = req.body.chapterName || '';
    if (req.body.chapterId) {
      const ch = await tx.chapter.findFirst({ where: { id: req.body.chapterId, workspaceId: req.workspace.id } });
      if (ch) {
        validChapterId = ch.id;
        chapterName = ch.name;
        if (req.body.lectureEndSec != null && req.body.lectureEndSec > ch.lastVideoTimestampSec) {
          await tx.chapter.update({
            where: { id: ch.id },
            data: { lastVideoTimestampSec: req.body.lectureEndSec }
          });
        }
      }
    }

    const session = await tx.studySession.create({
      data: {
        workspaceId: req.workspace.id,
        clientId: req.body.clientId || null,
        subjectId: validSubjectId,
        chapterId: validChapterId,
        chapterName,
        localDate,
        activity: req.body.activity,
        minutes: req.body.minutes,
        durationSec: req.body.minutes * 60,
        questions: req.body.questions,
        correct,
        incorrect,
        unanswered,
        lectureStartSec: req.body.lectureStartSec ?? null,
        lectureEndSec: req.body.lectureEndSec ?? null,
        notes: req.body.notes || '',
        source,
        xpAwarded
      }
    });

    await tx.xpLedger.create({
      data: {
        workspaceId: req.workspace.id,
        idempotencyKey: `session:${session.id}`,
        localDate,
        xp: xpAwarded,
        type: 'earn',
        reason: `Session: ${req.body.minutes}m · ${req.body.activity}`,
        refType: 'study_session',
        refId: session.id
      }
    });

    return { session, xpAwarded, deduplicated: false };
  });

  let beatScreenTimeBonus = null;
  if (!result.deduplicated) {
    beatScreenTimeBonus = await awardBeatScreenTimeBonusIfEligible(prisma, {
      userId: req.user.id,
      workspaceId: req.workspace.id,
      localDate,
      timezone: req.user.timezone || 'Asia/Kolkata'
    }).catch(() => null);
    emitWorkspaceSync(req.app.get('io'), req.user.id, {
      workspaceId: req.workspace.id,
      sourceDeviceId: req.headers['x-studyos-device-id'] || req.body?.deviceId || null,
      reason: 'session_created'
    });
  }
  res.status(result.deduplicated ? 200 : 201).json({ ...result, beatScreenTimeBonus });
}));

router.patch('/sessions/:sessionId', validateBody(patchSessionSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const existing = await prisma.studySession.findFirst({ where: { id: req.params.sessionId, workspaceId: req.workspace.id } });
  if (!existing) throw notFound('Session not found');

  const nextStart = req.body.lectureStartSec !== undefined ? req.body.lectureStartSec : existing.lectureStartSec;
  const nextEnd = req.body.lectureEndSec !== undefined ? req.body.lectureEndSec : existing.lectureEndSec;
  if (nextStart != null && nextEnd != null && nextEnd < nextStart) {
    throw badRequest('Video end time must be at or after video start time.');
  }

  const minutes = req.body.minutes ?? existing.minutes;
  const questions = req.body.questions ?? existing.questions;
  const correct = Math.min(questions, req.body.correct ?? existing.correct);
  const incorrect = req.body.incorrect != null
    ? Math.max(0, Math.min(questions, req.body.incorrect))
    : Math.max(0, questions - correct);
  const unanswered = req.body.unanswered != null ? Math.max(0, req.body.unanswered) : existing.unanswered;
  const activity = req.body.activity ?? existing.activity;
  const localDate = req.body.localDate ?? existing.localDate;
  const xpAwarded = calculateSessionXp({ minutes, questions, correct, source: existing.source || 'manual' });

  let validSubjectId = existing.subjectId;
  if (req.body.subjectId !== undefined) {
    if (!req.body.subjectId) {
      validSubjectId = null;
    } else {
      const sub = await prisma.subject.findFirst({ where: { id: req.body.subjectId, workspaceId: req.workspace.id } });
      if (!sub) throw badRequest('Subject not found in workspace.');
      validSubjectId = sub.id;
    }
  }

  let validChapterId = existing.chapterId;
  let chapterName = req.body.chapterName !== undefined ? req.body.chapterName : existing.chapterName;
  if (req.body.chapterId !== undefined) {
    if (!req.body.chapterId) {
      validChapterId = null;
    } else {
      const ch = await prisma.chapter.findFirst({ where: { id: req.body.chapterId, workspaceId: req.workspace.id } });
      if (ch) {
        validChapterId = ch.id;
        chapterName = ch.name;
      }
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const session = await tx.studySession.update({
      where: { id: existing.id },
      data: {
        subjectId: validSubjectId,
        chapterId: validChapterId,
        chapterName,
        localDate,
        activity,
        minutes,
        durationSec: minutes * 60,
        questions,
        correct,
        incorrect,
        unanswered,
        lectureStartSec: nextStart ?? null,
        lectureEndSec: nextEnd ?? null,
        notes: req.body.notes !== undefined ? req.body.notes : existing.notes,
        xpAwarded
      }
    });

    if (validChapterId && nextEnd != null) {
      const ch = await tx.chapter.findFirst({ where: { id: validChapterId, workspaceId: req.workspace.id } });
      if (ch && nextEnd > ch.lastVideoTimestampSec) {
        await tx.chapter.update({
          where: { id: ch.id },
          data: { lastVideoTimestampSec: nextEnd }
        });
      }
    }

    await tx.xpLedger.upsert({
      where: { idempotencyKey: `session:${session.id}` },
      update: { xp: xpAwarded, localDate, reason: `Session: ${minutes}m · ${activity}` },
      create: {
        workspaceId: req.workspace.id,
        idempotencyKey: `session:${session.id}`,
        localDate,
        xp: xpAwarded,
        type: 'earn',
        reason: `Session: ${minutes}m · ${activity}`,
        refType: 'study_session',
        refId: session.id
      }
    });

    return session;
  });

  const beatScreenTimeBonus = await awardBeatScreenTimeBonusIfEligible(prisma, {
    userId: req.user.id,
    workspaceId: req.workspace.id,
    localDate,
    timezone: req.user.timezone || 'Asia/Kolkata'
  }).catch(() => null);
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'session_updated'
  });
  res.json({ session: updated, xpAwarded, beatScreenTimeBonus });
}));

router.delete('/sessions/:sessionId', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const s = await prisma.studySession.findFirst({ where: { id: req.params.sessionId, workspaceId: req.workspace.id } });
  if (!s) throw notFound('Session not found');
  const shouldRecalcChapter = Boolean(
    s.chapterId && (s.lectureEndSec != null || String(s.activity || '').toLowerCase().includes('lec'))
  );
  let nextVposSec = null;
  await prisma.$transaction(async (tx) => {
    await tx.xpLedger.deleteMany({ where: { workspaceId: req.workspace.id, refId: s.id, refType: 'study_session' } });
    await tx.studySession.delete({ where: { id: s.id } });
    if (shouldRecalcChapter && tx.studySession?.findMany && tx.chapter?.update) {
      const remaining = await tx.studySession.findMany({
        where: { workspaceId: req.workspace.id, chapterId: s.chapterId }
      });
      let maxEnd = 0;
      let sumWatched = 0;
      for (const rem of remaining) {
        if (rem.lectureEndSec != null && Number(rem.lectureEndSec) > maxEnd) {
          maxEnd = Number(rem.lectureEndSec);
        }
        if (rem.lectureStartSec != null && rem.lectureEndSec != null && Number(rem.lectureEndSec) >= Number(rem.lectureStartSec)) {
          sumWatched += (Number(rem.lectureEndSec) - Number(rem.lectureStartSec));
        }
      }
      nextVposSec = Math.max(0, Math.round(maxEnd || sumWatched));
      await tx.chapter.update({
        where: { id: s.chapterId },
        data: { lastVideoTimestampSec: nextVposSec }
      });
    }
  });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'session_deleted'
  });
  res.json({ ok: true, chapterId: s.chapterId || null, lastVideoTimestampSec: nextVposSec });
}));

// Daily Routine Completions
router.put('/completions', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const { subjectId, localDate, completed } = req.body;
  const row = await prisma.dailyCompletion.upsert({
    where: { workspaceId_subjectId_localDate: { workspaceId: req.workspace.id, subjectId, localDate } },
    update: { completed: Boolean(completed) },
    create: { workspaceId: req.workspace.id, subjectId, localDate, completed: Boolean(completed) }
  });
  emitWorkspaceSync(req.app.get('io'), req.user.id, {
    workspaceId: req.workspace.id,
    sourceDeviceId: req.headers['x-studyos-device-id'] || null,
    reason: 'completion_updated'
  });
  res.json({ completion: row });
}));

module.exports = router;
