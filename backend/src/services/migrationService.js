// Safe StudyOS v1/v2 JSON backup preview, conflict detection, transactional import & post-import verification
const crypto = require('crypto');
const { slugify, toLocalYMD } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

function stableKey(prefix, parts) {
  const raw = parts.map(p => String(p == null ? '' : p).trim()).join('|');
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `mig:${prefix}:${hash}`;
}

function normalizeLegacyChapters(rawChapters) {
  if (Array.isArray(rawChapters)) return rawChapters;
  if (!rawChapters || typeof rawChapters !== 'object') return [];
  const out = [];
  for (const [subId, arr] of Object.entries(rawChapters)) {
    if (!Array.isArray(arr)) continue;
    for (const ch of arr) {
      if (!ch || !ch.name) continue;
      out.push({
        id: ch.id || '',
        subjectId: subId,
        name: String(ch.name),
        status: ch.status || (ch.done ? 'Mastered' : 'In Progress'),
        confidence: Number(ch.confidence) || (ch.done ? 4 : 3),
        notes: String(ch.notes || ''),
        url: String(ch.url || ''),
        lastVideoTimestampSec: Number(ch.lastVideoTimestampSec || ch.videoTimestamp || 0) || 0
      });
    }
  }
  return out;
}

function normalizeBackupPayload(raw) {
  if (!raw || typeof raw !== 'object') throw badRequest('Backup must be a valid JSON object.');

  // StudyOS v2 export shape: { version: 2, student, data }
  if (raw.version === 2 && raw.data) {
    const d = raw.data;
    return {
      sourceVersion: 2,
      name: raw.student?.name || 'Imported Student',
      trackId: d.trackId || 'custom',
      trackName: d.trackName || 'Imported Track',
      targetYear: raw.student?.targetYear || '2027',
      markCorrect: Number(d.marking?.correct ?? 4),
      markIncorrect: Number(d.marking?.incorrect ?? -1),
      dailyGoalHours: Number(d.dailyGoalHours || 6),
      gamificationEnabled: d.gamification !== false,
      focusConfig: d.focusConfig && typeof d.focusConfig === 'object' ? d.focusConfig : {},
      subjects: Array.isArray(d.subjects) ? d.subjects : [],
      chapters: normalizeLegacyChapters(d.chapters),
      sessions: Array.isArray(d.sessions) ? d.sessions : [],
      tests: Array.isArray(d.tests) ? d.tests : [],
      mistakes: Array.isArray(d.mistakes) ? d.mistakes : [],
      habits: Array.isArray(d.habits) ? d.habits : [],
      milestones: Array.isArray(d.milestones) ? d.milestones : [],
      xpLedger: Array.isArray(d.xpLedger) ? d.xpLedger : [],
      completions: d.completions && typeof d.completions === 'object' ? d.completions : {},
      holidays: Array.isArray(d.shop?.holidays) ? d.shop.holidays : [],
      freezes: Number(d.shop?.freezes || 0)
    };
  }

  // Legacy StudyOS v1 shape (stored under localStorage key `studyos.v1`)
  const sessions = Array.isArray(raw.ses)
    ? raw.ses.filter(s => s && s.date).map((s) => ({
        id: s.id || stableKey('s', [s.date, s.sub || 'general', s.act || 'Study', s.min || 0, s.q || s.lectureQuestions || 0, s.c || 0, s.chapterName || '', s.notes || '']),
        date: s.date,
        subjectId: s.sub || s.subjectId || 'general',
        chapter: s.chapterName || s.chapter || '',
        activity: s.act === 'lec' ? 'Lecture' : s.act === 'prac' ? 'Practice' : (s.act || s.activity || 'Study'),
        minutes: Number(s.min ?? s.minutes) || 0,
        questions: Number(s.q ?? s.lectureQuestions ?? s.questions) || 0,
        correct: Number(s.c ?? s.correct) || 0,
        lectureStartSec: s.lectureStartSec != null ? Number(s.lectureStartSec) : null,
        lectureEndSec: s.lectureEndSec != null ? Number(s.lectureEndSec) : null,
        notes: s.notes || ''
      }))
    : [];

  const tests = Array.isArray(raw.testReports)
    ? raw.testReports.filter(t => t && t.date).map((t) => ({
        id: t.id || stableKey('t', [t.date, t.name || t.title || 'Test', t.subject || 'all', t.total || t.questions || 0, t.score || 0]),
        date: t.date,
        name: t.name || t.title || 'Imported Test',
        subjectId: t.subject || t.subjectId || 'all',
        totalQ: Number(t.total || t.questions || t.totalQ) || 0,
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
    ? raw.led.filter(e => e && e.date).map((e) => ({
        id: e.id || stableKey('xp', [e.date, e.xp || 0, e.why || e.reason || 'Imported XP']),
        date: e.date,
        xp: Number(e.xp) || 0,
        reason: e.why || e.reason || 'Imported XP',
        type: (Number(e.xp) || 0) >= 0 ? 'earn' : 'spend'
      }))
    : [];

  const milestones = Array.isArray(raw.milestones) ? [...raw.milestones] : [];
  if (raw.examDates && typeof raw.examDates === 'object') {
    for (const [k, date] of Object.entries(raw.examDates)) {
      if (!date) continue;
      const label = k === 'jee' ? 'JEE Main' : k === 'nata' ? 'NATA' : k;
      if (!milestones.some(m => m.date === date && m.name === label)) {
        milestones.push({ id: stableKey('ms', [label, date]), name: label, date, completed: false });
      }
    }
  }

  const subjects = Array.isArray(raw.subjects) ? raw.subjects : [];
  const chapters = normalizeLegacyChapters(raw.chapters);
  const mistakes = Array.isArray(raw.mistakes) ? raw.mistakes : [];
  const habits = Array.isArray(raw.habits) ? raw.habits : [];
  const holidays = Array.isArray(raw.holidays)
    ? raw.holidays
    : Array.isArray(raw.shop?.holidays) ? raw.shop.holidays : [];
  const freezes = Number(raw.freezes ?? raw.shop?.freezes ?? 0) || 0;
  const focusConfig = raw.focusConfig && typeof raw.focusConfig === 'object' ? raw.focusConfig : {};
  const completions = raw.completions && typeof raw.completions === 'object' ? raw.completions : {};

  return {
    sourceVersion: 1,
    name: raw.name || 'Imported StudyOS v1',
    trackId: raw.trackId || 'jee_barch',
    trackName: raw.trackName || 'JEE Paper 2A & NATA',
    targetYear: raw.targetYear || '2027',
    markCorrect: Number(raw.marking?.correct ?? 4),
    markIncorrect: Number(raw.marking?.incorrect ?? -1),
    dailyGoalHours: Number(raw.dailyGoalHours || 6),
    gamificationEnabled: raw.gamification !== false,
    focusConfig,
    subjects,
    chapters,
    sessions,
    tests,
    mistakes,
    habits,
    milestones,
    xpLedger,
    completions,
    holidays,
    freezes
  };
}

function sessionClientId(s) {
  if (!s.id) {
    return stableKey('s', [s.date, s.subjectId, s.minutes, s.activity, s.questions, s.correct, s.chapter]);
  }
  return String(s.id).startsWith('mig:') ? String(s.id) : `mig:${s.id}`;
}

function testClientId(t) {
  if (!t.id) {
    return stableKey('t', [t.date, t.name, t.subjectId, t.totalQ, t.score]);
  }
  return String(t.id).startsWith('mig:') ? String(t.id) : `mig:${t.id}`;
}

function mistakeClientId(m) {
  if (!m.id) {
    return stableKey('m', [m.date, m.subjectId, m.tag, m.prompt]);
  }
  return String(m.id).startsWith('mig:') ? String(m.id) : `mig:${m.id}`;
}

function xpIdemKey(workspaceId, e) {
  const base = e.id ? String(e.id) : stableKey('xp', [e.date, e.xp, e.reason]);
  return `mig:${workspaceId}:${base}`;
}

function sumXp(entries) {
  let net = 0;
  let lifetime = 0;
  for (const e of entries) {
    const val = Math.round(Number(e.xp) || 0);
    net += val;
    if (val > 0) lifetime += val;
  }
  return { net, lifetime };
}

async function getWorkspaceSnapshot(prisma, workspaceId) {
  const [subjects, chapters, sessions, tests, mistakes, habits, milestones, xpLedger, freezes] = await Promise.all([
    prisma.subject.findMany({ where: { workspaceId } }),
    prisma.chapter.findMany({ where: { workspaceId } }),
    prisma.studySession.findMany({ where: { workspaceId } }),
    prisma.test.findMany({ where: { workspaceId } }),
    prisma.mistake.findMany({ where: { workspaceId } }),
    prisma.habit.findMany({ where: { workspaceId } }),
    prisma.milestone.findMany({ where: { workspaceId } }),
    prisma.xpLedger.findMany({ where: { workspaceId } }),
    prisma.streakFreeze ? prisma.streakFreeze.findMany({ where: { workspaceId } }) : Promise.resolve([])
  ]);
  const xp = sumXp(xpLedger);
  return {
    counts: {
      subjects: subjects.length,
      chapters: chapters.length,
      sessions: sessions.length,
      tests: tests.length,
      mistakes: mistakes.length,
      habits: habits.length,
      milestones: milestones.length,
      xpLedger: xpLedger.length,
      holidays: freezes.length
    },
    xpBalance: xp.net,
    lifetimeXp: xp.lifetime,
    _rows: { subjects, chapters, sessions, tests, mistakes, habits, milestones, xpLedger, freezes }
  };
}

async function previewImport(prisma, { workspaceId, backup }) {
  const norm = normalizeBackupPayload(backup);
  const incomingXp = sumXp(norm.xpLedger);

  let existing = {
    counts: { subjects: 0, chapters: 0, sessions: 0, tests: 0, mistakes: 0, habits: 0, milestones: 0, xpLedger: 0, holidays: 0 },
    xpBalance: 0,
    lifetimeXp: 0
  };
  const duplicates = {
    sessions: 0, tests: 0, mistakes: 0, chapters: 0, habits: 0, milestones: 0, xpLedger: 0, holidays: 0
  };
  const conflicts = [];
  let newXpNet = incomingXp.net;

  if (workspaceId) {
    const snap = await getWorkspaceSnapshot(prisma, workspaceId);
    existing = { counts: snap.counts, xpBalance: snap.xpBalance, lifetimeXp: snap.lifetimeXp };
    const r = snap._rows;

    const sIds = new Set(r.sessions.map(x => x.clientId).filter(Boolean));
    const tIds = new Set(r.tests.map(x => x.clientId).filter(Boolean));
    const mIds = new Set(r.mistakes.map(x => x.clientId).filter(Boolean));
    const xpKeys = new Set(r.xpLedger.map(x => x.idempotencyKey).filter(Boolean));
    const chNames = new Set(r.chapters.map(x => String(x.name || '').toLowerCase()));
    const habitNames = new Set(r.habits.map(x => String(x.name || '').toLowerCase()));
    const msKeys = new Set(r.milestones.map(x => `${x.name}|${x.targetDate}`));
    const holidayDates = new Set(r.freezes.map(x => x.localDate));

    duplicates.sessions = norm.sessions.filter(s => sIds.has(sessionClientId(s))).length;
    duplicates.tests = norm.tests.filter(t => tIds.has(testClientId(t))).length;
    duplicates.mistakes = norm.mistakes.filter(m => mIds.has(mistakeClientId(m))).length;
    duplicates.chapters = norm.chapters.filter(c => chNames.has(String(c.name || '').toLowerCase())).length;
    duplicates.habits = norm.habits.filter(h => habitNames.has(String(h.name || '').toLowerCase())).length;
    duplicates.milestones = norm.milestones.filter(ms => msKeys.has(`${ms.name}|${ms.date}`)).length;
    duplicates.holidays = norm.holidays.filter(d => holidayDates.has(String(d))).length;

    const newXpEntries = norm.xpLedger.filter(e => !xpKeys.has(xpIdemKey(workspaceId, e)));
    duplicates.xpLedger = norm.xpLedger.length - newXpEntries.length;
    newXpNet = sumXp(newXpEntries).net;

    if (snap.counts.sessions > 0) {
      conflicts.push(`Your cloud workspace already has ${snap.counts.sessions} study sessions (${snap.xpBalance} XP). Import will safely merge new records and skip duplicates.`);
    }
    if (duplicates.sessions > 0 || duplicates.xpLedger > 0) {
      conflicts.push(`Detected ${duplicates.sessions} duplicate sessions and ${duplicates.xpLedger} duplicate XP entries that will be skipped automatically.`);
    }
    const ws = prisma.studentWorkspace?.findUnique
      ? await prisma.studentWorkspace.findUnique({ where: { id: workspaceId } })
      : null;
    if (ws && (Number(ws.dailyGoalHours) !== norm.dailyGoalHours || Number(ws.markCorrect) !== norm.markCorrect || Number(ws.markIncorrect) !== norm.markIncorrect)) {
      conflicts.push(`Backup settings differ (goal: ${norm.dailyGoalHours}h, marking: +${norm.markCorrect}/${norm.markIncorrect}). Settings are kept as-is unless you opt in to apply them.`);
    }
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
    xpTotals: {
      incomingNet: incomingXp.net,
      incomingLifetime: incomingXp.lifetime,
      newNetToAdd: newXpNet,
      existingBalance: existing.xpBalance,
      projectedBalance: existing.xpBalance + newXpNet
    },
    existing,
    duplicates,
    conflicts,
    hasExistingData: existing.counts.sessions > 0 || existing.counts.tests > 0 || existing.counts.xpLedger > 0,
    estimatedAfter: {
      sessions: existing.counts.sessions + (norm.sessions.length - duplicates.sessions),
      tests: existing.counts.tests + (norm.tests.length - duplicates.tests),
      xpLedger: existing.counts.xpLedger + (norm.xpLedger.length - duplicates.xpLedger),
      xpBalance: existing.xpBalance + newXpNet
    }
  };
}

async function executeImport(prisma, { workspaceId, backup, timezone = 'Asia/Kolkata', applySettings = false }) {
  const norm = normalizeBackupPayload(backup);
  const before = await getWorkspaceSnapshot(prisma, workspaceId);
  const summary = {
    subjects: 0, chapters: 0, sessions: 0, tests: 0, mistakes: 0,
    habits: 0, milestones: 0, xpLedger: 0, holidays: 0, completions: 0,
    skippedDuplicates: 0
  };
  let insertedXpNet = 0;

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
          lastVideoTimestampSec: Math.max(0, Number(ch.lastVideoTimestampSec) || 0),
          notes: String(ch.notes || ''),
          resourceUrl: String(ch.url || '')
        }
      });
      summary.chapters++;
    }

    for (const s of norm.sessions) {
      const clientId = sessionClientId(s);
      const dup = await tx.studySession.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
      if (dup) { summary.skippedDuplicates++; continue; }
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
          lectureStartSec: s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec))) : null,
          lectureEndSec: s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec))) : null,
          notes: String(s.notes || ''),
          source: 'migration'
        }
      });
      summary.sessions++;
    }

    for (const t of norm.tests) {
      const clientId = testClientId(t);
      const dup = await tx.test.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
      if (dup) { summary.skippedDuplicates++; continue; }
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
      const clientId = mistakeClientId(m);
      const dup = await tx.mistake.findUnique({ where: { workspaceId_clientId: { workspaceId, clientId } } });
      if (dup) { summary.skippedDuplicates++; continue; }
      const subId = subjectMap.get(String(m.subjectId)) || null;
      await tx.mistake.create({
        data: {
          workspaceId,
          subjectId: subId,
          clientId,
          localDate: m.date || toLocalYMD(new Date(), timezone),
          tag: String(m.tag || 'Conceptual'),
          prompt: String(m.prompt || ''),
          resolution: String(m.resolution || ''),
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
      const idemKey = xpIdemKey(workspaceId, e);
      const dup = await tx.xpLedger.findUnique({ where: { idempotencyKey: idemKey } });
      if (dup) { summary.skippedDuplicates++; continue; }
      const xpVal = Math.round(Number(e.xp) || 0);
      await tx.xpLedger.create({
        data: {
          workspaceId,
          idempotencyKey: idemKey,
          localDate: e.date || toLocalYMD(new Date(), timezone),
          xp: xpVal,
          type: xpVal >= 0 ? 'earn' : 'spend',
          reason: String(e.reason || 'Migrated XP'),
          refType: 'migration'
        }
      });
      insertedXpNet += xpVal;
      summary.xpLedger++;
    }

    if (tx.dailyCompletion && norm.completions && typeof norm.completions === 'object') {
      for (const [date, map] of Object.entries(norm.completions)) {
        if (!map || typeof map !== 'object') continue;
        for (const [subKey, done] of Object.entries(map)) {
          if (!done) continue;
          const subId = subjectMap.get(String(subKey)) || subjectMap.get(slugify(subKey));
          if (!subId) continue;
          await tx.dailyCompletion.upsert({
            where: { workspaceId_subjectId_localDate: { workspaceId, subjectId: subId, localDate: date } },
            update: { completed: true },
            create: { workspaceId, subjectId: subId, localDate: date, completed: true }
          });
          summary.completions++;
        }
      }
    }

    if (tx.streakFreeze && norm.holidays.length) {
      for (const d of norm.holidays) {
        const localDate = String(d);
        const dup = await tx.streakFreeze.findFirst({ where: { workspaceId, localDate } });
        if (dup) { summary.skippedDuplicates++; continue; }
        await tx.streakFreeze.create({
          data: { workspaceId, localDate, kind: 'holiday', xpCost: 0 }
        });
        summary.holidays++;
      }
    }

    if (applySettings && tx.studentWorkspace?.update) {
      await tx.studentWorkspace.update({
        where: { id: workspaceId },
        data: {
          dailyGoalHours: norm.dailyGoalHours,
          markCorrect: norm.markCorrect,
          markIncorrect: norm.markIncorrect,
          gamificationEnabled: norm.gamificationEnabled
        }
      }).catch(() => {});
      if (tx.focusTimerSettings?.upsert && Object.keys(norm.focusConfig).length) {
        await tx.focusTimerSettings.upsert({
          where: { workspaceId },
          update: {
            focusMin: Math.max(1, Number(norm.focusConfig.focusMin) || 50),
            breakMin: Math.max(0, Number(norm.focusConfig.breakMin) || 10),
            rounds: Math.max(1, Math.min(12, Number(norm.focusConfig.rounds) || 3)),
            autoStart: norm.focusConfig.autoStart !== false,
            sound: norm.focusConfig.sound !== false
          },
          create: {
            workspaceId,
            focusMin: Math.max(1, Number(norm.focusConfig.focusMin) || 50),
            breakMin: Math.max(0, Number(norm.focusConfig.breakMin) || 10),
            rounds: Math.max(1, Math.min(12, Number(norm.focusConfig.rounds) || 3)),
            autoStart: norm.focusConfig.autoStart !== false,
            sound: norm.focusConfig.sound !== false
          }
        }).catch(() => {});
      }
    }
  });

  const after = await getWorkspaceSnapshot(prisma, workspaceId);
  const expectedSessions = before.counts.sessions + summary.sessions;
  const expectedTests = before.counts.tests + summary.tests;
  const expectedXpBalance = before.xpBalance + insertedXpNet;
  const verified =
    after.counts.sessions === expectedSessions &&
    after.counts.tests === expectedTests &&
    after.xpBalance === expectedXpBalance;

  return {
    ...summary,
    verification: {
      verified,
      before: { counts: before.counts, xpBalance: before.xpBalance, lifetimeXp: before.lifetimeXp },
      after: { counts: after.counts, xpBalance: after.xpBalance, lifetimeXp: after.lifetimeXp },
      expected: { sessions: expectedSessions, tests: expectedTests, xpBalance: expectedXpBalance },
      insertedXpNet
    }
  };
}

async function exportWorkspace(prisma, workspace) {
  const [settings, focusSettings, subjects, chapters, sessions, tests, mistakes, habits, habitLogs, completions, milestones, xpLedger, streakFreezes] = await Promise.all([
    prisma.studentSettings.findUnique({ where: { workspaceId: workspace.id } }),
    prisma.focusTimerSettings.findUnique({ where: { workspaceId: workspace.id } }),
    prisma.subject.findMany({ where: { workspaceId: workspace.id }, orderBy: { sortOrder: 'asc' } }),
    prisma.chapter.findMany({ where: { workspaceId: workspace.id } }),
    prisma.studySession.findMany({ where: { workspaceId: workspace.id }, orderBy: { localDate: 'asc' } }),
    prisma.test.findMany({ where: { workspaceId: workspace.id }, orderBy: { localDate: 'asc' } }),
    prisma.mistake.findMany({ where: { workspaceId: workspace.id } }),
    prisma.habit.findMany({ where: { workspaceId: workspace.id, archived: false } }),
    prisma.habitLog.findMany({ where: { workspaceId: workspace.id } }),
    prisma.dailyCompletion ? prisma.dailyCompletion.findMany({ where: { workspaceId: workspace.id } }) : Promise.resolve([]),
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
    completions,
    milestones,
    xpLedger,
    streakFreezes
  };
}

module.exports = { normalizeBackupPayload, previewImport, executeImport, exportWorkspace };
