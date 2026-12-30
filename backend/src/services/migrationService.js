// Safe StudyOS v1/v2 JSON backup preview, conflict detection, transactional import & post-import verification
const crypto = require('crypto');
const { slugify, toLocalYMD } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

function stableKey(prefix, parts) {
  const raw = parts.map(p => String(p == null ? '' : p).trim()).join('|');
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `mig:${prefix}:${hash}`;
}

function toInt(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function toFloat(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toSafeYMD(val, fallback) {
  if (val == null || val === '') return fallback;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return fallback;
}

async function bulkInsert(tx, modelName, rows, chunkSize = 200) {
  if (!rows.length) return 0;
  const delegate = tx[modelName];
  if (!delegate) return 0;
  if (typeof delegate.createMany === 'function') {
    let inserted = 0;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const res = await delegate.createMany({ data: chunk, skipDuplicates: true });
      inserted += typeof res?.count === 'number' ? res.count : chunk.length;
    }
    return inserted;
  }
  let inserted = 0;
  for (const row of rows) {
    await delegate.create({ data: row });
    inserted++;
  }
  return inserted;
}

const V1_SUBJECT_MAP = {
  maths: { name: 'Mathematics', color: '#2563eb' },
  physics: { name: 'Physics', color: '#7c3aed' },
  chem: { name: 'Chemistry', color: '#059669' },
  drawing: { name: 'Drawing & Design', color: '#d97706' },
  lr: { name: 'Logical Reasoning', color: '#0891b2' },
  english: { name: 'English', color: '#db2777' },
  gk: { name: 'General Knowledge', color: '#4f46e5' }
};

const V1_ACTIVITY_MAP = {
  lec: 'Lecture',
  prac: 'Practice',
  asg: 'Assignment',
  dpp: 'DPP',
  mod: 'Module',
  notes: 'Notes'
};

const V1_BOARD_EXAM_LABELS = {
  board_physics: 'Board — Physics',
  board_chem: 'Board — Chemistry',
  english: 'Board — English',
  board_maths: 'Board — Mathematics'
};

function mapV1Activity(act) {
  if (!act) return 'Study';
  const k = String(act).trim().toLowerCase();
  return V1_ACTIVITY_MAP[k] || String(act).trim() || 'Study';
}

function normalizeLegacyChapters(rawChapters) {
  if (Array.isArray(rawChapters)) return rawChapters;
  if (!rawChapters || typeof rawChapters !== 'object') return [];
  const out = [];
  for (const [subId, arr] of Object.entries(rawChapters)) {
    if (!Array.isArray(arr)) continue;
    for (const ch of arr) {
      if (!ch || !ch.name) continue;
      const metaParts = [];
      if (ch.notes) metaParts.push(String(ch.notes));
      if (ch.questions || ch.correct) {
        metaParts.push(`Practice: ${Number(ch.correct) || 0}/${Number(ch.questions) || 0}`);
      }
      if (ch.qtime) metaParts.push(`QTime: ${Number(ch.qtime) || 0}s`);
      out.push({
        id: ch.id || '',
        subjectId: ch.sub || subId,
        name: String(ch.name).trim(),
        status: ch.status || (ch.done ? 'Mastered' : 'In Progress'),
        confidence: Number(ch.confidence) || (ch.done ? 4 : 3),
        lectureTotalMin: Math.max(0, Math.round(Number(ch.length || ch.lectureTotalMin || 0) || 0)),
        notes: metaParts.join(' · '),
        url: String(ch.url || ch.resourceUrl || ''),
        lastVideoTimestampSec: (() => {
          if (ch.lastVideoTimestampSec != null) return Math.max(0, Math.round(Number(ch.lastVideoTimestampSec) || 0));
          if (ch.videoTimestamp != null) return Math.max(0, Math.round(Number(ch.videoTimestamp) || 0));
          const rawVpos = Number(ch.vpos) || 0;
          const totalMin = Number(ch.length || ch.lectureTotalMin || 0) || 0;
          if (rawVpos <= 0) return 0;
          // In real StudyOS v1 backups, vpos is stored in minutes (<= length).
          // If a legacy payload already passes seconds (vpos > length), keep it in seconds without double-scaling.
          return Math.round(totalMin > 0 && rawVpos > totalMin ? rawVpos : rawVpos * 60);
        })()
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
      xpPerLevel: Number(d.xpPerLevel || 500),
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
      freezes: Number(d.shop?.freezes || 0),
      restDays: {},
      v1Meta: null
    };
  }

  // Unwrap StudyOS v1 backup envelope: { app: "studyos", v: 1, data: { ... } }
  const isWrappedV1 = (raw.app === 'studyos' && Number(raw.v) === 1 && raw.data && typeof raw.data === 'object')
    || (Number(raw.v) === 1 && raw.data && typeof raw.data === 'object');
  const v1 = isWrappedV1 ? raw.data : raw;

  const sessions = Array.isArray(v1.ses)
    ? v1.ses.filter(s => s && s.date).map((s) => {
        const subKey = String(s.sub || s.subjectId || 'general').toLowerCase();
        const actLabel = mapV1Activity(s.act || s.activity);
        const chapterLabel = s.ch || s.chapterName || s.chapter || '';
        const qCount = Number(s.questions ?? s.q ?? s.lectureQuestions ?? 0) || 0;
        const cCount = Number(s.correct ?? s.c ?? 0) || 0;
        const noteText = String(s.note || s.notes || '');
        const origMin = s.orig != null ? Number(s.orig) : 0;
        const hasExplicitSec = s.lectureStartSec != null && s.lectureEndSec != null;
        const lectureStartSec = hasExplicitSec
          ? Math.max(0, Math.round(Number(s.lectureStartSec) || 0))
          : (origMin > 0 ? 0 : (s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec) || 0)) : null));
        const lectureEndSec = hasExplicitSec
          ? Math.max(0, Math.round(Number(s.lectureEndSec) || 0))
          : (origMin > 0 ? Math.round(origMin * 60) : (s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec) || 0)) : null));
        return {
          id: s.id || stableKey('s', [s.date, subKey, actLabel, s.min || 0, qCount, cCount, chapterLabel, noteText]),
          date: String(s.date),
          subjectId: subKey,
          chapter: String(chapterLabel),
          activity: actLabel,
          minutes: Number(s.min ?? s.minutes) || 0,
          questions: qCount,
          correct: cCount,
          lectureStartSec,
          lectureEndSec,
          notes: noteText
        };
      })
    : [];

  const tests = Array.isArray(v1.testReports)
    ? v1.testReports.filter(t => t && t.date).map((t) => {
        const totalQ = Number(t.total ?? t.questions ?? t.totalQ) || 0;
        const attempted = Number(t.attempted) || 0;
        const incorrect = Number(t.incorrect) || 0;
        const correct = t.correct != null ? Number(t.correct) : Math.max(0, attempted - incorrect);
        const perMark = Number(t.per) || 0;
        const maxScore = Number(t.maxScore ?? t.max) || (perMark > 0 && totalQ > 0 ? totalQ * perMark : Math.max(totalQ, 100));
        const minutes = t.durationSec != null
          ? Math.max(0, Math.round(Number(t.durationSec) / 60))
          : (Number(t.minutes) || 0);
        const noteParts = [];
        if (t.reportType) noteParts.push(`Type: ${t.reportType}`);
        if (t.unanswered != null) noteParts.push(`Unanswered: ${t.unanswered}`);
        if (t.drawingScores) {
          noteParts.push(`Drawing: ${typeof t.drawingScores === 'string' ? t.drawingScores : JSON.stringify(t.drawingScores)}`);
        }
        if (t.notes) noteParts.push(String(t.notes));
        return {
          id: t.id || stableKey('t', [t.date, t.name || t.title || 'Test', t.subject || 'all', totalQ, t.score || 0]),
          date: String(t.date),
          name: t.name || t.title || 'Imported Test',
          subjectId: String(t.subject || t.subjectId || 'all').toLowerCase(),
          totalQ,
          attempted,
          correct,
          incorrect,
          minutes,
          score: Number(t.score) || 0,
          maxScore,
          notes: noteParts.join(' · ')
        };
      })
    : [];

  const xpLedger = Array.isArray(v1.led)
    ? v1.led.filter(e => e && (e.date || e.ts)).map((e) => {
        const dStr = e.date ? String(e.date) : new Date(e.ts).toISOString().slice(0, 10);
        const xpVal = Number(e.xp) || 0;
        return {
          id: e.id || stableKey('xp', [dStr, e.key || '', xpVal, e.why || e.reason || 'Imported XP', e.ts || '']),
          date: dStr,
          xp: xpVal,
          reason: e.why || e.reason || e.key || 'Imported XP',
          type: xpVal >= 0 ? 'earn' : 'spend'
        };
      })
    : [];

  const milestones = Array.isArray(v1.milestones) ? [...v1.milestones] : [];
  if (v1.examDates && typeof v1.examDates === 'object') {
    for (const [k, date] of Object.entries(v1.examDates)) {
      if (!date) continue;
      const label = k === 'jee' ? 'JEE Main' : k === 'nata' ? 'NATA' : k;
      if (!milestones.some(m => m.date === String(date) && m.name === label)) {
        milestones.push({ id: stableKey('ms', [label, date]), name: label, date: String(date), completed: false });
      }
    }
  }
  if (v1.examPhase?.boards?.exams && typeof v1.examPhase.boards.exams === 'object') {
    for (const [k, exam] of Object.entries(v1.examPhase.boards.exams)) {
      const date = exam && typeof exam === 'object' ? (exam.examDate || exam.date) : null;
      if (!date) continue;
      const label = V1_BOARD_EXAM_LABELS[k] || exam.name || k.replace(/_/g, ' ');
      if (!milestones.some(m => m.date === String(date) && m.name === label)) {
        milestones.push({ id: stableKey('ms', [label, date]), name: label, date: String(date), completed: false });
      }
    }
  }

  // Parse v1 daily task completion records (`data.rec`) into subject completions
  const completions = v1.completions && typeof v1.completions === 'object' ? { ...v1.completions } : {};
  if (v1.rec && typeof v1.rec === 'object') {
    for (const [date, dayRec] of Object.entries(v1.rec)) {
      if (!dayRec || typeof dayRec !== 'object') continue;
      completions[date] = completions[date] || {};
      for (const subKey of Object.keys(V1_SUBJECT_MAP)) {
        const val = dayRec[subKey];
        if (val === true || (val && typeof val === 'object' && (val.done || val.completed))) {
          completions[date][subKey] = true;
        }
      }
    }
  }

  // Collect all subject slugs referenced in v1 data so they can be ensured in the workspace
  const subjectSlugs = new Set();
  const baseSubjects = Array.isArray(v1.subjects) ? [...v1.subjects] : [];
  for (const s of baseSubjects) subjectSlugs.add(slugify(s.id || s.name));
  for (const s of sessions) if (V1_SUBJECT_MAP[s.subjectId]) subjectSlugs.add(s.subjectId);
  const chapters = normalizeLegacyChapters(v1.chapters);
  for (const ch of chapters) if (V1_SUBJECT_MAP[ch.subjectId]) subjectSlugs.add(ch.subjectId);
  for (const [slug, meta] of Object.entries(V1_SUBJECT_MAP)) {
    if (subjectSlugs.has(slug) && !baseSubjects.some(b => slugify(b.id || b.name) === slug)) {
      baseSubjects.push({ id: slug, name: meta.name, color: meta.color, dailyMinutes: 60, dailyQuestions: 15 });
    }
  }

  // Rest days -> holidays list + preserved raw map
  const restDays = v1.restDays && typeof v1.restDays === 'object' ? v1.restDays : {};
  const holidaySet = new Set(
    Array.isArray(v1.holidays)
      ? v1.holidays.map(String)
      : Array.isArray(v1.shop?.holidays) ? v1.shop.holidays.map(String) : []
  );
  for (const [date, rd] of Object.entries(restDays)) {
    if (rd && (rd === true || rd.enabled)) holidaySet.add(String(date));
  }
  const holidays = Array.from(holidaySet);

  // Pomodoro settings (`data.pomo`: { f, s, l, n })
  const pomo = v1.pomo && typeof v1.pomo === 'object' ? v1.pomo : null;
  const focusConfig = v1.focusConfig && typeof v1.focusConfig === 'object'
    ? { ...v1.focusConfig }
    : (pomo ? {
        focusMin: Math.max(1, Number(pomo.f) || 50),
        breakMin: Math.max(0, Number(pomo.s) || 10),
        rounds: Math.max(1, Math.min(12, Number(pomo.n) || 3))
      } : {});

  const mistakes = Array.isArray(v1.mistakes) ? v1.mistakes : [];
  const habits = Array.isArray(v1.habits) ? v1.habits : [];
  const freezes = Number(v1.freezes ?? v1.shop?.freezes ?? (Array.isArray(v1.store?.log) ? v1.store.log.length : 0)) || 0;
  const xpPerLevel = Math.max(50, Number(v1.cfg?.lvlXP || 500) || 500);

  // Extra v1 metadata preserved cleanly inside StudentSettings.scheduleJson
  const v1Meta = {
    importedAt: new Date().toISOString(),
    sourceApp: raw.app || 'studyos',
    sourceVersion: 1,
    goals: v1.goals && typeof v1.goals === 'object' ? v1.goals : undefined,
    pomo: pomo || undefined,
    msStreak: v1.msStreak !== undefined ? v1.msStreak : undefined,
    streakRestore: v1.streakRestore !== undefined ? v1.streakRestore : undefined,
    storeLog: Array.isArray(v1.store?.log) ? v1.store.log : undefined,
    frenchSessions: Array.isArray(v1.frenchSessions) ? v1.frenchSessions : undefined,
    boardChapters: v1.boardChapters && typeof v1.boardChapters === 'object' ? v1.boardChapters : undefined,
    theme: v1.theme !== undefined ? v1.theme : undefined,
    legacyRec: v1.rec && typeof v1.rec === 'object' ? v1.rec : undefined
  };

  return {
    sourceVersion: 1,
    name: v1.name || raw.name || 'Imported StudyOS v1',
    trackId: v1.trackId || 'jee_barch',
    trackName: v1.trackName || 'JEE Paper 2A & NATA',
    targetYear: v1.targetYear || '2027',
    markCorrect: Number(v1.marking?.correct ?? 4),
    markIncorrect: Number(v1.marking?.incorrect ?? -1),
    dailyGoalHours: Number(v1.dailyGoalHours || 6),
    xpPerLevel,
    gamificationEnabled: v1.gamification !== false,
    focusConfig,
    subjects: baseSubjects,
    chapters,
    sessions,
    tests,
    mistakes,
    habits,
    milestones,
    xpLedger,
    completions,
    holidays,
    freezes,
    restDays,
    v1Meta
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
    const holidayDates = new Set(r.freezes.map(x => x.targetDate || x.localDate).filter(Boolean));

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
  const todayYmd = toLocalYMD(new Date(), timezone);
  const summary = {
    subjects: 0, chapters: 0, sessions: 0, tests: 0, mistakes: 0,
    habits: 0, milestones: 0, xpLedger: 0, holidays: 0, completions: 0,
    skippedDuplicates: 0
  };
  let insertedXpNet = 0;

  // Pre-build lookup maps from snapshot so we avoid hundreds of sequential findFirst/findUnique calls over Neon latency
  // AND can idempotently repair unscaled-minute video timestamps on re-import.
  const r = before._rows;
  const existingChapterMap = new Map(r.chapters.map(c => [`${c.subjectId}|${String(c.name || '').trim().toLowerCase()}`, c]));
  const existingSessionMap = new Map(r.sessions.filter(x => x.clientId).map(x => [x.clientId, x]));
  const existingTestIds = new Set(r.tests.map(x => x.clientId).filter(Boolean));
  const existingMistakeIds = new Set(r.mistakes.map(x => x.clientId).filter(Boolean));
  const existingMilestoneKeys = new Set(r.milestones.map(x => `${String(x.name || '').trim()}|${x.targetDate}`));
  const existingXpKeys = new Set(r.xpLedger.map(x => x.idempotencyKey).filter(Boolean));
  const existingHolidayDates = new Set(r.freezes.map(x => x.targetDate).filter(Boolean));
  const existingHabitMap = new Map(r.habits.map(h => [String(h.name || '').trim().toLowerCase(), h]));
  let repairedChapters = 0;
  let repairedSessions = 0;

  await prisma.$transaction(async (tx) => {
    const subjectMap = new Map();
    const validSubjectIds = new Set();
    const existingSubs = await tx.subject.findMany({ where: { workspaceId } });
    for (const es of existingSubs) {
      subjectMap.set(es.slug, es.id);
      validSubjectIds.add(es.id);
    }

    for (let i = 0; i < norm.subjects.length; i++) {
      const s = norm.subjects[i];
      const slug = slugify(s.id || s.name);
      if (!slug) continue;
      if (!subjectMap.has(slug)) {
        const created = await tx.subject.create({
          data: {
            workspaceId,
            slug,
            name: String(s.name || slug),
            color: String(s.color || '#1f4db8'),
            dailyMinutes: Math.max(10, toInt(s.dailyMinutes, 60)),
            dailyQuestions: Math.max(0, toInt(s.dailyQuestions, 15)),
            archived: !!s.archived,
            sortOrder: toInt(i, 0)
          }
        });
        subjectMap.set(slug, created.id);
        validSubjectIds.add(created.id);
        summary.subjects++;
      }
      if (s.id) subjectMap.set(String(s.id), subjectMap.get(slug));
    }

    const fallbackSubjectId = existingSubs[0]?.id || Array.from(validSubjectIds)[0] || null;
    const resolveSubId = (rawKey, allowNull = true) => {
      if (rawKey == null || rawKey === '' || String(rawKey).toLowerCase() === 'all') {
        return allowNull ? null : fallbackSubjectId;
      }
      const id = subjectMap.get(String(rawKey)) || subjectMap.get(slugify(String(rawKey)));
      if (id && validSubjectIds.has(id)) return id;
      return allowNull ? null : fallbackSubjectId;
    };

    // Chapters (batched insert + idempotent unit repair on existing chapters)
    const chapterRows = [];
    for (const ch of norm.chapters) {
      const subId = resolveSubId(ch.subjectId, false);
      if (!subId) continue;
      const name = String(ch.name || 'Chapter').trim();
      const chKey = `${subId}|${name.toLowerCase()}`;
      const existingCh = existingChapterMap.get(chKey);
      const nextTotalMin = Math.max(0, toInt(ch.lectureTotalMin, 0));
      const nextVposSec = Math.max(0, toInt(ch.lastVideoTimestampSec, 0));
      if (existingCh) {
        const repairData = {};
        if (nextTotalMin > 0 && Number(existingCh.lectureTotalMin || 0) !== nextTotalMin) {
          repairData.lectureTotalMin = nextTotalMin;
        }
        // Repair previously imported unscaled minutes (e.g. 196 stored instead of 196 * 60 = 11760)
        if (nextVposSec > 0 && Number(existingCh.lastVideoTimestampSec || 0) === Math.round(nextVposSec / 60)) {
          repairData.lastVideoTimestampSec = nextVposSec;
        } else if (nextVposSec > 0 && Number(existingCh.lastVideoTimestampSec || 0) === 0) {
          repairData.lastVideoTimestampSec = nextVposSec;
        }
        if (Object.keys(repairData).length && existingCh.id && typeof tx.chapter?.update === 'function') {
          await tx.chapter.update({ where: { id: existingCh.id }, data: repairData });
          Object.assign(existingCh, repairData);
          repairedChapters++;
        }
        summary.skippedDuplicates++;
        continue;
      }
      const newCh = {
        workspaceId,
        subjectId: subId,
        name,
        status: String(ch.status || 'In Progress'),
        confidence: Math.min(5, Math.max(1, toInt(ch.confidence, 3))),
        lectureTotalMin: nextTotalMin,
        lastVideoTimestampSec: nextVposSec,
        notes: String(ch.notes || ''),
        resourceUrl: String(ch.url || '')
      };
      existingChapterMap.set(chKey, newCh);
      chapterRows.push(newCh);
    }
    summary.chapters = await bulkInsert(tx, 'chapter', chapterRows);

    // Study Sessions (batched insert + idempotent unit repair on existing sessions)
    const sessionRows = [];
    for (const s of norm.sessions) {
      const clientId = sessionClientId(s);
      const nextStartSec = s.lectureStartSec != null && Number.isFinite(Number(s.lectureStartSec)) ? Math.max(0, toInt(s.lectureStartSec, 0)) : null;
      const nextEndSec = s.lectureEndSec != null && Number.isFinite(Number(s.lectureEndSec)) ? Math.max(0, toInt(s.lectureEndSec, 0)) : null;
      const existingSes = existingSessionMap.get(clientId);
      if (existingSes) {
        if (nextEndSec != null && nextEndSec > 0 && typeof tx.studySession?.update === 'function' && existingSes.id) {
          const curEnd = existingSes.lectureEndSec;
          const isMissing = curEnd == null;
          const isUnscaledMin = curEnd != null && Number(curEnd) === Math.round(nextEndSec / 60);
          if (isMissing || isUnscaledMin) {
            const repairData = {
              lectureStartSec: nextStartSec ?? 0,
              lectureEndSec: nextEndSec
            };
            await tx.studySession.update({ where: { id: existingSes.id }, data: repairData });
            Object.assign(existingSes, repairData);
            repairedSessions++;
          }
        }
        summary.skippedDuplicates++;
        continue;
      }
      const mins = Math.max(0, toInt(s.minutes, 0));
      const newSes = {
        workspaceId,
        subjectId: resolveSubId(s.subjectId, true),
        clientId,
        chapterName: String(s.chapter || ''),
        localDate: toSafeYMD(s.date, todayYmd),
        activity: String(s.activity || 'Study'),
        minutes: mins,
        durationSec: Math.max(0, toInt(mins * 60, 0)),
        questions: Math.max(0, toInt(s.questions, 0)),
        correct: Math.max(0, toInt(s.correct, 0)),
        lectureStartSec: nextStartSec,
        lectureEndSec: nextEndSec,
        notes: String(s.notes || ''),
        source: 'migration'
      };
      existingSessionMap.set(clientId, newSes);
      sessionRows.push(newSes);
    }
    summary.sessions = await bulkInsert(tx, 'studySession', sessionRows);
    summary.repairedChapters = repairedChapters;
    summary.repairedSessions = repairedSessions;

    // Tests (batched)
    const testRows = [];
    for (const t of norm.tests) {
      const clientId = testClientId(t);
      if (existingTestIds.has(clientId)) { summary.skippedDuplicates++; continue; }
      existingTestIds.add(clientId);
      testRows.push({
        workspaceId,
        subjectId: resolveSubId(t.subjectId, true),
        clientId,
        name: String(t.name || 'Imported Test'),
        localDate: toSafeYMD(t.date, todayYmd),
        totalQ: Math.max(0, toInt(t.totalQ, 0)),
        attempted: Math.max(0, toInt(t.attempted, 0)),
        correct: Math.max(0, toInt(t.correct, 0)),
        incorrect: Math.max(0, toInt(t.incorrect, 0)),
        minutes: Math.max(0, toInt(t.minutes, 0)),
        score: toFloat(t.score, 0),
        maxScore: Math.max(0, toFloat(t.maxScore, 100)),
        notes: String(t.notes || '')
      });
    }
    summary.tests = await bulkInsert(tx, 'test', testRows);

    // Mistakes (batched)
    const mistakeRows = [];
    for (const m of norm.mistakes) {
      const clientId = mistakeClientId(m);
      if (existingMistakeIds.has(clientId)) { summary.skippedDuplicates++; continue; }
      existingMistakeIds.add(clientId);
      mistakeRows.push({
        workspaceId,
        subjectId: resolveSubId(m.subjectId, true),
        clientId,
        localDate: toSafeYMD(m.date, todayYmd),
        tag: String(m.tag || 'Conceptual'),
        prompt: String(m.prompt || ''),
        resolution: String(m.resolution || ''),
        reviewed: !!m.reviewed
      });
    }
    summary.mistakes = await bulkInsert(tx, 'mistake', mistakeRows);

    // Habits + Habit Logs
    for (const h of norm.habits) {
      const hName = String(h.name || 'Habit').trim();
      const hKey = hName.toLowerCase();
      let habit = existingHabitMap.get(hKey);
      if (!habit) {
        habit = await tx.habit.create({
          data: {
            workspaceId,
            name: hName,
            target: Math.max(1, toInt(h.target, 1)),
            unit: String(h.unit || 'session')
          }
        });
        existingHabitMap.set(hKey, habit);
        summary.habits++;
      }
      if (h.logs && typeof h.logs === 'object') {
        for (const [date, val] of Object.entries(h.logs)) {
          const safeDate = toSafeYMD(date, todayYmd);
          const safeVal = toInt(val, 0);
          await tx.habitLog.upsert({
            where: { habitId_localDate: { habitId: habit.id, localDate: safeDate } },
            update: { value: safeVal },
            create: { habitId: habit.id, workspaceId, localDate: safeDate, value: safeVal }
          });
        }
      }
    }

    // Milestones (batched)
    const milestoneRows = [];
    for (const ms of norm.milestones) {
      const name = String(ms.name || 'Milestone').trim();
      const targetDate = toSafeYMD(ms.date, todayYmd);
      const msKey = `${name}|${targetDate}`;
      if (existingMilestoneKeys.has(msKey)) { summary.skippedDuplicates++; continue; }
      existingMilestoneKeys.add(msKey);
      milestoneRows.push({
        workspaceId,
        name,
        targetDate,
        completed: !!ms.completed
      });
    }
    summary.milestones = await bulkInsert(tx, 'milestone', milestoneRows);

    // XP Ledger (batched)
    const xpRows = [];
    for (const e of norm.xpLedger) {
      const idemKey = xpIdemKey(workspaceId, e);
      if (existingXpKeys.has(idemKey)) { summary.skippedDuplicates++; continue; }
      existingXpKeys.add(idemKey);
      const xpVal = toInt(e.xp, 0);
      xpRows.push({
        workspaceId,
        idempotencyKey: idemKey,
        localDate: toSafeYMD(e.date, todayYmd),
        xp: xpVal,
        type: xpVal >= 0 ? 'earn' : 'spend',
        reason: String(e.reason || 'Migrated XP'),
        refType: 'migration'
      });
      insertedXpNet += xpVal;
    }
    summary.xpLedger = await bulkInsert(tx, 'xpLedger', xpRows);

    // Daily Completions (batched via createMany when supported, fallback to upsert)
    if (tx.dailyCompletion && norm.completions && typeof norm.completions === 'object') {
      const completionRows = [];
      const seenComp = new Set();
      for (const [date, map] of Object.entries(norm.completions)) {
        if (!map || typeof map !== 'object') continue;
        const safeDate = toSafeYMD(date, null);
        if (!safeDate) continue;
        for (const [subKey, done] of Object.entries(map)) {
          if (!done) continue;
          const subId = resolveSubId(subKey, true);
          if (!subId) continue;
          const cKey = `${subId}|${safeDate}`;
          if (seenComp.has(cKey)) continue;
          seenComp.add(cKey);
          completionRows.push({ workspaceId, subjectId: subId, localDate: safeDate, completed: true });
        }
      }
      if (completionRows.length) {
        if (typeof tx.dailyCompletion.createMany === 'function') {
          summary.completions = await bulkInsert(tx, 'dailyCompletion', completionRows);
        } else {
          for (const row of completionRows) {
            await tx.dailyCompletion.upsert({
              where: { workspaceId_subjectId_localDate: { workspaceId, subjectId: row.subjectId, localDate: row.localDate } },
              update: { completed: true },
              create: row
            });
            summary.completions++;
          }
        }
      }
    }

    // StreakFreeze holidays (fixed schema fields: targetDate + status, no localDate/xpCost)
    if (tx.streakFreeze && norm.holidays.length) {
      const holidayRows = [];
      for (const d of norm.holidays) {
        const targetDate = toSafeYMD(d, null);
        if (!targetDate) continue;
        if (existingHolidayDates.has(targetDate)) { summary.skippedDuplicates++; continue; }
        existingHolidayDates.add(targetDate);
        holidayRows.push({
          workspaceId,
          kind: 'holiday',
          status: 'used',
          targetDate
        });
      }
      summary.holidays = await bulkInsert(tx, 'streakFreeze', holidayRows);
    }
  }, { maxWait: 15000, timeout: 60000 });

  // Persist optional metadata & workspace settings OUTSIDE the bulk transaction
  // so a minor settings issue never aborts PostgreSQL with 25P02.
  if (prisma.studentSettings?.upsert && (norm.v1Meta || Object.keys(norm.restDays || {}).length)) {
    try {
      const existingSettings = prisma.studentSettings.findUnique
        ? await prisma.studentSettings.findUnique({ where: { workspaceId } })
        : null;
      const mergedRest = {
        ...(existingSettings?.restDaysJson && typeof existingSettings.restDaysJson === 'object' ? existingSettings.restDaysJson : {}),
        ...(norm.restDays || {})
      };
      const mergedSched = {
        ...(existingSettings?.scheduleJson && typeof existingSettings.scheduleJson === 'object' ? existingSettings.scheduleJson : {}),
        ...(norm.v1Meta ? { v1Meta: norm.v1Meta } : {})
      };
      await prisma.studentSettings.upsert({
        where: { workspaceId },
        update: { restDaysJson: mergedRest, scheduleJson: mergedSched },
        create: { workspaceId, restDaysJson: mergedRest, scheduleJson: mergedSched }
      });
    } catch (err) {
      console.warn('[Migration] Failed to update studentSettings metadata:', err?.code || err?.message);
    }
  }

  if (applySettings && prisma.studentWorkspace?.update) {
    try {
      await prisma.studentWorkspace.update({
        where: { id: workspaceId },
        data: {
          dailyGoalHours: Math.max(0.5, Math.min(24, toFloat(norm.dailyGoalHours, 6))),
          markCorrect: toFloat(norm.markCorrect, 4),
          markIncorrect: toFloat(norm.markIncorrect, -1),
          gamificationEnabled: norm.gamificationEnabled !== false
        }
      });
    } catch (err) {
      console.warn('[Migration] Failed to update studentWorkspace settings:', err?.code || err?.message);
    }
    if (prisma.focusTimerSettings?.upsert && Object.keys(norm.focusConfig || {}).length) {
      try {
        const fcData = {
          focusMin: Math.max(1, Math.min(720, toInt(norm.focusConfig.focusMin, 50))),
          breakMin: Math.max(0, Math.min(360, toInt(norm.focusConfig.breakMin, 10))),
          rounds: Math.max(1, Math.min(12, toInt(norm.focusConfig.rounds, 3))),
          autoStart: norm.focusConfig.autoStart !== false,
          sound: norm.focusConfig.sound !== false
        };
        await prisma.focusTimerSettings.upsert({
          where: { workspaceId },
          update: fcData,
          create: { workspaceId, ...fcData }
        });
      } catch (err) {
        console.warn('[Migration] Failed to update focusTimerSettings:', err?.code || err?.message);
      }
    }
  }

  const after = await getWorkspaceSnapshot(prisma, workspaceId);
  const expectedSessions = before.counts.sessions + summary.sessions;
  const expectedTests = before.counts.tests + summary.tests;
  const expectedXpBalance = before.xpBalance + insertedXpNet;
  const verified =
    after.counts.sessions === expectedSessions &&
    after.counts.tests === expectedTests &&
    after.xpBalance === expectedXpBalance;
  const xpPerLevel = Math.max(50, toInt(norm.xpPerLevel, 500));
  const level = Math.max(1, Math.floor(Math.max(0, after.xpBalance) / xpPerLevel) + 1);

  return {
    ...summary,
    sessionsImported: summary.sessions,
    chaptersImported: summary.chapters,
    testReportsImported: summary.tests,
    milestonesImported: summary.milestones,
    xpDelta: insertedXpNet,
    totalXp: after.xpBalance,
    level,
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
