// Cross-Device Active Focus Timer Sync Service
// Zero breaking Prisma migrations: persists safely in UserSettings.notificationsJson.activeFocusTimer
// alongside focusBlocker and all notification flags.

const DEFAULT_ACTIVE_TIMER = Object.freeze({
  status: 'idle', // 'idle' | 'running' | 'paused'
  mode: 'pomodoro', // 'pomodoro' | 'stopwatch' | 'countdown'
  phase: 'focus', // 'focus' | 'break'
  round: 1,
  subjectId: null,
  subjectName: '',
  activity: 'Focus Block',
  chapterId: null,
  goalNote: '',
  targetSec: 3000,
  elapsedSec: 0,
  startedAt: null,
  endsAt: null,
  sessionKey: null,
  loggedLapMin: 0,
  lastLapElapsedMs: 0,
  lapCount: 0,
  deviceId: null,
  updatedAt: null
});

const VALID_STATUS = new Set(['idle', 'running', 'paused']);
const VALID_MODE = new Set(['pomodoro', 'stopwatch', 'countdown']);
const VALID_PHASE = new Set(['focus', 'break']);

function toIsoOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeActiveTimer(input = {}, base = DEFAULT_ACTIVE_TIMER) {
  const safeBase = base && typeof base === 'object' ? base : DEFAULT_ACTIVE_TIMER;
  const src = input && typeof input === 'object' ? input : {};
  const status = VALID_STATUS.has(src.status) ? src.status : (VALID_STATUS.has(safeBase.status) ? safeBase.status : 'idle');
  const mode = VALID_MODE.has(src.mode) ? src.mode : (VALID_MODE.has(safeBase.mode) ? safeBase.mode : 'pomodoro');
  const phase = VALID_PHASE.has(src.phase) ? src.phase : (VALID_PHASE.has(safeBase.phase) ? safeBase.phase : 'focus');

  return {
    status,
    mode,
    phase,
    round: Math.max(1, Math.min(24, Math.round(Number(src.round ?? safeBase.round) || 1))),
    subjectId: src.subjectId !== undefined ? (src.subjectId ? String(src.subjectId).slice(0, 120) : null) : (safeBase.subjectId || null),
    subjectName: src.subjectName !== undefined ? String(src.subjectName || '').slice(0, 120) : String(safeBase.subjectName || ''),
    activity: src.activity !== undefined ? String(src.activity || 'Focus Block').slice(0, 60) : String(safeBase.activity || 'Focus Block'),
    chapterId: src.chapterId !== undefined ? (src.chapterId ? String(src.chapterId).slice(0, 120) : null) : (safeBase.chapterId || null),
    goalNote: src.goalNote !== undefined ? String(src.goalNote || '').slice(0, 200) : String(safeBase.goalNote || ''),
    targetSec: Math.max(60, Math.min(43200, Math.round(Number(src.targetSec ?? safeBase.targetSec) || 3000))),
    elapsedSec: Math.max(0, Math.min(86400, Math.round(Number(src.elapsedSec ?? safeBase.elapsedSec) || 0))),
    startedAt: status === 'running'
      ? (src.startedAt !== undefined ? toIsoOrNull(src.startedAt) : toIsoOrNull(safeBase.startedAt))
      : null,
    endsAt: status === 'running'
      ? (src.endsAt !== undefined ? toIsoOrNull(src.endsAt) : toIsoOrNull(safeBase.endsAt))
      : null,
    sessionKey: src.sessionKey !== undefined ? (src.sessionKey ? String(src.sessionKey).slice(0, 120) : null) : (safeBase.sessionKey || null),
    loggedLapMin: Math.max(0, Math.min(1440, Math.round(Number(src.loggedLapMin ?? safeBase.loggedLapMin) || 0))),
    lastLapElapsedMs: Math.max(0, Math.min(86400000, Math.round(Number(src.lastLapElapsedMs ?? safeBase.lastLapElapsedMs) || 0))),
    lapCount: Math.max(0, Math.min(500, Math.round(Number(src.lapCount ?? safeBase.lapCount) || 0))),
    deviceId: src.deviceId !== undefined ? (src.deviceId ? String(src.deviceId).slice(0, 100) : null) : (safeBase.deviceId || null),
    updatedAt: src.updatedAt ? toIsoOrNull(src.updatedAt) : (safeBase.updatedAt || null)
  };
}

async function getActiveFocusTimer(prisma, userId) {
  if (!userId) return { ...DEFAULT_ACTIVE_TIMER };
  const row = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = row?.notificationsJson && typeof row.notificationsJson === 'object'
    ? row.notificationsJson
    : {};
  return normalizeActiveTimer(rawNotifs.activeFocusTimer || {}, DEFAULT_ACTIVE_TIMER);
}

async function updateActiveFocusTimer(prisma, userId, patch = {}, options = {}) {
  const row = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = row?.notificationsJson && typeof row.notificationsJson === 'object'
    ? { ...row.notificationsJson }
    : {
        friendRequests: true,
        roomInvites: true,
        messages: true,
        events: true,
        achievements: true
      };

  const current = normalizeActiveTimer(rawNotifs.activeFocusTimer || {}, DEFAULT_ACTIVE_TIMER);
  const nowMs = options.nowMs || Date.now();
  const next = normalizeActiveTimer(
    {
      ...patch,
      updatedAt: new Date(nowMs).toISOString()
    },
    current
  );

  // If resetting to idle, wipe transient timing and lap-tracking fields cleanly
  if (next.status === 'idle') {
    next.elapsedSec = 0;
    next.startedAt = null;
    next.endsAt = null;
    next.loggedLapMin = 0;
    next.lastLapElapsedMs = 0;
    next.lapCount = 0;
  }

  rawNotifs.activeFocusTimer = next;

  if (prisma.userSettings?.upsert) {
    await prisma.userSettings.upsert({
      where: { userId },
      update: { notificationsJson: rawNotifs },
      create: { userId, notificationsJson: rawNotifs }
    });
  }

  return next;
}

function emitFocusTimerSync(io, userId, timer, serverNow = new Date().toISOString()) {
  if (!io || !userId || !timer) return;
  io.to(`user:${userId}`).emit('focus:timer_sync', {
    timer,
    sourceDeviceId: timer.deviceId || null,
    serverNow
  });
}

function emitWorkspaceSync(io, userId, { workspaceId, sourceDeviceId = null, reason = 'updated' } = {}) {
  if (!io || !userId || !workspaceId) return;
  const payload = {
    workspaceId,
    sourceDeviceId,
    reason,
    updatedAt: new Date().toISOString()
  };
  const targets = [`user:${userId}`, `workspace:${workspaceId}`];
  for (const room of targets) {
    const emitter = io.to(room);
    if (!emitter || typeof emitter.emit !== 'function') continue;
    emitter.emit('sync:sessions_updated', payload);
    emitter.emit('workspace:updated', payload);
    emitter.emit('workspace:sync', payload);
    emitter.emit('study:updated', payload);
  }
}

module.exports = {
  DEFAULT_ACTIVE_TIMER,
  normalizeActiveTimer,
  getActiveFocusTimer,
  updateActiveFocusTimer,
  emitFocusTimerSync,
  emitWorkspaceSync
};
