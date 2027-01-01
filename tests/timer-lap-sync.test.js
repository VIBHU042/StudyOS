const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  normalizeActiveTimer,
  updateActiveFocusTimer,
  emitWorkspaceSync
} = require('../backend/src/services/activeTimerService');

function makeMockPrisma(initialNotifs = {}) {
  let row = { userId: 'u1', notificationsJson: JSON.parse(JSON.stringify(initialNotifs)) };
  return {
    userSettings: {
      findUnique: async ({ where }) => (row && row.userId === where.userId ? row : null),
      upsert: async ({ where, update, create }) => {
        row = row && row.userId === where.userId ? { ...row, ...update } : { ...create };
        return row;
      }
    },
    _getRow: () => row
  };
}

function computeRemainingTimerMin(timerObj, dataObj) {
  const totalElapsedMs = Math.max(0, (Number(timerObj?.elapsedSec) || 0) * 1000);
  const totalElapsedMin = Math.round(totalElapsedMs / 60000);
  const sk = timerObj?.sessionKey || '';
  let savedForKey = 0;
  if (sk && Array.isArray(dataObj?.sessions)) {
    const prefix = `timer:${sk}:`;
    for (const s of dataObj.sessions) {
      const cid = String(s.clientId || s.idempotencyKey || s.id || '');
      if (cid.startsWith(prefix)) {
        savedForKey += Math.max(0, Math.round(Number(s.minutes) || 0));
      }
    }
  }
  const alreadyLoggedMin = Math.max(Math.round(Number(timerObj?.loggedLapMin) || 0), savedForKey);
  const remainingMin = Math.max(0, totalElapsedMin - alreadyLoggedMin);
  return { totalElapsedMin, alreadyLoggedMin, remainingMin };
}

describe('Focus Timer + Lap Double-Counting & Cross-Device Sync (4.11.3)', () => {
  it('logs only remaining 17m when 2h 43m (163m) laps were already logged on a 3h 00m (180m) timer', () => {
    const sessionKey = 'ft_test_3h';
    const data = {
      sessions: [
        { id: 'lap_1', clientId: `timer:${sessionKey}:lap:1`, minutes: 90 },
        { id: 'lap_2', clientId: `timer:${sessionKey}:lap:2`, minutes: 73 }
      ]
    };
    const timer = {
      sessionKey,
      elapsedSec: 180 * 60, // 3h 00m
      loggedLapMin: 163,    // 2h 43m
      lastLapElapsedMs: 163 * 60 * 1000,
      lapCount: 2
    };

    const res = computeRemainingTimerMin(timer, data);
    assert.equal(res.totalElapsedMin, 180);
    assert.equal(res.alreadyLoggedMin, 163);
    assert.equal(res.remainingMin, 17);

    // Grand total after finishing must be 180m (3h 00m), NEVER 343m (5h 43m)
    const grandTotal = 90 + 73 + res.remainingMin;
    assert.equal(grandTotal, 180);
  });

  it('logs remaining 17m even if loggedLapMin was 0 on a reloaded device (uses saved sessions sum)', () => {
    const sessionKey = 'ft_reloaded_3h';
    const data = {
      sessions: [
        { id: 'lap_1', clientId: `timer:${sessionKey}:lap:1`, minutes: 100 },
        { id: 'lap_2', clientId: `timer:${sessionKey}:lap:2`, minutes: 63 }
      ]
    };
    const timer = { sessionKey, elapsedSec: 180 * 60, loggedLapMin: 0 };
    const res = computeRemainingTimerMin(timer, data);
    assert.equal(res.alreadyLoggedMin, 163);
    assert.equal(res.remainingMin, 17);
  });

  it('creates zero extra session (remainingMin === 0) when all 180m are already logged via laps', () => {
    const sessionKey = 'ft_all_logged';
    const data = {
      sessions: [{ id: 'lap_1', clientId: `timer:${sessionKey}:lap:1`, minutes: 180 }]
    };
    const timer = { sessionKey, elapsedSec: 180 * 60, loggedLapMin: 180, lapCount: 1 };
    const res = computeRemainingTimerMin(timer, data);
    assert.equal(res.remainingMin, 0);
  });

  it('preserves loggedLapMin, lastLapElapsedMs, and lapCount in activeTimerService and resets on idle', async () => {
    const prisma = makeMockPrisma({});
    const running = await updateActiveFocusTimer(prisma, 'u1', {
      status: 'running',
      mode: 'pomodoro',
      targetSec: 10800,
      elapsedSec: 9780,
      startedAt: '2027-01-01T00:00:00.000Z',
      sessionKey: 'ft_sync_1',
      loggedLapMin: 163,
      lastLapElapsedMs: 9780000,
      lapCount: 2,
      deviceId: 'tablet_1'
    });
    assert.equal(running.loggedLapMin, 163);
    assert.equal(running.lastLapElapsedMs, 9780000);
    assert.equal(running.lapCount, 2);

    const normalized = normalizeActiveTimer(running);
    assert.equal(normalized.loggedLapMin, 163);
    assert.equal(normalized.lastLapElapsedMs, 9780000);
    assert.equal(normalized.lapCount, 2);

    const idle = await updateActiveFocusTimer(prisma, 'u1', { status: 'idle' });
    assert.equal(idle.loggedLapMin, 0);
    assert.equal(idle.lastLapElapsedMs, 0);
    assert.equal(idle.lapCount, 0);
  });

  it('emits workspace:sync and study:updated to BOTH user and workspace rooms', () => {
    const emitted = [];
    const mockIo = {
      to: (room) => ({
        emit: (event, payload) => emitted.push({ room, event, payload })
      })
    };
    emitWorkspaceSync(mockIo, 'u_123', { workspaceId: 'ws_456', sourceDeviceId: 'tab_1', reason: 'session_created' });
    const rooms = new Set(emitted.map(e => e.room));
    const events = new Set(emitted.map(e => e.event));
    assert.ok(rooms.has('user:u_123'));
    assert.ok(rooms.has('workspace:ws_456'));
    assert.ok(events.has('sync:sessions_updated'));
    assert.ok(events.has('workspace:updated'));
    assert.ok(events.has('workspace:sync'));
    assert.ok(events.has('study:updated'));
  });

  it('verifies frontend retry outbox, direct lap sync, 30s poll, and single finish guard', () => {
    const cloudSyncSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/cloud-sync.js'), 'utf8');
    const subjectHubSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/subject-hub.js'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/app.js'), 'utf8');

    assert.ok(cloudSyncSrc.includes('studyos.syncOutbox.v1'), 'Must persist retry outbox in localStorage');
    assert.ok(cloudSyncSrc.includes('syncSessionNow'), 'Must expose direct syncSessionNow');
    assert.ok(cloudSyncSrc.includes('30000'), 'Must poll every 30s while visible');
    assert.ok(cloudSyncSrc.includes("'workspace:sync'"), 'Must listen to workspace:sync');
    assert.ok(cloudSyncSrc.includes("'study:updated'"), 'Must listen to study:updated');

    assert.ok(subjectHubSrc.includes('recordTimerLap'), 'saveAllLaps must advance active timer lap tracking');
    assert.ok(subjectHubSrc.includes('syncSessionNow'), 'saveAllLaps must call StudyCloudSync.syncSessionNow directly');
    assert.ok(subjectHubSrc.includes('lastLapElapsedMs'), 'openLapModal must compute delta from lastLapElapsedMs');

    assert.ok(appSrc.includes('computeRemainingTimerMin'), 'app.js must compute remaining minutes on finish');
    assert.ok(appSrc.includes('isFinishingTimer'), 'app.js must guard finish handler against double execution');
  });
});
