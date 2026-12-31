const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  computeImpactMetrics,
  mapDistractionsToDomains,
  getFocusOnboarding,
  saveFocusOnboarding
} = require('../backend/src/services/focusOnboardingService');

function makeMockPrisma(initialNotifs = null) {
  let row = initialNotifs ? { userId: 'u1', notificationsJson: JSON.parse(JSON.stringify(initialNotifs)) } : null;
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
    _getRow: () => row
  };
}

describe('Screen Time Reality Check Onboarding Service (4.11)', () => {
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

  it('persists focusOnboarding inside UserSettings.notificationsJson without wiping focusBlocker or activeFocusTimer', async () => {
    const prisma = makeMockPrisma({
      friendRequests: true,
      focusBlocker: { enabled: false, strictMode: false, blockedWebsites: ['facebook.com'], blockedAndroidApps: [], blockedDesktopApps: [] },
      activeFocusTimer: { status: 'running', mode: 'pomodoro', elapsedSec: 120 }
    });

    const before = await getFocusOnboarding(prisma, 'u1');
    assert.equal(before.completed, false);
    assert.equal(before.data, null);

    const saved = await saveFocusOnboarding(prisma, 'u1', {
      dailyScreenHours: 5,
      topDistractions: ['instagram', 'youtube'],
      distractionTrigger: 'Late-night scrolling in bed',
      targetExam: 'JEE Main / Adv',
      dailyStudyGoalHours: 6.5,
      applyToBlocker: true
    });
    assert.equal(saved.completed, true);
    assert.equal(saved.blockerUpdated, true);
    assert.ok(saved.completedAt);

    const stored = prisma._getRow().notificationsJson;
    assert.equal(stored.friendRequests, true);
    assert.equal(stored.activeFocusTimer.status, 'running');
    assert.equal(stored.focusBlocker.enabled, true);
    assert.ok(stored.focusBlocker.blockedWebsites.includes('facebook.com'));
    assert.ok(stored.focusBlocker.blockedWebsites.includes('instagram.com'));
    assert.ok(stored.focusBlocker.blockedWebsites.includes('youtube.com'));
    assert.ok(!stored.focusBlocker.blockedWebsites.includes('studyos-1-t3e9.onrender.com'));

    const after = await getFocusOnboarding(prisma, 'u1');
    assert.equal(after.completed, true);
    assert.equal(after.data.dailyScreenHours, 5);
    assert.equal(after.data.lostHoursPerYear, 1825);
  });
});
