const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { exportWorkspace } = require('../backend/src/services/migrationService');

function loadStudyStore() {
  const code = fs.readFileSync(path.resolve(__dirname, '../frontend/js/store.js'), 'utf8');
  const ctx = {
    window: { StudyTracks: { get: () => ({ id: 'custom', name: 'Custom', subjects: [], milestones: [], habits: [], marking: { correct: 4, incorrect: -1 } }) } },
    localStorage: { getItem: () => null, setItem: () => {} },
    console, Date, Math, JSON, Set, Map, Array, Object, Number, String, Boolean, RegExp
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.window.StudyStore;
}

describe('All-Time Reports & Test Reports Library (4.10.3)', () => {
  it('exportWorkspace returns all historical sessions & tests older than 60 days without truncation', async () => {
    const sessions = Array.from({ length: 185 }, (_, i) => ({
      id: `s_${i}`, localDate: i < 20 ? '2026-10-27' : '2026-12-20', minutes: 45, questions: 5, correct: 4
    }));
    const tests = Array.from({ length: 12 }, (_, i) => ({
      id: `t_${i}`, localDate: i === 0 ? '2026-10-28' : '2026-11-29', name: `Test ${i}`, score: i === 1 ? 46.5 : 80, maxScore: 100,
      subjectId: i === 0 ? null : 'drawing', notes: i === 0 ? 'Drawing: Q1-17/20, Q2-18/20' : ''
    }));
    const mockPrisma = {
      studentSettings: { findUnique: async () => null },
      focusTimerSettings: { findUnique: async () => null },
      subject: { findMany: async () => [] },
      chapter: { findMany: async () => [] },
      studySession: { findMany: async (args) => { assert.equal(args?.take, undefined); return sessions; } },
      test: { findMany: async (args) => { assert.equal(args?.take, undefined); return tests; } },
      mistake: { findMany: async () => [] },
      habit: { findMany: async () => [] },
      habitLog: { findMany: async () => [] },
      dailyCompletion: { findMany: async () => [] },
      milestone: { findMany: async () => [] },
      xpLedger: { findMany: async () => [] },
      streakFreeze: { findMany: async () => [] }
    };
    const out = await exportWorkspace(mockPrisma, { id: 'ws1' });
    assert.equal(out.sessions.length, 185);
    assert.equal(out.tests.length, 12);
    assert.equal(out.tests[1].score, 46.5);
    assert.equal(out.tests[0].subjectId, null);
  });

  it('computes dynamic All Time bounds across both sessions and tests and auto-buckets >45 days by week', () => {
    const S = loadStudyStore();
    const data = {
      sessions: [
        { date: '2026-11-10', subjectId: 'maths', minutes: 60, questions: 10, correct: 8 },
        { date: '2026-12-28', subjectId: 'physics', minutes: 90, questions: 20, correct: 15 }
      ],
      tests: [
        { date: '2026-10-27', name: 'Drawing Weekly', subjectId: null, score: 46.5, maxScore: 100 }
      ]
    };

    const bounds = S.getAllTimeBounds(data, '2026-12-30');
    assert.equal(bounds.from, '2026-10-27'); // earliest comes from test date!
    assert.equal(bounds.to, '2026-12-30');
    assert.ok(bounds.spanDays > 60);

    const st = S.computeStats(data, null, '2026-12-30');
    const weekly = S.bucketStudyBars(st, bounds.from, bounds.to, 6);
    assert.equal(weekly.mode, 'weekly');
    assert.ok(weekly.items.length >= 9 && weekly.items.length <= 12);

    const daily = S.bucketStudyBars(st, '2026-12-17', '2026-12-30', 6);
    assert.equal(daily.mode, 'daily');
    assert.equal(daily.items.length, 14);
  });

  it('guards against the falsy range=0 -> 14 bug and includes All Time Test Reports UI', () => {
    const viewsSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/views.js'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/app.js'), 'utf8');
    assert.ok(!viewsSrc.includes('const days = range || 14;'), 'Must not coerce falsy range=0 to 14');
    assert.ok(viewsSrc.includes('All Time'), 'Must show All Time range pill');
    assert.ok(viewsSrc.includes('parseDrawingScoreTiles'), 'Must render drawing score tiles');
    assert.ok(viewsSrc.includes('set-test-sub'), 'Must render subject filter chips in tests');
    assert.ok(appSrc.includes('range: 0,'), 'Must default Analytics range to All Time (0)');
  });
});
