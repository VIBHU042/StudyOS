const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  BEAT_SCREEN_TIME_XP,
  computeImpactMetrics,
  mapDistractionsToDomains,
  getFocusOnboarding,
  saveFocusOnboarding,
  awardBeatScreenTimeBonusIfEligible
} = require('../backend/src/services/focusOnboardingService');

function makeMockPrisma(initialNotifs = null, { stringify = false, sessions = [], ledger = [] } = {}) {
  let row = initialNotifs
    ? { userId: 'u1', notificationsJson: stringify ? JSON.stringify(initialNotifs) : JSON.parse(JSON.stringify(initialNotifs)) }
    : null;
  const xpRows = [...ledger];
  return {
    userSettings: {
      findUnique: async ({ where }) => (row && row.userId === where.userId ? row : null),
      upsert: async ({ where, update, create }) => {
        if (row && row.userId === where.userId) {
          row = { ...row, ...update };
        } else {
          row = { ...create };
        }
        return row;
      }
    },
    studySession: {
      findMany: async ({ where }) => sessions.filter(s => s.workspaceId === where.workspaceId && s.localDate === where.localDate)
    },
    xpLedger: {
      findUnique: async ({ where }) => xpRows.find(r => r.idempotencyKey === where.idempotencyKey) || null,
      create: async ({ data }) => {
        if (xpRows.some(r => r.idempotencyKey === data.idempotencyKey)) {
          const e = new Error('Unique constraint');
          e.code = 'P2002';
          throw e;
        }
        const rec = { id: `xp_${xpRows.length + 1}`, ...data };
        xpRows.push(rec);
        return rec;
      }
    },
    _getRow: () => row,
    _getXpRows: () => xpRows
  };
}

describe('Mandatory Screen Time Reality Check Onboarding (4.11.2)', () => {
  it('computes lost hours/days/years accurately from daily screen time', () => {
    const m = computeImpactMetrics(6);
    assert.equal(m.dailyScreenHours, 6);
    assert.equal(m.lostHoursPerYear, 2190);
    assert.equal(m.lostDaysPerYear, 91.3);
    assert.equal(m.yearsLostInLife, 13.8);
    assert.equal(m.reclaimHoursPerYear, 1095);
  });

  it('never maps studyos-1-t3e9.onrender.com into blocked domains', () => {
    const domains = mapDistractionsToDomains(['instagram', 'youtube', 'studyos-1-t3e9.onrender.com', 'reddit']);
    assert.deepEqual(domains, ['instagram.com', 'youtube.com', 'reddit.com']);
  });

  it('treats previously skipped or incomplete records as completed: false and mandatory: true', async () => {
    const prismaSkipped = makeMockPrisma({
      focusOnboarding: { completed: true, skipped: true, data: { dailyScreenHours: 5 } }
    });
    const res1 = await getFocusOnboarding(prismaSkipped, 'u1');
    assert.equal(res1.completed, false);
    assert.equal(res1.mandatory, true);

    const prismaIncomplete = makeMockPrisma({
      focusOnboarding: { completed: true, data: { dailyScreenHours: 5 } } // missing targetExam & goal
    });
    const res2 = await getFocusOnboarding(prismaIncomplete, 'u1');
    assert.equal(res2.completed, false);
    assert.equal(res2.mandatory, true);
  });

  it('rejects skip attempts on PUT and persists valid v2 completion without wiping focusBlocker or activeFocusTimer', async () => {
    const prisma = makeMockPrisma({
      friendRequests: true,
      focusBlocker: { enabled: false, strictMode: false, blockedWebsites: ['facebook.com'], blockedAndroidApps: [], blockedDesktopApps: [] },
      activeFocusTimer: { status: 'running', mode: 'pomodoro', elapsedSec: 120 }
    });

    await assert.rejects(
      () => saveFocusOnboarding(prisma, 'u1', { skipped: true }),
      /complete the Screen Time Reality Check/i
    );

    const saved = await saveFocusOnboarding(prisma, 'u1', {
      dailyScreenHours: 5,
      topDistractions: ['instagram', 'youtube'],
      distractionTrigger: 'Late-night scrolling in bed',
      targetExam: 'JEE Main / Adv',
      dailyStudyGoalHours: 6.5,
      applyToBlocker: true
    });
    assert.equal(saved.completed, true);
    assert.equal(saved.mandatory, false);
    assert.equal(saved.blockerUpdated, true);
    assert.ok(saved.completedAt);

    const stored = prisma._getRow().notificationsJson;
    assert.equal(stored.friendRequests, true);
    assert.equal(stored.activeFocusTimer.status, 'running');
    assert.equal(stored.focusOnboarding.skipped, false);
    assert.equal(stored.focusOnboarding.version, 2);
    assert.equal(stored.focusBlocker.enabled, true);
    assert.ok(stored.focusBlocker.blockedWebsites.includes('facebook.com'));
    assert.ok(stored.focusBlocker.blockedWebsites.includes('instagram.com'));
    assert.ok(stored.focusBlocker.blockedWebsites.includes('youtube.com'));
    assert.ok(!stored.focusBlocker.blockedWebsites.includes('studyos-1-t3e9.onrender.com'));

    const after = await getFocusOnboarding(prisma, 'u1');
    assert.equal(after.completed, true);
    assert.equal(after.mandatory, false);
    assert.equal(after.data.dailyScreenHours, 5);
    assert.equal(after.data.lostHoursPerYear, 1825);
  });

  it('handles stringified notificationsJson cleanly on PUT -> GET round-trip', async () => {
    const prisma = makeMockPrisma(
      { focusBlocker: { enabled: true, strictMode: false, blockedWebsites: ['reddit.com'], blockedAndroidApps: [], blockedDesktopApps: [] } },
      { stringify: true }
    );
    await saveFocusOnboarding(prisma, 'u1', {
      dailyScreenHours: 3.5,
      topDistractions: ['none'],
      distractionTrigger: 'Boredom',
      targetExam: 'NEET',
      dailyStudyGoalHours: 7,
      applyToBlocker: false
    });
    const res = await getFocusOnboarding(prisma, 'u1');
    assert.equal(res.completed, true);
    assert.equal(res.mandatory, false);
    assert.equal(res.data.dailyScreenHours, 3.5);
    assert.equal(prisma._getRow().notificationsJson.focusBlocker.blockedWebsites[0], 'reddit.com');
  });

  it('awards +75 Bonus XP idempotently once per day when study time beats screen time', async () => {
    const baseNotifs = {
      focusOnboarding: {
        completed: true,
        skipped: false,
        version: 2,
        completedAt: '2027-01-01T00:00:00.000Z',
        data: { dailyScreenHours: 3, topDistractions: ['instagram'], targetExam: 'JEE Main / Adv', dailyStudyGoalHours: 6 }
      }
    };

    const prismaUnder = makeMockPrisma(baseNotifs, {
      sessions: [{ workspaceId: 'ws1', localDate: '2027-01-01', minutes: 180 }] // equals 3h, NOT beaten
    });
    const under = await awardBeatScreenTimeBonusIfEligible(prismaUnder, { userId: 'u1', workspaceId: 'ws1', localDate: '2027-01-01' });
    assert.equal(under.awarded, false);
    assert.equal(under.xp, 0);
    assert.equal(prismaUnder._getXpRows().length, 0);

    const prismaOver = makeMockPrisma(baseNotifs, {
      sessions: [
        { workspaceId: 'ws1', localDate: '2027-01-01', minutes: 120 },
        { workspaceId: 'ws1', localDate: '2027-01-01', minutes: 65 }
      ]
    });
    const first = await awardBeatScreenTimeBonusIfEligible(prismaOver, { userId: 'u1', workspaceId: 'ws1', localDate: '2027-01-01' });
    assert.equal(first.awarded, true);
    assert.equal(first.alreadyAwarded, false);
    assert.equal(first.xp, BEAT_SCREEN_TIME_XP);
    assert.equal(prismaOver._getXpRows().length, 1);
    assert.equal(prismaOver._getXpRows()[0].idempotencyKey, 'beat_screen_time:ws1:2027-01-01');
    assert.equal(prismaOver._getXpRows()[0].refType, 'beat_screen_time');
    assert.equal(prismaOver._getXpRows()[0].xp, 75);

    const second = await awardBeatScreenTimeBonusIfEligible(prismaOver, { userId: 'u1', workspaceId: 'ws1', localDate: '2027-01-01' });
    assert.equal(second.awarded, false);
    assert.equal(second.alreadyAwarded, true);
    assert.equal(prismaOver._getXpRows().length, 1);

    const status = await getFocusOnboarding(prismaOver, 'u1', { workspaceId: 'ws1', localDate: '2027-01-01' });
    assert.equal(status.beatScreenTimeAwardedToday, true);
  });

  it('ensures frontend mandatory mode has zero Skip button, no getToken reload bug, and exposes Dashboard card', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../frontend/js/focus-onboarding.js'), 'utf8');
    assert.ok(!src.includes('>Skip</button>'), 'Must not render Skip button in logged-in mandatory mode');
    assert.ok(!src.includes('StudyAPI?.getToken'), 'Must not rely on non-existent StudyAPI.getToken');
    assert.ok(src.includes("if (isMandatoryOpen() && e.key === 'Escape')"), 'Must block Escape key while mandatory');
    assert.ok(src.includes("addEventListener('popstate'"), 'Must guard browser back button while mandatory');
    assert.ok(src.includes('studyos.focusOnboardingDone.v2.'), 'Must use versioned v2 per-user local cache');
    assert.ok(src.includes("addEventListener('visibilitychange'"), 'Must check on APK/tab wake-up');
    assert.ok(src.includes('Lock In My Plan & Enter StudyOS'), 'Must show mandatory Step 6 CTA label');
    assert.ok(src.includes('renderDashboardCardHtml'), 'Must expose Dashboard card renderer');
    assert.ok(src.includes('openBaselineEditor'), 'Must expose compact Edit baseline editor');
    assert.ok(src.includes("classList.contains('auth-locked')"), 'Must only launch logged-out popup when auth-locked');
  });
});
