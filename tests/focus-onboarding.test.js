const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

describe('Mandatory Screen Time Reality Check Onboarding (4.11.1)', () => {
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

  it('ensures frontend mandatory mode has zero Skip button and blocks Escape/back bypass', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../frontend/js/focus-onboarding.js'), 'utf8');
    assert.ok(!src.includes('>Skip</button>'), 'Must not render Skip button in logged-in mandatory mode');
    assert.ok(src.includes("if (isMandatoryOpen() && e.key === 'Escape')"), 'Must block Escape key while mandatory');
    assert.ok(src.includes("addEventListener('popstate'"), 'Must guard browser back button while mandatory');
    assert.ok(src.includes('studyos.focusOnboardingDone.v2.'), 'Must use versioned v2 per-user local cache');
    assert.ok(src.includes("addEventListener('visibilitychange'"), 'Must check on APK/tab wake-up');
    assert.ok(src.includes('Lock In My Plan & Enter StudyOS'), 'Must show mandatory Step 6 CTA label');
  });
});
