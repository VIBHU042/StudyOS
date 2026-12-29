// Automated StudyOS v3 Test Suite (runs with Node 22 built-in test runner — zero external deps required!)
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { hashPassword, verifyPassword, hashToken, generateToken } = require('../backend/src/utils/crypto');
const { toLocalYMD, addDaysYMD, isoWeekKey } = require('../backend/src/utils/dates');
const {
  calculateSessionXp,
  calculateLevel,
  getXpSummary,
  computeStreak,
  purchaseStoreItem
} = require('../backend/src/services/gamificationService');
const timerService = require('../backend/src/services/timerService');
const { previewImport, executeImport } = require('../backend/src/services/migrationService');

// Lightweight in-memory Prisma-compatible mock for deterministic service & transaction testing
function createMockPrisma() {
  const db = {
    studySession: [],
    dailyCompletion: [],
    timerSession: [],
    timerLap: [],
    chapter: [],
    subject: [],
    test: [],
    mistake: [],
    habit: [],
    habitLog: [],
    milestone: [],
    xpLedger: [],
    xpStoreTransaction: [],
    streakFreeze: [],
    studentSettings: []
  };
  let seq = 1;
  const nextId = (p) => `${p}_${seq++}`;

  const matchWhere = (row, where = {}) => {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'workspaceId_clientId') {
        if (row.workspaceId !== v.workspaceId || row.clientId !== v.clientId) return false;
      } else if (k === 'workspaceId_subjectId_localDate') {
        if (row.workspaceId !== v.workspaceId || row.subjectId !== v.subjectId || row.localDate !== v.localDate) return false;
      } else if (k === 'habitId_localDate') {
        if (row.habitId !== v.habitId || row.localDate !== v.localDate) return false;
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v.in && !v.in.includes(row[k])) return false;
        if (v.gt !== undefined && !(row[k] > v.gt)) return false;
        if (v.gte !== undefined && !(row[k] >= v.gte)) return false;
        if (v.lte !== undefined && !(row[k] <= v.lte)) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  function model(name) {
    return {
      async findUnique({ where }) {
        return db[name].find(r => matchWhere(r, where)) || null;
      },
      async findFirst({ where, orderBy }) {
        let rows = db[name].filter(r => matchWhere(r, where));
        if (orderBy && orderBy.lapNumber === 'desc') rows.sort((a, b) => b.lapNumber - a.lapNumber);
        return rows[0] || null;
      },
      async findMany({ where, orderBy } = {}) {
        let rows = where ? db[name].filter(r => matchWhere(r, where)) : [...db[name]];
        if (orderBy && orderBy.lapNumber === 'asc') rows.sort((a, b) => a.lapNumber - b.lapNumber);
        return rows;
      },
      async count({ where } = {}) {
        return where ? db[name].filter(r => matchWhere(r, where)).length : db[name].length;
      },
      async create({ data }) {
        const row = { id: nextId(name), createdAt: new Date(), ...data };
        if (name === 'timerSession') row.laps = [];
        db[name].push(row);
        return row;
      },
      async update({ where, data }) {
        const row = db[name].find(r => matchWhere(r, where));
        if (!row) throw new Error(`${name} not found`);
        Object.assign(row, data);
        return row;
      },
      async upsert({ where, update, create }) {
        const row = db[name].find(r => matchWhere(r, where));
        if (row) { Object.assign(row, update); return row; }
        const created = { id: nextId(name), createdAt: new Date(), ...create };
        db[name].push(created);
        return created;
      }
    };
  }

  const client = {
    _db: db,
    $transaction: async (fn) => fn(client)
  };
  for (const key of Object.keys(db)) {
    client[key] = model(key);
  }
  return client;
}

describe('Security & Crypto Utilities', () => {
  it('hashes and verifies passwords with scrypt + timing-safe compare', () => {
    const hash = hashPassword('MyStrongPassword!2027');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('MyStrongPassword!2027', hash), true);
    assert.equal(verifyPassword('WrongPassword', hash), false);
  });

  it('produces unique high-entropy session tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateToken(32);
    const t2 = generateToken(32);
    assert.notEqual(t1, t2);
    assert.equal(hashToken(t1).length, 64);
    assert.equal(hashToken(t1), hashToken(t1));
  });
});

describe('Date & Timezone Utilities', () => {
  it('computes local YYYY-MM-DD in Asia/Kolkata and ISO week keys', () => {
    const ymd = toLocalYMD(new Date('2026-12-28T20:00:00Z'), 'Asia/Kolkata'); // 01:30 AM IST next day!
    assert.equal(ymd, '2026-12-29');
    assert.equal(addDaysYMD('2026-12-31', 1), '2027-01-01');
    assert.match(isoWeekKey('2026-12-29'), /^\d{4}-W\d{2}$/);
  });
});

describe('Gamification — Authoritative Server-Side XP, Levels & Weekly Freeze Limits', () => {
  let prisma;
  beforeEach(() => {
    prisma = createMockPrisma();
  });

  it('calculates XP and level progression server-side', () => {
    const xp = calculateSessionXp({ minutes: 60, questions: 20, correct: 16, source: 'timer' });
    assert.equal(xp, Math.round(60 * 0.5 + 20 * 1.5 + 16 * 0.5)); // 30 + 30 + 8 = 68
    const lvl = calculateLevel(2350, 1000);
    assert.equal(lvl.level, 3);
    assert.equal(lvl.currentLevelXp, 350);
  });

  it('enforces idempotency, balance checks, and weekly holiday limit on XP store purchases', async () => {
    await prisma.xpLedger.create({ data: { workspaceId: 'ws1', localDate: '2026-12-29', xp: 2500, type: 'earn', reason: 'Seed' } });
    await prisma.studentSettings.create({ data: { workspaceId: 'ws1', weeklyFreezeLimit: 2 } });

    const ws = { id: 'ws1', xpPerLevel: 1000 };
    const r1 = await purchaseStoreItem(prisma, { workspace: ws, itemType: 'holiday', targetDate: '2026-12-28', idempotencyKey: 'buy_1', timezone: 'Asia/Kolkata' });
    assert.equal(r1.deduplicated, false);
    assert.equal(r1.newBalance, 1900);

    // Repeating same idempotencyKey must NOT double-charge
    const r1Dup = await purchaseStoreItem(prisma, { workspace: ws, itemType: 'holiday', targetDate: '2026-12-28', idempotencyKey: 'buy_1', timezone: 'Asia/Kolkata' });
    assert.equal(r1Dup.deduplicated, true);

    await purchaseStoreItem(prisma, { workspace: ws, itemType: 'holiday', targetDate: '2026-12-29', idempotencyKey: 'buy_2', timezone: 'Asia/Kolkata' });
    await assert.rejects(
      () => purchaseStoreItem(prisma, { workspace: ws, itemType: 'holiday', targetDate: '2026-12-30', idempotencyKey: 'buy_3', timezone: 'Asia/Kolkata' }),
      /Weekly freeze\/holiday limit reached/
    );

    const summary = await getXpSummary(prisma, 'ws1');
    assert.equal(summary.balance, 1300);
  });
});

describe('Focus Timer — Multi-Tab Prevention, Sleep Gap, Lap-to-Routine Sync & Anti-Duplication', () => {
  let prisma;
  beforeEach(() => {
    prisma = createMockPrisma();
  });

  it('prevents duplicate active timers across tabs for the same workspace', async () => {
    await timerService.startTimer(prisma, { workspaceId: 'ws1', clientId: 'c1', tabId: 'tab_a', mode: 'stopwatch' });
    await assert.rejects(
      () => timerService.startTimer(prisma, { workspaceId: 'ws1', clientId: 'c2', tabId: 'tab_b', mode: 'stopwatch' }),
      /active timer already exists/
    );
  });

  it('detects long device sleep (> 3h gap) and avoids silently counting sleep time', async () => {
    const fourHoursAgo = new Date(Date.now() - 4 * 3600 * 1000);
    const t = await prisma.timerSession.create({
      data: {
        workspaceId: 'ws1',
        clientId: 'sleep_1',
        status: 'active',
        accumulatedSec: 1200,
        lastResumedAt: fourHoursAgo,
        lastHeartbeatAt: fourHoursAgo
      }
    });
    const sleep = timerService.detectSleepGap(t);
    assert.equal(sleep.sleepDetected, true);

    const paused = await timerService.resolveSleepGap(prisma, { workspaceId: 'ws1', timerId: t.id, countGap: false });
    assert.equal(paused.status, 'paused');
    assert.equal(paused.accumulatedSec, 1200); // exact pre-sleep elapsed preserved!
  });

  it('syncs multiple laps atomically with zero duplication and remembers last video timestamp', async () => {
    const ch = await prisma.chapter.create({
      data: { workspaceId: 'ws1', subjectId: 'maths', name: 'Quadratic Equations', lastVideoTimestampSec: 0 }
    });
    const fortyFiveMinAgo = new Date(Date.now() - 45 * 60 * 1000);
    const timer = await prisma.timerSession.create({
      data: {
        workspaceId: 'ws1',
        clientId: 't_multi',
        status: 'active',
        phase: 'focus',
        accumulatedSec: 0,
        loggedOffsetSec: 0,
        lastResumedAt: fortyFiveMinAgo,
        lastHeartbeatAt: new Date()
      }
    });

    const lap1Res = await timerService.createLap(prisma, { workspaceId: 'ws1', timerId: timer.id, idempotencyKey: 'lap_k1', subjectId: 'maths' });
    assert.equal(lap1Res.deduplicated, false);
    assert.equal(lap1Res.lap.durationMin, 45);
    assert.equal(lap1Res.lap.status, 'pending');

    // Duplicate lap request returns same lap
    const lap1Dup = await timerService.createLap(prisma, { workspaceId: 'ws1', timerId: timer.id, idempotencyKey: 'lap_k1', subjectId: 'maths' });
    assert.equal(lap1Dup.deduplicated, true);

    // Save lap -> syncs StudySession, DailyCompletion, Chapter timestamp, XP Ledger
    const saved = await timerService.saveLap(prisma, {
      workspaceId: 'ws1',
      lapId: lap1Res.lap.id,
      payload: { subjectId: 'maths', chapterId: ch.id, activity: 'Lecture', questions: 10, correct: 8, lectureStartSec: 0, lectureEndSec: 1850 }
    });
    assert.equal(saved.deduplicated, false);
    assert.equal(prisma._db.studySession.length, 1);
    assert.equal(prisma._db.dailyCompletion.length, 1);
    assert.equal(prisma._db.xpLedger.length, 1);
    assert.equal(ch.lastVideoTimestampSec, 1850);

    // Saving the same lap again must NOT duplicate minutes/XP/history
    const savedDup = await timerService.saveLap(prisma, {
      workspaceId: 'ws1',
      lapId: lap1Res.lap.id,
      payload: { subjectId: 'maths', chapterId: ch.id, activity: 'Lecture' }
    });
    assert.equal(savedDup.deduplicated, true);
    assert.equal(prisma._db.studySession.length, 1);
    assert.equal(prisma._db.xpLedger.length, 1);
  });
});

describe('StudyOS v2 -> v3 Backup Migration & Duplicate Detection', () => {
  it('previews and imports a v2 backup idempotently without duplicating records', async () => {
    const prisma = createMockPrisma();
    const backup = {
      version: 2,
      student: { name: 'Aarav Patel', targetYear: '2027' },
      data: {
        trackId: 'jee_barch',
        trackName: 'JEE Paper 2A & NATA',
        subjects: [{ id: 'maths', name: 'Mathematics', color: '#1f4db8', dailyMinutes: 90, dailyQuestions: 25 }],
        chapters: [{ subjectId: 'maths', name: 'Definite Integration', status: 'Revised', confidence: 4 }],
        sessions: [{ id: 's1', date: '2026-12-28', subjectId: 'maths', activity: 'Practice', minutes: 60, questions: 15, correct: 12 }],
        tests: [{ id: 't1', date: '2026-12-27', name: 'Mock 01', subjectId: 'all', totalQ: 75, attempted: 60, correct: 48, incorrect: 12, score: 180, maxScore: 300 }],
        mistakes: [{ id: 'm1', date: '2026-12-27', subjectId: 'maths', tag: 'Silly Mistake', prompt: 'Sign flip error', reviewed: false }],
        habits: [{ name: 'Sketching', target: 20, unit: 'min', logs: { '2026-12-28': 20 } }],
        milestones: [{ name: 'JEE Paper 2A', date: '2027-01-20', completed: false }],
        xpLedger: [{ id: 'x1', date: '2026-12-28', xp: 45, reason: 'Study' }]
      }
    };

    const preview1 = await previewImport(prisma, { workspaceId: 'ws1', backup });
    assert.equal(preview1.counts.sessions, 1);
    assert.equal(preview1.duplicates.sessions, 0);

    const imp1 = await executeImport(prisma, { workspaceId: 'ws1', backup });
    assert.equal(imp1.sessions, 1);
    assert.equal(imp1.tests, 1);

    // Re-running preview & import catches duplicates cleanly!
    const preview2 = await previewImport(prisma, { workspaceId: 'ws1', backup });
    assert.equal(preview2.duplicates.sessions, 1);
    assert.equal(preview2.duplicates.tests, 1);

    const imp2 = await executeImport(prisma, { workspaceId: 'ws1', backup });
    assert.equal(imp2.sessions, 0);
    assert.ok(imp2.skippedDuplicates >= 4);
  });
});

describe('Streak Calculation', () => {
  it('counts consecutive active days including holiday passes', async () => {
    const prisma = createMockPrisma();
    const today = toLocalYMD(new Date(), 'Asia/Kolkata');
    await prisma.studySession.create({ data: { workspaceId: 'ws1', localDate: today, minutes: 45 } });
    await prisma.streakFreeze.create({ data: { workspaceId: 'ws1', kind: 'holiday', status: 'used', targetDate: addDaysYMD(today, -1) } });
    await prisma.studySession.create({ data: { workspaceId: 'ws1', localDate: addDaysYMD(today, -2), minutes: 60 } });

    const streak = await computeStreak(prisma, 'ws1', 'Asia/Kolkata');
    assert.equal(streak.current, 3);
    assert.equal(streak.best, 3);
  });
});
