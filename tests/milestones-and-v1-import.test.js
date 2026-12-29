const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBackupPayload, previewImport, executeImport } = require('../backend/src/services/migrationService');

function makeMockPrisma() {
  const db = {
    subjects: [],
    chapters: [],
    sessions: [],
    tests: [],
    mistakes: [],
    habits: [],
    habitLogs: [],
    milestones: [],
    xpLedger: [],
    completions: [],
    freezes: [],
    settings: []
  };
  let seq = 1;
  const nextId = (p) => `${p}_${seq++}`;

  const client = {
    subject: {
      findMany: async ({ where }) => db.subjects.filter(x => x.workspaceId === where.workspaceId),
      create: async ({ data }) => { const r = { id: nextId('sub'), ...data }; db.subjects.push(r); return r; }
    },
    chapter: {
      findMany: async ({ where }) => db.chapters.filter(x => x.workspaceId === where.workspaceId),
      findFirst: async ({ where }) => db.chapters.find(x => x.workspaceId === where.workspaceId && x.subjectId === where.subjectId && x.name === where.name) || null,
      create: async ({ data }) => { const r = { id: nextId('ch'), ...data }; db.chapters.push(r); return r; }
    },
    studySession: {
      findMany: async ({ where }) => db.sessions.filter(x => x.workspaceId === where.workspaceId),
      findUnique: async ({ where }) => {
        const { workspaceId, clientId } = where.workspaceId_clientId;
        return db.sessions.find(x => x.workspaceId === workspaceId && x.clientId === clientId) || null;
      },
      create: async ({ data }) => { const r = { id: nextId('ses'), ...data }; db.sessions.push(r); return r; }
    },
    test: {
      findMany: async ({ where }) => db.tests.filter(x => x.workspaceId === where.workspaceId),
      findUnique: async ({ where }) => {
        const { workspaceId, clientId } = where.workspaceId_clientId;
        return db.tests.find(x => x.workspaceId === workspaceId && x.clientId === clientId) || null;
      },
      create: async ({ data }) => { const r = { id: nextId('tst'), ...data }; db.tests.push(r); return r; }
    },
    mistake: {
      findMany: async ({ where }) => db.mistakes.filter(x => x.workspaceId === where.workspaceId),
      findUnique: async ({ where }) => {
        const { workspaceId, clientId } = where.workspaceId_clientId;
        return db.mistakes.find(x => x.workspaceId === workspaceId && x.clientId === clientId) || null;
      },
      create: async ({ data }) => { const r = { id: nextId('mst'), ...data }; db.mistakes.push(r); return r; }
    },
    habit: {
      findMany: async ({ where }) => db.habits.filter(x => x.workspaceId === where.workspaceId),
      findFirst: async ({ where }) => db.habits.find(x => x.workspaceId === where.workspaceId && x.name === where.name) || null,
      create: async ({ data }) => { const r = { id: nextId('hab'), ...data }; db.habits.push(r); return r; }
    },
    habitLog: {
      upsert: async ({ where, update, create }) => {
        const { habitId, localDate } = where.habitId_localDate;
        const found = db.habitLogs.find(x => x.habitId === habitId && x.localDate === localDate);
        if (found) { Object.assign(found, update); return found; }
        const r = { id: nextId('hl'), ...create }; db.habitLogs.push(r); return r;
      }
    },
    milestone: {
      findMany: async ({ where }) => db.milestones.filter(x => x.workspaceId === where.workspaceId),
      findFirst: async ({ where }) => db.milestones.find(x =>
        (where.id ? x.id === where.id : true) &&
        x.workspaceId === where.workspaceId &&
        (where.name ? x.name === where.name : true) &&
        (where.targetDate ? x.targetDate === where.targetDate : true)
      ) || null,
      create: async ({ data }) => { const r = { id: nextId('ms'), completed: false, ...data }; db.milestones.push(r); return r; },
      update: async ({ where, data }) => {
        const found = db.milestones.find(x => x.id === where.id);
        if (!found) throw new Error('Not found');
        Object.assign(found, data);
        return found;
      },
      delete: async ({ where }) => {
        const idx = db.milestones.findIndex(x => x.id === where.id);
        if (idx >= 0) return db.milestones.splice(idx, 1)[0];
        throw new Error('Not found');
      }
    },
    xpLedger: {
      findMany: async ({ where }) => db.xpLedger.filter(x => x.workspaceId === where.workspaceId),
      findUnique: async ({ where }) => db.xpLedger.find(x => x.idempotencyKey === where.idempotencyKey) || null,
      create: async ({ data }) => { const r = { id: nextId('xp'), ...data }; db.xpLedger.push(r); return r; }
    },
    dailyCompletion: {
      upsert: async ({ where, update, create }) => {
        const { workspaceId, subjectId, localDate } = where.workspaceId_subjectId_localDate;
        const found = db.completions.find(x => x.workspaceId === workspaceId && x.subjectId === subjectId && x.localDate === localDate);
        if (found) { Object.assign(found, update); return found; }
        const r = { id: nextId('dc'), ...create }; db.completions.push(r); return r;
      }
    },
    streakFreeze: {
      findMany: async ({ where }) => db.freezes.filter(x => x.workspaceId === where.workspaceId),
      findFirst: async ({ where }) => db.freezes.find(x => x.workspaceId === where.workspaceId && x.localDate === where.localDate) || null,
      create: async ({ data }) => { const r = { id: nextId('frz'), ...data }; db.freezes.push(r); return r; }
    },
    studentSettings: {
      findUnique: async ({ where }) => db.settings.find(x => x.workspaceId === where.workspaceId) || null,
      upsert: async ({ where, update, create }) => {
        const found = db.settings.find(x => x.workspaceId === where.workspaceId);
        if (found) { Object.assign(found, update); return found; }
        const r = { id: nextId('set'), ...create }; db.settings.push(r); return r;
      }
    },
    $transaction: async (fn) => fn(client)
  };
  return { client, db };
}

describe('Milestones Full CRUD (Unstuck Defaults)', () => {
  it('allows creating, editing name/date/completed, and deleting default milestones permanently', async () => {
    const { client, db } = makeMockPrisma();
    const wid = 'ws_1';

    // Seed default milestones
    const j1 = await client.milestone.create({ data: { workspaceId: wid, name: 'JEE Mains 1', targetDate: '2027-01-22' } });
    const j2 = await client.milestone.create({ data: { workspaceId: wid, name: 'JEE Mains 2', targetDate: '2027-04-02' } });
    const ja = await client.milestone.create({ data: { workspaceId: wid, name: 'JEE Advanced', targetDate: '2027-05-18' } });
    assert.equal((await client.milestone.findMany({ where: { workspaceId: wid } })).length, 3);

    // Edit a default milestone
    const renamed = await client.milestone.update({ where: { id: j1.id }, data: { name: 'JEE Paper 2 Session 1', targetDate: '2027-01-28', completed: true } });
    assert.equal(renamed.name, 'JEE Paper 2 Session 1');
    assert.equal(renamed.targetDate, '2027-01-28');
    assert.equal(renamed.completed, true);

    // Delete all three defaults and confirm empty state stays empty
    await client.milestone.delete({ where: { id: j1.id } });
    await client.milestone.delete({ where: { id: j2.id } });
    await client.milestone.delete({ where: { id: ja.id } });
    assert.equal((await client.milestone.findMany({ where: { workspaceId: wid } })).length, 0);
    assert.equal(db.milestones.length, 0);
  });
});

describe('StudyOS v1 Wrapped Backup Importer ({ app: "studyos", v: 1, data: {...} })', () => {
  const sampleV1 = {
    app: 'studyos',
    v: 1,
    data: {
      cfg: { lvlXP: 400 },
      theme: 'midnight',
      pomo: { f: 50, s: 10, l: 20, n: 4 },
      goals: { '2026-12-28': 8 },
      restDays: { '2026-12-25': { enabled: true, reason: 'Festival' } },
      msStreak: 5,
      streakRestore: { used: 1 },
      store: { log: [{ id: 'st1', item: 'freeze', date: '2026-12-20' }] },
      frenchSessions: [{ date: '2026-12-27', min: 30 }],
      examDates: { jee: '2027-01-22', nata: '2027-04-15' },
      examPhase: {
        boards: {
          exams: {
            board_physics: { examDate: '2027-02-20' },
            board_chem: { examDate: '2027-02-27' },
            english: { examDate: '2027-03-04' },
            board_maths: { examDate: '2027-03-10' }
          }
        }
      },
      chapters: {
        maths: [
          { id: 'ch_m1', sub: 'maths', name: 'Matrices', length: 180, url: 'https://example.com/matrices', questions: 40, correct: 32, qtime: 90, vpos: 1450 }
        ],
        physics: [
          { id: 'ch_p1', sub: 'physics', name: 'Electrostatics', length: 240, url: '', questions: 20, correct: 15, qtime: 110, vpos: 600 }
        ]
      },
      ses: [
        { id: 's1', date: '2026-12-28', sub: 'maths', act: 'lec', min: 60, ch: 'Matrices', questions: 10, correct: 8, note: 'Watched part 1' },
        { id: 's2', date: '2026-12-28', sub: 'physics', act: 'dpp', min: 45, ch: 'Electrostatics', questions: 15, correct: 12, note: 'DPP 03' }
      ],
      rec: {
        '2026-12-28': { wake: true, maths: true, physics: { done: true, lecN: 2, dq: 10 } }
      },
      testReports: [
        { id: 'tr1', subject: 'maths', reportType: 'mock', name: 'Full Mock 1', date: '2026-12-27', total: 30, per: 4, attempted: 25, incorrect: 5, unanswered: 5, score: 75, durationSec: 3600, notes: 'Good speed' }
      ],
      led: [
        { id: 'l1', ts: 1766880000000, date: '2026-12-28', key: 'ses:s1', xp: 150, why: 'Maths Lecture' },
        { id: 'l2', ts: 1766883600000, date: '2026-12-28', key: 'ses:s2', xp: 350, why: 'Physics DPP' },
        { id: 'l3', ts: 1766887200000, date: '2026-12-28', key: 'corr:1', xp: -50, why: 'Correction' }
      ]
    }
  };

  it('normalizes wrapped StudyOS v1 payload accurately', () => {
    const norm = normalizeBackupPayload(sampleV1);
    assert.equal(norm.sourceVersion, 1);
    assert.equal(norm.xpPerLevel, 400);
    assert.equal(norm.sessions.length, 2);
    assert.equal(norm.sessions[0].activity, 'Lecture');
    assert.equal(norm.sessions[1].activity, 'DPP');
    assert.equal(norm.chapters.length, 2);
    assert.equal(norm.chapters[0].lastVideoTimestampSec, 1450);
    assert.equal(norm.chapters[0].lectureTotalMin, 180);
    assert.equal(norm.tests.length, 1);
    assert.equal(norm.tests[0].maxScore, 120);
    assert.equal(norm.tests[0].minutes, 60);
    assert.equal(norm.tests[0].correct, 20);
    assert.equal(norm.milestones.length, 6); // jee + nata + 4 board exams
    assert.equal(norm.xpLedger.length, 3);
    assert.equal(norm.completions['2026-12-28'].maths, true);
    assert.equal(norm.completions['2026-12-28'].physics, true);
    assert.deepEqual(norm.holidays, ['2026-12-25']);
    assert.equal(norm.focusConfig.focusMin, 50);
    assert.equal(norm.focusConfig.rounds, 4);
    assert.equal(norm.v1Meta.theme, 'midnight');
    assert.equal(norm.v1Meta.frenchSessions.length, 1);
  });

  it('imports v1 backup transactionally and is 100% idempotent on re-import', async () => {
    const { client, db } = makeMockPrisma();
    const wid = 'ws_v1';

    const preview1 = await previewImport(client, { workspaceId: wid, backup: sampleV1 });
    assert.equal(preview1.counts.sessions, 2);
    assert.equal(preview1.counts.chapters, 2);
    assert.equal(preview1.counts.tests, 1);
    assert.equal(preview1.counts.milestones, 6);
    assert.equal(preview1.xpTotals.incomingNet, 450);

    const run1 = await executeImport(client, { workspaceId: wid, backup: sampleV1 });
    assert.equal(run1.sessionsImported, 2);
    assert.equal(run1.chaptersImported, 2);
    assert.equal(run1.testReportsImported, 1);
    assert.equal(run1.milestonesImported, 6);
    assert.equal(run1.xpDelta, 450);
    assert.equal(run1.totalXp, 450);
    assert.equal(run1.level, 2); // floor(450 / 400) + 1
    assert.equal(run1.verification.verified, true);
    assert.equal(db.settings.length, 1);
    assert.equal(db.settings[0].scheduleJson.v1Meta.msStreak, 5);
    assert.equal(db.settings[0].restDaysJson['2026-12-25'].reason, 'Festival');

    // Re-importing the exact same backup must skip all duplicates and add 0 XP
    const run2 = await executeImport(client, { workspaceId: wid, backup: sampleV1 });
    assert.equal(run2.sessionsImported, 0);
    assert.equal(run2.chaptersImported, 0);
    assert.equal(run2.testReportsImported, 0);
    assert.equal(run2.milestonesImported, 0);
    assert.equal(run2.xpDelta, 0);
    assert.equal(run2.totalXp, 450);
    assert.ok(run2.skippedDuplicates >= 14);
    assert.equal(run2.verification.verified, true);
  });
});
