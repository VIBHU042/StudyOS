// Opt-in Leaderboard Service using existing RankingPreference, PrivacySettings, XpLedger, StudySession & computeStreak
// Zero invented scoring rules — ranks strictly by existing verified metrics.
const { toLocalYMD, addDaysYMD } = require('../utils/dates');
const { getXpSummary, computeStreak } = require('./gamificationService');

const VALID_SCOPES = new Set(['friends', 'global', 'exam']);
const VALID_METRICS = new Set(['weekly', 'monthly', 'xp', 'consistency']);

function assignCompetitionRanks(rows) {
  const sorted = [...rows].sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return String(a.studyOsId || '').localeCompare(String(b.studyOsId || ''));
  });
  let lastVal = null;
  let lastRank = 0;
  return sorted.map((row, idx) => {
    const rank = lastVal !== null && row.value === lastVal ? lastRank : idx + 1;
    lastVal = row.value;
    lastRank = rank;
    return { ...row, rank };
  });
}

async function getLeaderboard(prisma, { viewerId, scope = 'friends', metric = 'weekly', examTrackId = null, limit = 50 }) {
  const cleanScope = VALID_SCOPES.has(scope) ? scope : 'friends';
  const cleanMetric = VALID_METRICS.has(metric) ? metric : 'weekly';
  const cap = Math.min(100, Math.max(1, Number(limit) || 50));

  const viewer = await prisma.user.findUnique({
    where: { id: viewerId },
    include: { profile: true, rankingPreference: true }
  });
  const viewerTracks = Array.isArray(viewer?.profile?.examTrackIds) ? viewer.profile.examTrackIds : [];
  const targetTrack = cleanScope === 'exam' ? (examTrackId || viewerTracks[0] || null) : null;

  // Determine mutual friends and blocked users for isolation & privacy
  const [friendships, blocks] = await Promise.all([
    prisma.friendship.findMany({ where: { OR: [{ userAId: viewerId }, { userBId: viewerId }] } }),
    prisma.blockedUser.findMany({ where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] } })
  ]);
  const friendIds = new Set(friendships.map(f => (f.userAId === viewerId ? f.userBId : f.userAId)));
  const blockedIds = new Set(blocks.map(b => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));

  // Candidate users (strictly isolated from blocked users)
  let candidates = [];
  if (cleanScope === 'friends') {
    const allowedIds = [viewerId, ...[...friendIds].filter(id => !blockedIds.has(id))];
    candidates = await prisma.user.findMany({
      where: { id: { in: allowedIds } },
      include: { profile: true, privacySettings: true, rankingPreference: true }
    });
  } else {
    candidates = await prisma.user.findMany({
      include: { profile: true, privacySettings: true, rankingPreference: true }
    });
    candidates = candidates.filter(u => u.id === viewerId || !blockedIds.has(u.id));
  }

  const rows = [];
  for (const u of candidates) {
    const isSelf = u.id === viewerId;
    const pref = u.rankingPreference || { optInGlobal: false, optInFriend: true, optInExam: false };
    const privacy = u.privacySettings || {
      profileVisibility: 'friends',
      showStudyHours: true,
      showXpLevel: true,
      showExamTargets: true
    };

    // Strict opt-in check per scope
    if (cleanScope === 'global' && !pref.optInGlobal) continue;
    if (cleanScope === 'friends' && !pref.optInFriend) continue;
    if (cleanScope === 'exam' && !pref.optInExam) continue;

    // Strict privacy check for non-self users
    if (!isSelf) {
      if (privacy.profileVisibility === 'private') continue;
      if (cleanScope === 'global' && privacy.profileVisibility === 'friends' && !friendIds.has(u.id)) continue;
      if (cleanMetric === 'xp' && !privacy.showXpLevel) continue;
      if (['weekly', 'monthly', 'consistency'].includes(cleanMetric) && !privacy.showStudyHours) continue;
      if (cleanScope === 'exam' && !privacy.showExamTargets) continue;
    }

    const userTracks = Array.isArray(u.profile?.examTrackIds) ? u.profile.examTrackIds : [];
    if (cleanScope === 'exam') {
      if (!targetTrack || !userTracks.includes(targetTrack)) continue;
    }

    const ws = await prisma.studentWorkspace.findFirst({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } });
    if (!ws) continue;

    const tz = u.timezone || 'Asia/Kolkata';
    const today = toLocalYMD(new Date(), tz);
    let value = 0;
    let unit = 'min';

    if (cleanMetric === 'weekly' || cleanMetric === 'monthly') {
      const days = cleanMetric === 'weekly' ? 7 : 30;
      const from = addDaysYMD(today, -(days - 1));
      const sessions = await prisma.studySession.findMany({
        where: { workspaceId: ws.id, localDate: { gte: from, lte: today } }
      });
      value = sessions.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
      unit = 'min';
    } else if (cleanMetric === 'xp') {
      const xp = await getXpSummary(prisma, ws.id, ws.xpPerLevel);
      value = Number(xp.lifetime) || 0;
      unit = 'XP';
    } else if (cleanMetric === 'consistency') {
      const streak = await computeStreak(prisma, ws.id, tz);
      value = Number(streak.current) || 0;
      unit = 'days';
    }

    // Never expose email, passwordHash, Google IDs, or internal DB user IDs
    rows.push({
      studyOsId: u.studyOsId,
      username: u.username || '',
      displayName: u.profile?.displayName || u.name,
      avatarUrl: u.profile?.avatarUrl || '',
      avatarFrame: u.profile?.avatarFrame || '',
      examTrackIds: (isSelf || privacy.showExamTargets) ? userTracks : [],
      value,
      unit,
      isSelf
    });
  }

  const ranked = assignCompetitionRanks(rows).slice(0, cap);
  return {
    scope: cleanScope,
    metric: cleanMetric,
    examTrackId: targetTrack,
    viewerOptedIn: cleanScope === 'global'
      ? Boolean(viewer?.rankingPreference?.optInGlobal)
      : cleanScope === 'exam'
        ? Boolean(viewer?.rankingPreference?.optInExam)
        : Boolean(viewer?.rankingPreference?.optInFriend ?? true),
    entries: ranked
  };
}

module.exports = { getLeaderboard, assignCompetitionRanks };
