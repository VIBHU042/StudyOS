// Verified Event Progress Engine, Idempotent Reward Claims & Admin Audit Logger
const { badRequest, notFound, conflict } = require('../utils/errors');
const { computeStreak } = require('./gamificationService');
const { toLocalYMD } = require('../utils/dates');

async function computeEventProgress(prisma, event, userId, timezone = 'Asia/Kolkata') {
  const ws = await prisma.studentWorkspace.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
  if (!ws) return 0;

  if (event.metric === 'study_minutes') {
    const startYmd = toLocalYMD(event.startAt, timezone);
    const endYmd = toLocalYMD(event.endAt, timezone);
    const sessions = await prisma.studySession.findMany({
      where: { workspaceId: ws.id, localDate: { gte: startYmd, lte: endYmd } },
      select: { minutes: true }
    });
    return sessions.reduce((a, b) => a + b.minutes, 0);
  }
  if (event.metric === 'streak_days') {
    const streak = await computeStreak(prisma, ws.id, timezone);
    return streak.current;
  }
  if (event.metric === 'sessions_count') {
    return prisma.studySession.count({ where: { workspaceId: ws.id } });
  }
  if (event.metric === 'chapters_completed') {
    return prisma.chapter.count({ where: { workspaceId: ws.id, status: { in: ['Revised', 'Mastered'] } } });
  }
  return 0;
}

async function claimEventReward(prisma, { eventId, userId, timezone = 'Asia/Kolkata' }) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.findUnique({ where: { id: eventId } });
    if (!event || !event.active) throw notFound('Event not found or inactive.');

    const participation = await tx.eventParticipation.findUnique({
      where: { eventId_userId: { eventId, userId } }
    });
    if (participation && participation.rewardClaimedAt) {
      throw conflict('Reward already claimed for this event.');
    }

    const progressValue = await computeEventProgress(tx, event, userId, timezone);
    if (progressValue < event.targetValue) {
      throw badRequest(`Event goal not yet reached (${progressValue}/${event.targetValue}).`);
    }

    const ws = await tx.studentWorkspace.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
    if (!ws) throw badRequest('No student workspace found.');

    const now = new Date();
    const updated = await tx.eventParticipation.upsert({
      where: { eventId_userId: { eventId, userId } },
      update: { progressValue, completedAt: participation?.completedAt || now, rewardClaimedAt: now },
      create: { eventId, userId, progressValue, completedAt: now, rewardClaimedAt: now }
    });

    if (event.rewardXp > 0) {
      await tx.xpLedger.create({
        data: {
          workspaceId: ws.id,
          idempotencyKey: `event:${eventId}:user:${userId}`,
          localDate: toLocalYMD(now, timezone),
          xp: event.rewardXp,
          type: 'earn',
          reason: `Event Reward: ${event.name}`,
          refType: 'event',
          refId: eventId
        }
      });
    }

    if (event.badgeId) {
      await tx.userBadge.upsert({
        where: { userId_badgeId: { userId, badgeId: event.badgeId } },
        update: {},
        create: { userId, badgeId: event.badgeId }
      });
    }

    await tx.notification.create({
      data: {
        userId,
        type: 'reward',
        title: 'Event reward claimed',
        body: `Earned +${event.rewardXp} XP from "${event.name}".`,
        payloadJson: { eventId }
      }
    });

    return { participation: updated, rewardXp: event.rewardXp, badgeUnlocked: Boolean(event.badgeId) };
  });
}

async function logAdminAction(prisma, { adminId, action, targetType, targetId = null, details = {} }) {
  return prisma.adminAuditLog.create({
    data: { adminId, action, targetType, targetId, detailsJson: details }
  });
}

module.exports = { computeEventProgress, claimEventReward, logAdminAction };
