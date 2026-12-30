const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeActiveTimer,
  getActiveFocusTimer,
  updateActiveFocusTimer,
  emitFocusTimerSync,
  emitWorkspaceSync
} = require('../backend/src/services/activeTimerService');
const { updateBlockerConfig, getBlockerConfig } = require('../backend/src/services/focusBlockerService');

function makeMockPrisma() {
  const store = new Map();
  return {
    userSettings: {
      async findUnique({ where }) {
        return store.get(where.userId) || null;
      },
      async upsert({ where, update, create }) {
        const cur = store.get(where.userId);
        if (cur) {
          const next = { ...cur, ...update };
          store.set(where.userId, next);
          return next;
        }
        const created = { id: 'us_1', userId: where.userId, ...create };
        store.set(where.userId, created);
        return created;
      }
    }
  };
}

function makeMockIo() {
  const events = [];
  return {
    events,
    to(room) {
      return {
        emit(event, payload) {
          events.push({ room, event, payload });
        }
      };
    }
  };
}

describe('Cross-Device Active Focus Timer & Session Sync (4.6-sync)', () => {
  it('normalizes running/paused/idle timer states and clears timestamps on idle', () => {
    const running = normalizeActiveTimer({
      status: 'running',
      mode: 'pomodoro',
      phase: 'focus',
      subjectId: 'maths',
      targetSec: 3000,
      elapsedSec: 120,
      startedAt: '2026-12-30T04:00:00.000Z',
      endsAt: '2026-12-30T04:48:00.000Z',
      deviceId: 'dev_phone'
    });
    assert.equal(running.status, 'running');
    assert.equal(running.elapsedSec, 120);
    assert.equal(running.deviceId, 'dev_phone');
    assert.ok(running.startedAt);

    const paused = normalizeActiveTimer({ status: 'paused', elapsedSec: 300 }, running);
    assert.equal(paused.status, 'paused');
    assert.equal(paused.elapsedSec, 300);
    assert.equal(paused.startedAt, null);
    assert.equal(paused.endsAt, null);
  });

  it('preserves focusBlocker and notification settings inside UserSettings.notificationsJson', async () => {
    const prisma = makeMockPrisma();
    await updateBlockerConfig(prisma, 'u1', {
      enabled: true,
      blockedWebsites: ['instagram.com', 'youtube.com']
    });

    await updateActiveFocusTimer(prisma, 'u1', {
      status: 'running',
      mode: 'pomodoro',
      subjectId: 'physics',
      subjectName: 'Physics',
      targetSec: 3600,
      elapsedSec: 0,
      startedAt: new Date().toISOString(),
      sessionKey: 'ft_abc_1',
      deviceId: 'dev_android'
    });

    const timer = await getActiveFocusTimer(prisma, 'u1');
    assert.equal(timer.status, 'running');
    assert.equal(timer.subjectName, 'Physics');
    assert.equal(timer.sessionKey, 'ft_abc_1');
    assert.equal(timer.deviceId, 'dev_android');

    // Focus Blocker config must remain untouched
    const blocker = await getBlockerConfig(prisma, 'u1');
    assert.equal(blocker.enabled, true);
    assert.deepEqual(blocker.blockedWebsites, ['instagram.com', 'youtube.com']);

    // Resetting timer to idle clears elapsedSec and timestamps
    const reset = await updateActiveFocusTimer(prisma, 'u1', { status: 'idle' });
    assert.equal(reset.status, 'idle');
    assert.equal(reset.elapsedSec, 0);
    assert.equal(reset.startedAt, null);
    assert.equal(reset.endsAt, null);
  });

  it('broadcasts focus:timer_sync, sync:sessions_updated, and workspace:updated to user room', () => {
    const io = makeMockIo();
    emitFocusTimerSync(io, 'u1', { status: 'running', deviceId: 'dev_phone', elapsedSec: 45 });
    assert.equal(io.events.length, 1);
    assert.equal(io.events[0].room, 'user:u1');
    assert.equal(io.events[0].event, 'focus:timer_sync');
    assert.equal(io.events[0].payload.sourceDeviceId, 'dev_phone');

    emitWorkspaceSync(io, 'u1', { workspaceId: 'ws_1', sourceDeviceId: 'dev_web', reason: 'session_created' });
    assert.ok(io.events.some(e => e.room === 'user:u1' && e.event === 'sync:sessions_updated' && e.payload.sourceDeviceId === 'dev_web'));
    assert.ok(io.events.some(e => e.room === 'user:u1' && e.event === 'workspace:updated' && e.payload.workspaceId === 'ws_1'));
  });
});
