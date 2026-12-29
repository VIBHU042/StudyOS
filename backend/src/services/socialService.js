// Social graph: User search, mutual friendships, blocking, public profiles & privacy-filtered friend activity
const { badRequest, forbidden, notFound, conflict } = require('../utils/errors');
const { orderedPair } = require('../utils/id');
const { toLocalYMD } = require('../utils/dates');
const { getXpSummary, computeStreak } = require('./gamificationService');

async function isBlockedBetween(prisma, userA, userB) {
  const row = await prisma.blockedUser.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA }
      ]
    }
  });
  return Boolean(row);
}

async function areFriends(prisma, userA, userB) {
  const [a, b] = orderedPair(userA, userB);
  const row = await prisma.friendship.findUnique({ where: { userAId_userBId: { userAId: a, userBId: b } } });
  return Boolean(row);
}

async function createNotification(prisma, { userId, type, title, body = '', payloadJson = {} }) {
  return prisma.notification.create({
    data: { userId, type, title, body, payloadJson }
  });
}

async function searchUsers(prisma, currentUserId, query) {
  const q = String(query || '').trim().replace(/^@+/, '').toLowerCase();
  if (q.length < 2) return [];
  const blocked = await prisma.blockedUser.findMany({
    where: { OR: [{ blockerId: currentUserId }, { blockedId: currentUserId }] }
  });
  const blockedIds = new Set(blocked.map(b => b.blockerId === currentUserId ? b.blockedId : b.blockerId));

  const users = await prisma.user.findMany({
    where: {
      id: { not: currentUserId },
      OR: [
        { username: { contains: q } },
        { studyOsId: { contains: q.toUpperCase() } },
        { name: { contains: q } }
      ]
    },
    take: 20,
    include: { profile: true }
  });

  // Never expose email, passwordHash, or internal Google IDs
  return users
    .filter(u => !blockedIds.has(u.id))
    .map(u => ({
      studyOsId: u.studyOsId,
      username: u.username,
      displayName: u.profile?.displayName || u.name,
      avatarUrl: u.profile?.avatarUrl || '',
      avatarFrame: u.profile?.avatarFrame || '',
      examTrackIds: u.profile?.examTrackIds || [],
      isOnline: u.isOnline
    }));
}

async function sendFriendRequest(prisma, senderId, targetIdentifier) {
  const target = await prisma.user.findFirst({
    where: {
      OR: [
        { studyOsId: String(targetIdentifier).toUpperCase() },
        { username: String(targetIdentifier).replace(/^@+/, '').toLowerCase() },
        { id: String(targetIdentifier) }
      ]
    }
  });
  if (!target) throw notFound('User not found.');
  if (target.id === senderId) throw badRequest('You cannot send a friend request to yourself.');
  if (await isBlockedBetween(prisma, senderId, target.id)) {
    throw forbidden('Cannot send a friend request to this user.');
  }
  if (await areFriends(prisma, senderId, target.id)) {
    throw conflict('You are already friends with this user.');
  }

  // Prevent duplicate pending requests in either direction
  const existing = await prisma.friendRequest.findFirst({
    where: {
      status: 'pending',
      OR: [
        { senderId, receiverId: target.id },
        { senderId: target.id, receiverId: senderId }
      ]
    }
  });
  if (existing) throw conflict('A pending friend request already exists between you two.');

  const req = await prisma.friendRequest.create({
    data: { senderId, receiverId: target.id, status: 'pending' }
  });
  const sender = await prisma.user.findUnique({ where: { id: senderId } });
  await createNotification(prisma, {
    userId: target.id,
    type: 'friend_request',
    title: 'New friend request',
    body: `${sender?.name || 'Someone'} wants to connect on StudyOS.`,
    payloadJson: { requestId: req.id, senderStudyOsId: sender?.studyOsId }
  });
  return req;
}

async function respondFriendRequest(prisma, userId, requestId, action) {
  return prisma.$transaction(async (tx) => {
    const req = await tx.friendRequest.findUnique({ where: { id: requestId } });
    if (!req) throw notFound('Friend request not found.');
    if (action === 'cancel') {
      if (req.senderId !== userId) throw forbidden('Only the sender can cancel this request.');
      return tx.friendRequest.update({ where: { id: req.id }, data: { status: 'canceled' } });
    }
    if (req.receiverId !== userId) throw forbidden('Only the recipient can respond to this request.');
    if (req.status !== 'pending') throw badRequest('This request is no longer pending.');

    if (action === 'reject') {
      return tx.friendRequest.update({ where: { id: req.id }, data: { status: 'rejected' } });
    }
    if (action === 'accept') {
      const [a, b] = orderedPair(req.senderId, req.receiverId);
      await tx.friendship.upsert({
        where: { userAId_userBId: { userAId: a, userBId: b } },
        update: {},
        create: { userAId: a, userBId: b }
      });
      const updated = await tx.friendRequest.update({ where: { id: req.id }, data: { status: 'accepted' } });
      const accepter = await tx.user.findUnique({ where: { id: userId } });
      await createNotification(tx, {
        userId: req.senderId,
        type: 'friend_accepted',
        title: 'Friend request accepted',
        body: `${accepter?.name || 'Your friend'} accepted your request.`,
        payloadJson: { friendStudyOsId: accepter?.studyOsId }
      });
      return updated;
    }
    throw badRequest('Invalid action.');
  });
}

async function removeFriend(prisma, userId, friendId) {
  const [a, b] = orderedPair(userId, friendId);
  await prisma.friendship.deleteMany({ where: { userAId: a, userBId: b } });
  return { ok: true };
}

async function blockUser(prisma, blockerId, blockedId) {
  if (blockerId === blockedId) throw badRequest('You cannot block yourself.');
  const [a, b] = orderedPair(blockerId, blockedId);
  await prisma.$transaction([
    prisma.friendship.deleteMany({ where: { userAId: a, userBId: b } }),
    prisma.friendRequest.updateMany({
      where: {
        status: 'pending',
        OR: [{ senderId: blockerId, receiverId: blockedId }, { senderId: blockedId, receiverId: blockerId }]
      },
      data: { status: 'canceled' }
    }),
    prisma.blockedUser.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      update: {},
      create: { blockerId, blockedId }
    })
  ]);
  return { ok: true };
}

async function unblockUser(prisma, blockerId, blockedId) {
  await prisma.blockedUser.deleteMany({ where: { blockerId, blockedId } });
  return { ok: true };
}

// Public / friend profile strictly filtered through PrivacySettings
async function getPublicProfile(prisma, viewerId, targetIdentifier) {
  const target = await prisma.user.findFirst({
    where: {
      OR: [
        { studyOsId: String(targetIdentifier).toUpperCase() },
        { username: String(targetIdentifier).replace(/^@+/, '').toLowerCase() },
        { id: String(targetIdentifier) }
      ]
    },
    include: { profile: true, privacySettings: true, badges: { include: { badge: true } } }
  });
  if (!target) throw notFound('User not found.');
  if (viewerId !== target.id && await isBlockedBetween(prisma, viewerId, target.id)) {
    throw forbidden('This profile is not available.');
  }

  const isSelf = viewerId === target.id;
  const isFriend = isSelf || await areFriends(prisma, viewerId, target.id);
  const privacy = target.privacySettings || {
    profileVisibility: 'friends',
    showStudyHours: true,
    showDailyGoals: true,
    showSubjectBreakdown: false,
    showHabits: false,
    showActivityTimeline: false,
    showCurrentTimer: true,
    showExamTargets: true,
    showXpLevel: true
  };

  if (!isSelf && privacy.profileVisibility === 'private') {
    throw forbidden('This profile is private.');
  }
  if (!isSelf && privacy.profileVisibility === 'friends' && !isFriend) {
    return {
      studyOsId: target.studyOsId,
      username: target.username,
      displayName: target.profile?.displayName || target.name,
      avatarUrl: target.profile?.avatarUrl || '',
      avatarFrame: target.profile?.avatarFrame || '',
      bio: target.profile?.bio || '',
      isFriend: false,
      limited: true
    };
  }

  const ws = await prisma.studentWorkspace.findFirst({ where: { userId: target.id }, orderBy: { createdAt: 'asc' } });
  const today = toLocalYMD(new Date(), target.timezone || 'Asia/Kolkata');

  const base = {
    studyOsId: target.studyOsId,
    username: target.username,
    displayName: target.profile?.displayName || target.name,
    avatarUrl: target.profile?.avatarUrl || '',
    avatarFrame: target.profile?.avatarFrame || '',
    bio: target.profile?.bio || '',
    isOnline: target.isOnline,
    isFriend,
    isSelf,
    badges: target.badges.map(b => b.badge),
    activity: {}
  };

  if (privacy.showExamTargets || isSelf) {
    base.examTrackIds = target.profile?.examTrackIds || [];
    base.targetYear = target.profile?.targetYear || '2027';
  }

  if (ws) {
    const [sessions, breaks, activeTimer, completions, habits, habitLogs, subjects] = await Promise.all([
      prisma.studySession.findMany({ where: { workspaceId: ws.id, localDate: today }, include: { subject: true }, orderBy: { createdAt: 'asc' } }),
      prisma.studyBreakLog.findMany({ where: { workspaceId: ws.id, localDate: today } }),
      prisma.timerSession.findFirst({ where: { workspaceId: ws.id, status: { in: ['active', 'paused'] } }, include: { subject: true } }),
      prisma.dailyCompletion.findMany({ where: { workspaceId: ws.id, localDate: today } }),
      prisma.habit.findMany({ where: { workspaceId: ws.id, archived: false, ...(isSelf ? {} : { isSharedPublic: true }) } }),
      prisma.habitLog.findMany({ where: { workspaceId: ws.id, localDate: today } }),
      prisma.subject.findMany({ where: { workspaceId: ws.id, archived: false } })
    ]);

    const todayStudyMin = sessions.reduce((a, b) => a + b.minutes, 0);
    const trackedBreakMin = breaks.reduce((a, b) => a + b.minutes, 0);
    const goalMin = Math.round((ws.dailyGoalHours || 6) * 60);

    if (privacy.showStudyHours || isSelf) {
      base.activity.todayStudyMinutes = todayStudyMin;
      base.activity.trackedBreakMinutes = trackedBreakMin; // Honest: only tracked breaks!
      const streak = await computeStreak(prisma, ws.id, target.timezone);
      base.activity.streak = streak.current;
    }
    if (privacy.showDailyGoals || isSelf) {
      base.activity.dailyGoalMinutes = goalMin;
      base.activity.goalProgressPct = Math.min(100, Math.round((todayStudyMin / Math.max(1, goalMin)) * 100));
      base.activity.tasksCompleted = completions.filter(c => c.completed).length;
      base.activity.tasksTotal = subjects.length;
    }
    if (privacy.showSubjectBreakdown || isSelf) {
      const bySub = {};
      for (const s of sessions) {
        const name = s.subject?.name || 'General';
        bySub[name] = (bySub[name] || 0) + s.minutes;
      }
      base.activity.subjectBreakdown = bySub;
    }
    if (privacy.showHabits || isSelf) {
      base.activity.habits = habits.map(h => {
        const log = habitLogs.find(l => l.habitId === h.id);
        return { name: h.name, target: h.target, unit: h.unit, value: log?.value || 0, done: (log?.value || 0) >= h.target };
      });
    }
    if (privacy.showActivityTimeline || isSelf) {
      base.activity.timeline = sessions.map(s => ({
        time: s.createdAt,
        subject: s.subject?.name || 'Study',
        activity: s.activity,
        minutes: s.minutes
      }));
    }
    if ((privacy.showCurrentTimer || isSelf) && activeTimer) {
      base.activity.currentTimer = {
        status: activeTimer.status,
        phase: activeTimer.phase,
        subject: activeTimer.subject?.name || '',
        startedAt: activeTimer.lastResumedAt || activeTimer.startedAt,
        accumulatedSec: activeTimer.accumulatedSec
      };
    }
    if (privacy.showXpLevel || isSelf) {
      const xp = await getXpSummary(prisma, ws.id, ws.xpPerLevel);
      base.xp = xp;
    }
  }

  return base;
}

module.exports = {
  isBlockedBetween,
  areFriends,
  createNotification,
  searchUsers,
  sendFriendRequest,
  respondFriendRequest,
  removeFriend,
  blockUser,
  unblockUser,
  getPublicProfile
};
