const { addDaysYMD, toLocalYMD } = require('../utils/dates');
const { computeStreak, getXpSummary } = require('./gamificationService');

async function getDashboard(prisma, workspace, timezone = 'Asia/Kolkata') {
  const today = toLocalYMD(new Date(), timezone);
  const weekStart = addDaysYMD(today, -6);

  const [subjects, todaySessions, weekSessions, completions, milestones, xp, streak, recentSessions, openMistakes, pendingLaps] = await Promise.all([
    prisma.subject.findMany({ where: { workspaceId: workspace.id, archived: false }, orderBy: { sortOrder: 'asc' } }),
    prisma.studySession.findMany({ where: { workspaceId: workspace.id, localDate: today } }),
    prisma.studySession.findMany({ where: { workspaceId: workspace.id, localDate: { gte: weekStart, lte: today } } }),
    prisma.dailyCompletion.findMany({ where: { workspaceId: workspace.id, localDate: today } }),
    prisma.milestone.findMany({ where: { workspaceId: workspace.id }, orderBy: { targetDate: 'asc' } }),
    getXpSummary(prisma, workspace.id, workspace.xpPerLevel),
    computeStreak(prisma, workspace.id, timezone),
    prisma.studySession.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: 'desc' },
      take: 6,
      include: { subject: true }
    }),
    prisma.mistake.count({ where: { workspaceId: workspace.id, reviewed: false } }),
    prisma.timerLap.count({ where: { workspaceId: workspace.id, status: 'pending' } })
  ]);

  const todayMin = todaySessions.reduce((s, r) => s + r.minutes, 0);
  const goalMin = Math.round((workspace.dailyGoalHours || 6) * 60);
  const doneSet = new Set(completions.filter(c => c.completed).map(c => c.subjectId));
  const touchedSet = new Set(todaySessions.filter(s => s.minutes > 0 && s.subjectId).map(s => s.subjectId));

  const subjectProgress = subjects.map(sub => {
    const mins = todaySessions.filter(s => s.subjectId === sub.id).reduce((a, b) => a + b.minutes, 0);
    const qs = todaySessions.filter(s => s.subjectId === sub.id).reduce((a, b) => a + b.questions, 0);
    const cor = todaySessions.filter(s => s.subjectId === sub.id).reduce((a, b) => a + b.correct, 0);
    const completed = doneSet.has(sub.id) || mins >= sub.dailyMinutes;
    return {
      ...sub,
      todayMinutes: mins,
      todayQuestions: qs,
      todayCorrect: cor,
      progressPct: Math.min(100, Math.round((mins / Math.max(1, sub.dailyMinutes)) * 100)),
      completed
    };
  });

  const completedCount = subjectProgress.filter(s => s.completed || touchedSet.has(s.id)).length;
  const routinePct = subjects.length ? Math.round((completedCount / subjects.length) * 100) : 0;

  // 7-day chart buckets
  const byDate = {};
  for (const s of weekSessions) {
    byDate[s.localDate] = (byDate[s.localDate] || 0) + s.minutes;
  }
  const weekBars = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysYMD(today, -i);
    weekBars.push({ date: d, minutes: byDate[d] || 0 });
  }

  const weekQ = weekSessions.reduce((a, b) => a + b.questions, 0);
  const weekCor = weekSessions.reduce((a, b) => a + b.correct, 0);
  const weekMin = weekSessions.reduce((a, b) => a + b.minutes, 0);

  return {
    today,
    todayMinutes: todayMin,
    dailyGoalMinutes: goalMin,
    dailyGoalPct: Math.min(100, Math.round((todayMin / Math.max(1, goalMin)) * 100)),
    routinePct,
    weekMinutes: weekMin,
    weekQuestions: weekQ,
    weekCorrect: weekCor,
    weekAccuracy: weekQ > 0 ? Math.round((weekCor / weekQ) * 100) : null,
    weekBars,
    streak,
    xp,
    subjectProgress,
    milestones,
    recentSessions,
    openMistakes,
    pendingLaps
  };
}

async function getAnalytics(prisma, workspace, { days = 14, from, to }, timezone = 'Asia/Kolkata') {
  const today = toLocalYMD(new Date(), timezone);
  const rangeTo = to || today;
  const rangeFrom = from || (days === 0 ? null : addDaysYMD(today, -(Math.max(1, days) - 1)));
  const where = {
    workspaceId: workspace.id,
    ...(rangeFrom ? { localDate: { gte: rangeFrom, lte: rangeTo } } : { localDate: { lte: rangeTo } })
  };

  const [sessions, subjects, chapters, tests, habits, habitLogs, xpRows, timerSessions] = await Promise.all([
    prisma.studySession.findMany({ where, orderBy: { localDate: 'asc' } }),
    prisma.subject.findMany({ where: { workspaceId: workspace.id }, orderBy: { sortOrder: 'asc' } }),
    prisma.chapter.findMany({ where: { workspaceId: workspace.id } }),
    prisma.test.findMany({ where: { workspaceId: workspace.id }, orderBy: { localDate: 'asc' } }),
    prisma.habit.findMany({ where: { workspaceId: workspace.id, archived: false } }),
    prisma.habitLog.findMany({ where: { workspaceId: workspace.id, ...(rangeFrom ? { localDate: { gte: rangeFrom, lte: rangeTo } } : {}) } }),
    prisma.xpLedger.findMany({ where: { workspaceId: workspace.id, ...(rangeFrom ? { localDate: { gte: rangeFrom, lte: rangeTo } } : {}) }, orderBy: { localDate: 'asc' } }),
    prisma.timerSession.findMany({ where: { workspaceId: workspace.id, status: 'finished' } })
  ]);

  let totalMinutes = 0, totalQuestions = 0, totalCorrect = 0;
  const byDate = {};
  const bySubject = {};
  const byChapter = {};

  for (const s of sessions) {
    totalMinutes += s.minutes;
    totalQuestions += s.questions;
    totalCorrect += s.correct;
    byDate[s.localDate] = (byDate[s.localDate] || 0) + s.minutes;

    const sk = s.subjectId || 'uncategorized';
    if (!bySubject[sk]) bySubject[sk] = { minutes: 0, questions: 0, correct: 0, sessions: 0 };
    bySubject[sk].minutes += s.minutes;
    bySubject[sk].questions += s.questions;
    bySubject[sk].correct += s.correct;
    bySubject[sk].sessions += 1;

    if (s.chapterName) {
      if (!byChapter[s.chapterName]) byChapter[s.chapterName] = { minutes: 0, questions: 0, correct: 0 };
      byChapter[s.chapterName].minutes += s.minutes;
      byChapter[s.chapterName].questions += s.questions;
      byChapter[s.chapterName].correct += s.correct;
    }
  }

  const xpByDate = {};
  for (const x of xpRows) {
    if (x.xp > 0) xpByDate[x.localDate] = (xpByDate[x.localDate] || 0) + x.xp;
  }

  const streak = await computeStreak(prisma, workspace.id, timezone);
  const xp = await getXpSummary(prisma, workspace.id, workspace.xpPerLevel);

  const subjectBreakdown = subjects.map(sub => {
    const r = bySubject[sub.id] || { minutes: 0, questions: 0, correct: 0, sessions: 0 };
    return {
      subjectId: sub.id,
      name: sub.name,
      color: sub.color,
      archived: sub.archived,
      ...r,
      accuracy: r.questions > 0 ? Math.round((r.correct / r.questions) * 100) : null
    };
  });

  const habitStats = habits.map(h => {
    const done = habitLogs.filter(l => l.habitId === h.id && l.value >= h.target).length;
    return { id: h.id, name: h.name, target: h.target, unit: h.unit, daysCompleted: done };
  });

  return {
    range: { from: rangeFrom, to: rangeTo, days },
    totals: {
      minutes: totalMinutes,
      sessions: sessions.length,
      activeDays: Object.keys(byDate).length,
      questions: totalQuestions,
      correct: totalCorrect,
      accuracy: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null
    },
    dailyMinutes: byDate,
    xpProgression: xpByDate,
    subjectBreakdown,
    chapterDistribution: byChapter,
    chapterCount: chapters.length,
    testPerformance: tests,
    habitStats,
    focusStats: {
      completedSessions: timerSessions.length,
      totalFocusMinutes: Math.round(timerSessions.reduce((a, b) => a + (b.loggedOffsetSec || b.accumulatedSec || 0), 0) / 60)
    },
    streak,
    xp
  };
}

module.exports = { getDashboard, getAnalytics };
