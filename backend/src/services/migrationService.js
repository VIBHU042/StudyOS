// Safe StudyOS v2/v1 JSON backup preview & transactional migration importer
const { slugify, toLocalYMD } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

function normalizeBackupPayload(raw) {
  if (!raw || typeof raw !== 'object') throw badRequest('Backup must be a valid JSON object.');

  // StudyOS v2 export shape: { version: 2, student, data }
  if (raw.version === 2 && raw.data) {
    return {
      sourceVersion: 2,
      name: raw.student?.name || 'Imported Student',
      trackId: raw.data.trackId || 'custom',
      trackName: raw.data.trackName || 'Imported Track',
      targetYear: raw.student?.targetYear || '2027',
      markCorrect: Number(raw.data.marking?.correct ?? 4),
      markIncorrect: Number(raw.data.marking?.incorrect ?? -1),
      dailyGoalHours: Number(raw.data.dailyGoalHours || 6),
      gamificationEnabled: raw.data.gamification !== false,
      focusConfig: raw.data.focusConfig || {},
      subjects: Array.isArray(raw.data.subjects) ? raw.data.subjects : [],
      chapters: Array.isArray(raw.data.chapters) ? raw.data.chapters : [],
      sessions: Array.isArray(raw.data.sessions) ? raw.data.sessions : [],
      tests: Array.isArray(raw.data.tests) ? raw.data.tests : [],
      mistakes: Array.isArray(raw.data.mistakes) ? raw.data.mistakes : [],
      habits: Array.isArray(raw.data.habits) ? raw.data.habits : [],
      milestones: Array.isArray(raw.data.milestones) ? raw.data.milestones : [],
      xpLedger: Array.isArray(raw.data.xpLedger) ? raw.data.xpLedger : [],
      holidays: Array.isArray(raw.data.shop?.holidays) ? raw.data.shop.holidays : [],
      freezes: Number(raw.data.shop?.freezes || 0)
    };
  }

  // Legacy StudyOS v1 backup shape
  const sessions = Array.isArray(raw.ses)
    ? raw.ses.filter(s => s && s.date).map((s, i) => ({
        id: s.id || `v1_s_${i}`,
        date: s.date,
        subjectId: s.sub || 'general',
        chapter: s.chapterName || '',
        activity: s.act === 'lec' ? 'Lecture' : s.act === 'prac' ? 'Practice' : (s.act || 'Study'),
        minutes: Number(s.min) || 0,
        questions: Number(s.q || s.lectureQuestions) || 0,
        correct: Number(s.c) || 0,
        notes: s.notes || ''
      }))
    : [];
  const tests = Array.isArray(raw.testReports)
    ? raw.testReports.filter(t => t && t.date).map((t, i) => ({
        id: t.id || `v1_t_${i}`,
        date: t.date,
        name: t.name || t.title || 'Imported Test',
        subjectId: t.subject || 'all',
        totalQ: Number(t.total || t.questions) || 0,
        attempted: Number(t.attempted) || 0,
        correct: Number(t.correct) || 0,
        incorrect: Number(t.incorrect) || 0,
        minutes: Number(t.minutes) || 0,
        score: Number(t.score) || 0,
        maxScore: Number(t.maxScore || t.max || t.total) || 100,
        notes: t.notes || ''
      }))
    : [];
  const xpLedger = Array.isArray(raw.led)
    ? raw.led.filter(e => e && e.date).map((e, i) => ({
        id: e.id || `v1_xp_${i}`,
        date: e.date,
        xp: Number(e.xp) || 0,
        reason: e.why || e.reason || 'Imported XP',
        type: (Number(e.xp) || 0) >= 0 ? 'earn' : 'spend'
      }))
    : [];

  return {
    sourceVersion: 1,
    name: 'Imported StudyOS v1',
    trackId: 'jee_barch',
    trackName: 'JEE Paper 2A & NATA',
    targetYear: '2027',
    markCorrect: 4,
    markIncorrect: -1,
    dailyGoalHours: 6,
    gamificationEnabled: true,
    focusConfig: {},
    subjects: [],
    chapters: [],
    sessions,
    tests,
    mistakes: [],
    habits: [],
    milestones: [],
    xpLedger,
    holidays: [],
    freezes: 0
  };
}

async function previewImport(prisma, { workspaceId, backup }) {
  const norm = normalizeBackupPayload(backup);
  let duplicateSessions = 0;
  let duplicateTests = 0;
  let duplicateMistakes = 0;

  if (workspaceId) {
    const [existingS, existingT, existingM] = await Promise.all([
      prisma.studySession.findMany({ where: { workspaceId }, select: { clientId: true } }),
      prisma.test.findMany({ where: { workspaceId }, select: { clientId: true } }),
      prisma.mistake.findMany({ where: { workspaceId }, select: { clientId: true } })
    ]);
    const sIds = new Set(existingS.map(r => r.clientId).filter(Boolean));
    const tIds = new Set(existingT.map(r => r.clientId).filter(Boolean));
    const mIds = new Set(existingM.map(r => r.clientId).filter(Boolean));

    duplicateSessions = norm.sessions.filter(s => s.id && sIds.has(`mig:${s.id}`)).length;
    duplicateTests = norm.tests.filter(t => t.id && tIds.has(`mig:${t.id}`)).length;
    duplicateMistakes = norm.mistakes.filter(m => m.id && mIds.has(`mig:${m.id}`)).length;
  }

  return {
    sourceVersion: norm.sourceVersion,
    name: norm.name,
    trackName: norm.trackName,
    counts: {
      subjects: norm.subjects.length,
      chapters: norm.chapters.length,
      sessions: norm.sessions.length,
      tests: norm.tests.length,
      mistakes: norm.mistakes.length,
      habits: norm.habits.length,
      milestones: norm.milestones.length,
      xpLedger: norm.xpLedger.length,
      freezes: norm.freezes,
      holidays: norm.holidays.length
    },
    duplicates: {
      sessions: duplicateSessions,
      tests: duplicateTests,
      mistakes: duplicateMistakes
    }
  };
}

async function executeImport(prisma, { workspaceId, backup, timezone = 'Asia/Kolkata' }) {
  const norm = normalizeBackupPayload(backup);
  const summary = { subjects: 0, chapters: 0, sessions: 0, tests: 0, mistakes: 0, habits: 0, milestones: 0, xpLedger: 0, skippedDuplicates: 0 };

  await prisma.$transaction(async (tx) => {
    const subjectMap = new Map();
    const existingSubs = await tx.subject.findMany({ where: { workspaceId } });
    for (const es of existingSubs) subjectMap.set(es.slug, es.id);

    for (let i = 0; i < norm.subjects.length; i++) {
      const s = norm.subjects[i];
      const slug = slugify(s.id || s.name);
      if (!subjectMap.has(slug)) {
        const created = await tx.subject.create({
          data: {
            workspaceId,
            slug,
            name: String(s.name || slug),
            color: s.color || '#1f4db8',
            dailyMinutes: Math.max(10, Number(s.dailyMinutes) || 60),
            dailyQuestions: Math.max(0, Number(s.dailyQuestions) || 15),
            archived: !!s.archived,
            sortOrder: i
          }
        });
        subjectMap.set(slug, created.id);
        summary.subjects++;
      }
      if (s.id) subjectMap.set(String(s.id), subjectMap.get(slug));
    }

    for (const ch of norm.chapters) {
      const subId = subjectMap.get(String(ch.subjectId)) || subjectMap.get(slugify(ch.subjectId)) || existingSubs[0]?.id;
      if (!subId) continue;
      const exists = await tx.chapter.findFirst({ where: { workspaceId, subjectId: subId, name: ch.name } });
      if (exists) { summary.skippedDuplicates++; continue; }
      await tx.chapter.create({
        data: {
          workspaceId,
          subjectId: subId,
          name: String(ch.name || 'Chapter'),
          status: ch.status || 'In Progress',
          confidence: Math.min(5, Math.max(1, Number(ch.confidence) || 3)),
          notes: String(ch.notes || ''),
          resourceUrl: String(ch.url || '')
        }
      });
      summary.chapters++;
    }

    for (const s of norm.sessions) {
      const clientId = s.id ? `mig:${s.id}` : null;
      if (clientId) {
        const dup = await tx.studySession.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
        if (dup) { summary.skippedDuplicates++; continue; }
      }
      const subId = subjectMap.get(String(s.subjectId)) || subjectMap.get(slugify(s.subjectId)) || null;
      await tx.studySession.create({
        data: {
          workspaceId,
          subjectId: subId,
          clientId,
          chapterName: String(s.chapter || ''),
          localDate: s.date || toLocalYMD(new Date(), timezone),
          activity: String(s.activity || 'Study'),
          minutes: Math.max(0, Math.round(Number(s.minutes) || 0)),
          durationSec: Math.max(0, Math.round((Number(s.minutes) || 0) * 60)),
          questions: Math.max(0, Math.round(Number(s.questions) || 0)),
          correct: Math.max(0, Math.round(Number(s.correct) || 0)),
          notes: String(s.notes || ''),
          source: 'migration'
        }
      });
      summary.sessions++;
    }

    for (const t of norm.tests) {
      const clientId = t.id ? `mig:${t.id}` : null;
      if (clientId) {
        const dup = await tx.test.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
        if (dup) { summary.skippedDuplicates++; continue; }
      }
      const subId = t.subjectId === 'all' ? null : (subjectMap.get(String(t.subjectId)) || null);
      await tx.test.create({
        data: {
          workspaceId,
          subjectId: subId,
          clientId,
          name: String(t.name || 'Imported Test'),
          localDate: t.date || toLocalYMD(new Date(), timezone),
          totalQ: Math.max(0, Math.round(Number(t.totalQ) || 0)),
          attempted: Math.max(0, Math.round(Number(t.attempted) || 0)),
          correct: Math.max(0, Math.round(Number(t.correct) || 0)),
          incorrect: Math.max(0, Math.round(Number(t.incorrect) || 0)),
          minutes: Math.max(0, Math.round(Number(t.minutes) || 0)),
          score: Number(t.score) || 0,
          maxScore: Number(t.maxScore) || 100,
          notes: String(t.notes || '')
        }
      });
      summary.tests++;
    }

    for (const m of norm.mistakes) {
      const clientId = m.id ? `mig:${m.id}` : null;
      if (clientId) {
        const dup = await tx.mistake.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
        if (dup) { summary.skippedDuplicates++; continue; }
      }
      const subId = subjectMap.get(String(m.subjectId)) || null;
      await tx.mistake.create({
        data: {
          workspaceId,
          subjectId: subId,
          clientId,
          localDate: m.date || toLocalYMD(new Date(), timezone),
          tag: String(m.tag || 'Conceptual'),
          prompt: String(m.prompt || ''),
          reviewed: !!m.reviewed
        }
      });
      summary.mistakes++;
    }

    for (const h of norm.habits) {
      const exists = await tx.habit.findFirst({ where: { workspaceId, name: h.name } });
      const habit = exists || await tx.habit.create({
        data: {
          workspaceId,
          name: String(h.name || 'Habit'),
          target: Math.max(1, Number(h.target) || 1),
          unit: String(h.unit || 'session')
        }
      });
      if (!exists) summary.habits++;
      if (h.logs && typeof h.logs === 'object') {
        for (const [date, val] of Object.entries(h.logs)) {
          await tx.habitLog.upsert({
            where: { habitId_localDate: { habitId: habit.id, localDate: date } },
            update: { value: Number(val) || 0 },
            create: { habitId: habit.id, workspaceId, localDate: date, value: Number(val) || 0 }
          });
        }
      }
    }

    for (const ms of norm.milestones) {
      const exists = await tx.milestone.findFirst({ where: { workspaceId, name: ms.name, targetDate: ms.date } });
      if (exists) { summary.skippedDuplicates++; continue; }
      await tx.milestone.create({
        data: {
          workspaceId,
          name: String(ms.name || 'Milestone'),
          targetDate: ms.date || toLocalYMD(new Date(), timezone),
          completed: !!ms.completed
        }
      });
      summary.milestones++;
    }

    for (const e of norm.xpLedger) {
      const idemKey = e.id ? `mig:${workspaceId}:${e.id}` : null;
      if (idemKey) {
        const dup = await tx.xpLedger.findUnique({ where: { idempotencyKey: idemKey } });
        if (dup) { summary.skippedDuplicates++; continue; }
      }
      await tx.xpLedger.create({
        data: {
          workspaceId,
          idempotencyKey: idemKey,
          localDate: e.date || toLocalYMD(new Date(), timezone),
          xp: Math.round(Number(e.xp) || 0),
          type: (Number(e.xp) || 0) >= 0 ? 'earn' : 'spend',
          reason: String(e.reason || 'Migrated XP'),
          refType: 'migration'
        }
      });
      summary.xpLedger++;
    }
  });

  return summary;
}

async function exportWorkspace(prisma, workspace) {
  const [settings, focusSettings, subjects, chapters, sessions, tests, mistakes, habits, habitLogs, milestones, xpLedger, streakFreezes] = await Promise.all([
    prisma.studentSettings.findUnique({ where: { workspaceId: workspace.id } }),
    prisma.focusTimerSettings.findUnique({ where: { workspaceId: workspace.id } }),
    prisma.subject.findMany({ where: { workspaceId: workspace.id }, orderBy: { sortOrder: 'asc' } }),
    prisma.chapter.findMany({ where: { workspaceId: workspace.id } }),
    prisma.studySession.findMany({ where: { workspaceId: workspace.id }, orderBy: { localDate: 'asc' } }),
    prisma.test.findMany({ where: { workspaceId: workspace.id }, orderBy: { localDate: 'asc' } }),
    prisma.mistake.findMany({ where: { workspaceId: workspace.id } }),
    prisma.habit.findMany({ where: { workspaceId: workspace.id } }),
    prisma.habitLog.findMany({ where: { workspaceId: workspace.id } }),
    prisma.milestone.findMany({ where: { workspaceId: workspace.id }, orderBy: { targetDate: 'asc' } }),
    prisma.xpLedger.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'asc' } }),
    prisma.streakFreeze.findMany({ where: { workspaceId: workspace.id } })
  ]);

  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    workspace,
    settings,
    focusSettings,
    subjects,
    chapters,
    sessions,
    tests,
    mistakes,
    habits: habits.map(h => ({
      ...h,
      logs: Object.fromEntries(habitLogs.filter(l => l.habitId === h.id).map(l => [l.localDate, l.value]))
    })),
    milestones,
    xpLedger,
    streakFreezes
  };
}

module.exports = { normalizeBackupPayload, previewImport, executeImport, exportWorkspace };
