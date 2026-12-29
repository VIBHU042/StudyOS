// Real-time Room Chat + Direct & Group Messaging Service (friends-only DMs, block checks, stickers, reactions, pins)
const { badRequest, forbidden, notFound } = require('../utils/errors');
const { areFriends, isBlockedBetween, createNotification } = require('./socialService');

async function getOrCreateDirectConversation(prisma, userId, targetUserId) {
  if (userId === targetUserId) throw badRequest('Cannot message yourself.');
  if (await isBlockedBetween(prisma, userId, targetUserId)) {
    throw forbidden('Cannot message a blocked user.');
  }
  if (!(await areFriends(prisma, userId, targetUserId))) {
    throw forbidden('You can only message friends. Send a friend request first.');
  }

  const existing = await prisma.conversation.findFirst({
    where: {
      type: 'direct',
      AND: [
        { members: { some: { userId } } },
        { members: { some: { userId: targetUserId } } }
      ]
    },
    include: { members: true }
  });
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    const conv = await tx.conversation.create({ data: { type: 'direct', ownerId: userId } });
    await tx.conversationMember.create({ data: { conversationId: conv.id, userId, role: 'member' } });
    await tx.conversationMember.create({ data: { conversationId: conv.id, userId: targetUserId, role: 'member' } });
    return conv;
  });
}

async function createGroupConversation(prisma, { ownerId, name, icon, memberIds }) {
  const uniqueMembers = [...new Set([ownerId, ...(Array.isArray(memberIds) ? memberIds : [])])];
  return prisma.$transaction(async (tx) => {
    const conv = await tx.conversation.create({
      data: { type: 'group', name: String(name || 'Study Group').trim(), icon: icon || 'users', ownerId }
    });
    for (const uid of uniqueMembers) {
      await tx.conversationMember.create({
        data: { conversationId: conv.id, userId: uid, role: uid === ownerId ? 'owner' : 'member' }
      });
      if (uid !== ownerId) {
        await createNotification(tx, {
          userId: uid,
          type: 'group_invite',
          title: 'Added to group chat',
          body: `You were added to "${conv.name}".`,
          payloadJson: { conversationId: conv.id }
        });
      }
    }
    return conv;
  });
}

async function assertRoomAccess(prisma, roomId, userId) {
  const member = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } } });
  if (!member) throw forbidden('You are not a member of this study room.');
  return member;
}

async function assertConversationAccess(prisma, conversationId, userId) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { members: true }
  });
  if (!conv) throw notFound('Conversation not found.');
  const member = conv.members.find(m => m.userId === userId);
  if (!member) throw forbidden('Access denied to this conversation.');

  // Block enforcement on direct chats
  if (conv.type === 'direct') {
    const other = conv.members.find(m => m.userId !== userId);
    if (other && await isBlockedBetween(prisma, userId, other.userId)) {
      throw forbidden('Messaging is blocked between you and this user.');
    }
  }
  return { conv, member };
}

async function sendMessage(prisma, { senderId, roomId, conversationId, body, stickerId, replyToId }) {
  if (!roomId && !conversationId) throw badRequest('roomId or conversationId is required.');
  if (!String(body || '').trim() && !stickerId) throw badRequest('Message text or sticker is required.');

  if (roomId) await assertRoomAccess(prisma, roomId, senderId);
  if (conversationId) await assertConversationAccess(prisma, conversationId, senderId);

  const msg = await prisma.message.create({
    data: {
      roomId: roomId || null,
      conversationId: conversationId || null,
      senderId,
      body: String(body || '').trim().slice(0, 2000),
      stickerId: stickerId || null,
      replyToId: replyToId || null
    },
    include: {
      sender: { select: { id: true, name: true, username: true, studyOsId: true, profile: true } },
      sticker: true,
      reactions: true
    }
  });

  if (stickerId) {
    await prisma.userRecentSticker.upsert({
      where: { userId_stickerId: { userId: senderId, stickerId } },
      update: { usedAt: new Date() },
      create: { userId: senderId, stickerId }
    }).catch(() => {});
  }

  return msg;
}

async function toggleReaction(prisma, { messageId, userId, emoji }) {
  const msg = await prisma.message.findUnique({ where: { id: messageId } });
  if (!msg || msg.deletedAt) throw notFound('Message not found.');
  if (msg.roomId) await assertRoomAccess(prisma, msg.roomId, userId);
  if (msg.conversationId) await assertConversationAccess(prisma, msg.conversationId, userId);

  const cleanEmoji = String(emoji || '').trim().slice(0, 12);
  if (!cleanEmoji) throw badRequest('Emoji required.');

  const existing = await prisma.messageReaction.findUnique({
    where: { messageId_userId_emoji: { messageId, userId, emoji: cleanEmoji } }
  });
  if (existing) {
    await prisma.messageReaction.delete({ where: { id: existing.id } });
    return { action: 'removed', emoji: cleanEmoji };
  }
  await prisma.messageReaction.create({ data: { messageId, userId, emoji: cleanEmoji } });
  return { action: 'added', emoji: cleanEmoji };
}

async function editMessage(prisma, { messageId, userId, body }) {
  const msg = await prisma.message.findUnique({ where: { id: messageId } });
  if (!msg || msg.deletedAt) throw notFound('Message not found.');
  if (msg.senderId !== userId) throw forbidden('You can only edit your own messages.');
  return prisma.message.update({
    where: { id: messageId },
    data: { body: String(body || '').trim().slice(0, 2000), editedAt: new Date() }
  });
}

async function deleteMessage(prisma, { messageId, userId }) {
  const msg = await prisma.message.findUnique({ where: { id: messageId } });
  if (!msg) throw notFound('Message not found.');
  if (msg.senderId !== userId) {
    if (msg.roomId) {
      const m = await assertRoomAccess(prisma, msg.roomId, userId);
      if (!['owner', 'moderator'].includes(m.role)) throw forbidden('Only message author, owner, or moderator can delete.');
    } else {
      throw forbidden('You can only delete your own messages.');
    }
  }
  return prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date(), body: '' } });
}

async function pinMessage(prisma, { messageId, userId, pinned }) {
  const msg = await prisma.message.findUnique({ where: { id: messageId } });
  if (!msg || !msg.roomId) throw badRequest('Only room messages can be pinned.');
  const m = await assertRoomAccess(prisma, msg.roomId, userId);
  if (!['owner', 'moderator'].includes(m.role)) throw forbidden('Only owner or moderators can pin messages.');
  return prisma.message.update({ where: { id: messageId }, data: { pinned: Boolean(pinned) } });
}

module.exports = {
  getOrCreateDirectConversation,
  createGroupConversation,
  assertRoomAccess,
  assertConversationAccess,
  sendMessage,
  toggleReaction,
  editMessage,
  deleteMessage,
  pinMessage
};
