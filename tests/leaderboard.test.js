// StudyOS v4 Leaderboard Unit Tests (in-memory mocks — NOT real PostgreSQL)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { getLeaderboard, assignCompetitionRanks } = require('../backend/src/services/leaderboardService');
const { toLocalYMD, addDaysYMD } = require('../backend/src/utils/dates');

function createLbMockPrisma() {
  const db = {
    user: [],
    userProfile: [],
    privacySettings: [],
    rankingPreference: [],
    studentWorkspace: [],
    studySession: [],
    xpLedger: [],
    streakFreeze: [],
    friendship: [],
    blockedUser: []
  };

  function match(row, where = {}) {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR') { if (!v.some(sub => match(row, sub))) return false; continue; }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v.in && !v.in.includes(row[k])) return false;
        if (v.gte !== undefined && !(row[k] >= v.gte)) return false;
        if (v.lte !== undefined && !(row[k] <= v.lte)) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function hydrate(model, row, include) {
    if (!row || !include) return row;
    const out = { ...row };
    if (model === 'user') {
      if (include.profile) out.profile = db.userProfile.find(p => p.userId === row.id) || null;
      if (include.privacySettings) out.privacySettings = db.privacySettings.find(p => p.userId === row.id) || null;
      if (include.rankingPreference) out.rankingPreference = db.rankingPreference.find(p => p.userId === row.id) || null;
    }
    return out;
  }

  const client = { _db: db };
  for (const m of Object.keys(db)) {
    client[m] = {
      async findUnique({ where, include } = {}) {
        return hydrate(m, db[m].find(r => match(r, where)) || null, include);
      },
      async findFirst({ where, include } = {}) {
        return hydrate(m, db[m].find(r => match(r, where)) || null, include);
      },
      async findMany({ where, include } = {}) {
        return (where ? db[m].filter(r => match(r, where)) : [...db[m]]).map(r => hydrate(m, r, include));
      }
    };
  }
  return client;
}

function seedUser(prisma, { id, studyOsId, username, name, tracks = ['jee_barch'], pref = {}, privacy = {}, sessions = [], xp = [] }) {
  prisma._db.user.push({ id, studyOsId, username, name, email: `${id}@private.test`, passwordHash: 'secret', timezone: 'Asia/Kolkata' });
  prisma._db.userProfile.push({ userId: id, displayName: name, examTrackIds: tracks, avatarUrl: '', avatarFrame: '' });
  prisma._db.rankingPreference.push({ userId: id, optInGlobal: false, optInFriend: true, optInExam: false, ...pref });
  prisma._db.privacySettings.push({ userId: id, profileVisibility: 'public', showStudyHours: true, showXpLevel: true, showExamTargets: true, ...privacy });
  const wsId = `ws_${id}`;
  prisma._db.studentWorkspace.push({ id: wsId, userId: id, xpPerLevel: 500, createdAt: new Date() });
  for (const s of sessions) prisma._db.studySession.push({ workspaceId: wsId, ...s });
  for (const x of xp) prisma._db.xpLedger.push({ workspaceId: wsId, ...x });
}

describe('Leaderboard Ranking Rules, Ties, Opt-Out & Privacy Isolation (MOCK)', () => {
  it('assigns standard competition ranks (1, 1, 3) with deterministic tie-breaking', () => {
    const ranked = assignCompetitionRanks([
      { studyOsId: 'SOS-000003', value: 120 },
      { studyOsId: 'SOS-000002', value: 200 },
      { studyOsId: 'SOS-000001', value: 200 },
      { studyOsId: 'SOS-000004', value: 90 }
    ]);
    assert.deepEqual(
      ranked.map(r => ({ id: r.studyOsId, rank: r.rank, value: r.value })),
      [
        { id: 'SOS-000001', rank: 1, value: 200 },
        { id: 'SOS-000002', rank: 1, value: 200 },
        { id: 'SOS-000003', rank: 3, value: 120 },
        { id: 'SOS-000004', rank: 4, value: 90 }
      ]
    );
  });

  it('orders weekly study minutes, respects opt-out and privacy, and never exposes emails or internal IDs', async () => {
    const prisma = createLbMockPrisma();
    const today = toLocalYMD(new Date(), 'Asia/Kolkata');
    const twoDaysAgo = addDaysYMD(today, -2);
    const twentyDaysAgo = addDaysYMD(today, -20);

    seedUser(prisma, {
      id: 'uA', studyOsId: 'SOS-AAAAAA', username: 'aarav', name: 'Aarav',
      pref: { optInGlobal: true, optInFriend: true, optInExam: true },
      sessions: [
        { localDate: today, minutes: 120 },
        { localDate: twentyDaysAgo, minutes: 180 } // counted in monthly, NOT weekly
      ],
      xp: [{ xp: 300 }, { xp: -50 }]
    });
    seedUser(prisma, {
      id: 'uB', studyOsId: 'SOS-BBBBBB', username: 'diya', name: 'Diya', tracks: ['neet'],
      pref: { optInGlobal: true, optInFriend: true, optInExam: true },
      sessions: [{ localDate: twoDaysAgo, minutes: 120 }], // ties with Aarav on weekly!
      xp: [{ xp: 500 }]
    });
    seedUser(prisma, {
      id: 'uOptOut', studyOsId: 'SOS-CCCCCC', username: 'hidden_opt', name: 'Opted Out',
      pref: { optInGlobal: false, optInFriend: false, optInExam: false },
      sessions: [{ localDate: today, minutes: 999 }]
    });
    seedUser(prisma, {
      id: 'uPriv', studyOsId: 'SOS-DDDDDD', username: 'hidden_priv', name: 'Private Profile',
      pref: { optInGlobal: true, optInFriend: true, optInExam: true },
      privacy: { profileVisibility: 'private', showStudyHours: true, showXpLevel: true },
      sessions: [{ localDate: today, minutes: 888 }]
    });
    seedUser(prisma, {
      id: 'uNoHours', studyOsId: 'SOS-EEEEEE', username: 'no_hours', name: 'Hours Hidden',
      pref: { optInGlobal: true, optInFriend: true, optInExam: true },
      privacy: { profileVisibility: 'public', showStudyHours: false, showXpLevel: true },
      sessions: [{ localDate: today, minutes: 777 }],
      xp: [{ xp: 400 }]
    });
    seedUser(prisma, {
      id: 'uBlocked', studyOsId: 'SOS-FFFFFF', username: 'blocked', name: 'Blocked User',
      pref: { optInGlobal: true, optInFriend: true, optInExam: true },
      sessions: [{ localDate: today, minutes: 666 }]
    });
    prisma._db.blockedUser.push({ blockerId: 'uA', blockedId: 'uBlocked' });

    // Weekly global: only Aarav & Diya (tied at 120m -> both #1)
    const weekly = await getLeaderboard(prisma, { viewerId: 'uA', scope: 'global', metric: 'weekly' });
    assert.equal(weekly.entries.length, 2);
    assert.equal(weekly.entries[0].rank, 1);
    assert.equal(weekly.entries[1].rank, 1);
    assert.equal(weekly.entries[0].value, 120);
    assert.equal(weekly.entries[0].email, undefined);
    assert.equal(weekly.entries[0].passwordHash, undefined);
    assert.equal(weekly.entries[0].id, undefined);

    // Monthly global: Aarav leads (300m vs 120m)
    const monthly = await getLeaderboard(prisma, { viewerId: 'uA', scope: 'global', metric: 'monthly' });
    assert.equal(monthly.entries[0].studyOsId, 'SOS-AAAAAA');
    assert.equal(monthly.entries[0].value, 300);

    // Lifetime XP global: includes uNoHours (showXpLevel=true), excludes uOptOut, uPriv, uBlocked
    const xpBoard = await getLeaderboard(prisma, { viewerId: 'uA', scope: 'global', metric: 'xp' });
    assert.deepEqual(
      xpBoard.entries.map(e => ({ id: e.studyOsId, rank: e.rank, value: e.value })),
      [
        { id: 'SOS-BBBBBB', rank: 1, value: 500 },
        { id: 'SOS-EEEEEE', rank: 2, value: 400 },
        { id: 'SOS-AAAAAA', rank: 3, value: 300 } // lifetime earned, spending -50 doesn't penalize rank
      ]
    );

    // Exam-specific (jee_barch): excludes Diya (neet)
    const examBoard = await getLeaderboard(prisma, { viewerId: 'uA', scope: 'exam', metric: 'weekly', examTrackId: 'jee_barch' });
    assert.deepEqual(examBoard.entries.map(e => e.studyOsId), ['SOS-AAAAAA']);
  });

  it('isolates friends leaderboard to mutual opted-in friends only', async () => {
    const prisma = createLbMockPrisma();
    const today = toLocalYMD(new Date(), 'Asia/Kolkata');
    seedUser(prisma, { id: 'u1', studyOsId: 'SOS-111111', username: 'me', name: 'Me', sessions: [{ localDate: today, minutes: 60 }] });
    seedUser(prisma, { id: 'u2', studyOsId: 'SOS-222222', username: 'friend', name: 'Friend', sessions: [{ localDate: today, minutes: 90 }] });
    seedUser(prisma, { id: 'u3', studyOsId: 'SOS-333333', username: 'stranger', name: 'Stranger', sessions: [{ localDate: today, minutes: 300 }] });
    prisma._db.friendship.push({ userAId: 'u1', userBId: 'u2' });

    const board = await getLeaderboard(prisma, { viewerId: 'u1', scope: 'friends', metric: 'weekly' });
    assert.deepEqual(board.entries.map(e => e.studyOsId), ['SOS-222222', 'SOS-111111']);
  });
});
