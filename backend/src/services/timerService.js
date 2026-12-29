// Timestamp-based Focus Timer & Atomic Lap-to-Routine Synchronization Service
const { badRequest, notFound, conflict } = require('../utils/errors');
const { toLocalYMD } = require('../utils/dates');
const { calculateSessionXp } = require('./gamificationService');

const SLEEP_GAP_THRESHOLD_SEC = 3 * 3600; // 3 hours inactivity triggers sleep confirmation

function computeElapsedSec(timer, now = new Date()) {
  if (!timer) return 0;
  let elapsed = Math.max(0, Number(timer.accumulatedSec) || 0);
  if (timer.status === 'active' && timer.lastResumedAt) {
    const resumedMs = new Date(timer.lastResumedAt).getTime();
    elapsed += Math.max(0, Math.floor((now.getTime() - resumedMs) / 1000));
  }
  return elapsed;
}

function detectSleepGap(timer, now = new Date()) {
  if (!timer || timer.status !== 'active' || !timer.lastHeartbeatAt) {
    return { sleepDetected: false, sleepGapSec: 0 };
  }
  const gapSec = Math.floor((now.getTime() - new Date(timer.lastHeartbeatAt).getTime()) / 1000);
  if (gapSec >= SLEEP_GAP_THRESHOLD_SEC) {
    return { sleepDetected: true, sleepGapSec: gapSec };
  }
  return { sleepDetected: false, sleepGapSec: gapSec };
}

function serializeTimer(timer, now = new Date()) {
  if (!timer) return null;
  const elapsedSec = computeElapsedSec(timer, now);
  const unloggedSec = Math.max(0, elapsedSec - (Number(timer.loggedOffsetSec) || 0));
  const sleep = detectSleepGap(timer, now);
  return {
    ...timer,
    elapsedSec,
    unloggedSec,
    sleepDetected: sleep.sleepDetected,
    sleepGapSec: sleep.sleepGapSec,
    serverNow: now.toISOString()
  };
}

async function getActiveTimer(prisma, workspaceId) {
  const timer = await prisma.timerSession.findFirst({
    where: { workspaceId, status: { in: ['active', 'paused'] } },
    orderBy: { createdAt: 'desc' },
    include: { laps: { orderBy: { lapNumber: 'asc' } } }
  });
  return serializeTimer(timer);
}

async function startTimer(prisma, { workspaceId, clientId, tabId, roomId, mode, targetSec, totalRounds, subjectId, goalNote }) {
  return prisma.$transaction(async (tx) => {
    // Idempotency by clientId
    const byClient = await tx.timerSession.findUnique({
      where: { workspaceId_clientId: { workspaceId, clientId } }
    });
    if (byClient) return { timer: serializeTimer(byClient), existing: true };

    // Prevent multiple tabs from creating duplicate active timers
    const existingActive = await tx.timerSession.findFirst({
      where: { workspaceId, status: { in: ['active', 'paused'] } }
    });
    if (existingActive) {
      throw conflict('An active timer already exists for this student workspace.', {
        activeTimerId: existingActive.id,
        ownerTabId: existingActive.tabId
      });
    }

    const now = new Date();
    const timer = await tx.timerSession.create({
      data: {
        workspaceId,
        clientId,
        tabId: tabId || null,
        roomId: roomId || null,
        subjectId: subjectId || null,
        mode: mode || 'pomodoro',
        phase: 'focus',
        round: 1,
        totalRounds: Math.max(1, Math.min(12, Number(totalRounds) || 3)),
        status: 'active',
        targetSec: Math.max(60, Number(targetSec) || 3000),
        accumulatedSec: 0,
        loggedOffsetSec: 0,
        startedAt: now,
        lastResumedAt: now,
        lastHeartbeatAt: now,
        goalNote: String(goalNote || '').trim()
      }
    });
    return { timer: serializeTimer(timer, now), existing: false };
  });
}

async function pauseTimer(prisma, { workspaceId, timerId }) {
  const timer = await prisma.timerSession.findFirst({ where: { id: timerId, workspaceId } });
  if (!timer) throw notFound('Timer session not found');
  if (timer.status !== 'active') return serializeTimer(timer);
  const now = new Date();
  const elapsed = computeElapsedSec(timer, now);
  const updated = await prisma.timerSession.update({
    where: { id: timer.id },
    data: { status: 'paused', accumulatedSec: elapsed, lastResumedAt: null, lastHeartbeatAt: now }
  });
  return serializeTimer(updated, now);
}

async function resumeTimer(prisma, { workspaceId, timerId, tabId }) {
  const timer = await prisma.timerSession.findFirst({ where: { id: timerId, workspaceId } });
  if (!timer) throw notFound('Timer session not found');
  if (timer.status === 'finished' || timer.status === 'discarded') {
    throw badRequest('Cannot resume a finished timer');
  }
  const now = new Date();
  const updated = await prisma.timerSession.update({
    where: { id: timer.id },
    data: { status: 'active', lastResumedAt: now, lastHeartbeatAt: now, tabId: tabId || timer.tabId }
  });
  return serializeTimer(updated, now);
}

async function resolveSleepGap(prisma, { workspaceId, timerId, countGap }) {
  const timer = await prisma.timerSession.findFirst({ where: { id: timerId, workspaceId } });
  if (!timer) throw notFound('Timer session not found');
  const now = new Date();
  if (countGap) {
    const updated = await prisma.timerSession.update({
      where: { id: timer.id },
      data: { lastHeartbeatAt: now }
    });
    return serializeTimer(updated, now);
  }
  // Discard sleep gap — freeze accumulated time at lastHeartbeatAt and pause safely
  const safeElapsed = computeElapsedSec(timer, new Date(timer.lastHeartbeatAt));
  const updated = await prisma.timerSession.update({
    where: { id: timer.id },
    data: {
      status: 'paused',
      accumulatedSec: safeElapsed,
      lastResumedAt: null,
      lastHeartbeatAt: now
    }
  });
  return serializeTimer(updated, now);
}

async function heartbeat(prisma, { workspaceId, timerId, tabId }) {
  const timer = await prisma.timerSession.findFirst({ where: { id: timerId, workspaceId } });
  if (!timer) throw notFound('Timer session not found');
  const now = new Date();
  const sleep = detectSleepGap(timer, now);
  if (sleep.sleepDetected) {
    // Do NOT overwrite lastHeartbeatAt while asking the user!
    return serializeTimer(timer, now);
  }
  const updated = await prisma.timerSession.update({
    where: { id: timer.id },
    data: { lastHeartbeatAt: now, tabId: tabId || timer.tabId }
  });
  return serializeTimer(updated, now);
}

// Create a pending lap capturing exact duration since previous lap (idempotent)
async function createLap(prisma, { workspaceId, timerId, idempotencyKey, timezone = 'Asia/Kolkata', subjectId }) {
  return prisma.$transaction(async (tx) => {
    const existingLap = await tx.timerLap.findUnique({ where: { idempotencyKey } });
    if (existingLap) return { lap: existingLap, deduplicated: true };

    const timer = await tx.timerSession.findFirst({
      where: { id: timerId, workspaceId },
      include: { laps: { orderBy: { lapNumber: 'desc' }, take: 1 } }
    });
    if (!timer) throw notFound('Timer session not found');

    const now = new Date();
    const totalElapsed = computeElapsedSec(timer, now);
    const prevOffset = Number(timer.loggedOffsetSec) || 0;
    const durationSec = Math.max(0, totalElapsed - prevOffset);
    if (durationSec < 1) {
      throw badRequest('Wait at least a second before recording a lap.');
    }

    const durationMin = Math.max(1, Math.round(durationSec / 60));
    const lapNumber = (timer.laps[0]?.lapNumber || 0) + 1;
    const startedAt = new Date(now.getTime() - durationSec * 1000);
    const localDate = toLocalYMD(now, timezone);

    const lap = await tx.timerLap.create({
      data: {
        idempotencyKey,
        timerSessionId: timer.id,
        workspaceId,
        lapNumber,
        phase: timer.phase || 'focus',
        durationSec,
        durationMin,
        startedAt,
        endedAt: now,
        localDate,
        status: 'pending',
        subjectId: subjectId || timer.subjectId || null,
        activity: timer.phase === 'break' ? 'Break' : 'Focus Block'
      }
    });

    // Advance offset while keeping the timer running seamlessly!
    await tx.timerSession.update({
      where: { id: timer.id },
      data: { loggedOffsetSec: prevOffset + durationSec, lastHeartbeatAt: now }
    });

    return { lap, deduplicated: false };
  });
}

// Atomically sync a lap into StudySession, DailyCompletion, Chapter progress & XP Ledger
async function saveLap(prisma, { workspaceId, lapId, payload, timezone = 'Asia/Kolkata' }) {
  return prisma.$transaction(async (tx) => {
    const lap = await tx.timerLap.findFirst({ where: { id: lapId, workspaceId } });
    if (!lap) throw notFound('Timer lap not found');

    // Anti-duplication: if lap was already saved, return the existing session without duplicating XP/minutes
    if (lap.status === 'saved') {
      const existingSession = await tx.studySession.findUnique({ where: { timerLapId: lap.id } });
      return { lap, session: existingSession, deduplicated: true };
    }

    const subjectId = payload.subjectId || lap.subjectId || null;
    const chapterId = payload.chapterId || lap.chapterId || null;
    const activity = String(payload.activity || lap.activity || 'Focus Block').trim();
    const questions = Math.max(0, Math.round(Number(payload.questions) || 0));
    const correct = Math.max(0, Math.min(questions, Math.round(Number(payload.correct) || 0)));
    const incorrect = Math.max(0, questions - correct);
    const lectureStartSec = payload.lectureStartSec != null && payload.lectureStartSec !== '' ? Math.max(0, Math.round(Number(payload.lectureStartSec))) : null;
    const lectureEndSec = payload.lectureEndSec != null && payload.lectureEndSec !== '' ? Math.max(0, Math.round(Number(payload.lectureEndSec))) : null;
    const notes = String(payload.notes || '').trim();
    const localDate = lap.localDate || toLocalYMD(lap.endedAt, timezone);

    let chapterName = '';
    if (chapterId) {
      const ch = await tx.chapter.findFirst({ where: { id: chapterId, workspaceId } });
      if (ch) {
        chapterName = ch.name;
        if (lectureEndSec !== null && lectureEndSec > ch.lastVideoTimestampSec) {
          await tx.chapter.update({
            where: { id: ch.id },
            data: { lastVideoTimestampSec: lectureEndSec }
          });
        }
      }
    }

    const xpAwarded = lap.phase === 'break'
      ? 0
      : calculateSessionXp({ minutes: lap.durationMin, questions, correct, source: 'timer' });

    const studySession = await tx.studySession.create({
      data: {
        workspaceId,
        subjectId,
        chapterId,
        timerLapId: lap.id,
        chapterName,
        localDate,
        activity,
        minutes: lap.durationMin,
        durationSec: lap.durationSec,
        questions,
        correct,
        incorrect,
        unanswered: 0,
        lectureStartSec,
        lectureEndSec,
        notes,
        source: 'timer',
        xpAwarded
      }
    });

    if (subjectId && lap.phase !== 'break') {
      await tx.dailyCompletion.upsert({
        where: { workspaceId_subjectId_localDate: { workspaceId, subjectId, localDate } },
        update: { completed: true },
        create: { workspaceId, subjectId, localDate, completed: true }
      });
    }

    if (xpAwarded > 0) {
      await tx.xpLedger.create({
        data: {
          workspaceId,
          idempotencyKey: `lap:${lap.id}`,
          localDate,
          xp: xpAwarded,
          type: 'earn',
          reason: `Focus lap (${lap.durationMin}m · ${activity})`,
          refType: 'timer_lap',
          refId: lap.id
        }
      });
    }

    const updatedLap = await tx.timerLap.update({
      where: { id: lap.id },
      data: {
        status: 'saved',
        subjectId,
        chapterId,
        activity,
        questions,
        correct,
        lectureStartSec,
        lectureEndSec,
        notes
      }
    });

    return { lap: updatedLap, session: studySession, xpAwarded, deduplicated: false };
  });
}

async function finishTimer(prisma, { workspaceId, timerId, idempotencyKey, timezone = 'Asia/Kolkata', discard = false }) {
  return prisma.$transaction(async (tx) => {
    const timer = await tx.timerSession.findFirst({
      where: { id: timerId, workspaceId },
      include: { laps: { orderBy: { lapNumber: 'desc' }, take: 1 } }
    });
    if (!timer) throw notFound('Timer session not found');

    const now = new Date();
    const totalElapsed = computeElapsedSec(timer, now);
    const prevOffset = Number(timer.loggedOffsetSec) || 0;
    const remainingSec = Math.max(0, totalElapsed - prevOffset);

    let remainderLap = null;
    if (!discard && remainingSec >= 30 && timer.phase === 'focus') {
      const lapKey = idempotencyKey || `${timer.id}:finish`;
      const existing = await tx.timerLap.findUnique({ where: { idempotencyKey: lapKey } });
      if (existing) {
        remainderLap = existing;
      } else {
        const lapNumber = (timer.laps[0]?.lapNumber || 0) + 1;
        remainderLap = await tx.timerLap.create({
          data: {
            idempotencyKey: lapKey,
            timerSessionId: timer.id,
            workspaceId,
            lapNumber,
            phase: timer.phase,
            durationSec: remainingSec,
            durationMin: Math.max(1, Math.round(remainingSec / 60)),
            startedAt: new Date(now.getTime() - remainingSec * 1000),
            endedAt: now,
            localDate: toLocalYMD(now, timezone),
            status: 'pending',
            subjectId: timer.subjectId || null,
            activity: 'Focus Block'
          }
        });
      }
    }

    const updated = await tx.timerSession.update({
      where: { id: timer.id },
      data: {
        status: discard ? 'discarded' : 'finished',
        accumulatedSec: totalElapsed,
        loggedOffsetSec: totalElapsed,
        lastResumedAt: null,
        finishedAt: now
      }
    });

    return { timer: serializeTimer(updated, now), remainderLap, remainingSec };
  });
}

module.exports = {
  SLEEP_GAP_THRESHOLD_SEC,
  computeElapsedSec,
  detectSleepGap,
  serializeTimer,
  getActiveTimer,
  startTimer,
  pauseTimer,
  resumeTimer,
  resolveSleepGap,
  heartbeat,
  createLap,
  saveLap,
  finishTimer
};
