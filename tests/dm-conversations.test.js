const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { listConversationsForUser, markConversationRead, emitReadReceipt, getUnreadSummaryForUser } = require('../backend/src/services/messagingService');

function parsePrismaModelFields(schemaPath) {
  const src = fs.readFileSync(schemaPath, 'utf8');
  const models = {};
  let current = null;
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.trim();
    const modelMatch = line.match(/^model\s+(\w+)\s*\{/);
    if (modelMatch) {
      current = modelMatch[1];
      models[current] = new Set();
      continue;
    }
    if (!current) continue;
    if (line === '}') {
      current = null;
      continue;
    }
    if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
    const fieldMatch = line.match(/^(\w+)\s+/);
    if (fieldMatch) models[current].add(fieldMatch[1]);
  }
  return models;
}

function makeMockDmPrisma() {
  const t0 = new Date('2026-12-30T01:00:00Z');
  const t1 = new Date('2026-12-30T01:05:00Z');
  const t2 = new Date('2026-12-30T01:08:00Z');
  const t3 = new Date('2026-12-30T01:10:00Z');

  const userA = {
    id: 'u_a', name: 'Aarav', username: 'aarav', studyOsId: 'SOS-AAA111',
    isOnline: true, lastSeenAt: t3,
    profile: { displayName: 'Aarav', targetYear: '2027', examTrackIds: ['jee_main_adv'] },
    privacySettings: { profileVisibility: 'friends', showExamTargets: true }
  };
  const userB = {
    id: 'u_b', name: 'Bhavna', username: 'bhavna', studyOsId: 'SOS-BBB222',
    isOnline: true, lastSeenAt: t3,
    profile: { displayName: 'Bhavna', targetYear: '2027', examTrackIds: ['neet'] },
    privacySettings: { profileVisibility: 'friends', showExamTargets: false }
  };
  const userC = {
    id: 'u_c', name: 'Chetan', username: 'chetan', studyOsId: 'SOS-CCC333',
    isOnline: true, lastSeenAt: t3,
    profile: null,
    privacySettings: { profileVisibility: 'private', showExamTargets: false }
  };
  const userD = {
    id: 'u_d', name: 'Divya', username: null, studyOsId: null,
    isOnline: false, lastSeenAt: null,
    profile: null,
    privacySettings: null
  };

  const members = [
    { id: 'm1', conversationId: 'c1', userId: 'u_a', role: 'member', lastReadAt: t0, joinedAt: t0, user: userA },
    { id: 'm2', conversationId: 'c1', userId: 'u_b', role: 'member', lastReadAt: t0, joinedAt: t0, user: userB },
    { id: 'm3', conversationId: 'c2', userId: 'u_a', role: 'member', lastReadAt: t1, joinedAt: t0, user: userA },
    { id: 'm4', conversationId: 'c2', userId: 'u_c', role: 'member', lastReadAt: t0, joinedAt: t0, user: userC },
    { id: 'm5', conversationId: 'c3', userId: 'u_a', role: 'member', lastReadAt: null, joinedAt: t0, user: userA },
    { id: 'm6', conversationId: 'c3', userId: 'u_d', role: 'member', lastReadAt: null, joinedAt: t0, user: userD }
  ];

  const messages = [
    { id: 'msg1', conversationId: 'c1', senderId: 'u_b', body: 'Hey!', stickerId: null, deletedAt: null, createdAt: t1 },
    { id: 'msg2', conversationId: 'c1', senderId: 'u_b', body: 'Ready for sprint?', stickerId: null, deletedAt: null, createdAt: t2 },
    { id: 'msg3', conversationId: 'c1', senderId: 'u_a', body: 'Almost!', stickerId: null, deletedAt: null, createdAt: t3 },
    { id: 'msg4', conversationId: 'c1', senderId: 'u_b', body: 'Deleted note', stickerId: null, deletedAt: t3, createdAt: t3 }
  ];

  const conversations = [
    { id: 'c1', type: 'direct', name: '', icon: 'message', ownerId: 'u_a', createdAt: t0, updatedAt: t3 },
    { id: 'c2', type: 'direct', name: '', icon: 'message', ownerId: 'u_a', createdAt: t0, updatedAt: t1 },
    { id: 'c3', type: 'direct', name: '', icon: 'message', ownerId: 'u_a', createdAt: t0, updatedAt: t0 }
  ];

  return {
    conversation: {
      findMany: async ({ where, include }) => {
        // Guard against unknown Prisma select fields (like `privacy` instead of `privacySettings`)
        const userSelect = include?.members?.include?.user?.select;
        if (userSelect) {
          const schemaModels = parsePrismaModelFields(path.resolve(__dirname, '../prisma/schema.prisma'));
          for (const field of Object.keys(userSelect)) {
            if (!schemaModels.User.has(field)) {
              throw new Error(`PrismaClientValidationError: Unknown field \`${field}\` for select statement on model \`User\`.`);
            }
          }
        }
        return conversations
          .filter(c => members.some(m => m.conversationId === c.id && m.userId === where.members.some.userId))
          .map(c => ({
            ...c,
            members: members.filter(m => m.conversationId === c.id),
            messages: messages
              .filter(msg => msg.conversationId === c.id && !msg.deletedAt)
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 1)
          }));
      },
      findUnique: async ({ where }) => {
        const c = conversations.find(x => x.id === where.id);
        if (!c) return null;
        return { ...c, members: members.filter(m => m.conversationId === c.id) };
      }
    },
    conversationMember: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const m of members) {
          if (m.conversationId === where.conversationId && m.userId === where.userId) {
            Object.assign(m, data);
            count++;
          }
        }
        return { count };
      }
    },
    blockedUser: {
      findFirst: async () => null
    },
    message: {
      count: async ({ where }) => messages.filter(m =>
        m.conversationId === where.conversationId &&
        m.deletedAt === null &&
        m.senderId !== where.senderId.not &&
        m.createdAt > where.createdAt.gt
      ).length
    }
  };
}

describe('DM Conversations Schema Integrity, Enrichment & Read State', () => {
  it('verifies every model field and relation queried by messagingService.js exists in prisma/schema.prisma', () => {
    const models = parsePrismaModelFields(path.resolve(__dirname, '../prisma/schema.prisma'));
    const required = {
      User: ['id', 'name', 'username', 'studyOsId', 'isOnline', 'lastSeenAt', 'profile', 'privacySettings'],
      UserProfile: ['displayName', 'avatarUrl', 'avatarFrame', 'bio', 'examTrackIds', 'targetYear'],
      PrivacySettings: ['profileVisibility', 'showExamTargets', 'showStudyHours', 'showXpLevel'],
      Conversation: ['id', 'type', 'name', 'icon', 'ownerId', 'createdAt', 'updatedAt', 'members', 'messages'],
      ConversationMember: ['id', 'conversationId', 'userId', 'role', 'lastReadAt', 'joinedAt', 'user'],
      Message: ['id', 'conversationId', 'senderId', 'body', 'stickerId', 'deletedAt', 'createdAt', 'sticker'],
      Sticker: ['id', 'label']
    };
    for (const [modelName, fields] of Object.entries(required)) {
      assert.ok(models[modelName], `Missing model ${modelName} in schema.prisma`);
      for (const f of fields) {
        assert.ok(models[modelName].has(f), `Unknown field ${modelName}.${f} in schema.prisma`);
      }
    }
    // Ensure messagingService.js never selects `privacy: true` again
    const svcSrc = fs.readFileSync(path.resolve(__dirname, '../backend/src/services/messagingService.js'), 'utf8');
    assert.ok(!/\bprivacy\s*:\s*true/.test(svcSrc), 'messagingService.js must use privacySettings, not privacy');
  });

  it('enriches lastMessage, counts only unread non-deleted incoming messages, and respects privacySettings', async () => {
    const prisma = makeMockDmPrisma();
    const list = await listConversationsForUser(prisma, 'u_a');
    assert.equal(list.length, 3);

    const c1 = list.find(c => c.id === 'c1');
    assert.equal(c1.lastMessage.body, 'Almost!');
    assert.equal(c1.unreadCount, 2); // msg1 + msg2 from u_b; excludes own msg3 and deleted msg4
    assert.equal(c1.otherUser.isOnline, true);
    assert.equal(c1.otherUser.studySummary, null); // showExamTargets: false

    const c2 = list.find(c => c.id === 'c2');
    assert.equal(c2.otherUser.isOnline, false); // profileVisibility: 'private' hides online status
    assert.equal(c2.otherUser.lastSeenAt, null);
    assert.equal(c2.unreadCount, 0);

    // Null-relation edge cases: profile=null, privacySettings=null, lastReadAt=null, messages=[]
    const c3 = list.find(c => c.id === 'c3');
    assert.equal(c3.lastMessage, null);
    assert.equal(c3.unreadCount, 0);
    assert.equal(c3.otherUser.profile, null);
    assert.equal(c3.otherUser.studySummary, null);
    assert.equal(c3.otherUser.isOnline, false);
  });

  it('clears unreadCount when markConversationRead is called and blocks non-members', async () => {
    const prisma = makeMockDmPrisma();
    await markConversationRead(prisma, { conversationId: 'c1', userId: 'u_a' });
    const list = await listConversationsForUser(prisma, 'u_a');
    const c1 = list.find(c => c.id === 'c1');
    assert.equal(c1.unreadCount, 0);

    await assert.rejects(
      () => markConversationRead(prisma, { conversationId: 'c1', userId: 'u_c' }),
      /Access denied/i
    );
  });

  it('returns readStates/otherMemberLastReadAt and broadcasts conv:read_receipt + dm:seen to conv and user rooms', async () => {
    const prisma = makeMockDmPrisma();
    const listBefore = await listConversationsForUser(prisma, 'u_a');
    const c1 = listBefore.find(c => c.id === 'c1');
    assert.ok(Array.isArray(c1.readStates) && c1.readStates.length === 2);
    assert.ok(typeof c1.otherMemberLastReadAt === 'string');

    const receipt = await markConversationRead(prisma, { conversationId: 'c1', userId: 'u_a' });
    assert.equal(receipt.conversationId, 'c1');
    assert.equal(receipt.userId, 'u_a');
    assert.ok(receipt.lastReadAt);
    assert.deepEqual(receipt.memberUserIds.sort(), ['u_a', 'u_b']);

    const events = [];
    const mockIo = {
      to(room) {
        return {
          emit(event, payload) {
            events.push({ room, event, payload });
          }
        };
      }
    };
    emitReadReceipt(mockIo, receipt);

    assert.ok(events.some(e => e.room === 'conv:c1' && e.event === 'conv:read'));
    assert.ok(events.some(e => e.room === 'conv:c1' && e.event === 'conv:read_receipt'));
    assert.ok(events.some(e => e.room === 'user:u_b' && e.event === 'conv:read_receipt'));
    assert.ok(events.some(e => e.room === 'user:u_b' && e.event === 'dm:seen'));
    // Reader should NOT receive a dm:seen notification for their own read
    assert.ok(!events.some(e => e.room === 'user:u_a'));
  });

  it('computes global unread summary and clears cleanly after marking conversation read', async () => {
    const prisma = makeMockDmPrisma();
    prisma.conversationMember.findMany = async ({ where }) => {
      const list = await prisma.conversation.findMany({ where: { members: { some: { userId: where.userId } } } });
      return list.flatMap(c => c.members.filter(m => m.userId === where.userId).map(m => ({
        conversationId: c.id,
        lastReadAt: m.lastReadAt
      })));
    };

    const before = await getUnreadSummaryForUser(prisma, 'u_a');
    assert.equal(before.totalUnreadMessages, 2);
    assert.equal(before.unreadConversationsCount, 1);
    assert.equal(before.byConversation.c1, 2);

    await markConversationRead(prisma, { conversationId: 'c1', userId: 'u_a' });
    const after = await getUnreadSummaryForUser(prisma, 'u_a');
    assert.equal(after.totalUnreadMessages, 0);
    assert.equal(after.unreadConversationsCount, 0);
    assert.deepEqual(after.byConversation, {});
  });
});
