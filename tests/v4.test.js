// StudyOS v4 Automated Integration Tests (Node 22 built-in test runner)
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { generateStudyOsId, normalizeUsername, isValidUsername, orderedPair } = require('../backend/src/utils/id');
const { THEME_PRESETS } = require('../backend/src/utils/themes');
const { STICKER_PACKS } = require('../backend/src/utils/stickers');
const googleAuth = require('../backend/src/services/googleAuthService');
const social = require('../backend/src/services/socialService');
const roomService = require('../backend/src/services/roomService');
const msgService = require('../backend/src/services/messagingService');
const { claimEventReward } = require('../backend/src/services/eventsService');

function createV4MockPrisma() {
  const models = [
    'user', 'oAuthAccount', 'userProfile', 'privacySettings', 'userSettings', 'rankingPreference',
    'theme', 'userTheme', 'studentWorkspace', 'studentSettings', 'focusTimerSettings', 'subject',
    'chapter', 'studySession', 'studyBreakLog', 'dailyCompletion', 'timerSession', 'milestone',
    'habit', 'habitLog', 'xpLedger', 'streakFreeze', 'friendRequest', 'friendship', 'blockedUser',
    'studyRoom', 'roomMember', 'roomInvitation', 'conversation', 'conversationMember',
    'message', 'messageReaction', 'sticker', 'userRecentSticker', 'notification',
    'event', 'eventParticipation', 'badge', 'userBadge', 'adminAuditLog'
  ];
  const db = Object.fromEntries(models.map(m => [m, []]));
  let seq = 1;
  const nextId = (p) => `${p}_${seq++}`;

  function match(row, where = {}) {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR') { if (!v.some(sub => match(row, sub))) return false; continue; }
      if (k === 'AND') { if (!v.every(sub => match(row, sub))) return false; continue; }
      if (k === 'provider_providerAccountId') {
        if (row.provider !== v.provider || row.providerAccountId !== v.providerAccountId) return false;
      } else if (k === 'userAId_userBId') {
        if (row.userAId !== v.userAId || row.userBId !== v.userBId) return false;
      } else if (k === 'blockerId_blockedId') {
        if (row.blockerId !== v.blockerId || row.blockedId !== v.blockedId) return false;
      } else if (k === 'roomId_userId') {
        if (row.roomId !== v.roomId || row.userId !== v.userId) return false;
      } else if (k === 'roomId_inviteeId') {
        if (row.roomId !== v.roomId || row.inviteeId !== v.inviteeId) return false;
      } else if (k === 'messageId_userId_emoji') {
        if (row.messageId !== v.messageId || row.userId !== v.userId || row.emoji !== v.emoji) return false;
      } else if (k === 'eventId_userId') {
        if (row.eventId !== v.eventId || row.userId !== v.userId) return false;
      } else if (k === 'userId_badgeId') {
        if (row.userId !== v.userId || row.badgeId !== v.badgeId) return false;
      } else if (k === 'userId_stickerId') {
        if (row.userId !== v.userId || row.stickerId !== v.stickerId) return false;
      } else if (k === 'members' && v.some) {
        const mems = db.conversationMember.filter(m => m.conversationId === row.id);
        if (!mems.some(m => match(m, v.some))) return false;
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v.not !== undefined && row[k] === v.not) return false;
        if (v.in && !v.in.includes(row[k])) return false;
        if (v.gte !== undefined && !(row[k] >= v.gte)) return false;
        if (v.lte !== undefined && !(row[k] <= v.lte)) return false;
        if (v.contains && !String(row[k] || '').includes(v.contains)) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function hydrate(name, row, include) {
    if (!row || !include) return row;
    const out = { ...row };
    if (name === 'oAuthAccount' && include.user) out.user = db.user.find(u => u.id === row.userId) || null;
    if (name === 'user') {
      if (include.profile) out.profile = db.userProfile.find(p => p.userId === row.id) || null;
      if (include.privacySettings) out.privacySettings = db.privacySettings.find(p => p.userId === row.id) || null;
      if (include.badges) out.badges = db.userBadge.filter(b => b.userId === row.id).map(ub => ({ ...ub, badge: db.badge.find(b => b.id === ub.badgeId) }));
    }
    if (name === 'studyRoom' && include.members) out.members = db.roomMember.filter(m => m.roomId === row.id);
    if (name === 'conversation' && include.members) out.members = db.conversationMember.filter(m => m.conversationId === row.id);
    if (name === 'studySession' && include.subject) out.subject = db.subject.find(s => s.id === row.subjectId) || null;
    if (name === 'timerSession' && include.subject) out.subject = db.subject.find(s => s.id === row.subjectId) || null;
    if (name === 'message') {
      if (include.sender) out.sender = db.user.find(u => u.id === row.senderId) || null;
      if (include.sticker) out.sticker = db.sticker.find(s => s.id === row.stickerId) || null;
      if (include.reactions) out.reactions = db.messageReaction.filter(r => r.messageId === row.id);
    }
    return out;
  }

  const client = { _db: db, $transaction: async (ops) => (typeof ops === 'function' ? ops(client) : Promise.all(ops)) };
  for (const name of models) {
    client[name] = {
      async findUnique({ where, include }) { return hydrate(name, db[name].find(r => match(r, where)) || null, include); },
      async findFirst({ where, include }) { return hydrate(name, db[name].find(r => match(r, where)) || null, include); },
      async findMany({ where, include } = {}) { return (where ? db[name].filter(r => match(r, where)) : [...db[name]]).map(r => hydrate(name, r, include)); },
      async count({ where } = {}) { return where ? db[name].filter(r => match(r, where)).length : db[name].length; },
      async create({ data, include }) {
        const row = { id: nextId(name), createdAt: new Date(), ...data };
        db[name].push(row);
        return hydrate(name, row, include);
      },
      async update({ where, data }) {
        const row = db[name].find(r => match(r, where));
        if (!row) throw new Error(`${name} not found`);
        Object.assign(row, data);
        return row;
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const r of db[name]) { if (match(r, where)) { Object.assign(r, data); count++; } }
        return { count };
      },
      async delete({ where }) {
        const idx = db[name].findIndex(r => match(r, where));
        if (idx === -1) throw new Error(`${name} not found`);
        return db[name].splice(idx, 1)[0];
      },
      async deleteMany({ where }) {
        const before = db[name].length;
        db[name] = db[name].filter(r => !match(r, where));
        return { count: before - db[name].length };
      },
      async upsert({ where, update, create }) {
        const row = db[name].find(r => match(r, where));
        if (row) { Object.assign(row, update); return row; }
        const created = { id: nextId(name), createdAt: new Date(), ...create };
        db[name].push(created);
        return created;
      }
    };
  }
  return client;
}

describe('StudyOS v4 Identity, Multi-Exam Onboarding & Assets', () => {
  it('generates valid public StudyOS IDs and usernames', () => {
    const id = generateStudyOsId();
    assert.match(id, /^SOS-[A-Z0-9]{6}$/);
    assert.equal(normalizeUsername('@Study_Master!'), 'study_master');
    assert.equal(isValidUsername('study_master'), true);
    assert.equal(isValidUsername('a'), false);
    assert.deepEqual(orderedPair('u2', 'u1'), ['u1', 'u2']);
  });

  it('ships 18 original theme presets and 5 original SVG sticker packs (20 stickers)', () => {
    assert.equal(THEME_PRESETS.length, 18);
    assert.ok(THEME_PRESETS.some(t => t.slug === 'arc-reactor'));
    assert.ok(THEME_PRESETS.some(t => t.slug === 'amoled-black'));
    assert.equal(STICKER_PACKS.length, 5);
    const totalStickers = STICKER_PACKS.reduce((sum, p) => sum + p.stickers.length, 0);
    assert.equal(totalStickers, 20);
    assert.ok(STICKER_PACKS[0].stickers[0].svg.startsWith('<svg'));
  });

  it('creates isolated Google accounts with distinct multi-exam syllabuses (JEE P2 + NATA vs NEET)', async () => {
    const prisma = createV4MockPrisma();
    const { user: a, isNew: newA } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'g_a', email: 'a@example.com', name: 'Aarav' });
    const { user: b, isNew: newB } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'g_b', email: 'b@example.com', name: 'Diya' });
    assert.equal(newA, true);
    assert.equal(newB, true);
    assert.notEqual(a.studyOsId, b.studyOsId);

    // Repeating Google login returns SAME account
    const { user: aAgain, isNew: isNewAgain } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'g_a', email: 'a@example.com', name: 'Aarav' });
    assert.equal(isNewAgain, false);
    assert.equal(aAgain.id, a.id);

    await googleAuth.completeOnboarding(prisma, { userId: a.id, displayName: 'Aarav', username: 'aarav_arch', examTrackIds: ['jee_barch'], targetYear: '2027' });
    await googleAuth.completeOnboarding(prisma, { userId: b.id, displayName: 'Diya', username: 'diya_neet', examTrackIds: ['neet'], targetYear: '2027' });

    const wsA = prisma._db.studentWorkspace.find(w => w.userId === a.id);
    const wsB = prisma._db.studentWorkspace.find(w => w.userId === b.id);
    assert.ok(wsA && wsB && wsA.id !== wsB.id);

    const subsB = prisma._db.subject.filter(s => s.workspaceId === wsB.id).map(s => s.slug);
    assert.ok(subsB.includes('botany') && subsB.includes('zoology'));
  });
});

describe('Friends, Privacy Controls, Blocking & Friend Activity Dashboard', () => {
  let prisma, a, b;
  beforeEach(async () => {
    prisma = createV4MockPrisma();
    ({ user: a } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'g_1', email: 'a@x.com', name: 'Aarav' }));
    ({ user: b } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'g_2', email: 'b@x.com', name: 'Diya' }));
    await googleAuth.completeOnboarding(prisma, { userId: a.id, displayName: 'Aarav', username: 'aarav', examTrackIds: ['jee_barch'] });
    await googleAuth.completeOnboarding(prisma, { userId: b.id, displayName: 'Diya', username: 'diya', examTrackIds: ['neet'] });
  });

  it('enforces mutual friendship, privacy filters, and honest study vs tracked break metrics', async () => {
    // Non-friend cannot DM
    await assert.rejects(() => msgService.getOrCreateDirectConversation(prisma, a.id, b.id), /only message friends/);

    // Friend request & accept
    const req = await social.sendFriendRequest(prisma, a.id, b.studyOsId);
    await assert.rejects(() => social.sendFriendRequest(prisma, a.id, b.studyOsId), /pending friend request/);
    await social.respondFriendRequest(prisma, b.id, req.id, 'accept');
    assert.equal(await social.areFriends(prisma, a.id, b.id), true);

    // Add study + tracked break for B, keep subject breakdown private
    const wsB = prisma._db.studentWorkspace.find(w => w.userId === b.id);
    const today = require('../backend/src/utils/dates').toLocalYMD(new Date(), 'Asia/Kolkata');
    await prisma.studySession.create({ data: { workspaceId: wsB.id, localDate: today, minutes: 120, activity: 'Practice', questions: 20, correct: 16 } });
    await prisma.studyBreakLog.create({ data: { workspaceId: wsB.id, localDate: today, minutes: 25, kind: 'break' } });

    const prof = await social.getPublicProfile(prisma, a.id, b.username);
    assert.equal(prof.activity.todayStudyMinutes, 120);
    assert.equal(prof.activity.trackedBreakMinutes, 25);
    assert.equal(prof.activity.subjectBreakdown, undefined); // Hidden by default privacy!
    assert.equal(prof.email, undefined); // Email NEVER leaked!

    // Block stops DMs and profile view
    await social.blockUser(prisma, b.id, a.id);
    await assert.rejects(() => msgService.getOrCreateDirectConversation(prisma, a.id, b.id), /blocked/);
    await assert.rejects(() => social.getPublicProfile(prisma, a.id, b.username), /not available/);
  });
});

describe('Study Rooms, RBAC, Chat, Stickers & Verified Event Rewards', () => {
  it('supports private room invitations, synced timers, messages, reactions, stickers, and idempotent event claims', async () => {
    const prisma = createV4MockPrisma();
    const { user: a } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'ga', email: 'a@z.com', name: 'Host' });
    const { user: b } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'gb', email: 'b@z.com', name: 'Guest' });
    const { user: c } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'gc', email: 'c@z.com', name: 'Stranger' });
    await googleAuth.completeOnboarding(prisma, { userId: a.id, displayName: 'Host', username: 'host1', examTrackIds: ['jee_barch'] });
    await googleAuth.completeOnboarding(prisma, { userId: b.id, displayName: 'Guest', username: 'guest1', examTrackIds: ['neet'] });

    const room = await roomService.createRoom(prisma, { ownerId: a.id, name: 'JEE & NEET Grind', visibility: 'private', inviteOnly: true, maxParticipants: 4 });
    // Stranger cannot join private room
    await assert.rejects(() => roomService.joinRoom(prisma, { roomId: room.id, userId: c.id }), /private/);

    // Invite & join
    await roomService.inviteToRoom(prisma, { roomId: room.id, inviterId: a.id, inviteeId: b.id });
    await roomService.joinRoom(prisma, { roomId: room.id, userId: b.id });

    // Live timer sync
    const synced = await roomService.syncRoomMemberTimer(prisma, { userId: b.id, roomId: room.id, timerStatus: 'studying', currentSubject: 'Biology', accumulatedSec: 600, timerStartedAt: new Date() });
    assert.equal(synced.timerStatus, 'studying');
    assert.equal(synced.currentSubject, 'Biology');

    // Sticker & message + pin RBAC
    const st = await prisma.sticker.create({ data: { packId: 'p1', slug: 'locked-in', label: 'LOCKED IN', svgContent: '<svg/>' } });
    const msg = await msgService.sendMessage(prisma, { senderId: b.id, roomId: room.id, body: 'Let’s grind!', stickerId: st.id });
    assert.equal(msg.stickerId, st.id);
    await assert.rejects(() => msgService.pinMessage(prisma, { messageId: msg.id, userId: b.id, pinned: true }), /Only owner or moderators/);
    const pinned = await msgService.pinMessage(prisma, { messageId: msg.id, userId: a.id, pinned: true });
    assert.equal(pinned.pinned, true);

    const react = await msgService.toggleReaction(prisma, { messageId: msg.id, userId: a.id, emoji: '🔥' });
    assert.equal(react.action, 'added');

    // Verified Event Reward claim + duplicate claim blocked
    const ev = await prisma.event.create({
      data: { slug: '8h', name: '8-Hour Challenge', startAt: new Date(Date.now() - 86400000), endAt: new Date(Date.now() + 86400000), metric: 'study_minutes', targetValue: 60, rewardXp: 500, active: true }
    });
    const wsA = prisma._db.studentWorkspace.find(w => w.userId === a.id);
    const today = require('../backend/src/utils/dates').toLocalYMD(new Date(), 'Asia/Kolkata');
    await prisma.studySession.create({ data: { workspaceId: wsA.id, localDate: today, minutes: 90 } });

    const claim = await claimEventReward(prisma, { eventId: ev.id, userId: a.id });
    assert.equal(claim.rewardXp, 500);
    await assert.rejects(() => claimEventReward(prisma, { eventId: ev.id, userId: a.id }), /already claimed/);
  });

  it('isolates saved laps inside a shared room to each owner with zero duplicate time or XP', async () => {
    const timerService = require('../backend/src/services/timerService');
    const prisma = createV4MockPrisma();
    // Add timerLap model dynamically for this test
    prisma._db.timerLap = [];
    prisma.timerLap = {
      async findUnique({ where }) { return prisma._db.timerLap.find(r => r.id === where.id || r.idempotencyKey === where.idempotencyKey) || null; },
      async findFirst({ where }) { return prisma._db.timerLap.find(r => r.id === where.id && r.workspaceId === where.workspaceId) || null; },
      async create({ data }) { const r = { id: `lap_${prisma._db.timerLap.length + 1}`, createdAt: new Date(), ...data }; prisma._db.timerLap.push(r); return r; },
      async update({ where, data }) { const r = prisma._db.timerLap.find(x => x.id === where.id); Object.assign(r, data); return r; }
    };
    // Patch timerSession lookup to include empty laps array and workspaceId_clientId matching
    const origFindUnique = prisma.timerSession.findUnique;
    prisma.timerSession.findUnique = async ({ where }) => {
      if (where.workspaceId_clientId) {
        return prisma._db.timerSession.find(t => t.workspaceId === where.workspaceId_clientId.workspaceId && t.clientId === where.workspaceId_clientId.clientId) || null;
      }
      return origFindUnique({ where });
    };
    const origFindFirst = prisma.timerSession.findFirst;
    prisma.timerSession.findFirst = async ({ where, include }) => {
      const found = await origFindFirst({ where });
      if (found && include?.laps) return { ...found, laps: prisma._db.timerLap.filter(l => l.timerSessionId === found.id) };
      return found;
    };
    prisma.studySession.findUnique = async ({ where }) => prisma._db.studySession.find(s => s.timerLapId === where.timerLapId) || null;
    prisma.dailyCompletion.upsert = async ({ where, update, create }) => {
      const k = where.workspaceId_subjectId_localDate;
      const ex = prisma._db.dailyCompletion.find(c => c.workspaceId === k.workspaceId && c.subjectId === k.subjectId && c.localDate === k.localDate);
      if (ex) { Object.assign(ex, update); return ex; }
      const row = { id: `dc_${prisma._db.dailyCompletion.length + 1}`, ...create };
      prisma._db.dailyCompletion.push(row);
      return row;
    };

    const { user: a } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'la', email: 'la@z.com', name: 'Aarav' });
    const { user: b } = await googleAuth.findOrCreateGoogleUser(prisma, { providerAccountId: 'lb', email: 'lb@z.com', name: 'Diya' });
    await googleAuth.completeOnboarding(prisma, { userId: a.id, displayName: 'Aarav', username: 'aarav_l', examTrackIds: ['jee_barch'] });
    await googleAuth.completeOnboarding(prisma, { userId: b.id, displayName: 'Diya', username: 'diya_l', examTrackIds: ['neet'] });

    const wsA = prisma._db.studentWorkspace.find(w => w.userId === a.id);
    const wsB = prisma._db.studentWorkspace.find(w => w.userId === b.id);
    const subA = prisma._db.subject.find(s => s.workspaceId === wsA.id);
    const subB = prisma._db.subject.find(s => s.workspaceId === wsB.id);

    const room = await roomService.createRoom(prisma, { ownerId: a.id, name: 'Focus Room', visibility: 'private' });
    await roomService.inviteToRoom(prisma, { roomId: room.id, inviterId: a.id, inviteeId: b.id });
    await roomService.joinRoom(prisma, { roomId: room.id, userId: b.id });

    // Both start personal timers linked to the same roomId
    const tA = (await timerService.startTimer(prisma, { workspaceId: wsA.id, clientId: 'cA', roomId: room.id, mode: 'stopwatch', subjectId: subA.id })).timer;
    const tB = (await timerService.startTimer(prisma, { workspaceId: wsB.id, clientId: 'cB', roomId: room.id, mode: 'stopwatch', subjectId: subB.id })).timer;
    assert.equal(tA.roomId, room.id);
    assert.equal(tB.roomId, room.id);

    // Backdate startedAt/lastResumedAt so lap captures 45m for A and 30m for B
    prisma._db.timerSession.find(t => t.id === tA.id).lastResumedAt = new Date(Date.now() - 45 * 60000);
    prisma._db.timerSession.find(t => t.id === tB.id).lastResumedAt = new Date(Date.now() - 30 * 60000);

    const lapA = (await timerService.createLap(prisma, { workspaceId: wsA.id, timerId: tA.id, idempotencyKey: 'idem_a_1', subjectId: subA.id })).lap;
    const lapB = (await timerService.createLap(prisma, { workspaceId: wsB.id, timerId: tB.id, idempotencyKey: 'idem_b_1', subjectId: subB.id })).lap;

    // Cross-workspace save attempt must fail
    await assert.rejects(() => timerService.saveLap(prisma, { workspaceId: wsB.id, lapId: lapA.id, payload: {} }), /not found/);

    // Save A's lap twice — must deduplicate XP & minutes
    const save1 = await timerService.saveLap(prisma, { workspaceId: wsA.id, lapId: lapA.id, payload: { subjectId: subA.id, activity: 'Practice', questions: 10, correct: 8 } });
    const save2 = await timerService.saveLap(prisma, { workspaceId: wsA.id, lapId: lapA.id, payload: { subjectId: subA.id, activity: 'Practice', questions: 10, correct: 8 } });
    assert.equal(save1.deduplicated, false);
    assert.equal(save2.deduplicated, true);

    await timerService.saveLap(prisma, { workspaceId: wsB.id, lapId: lapB.id, payload: { subjectId: subB.id, activity: 'Lecture' } });

    const sessA = prisma._db.studySession.filter(s => s.workspaceId === wsA.id);
    const sessB = prisma._db.studySession.filter(s => s.workspaceId === wsB.id);
    assert.equal(sessA.length, 1);
    assert.equal(sessB.length, 1);
    assert.equal(sessA[0].minutes, 45);
    assert.equal(sessB[0].minutes, 30);
    assert.equal(prisma._db.xpLedger.filter(x => x.workspaceId === wsA.id).length, 1);
    assert.equal(prisma._db.xpLedger.filter(x => x.workspaceId === wsB.id).length, 1);
  });
});
