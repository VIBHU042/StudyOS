const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { listConversationsForUser, markConversationRead } = require('../backend/src/services/messagingService');

function makeMockDmPrisma() {
  const t0 = new Date('2026-12-30T01:00:00Z');
  const t1 = new Date('2026-12-30T01:05:00Z');
  const t2 = new Date('2026-12-30T01:08:00Z');
  const t3 = new Date('2026-12-30T01:10:00Z');

  const userA = {
    id: 'u_a', name: 'Aarav', username: 'aarav', studyOsId: 'SOS-AAA111',
    isOnline: true, lastSeenAt: t3,
    profile: { displayName: 'Aarav', targetYear: '2027', examTrackIds: ['jee_main_adv'] },
    privacy: { profileVisibility: 'friends', showExamTargets: true }
  };
  const userB = {
    id: 'u_b', name: 'Bhavna', username: 'bhavna', studyOsId: 'SOS-BBB222',
    isOnline: true, lastSeenAt: t3,
    profile: { displayName: 'Bhavna', targetYear: '2027', examTrackIds: ['neet'] },
    privacy: { profileVisibility: 'friends', showExamTargets: false }
  };
  const userC = {
    id: 'u_c', name: 'Chetan', username: 'chetan', studyOsId: 'SOS-CCC333',
    isOnline: true, lastSeenAt: t3,
    profile: { displayName: 'Chetan', targetYear: '2028', examTrackIds: ['gate'] },
    privacy: { profileVisibility: 'private', showExamTargets: false }
  };

  const members = [
    { id: 'm1', conversationId: 'c1', userId: 'u_a', role: 'member', lastReadAt: t0, joinedAt: t0, user: userA },
    { id: 'm2', conversationId: 'c1', userId: 'u_b', role: 'member', lastReadAt: t0, joinedAt: t0, user: userB },
    { id: 'm3', conversationId: 'c2', userId: 'u_a', role: 'member', lastReadAt: t1, joinedAt: t0, user: userA },
    { id: 'm4', conversationId: 'c2', userId: 'u_c', role: 'member', lastReadAt: t0, joinedAt: t0, user: userC }
  ];

  const messages = [
    { id: 'msg1', conversationId: 'c1', senderId: 'u_b', body: 'Hey!', stickerId: null, deletedAt: null, createdAt: t1 },
    { id: 'msg2', conversationId: 'c1', senderId: 'u_b', body: 'Ready for sprint?', stickerId: null, deletedAt: null, createdAt: t2 },
    { id: 'msg3', conversationId: 'c1', senderId: 'u_a', body: 'Almost!', stickerId: null, deletedAt: null, createdAt: t3 },
    { id: 'msg4', conversationId: 'c1', senderId: 'u_b', body: 'Deleted note', stickerId: null, deletedAt: t3, createdAt: t3 }
  ];

  const conversations = [
    { id: 'c1', type: 'direct', name: '', icon: 'message', ownerId: 'u_a', createdAt: t0, updatedAt: t3 },
    { id: 'c2', type: 'direct', name: '', icon: 'message', ownerId: 'u_a', createdAt: t0, updatedAt: t1 }
  ];

  return {
    conversation: {
      findMany: async ({ where }) => conversations
        .filter(c => members.some(m => m.conversationId === c.id && m.userId === where.members.some.userId))
        .map(c => ({
          ...c,
          members: members.filter(m => m.conversationId === c.id),
          messages: messages
            .filter(msg => msg.conversationId === c.id && !msg.deletedAt)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 1)
        })),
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

describe('DM Conversations Enrichment & Read State', () => {
  it('enriches lastMessage, counts only unread non-deleted incoming messages, and respects privacy', async () => {
    const prisma = makeMockDmPrisma();
    const list = await listConversationsForUser(prisma, 'u_a');
    assert.equal(list.length, 2);

    const c1 = list.find(c => c.id === 'c1');
    assert.equal(c1.lastMessage.body, 'Almost!');
    assert.equal(c1.unreadCount, 2); // msg1 + msg2 from u_b; excludes own msg3 and deleted msg4
    assert.equal(c1.otherUser.isOnline, true);
    assert.equal(c1.otherUser.studySummary, null); // showExamTargets: false

    const c2 = list.find(c => c.id === 'c2');
    assert.equal(c2.otherUser.isOnline, false); // profileVisibility: 'private' hides online status
    assert.equal(c2.otherUser.lastSeenAt, null);
    assert.equal(c2.unreadCount, 0);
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
});
