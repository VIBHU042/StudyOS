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

  if (conversationId && prisma.conversation?.update) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() }
    }).catch(() => {});
  }

  return msg;
}

function buildReadStates(members, excludeUserId = null) {
  return (Array.isArray(members) ? members : [])
    .filter(m => !excludeUserId || m.userId !== excludeUserId)
    .map(m => ({
      userId: m.userId,
      displayName: m.user?.profile?.displayName || m.user?.name || 'Member',
      avatarUrl: m.user?.profile?.avatarUrl || '',
      lastReadAt: m.lastReadAt ? (m.lastReadAt instanceof Date ? m.lastReadAt.toISOString() : String(m.lastReadAt)) : null
    }));
}

async function getConversationReadStates(prisma, conversationId, userId) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              profile: { select: { displayName: true, avatarUrl: true } }
            }
          }
        }
      }
    }
  });
  if (!conv) return { readStates: [], otherMemberLastReadAt: null, type: 'direct' };
  const members = Array.isArray(conv.members) ? conv.members : [];
  const readStates = buildReadStates(members);
  const other = conv.type === 'direct' ? members.find(m => m.userId !== userId) : null;
  const otherMemberLastReadAt = other?.lastReadAt
    ? (other.lastReadAt instanceof Date ? other.lastReadAt.toISOString() : String(other.lastReadAt))
    : null;
  return { readStates, otherMemberLastReadAt, type: conv.type };
}

async function markConversationRead(prisma, { conversationId, userId }) {
  const { conv, member } = await assertConversationAccess(prisma, conversationId, userId);
  const readAt = new Date();
  if (prisma.conversationMember?.updateMany) {
    await prisma.conversationMember.updateMany({
      where: { conversationId, userId },
      data: { lastReadAt: readAt }
    });
  }
  let displayName = member?.user?.profile?.displayName || member?.user?.name || '';
  let avatarUrl = member?.user?.profile?.avatarUrl || '';
  if (!displayName && prisma.user?.findUnique) {
    const reader = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, profile: { select: { displayName: true, avatarUrl: true } } }
    }).catch(() => null);
    displayName = reader?.profile?.displayName || reader?.name || 'Member';
    avatarUrl = reader?.profile?.avatarUrl || '';
  }
  const memberUserIds = (Array.isArray(conv?.members) ? conv.members : []).map(m => m.userId).filter(Boolean);
  return {
    conversationId,
    userId,
    displayName: displayName || 'Member',
    avatarUrl: avatarUrl || '',
    lastReadAt: readAt.toISOString(),
    memberUserIds
  };
}

function emitReadReceipt(io, receipt) {
  if (!io || !receipt?.conversationId) return;
  const payload = {
    conversationId: receipt.conversationId,
    userId: receipt.userId,
    displayName: receipt.displayName || 'Member',
    avatarUrl: receipt.avatarUrl || '',
    lastReadAt: receipt.lastReadAt
  };
  io.to(`conv:${receipt.conversationId}`).emit('conv:read', payload);
  io.to(`conv:${receipt.conversationId}`).emit('conv:read_receipt', payload);
  for (const uid of (receipt.memberUserIds || [])) {
    if (uid && uid !== receipt.userId) {
      io.to(`user:${uid}`).emit('conv:read_receipt', payload);
      io.to(`user:${uid}`).emit('dm:seen', payload);
    }
  }
}

function buildPublicStudySummary(user) {
  if (!user) return null;
  const priv = user.privacySettings || {};
  const out = {};
  if (priv.showExamTargets !== false && user.profile?.targetYear) {
    out.targetYear = user.profile?.targetYear;
  }
  if (priv.showExamTargets !== false && Array.isArray(user.profile?.examTrackIds) && user.profile.examTrackIds.length) {
    out.examTrackIds = user.profile.examTrackIds;
  }
  return Object.keys(out).length ? out : null;
}

async function listConversationsForUser(prisma, userId) {
  const conversations = await prisma.conversation.findMany({
    where: { members: { some: { userId } } },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              username: true,
              studyOsId: true,
              isOnline: true,
              lastSeenAt: true,
              profile: true,
              privacySettings: true
            }
          }
        }
      },
      messages: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { sticker: { select: { id: true, label: true } } }
      }
    },
    orderBy: { updatedAt: 'desc' }
  });

  const enriched = await Promise.all(conversations.map(async (conv) => {
    const members = Array.isArray(conv.members) ? conv.members : [];
    const myMember = members.find(m => m.userId === userId) || null;
    const otherMember = conv.type === 'direct'
      ? members.find(m => m.userId !== userId) || null
      : null;

    let unreadCount = 0;
    if (prisma.message?.count) {
      try {
        const unreadWhere = {
          conversationId: conv.id,
          deletedAt: null,
          senderId: { not: userId }
        };
        if (myMember?.lastReadAt) {
          unreadWhere.createdAt = { gt: myMember.lastReadAt };
        }
        unreadCount = await prisma.message.count({ where: unreadWhere });
      } catch (err) {
        console.error('[DM] Failed to compute unread count for conv', conv.id, err?.message || err);
        unreadCount = 0;
      }
    }

    const latest = Array.isArray(conv.messages) && conv.messages[0] ? conv.messages[0] : null;
    const lastMessage = latest ? {
      id: latest.id,
      body: latest.body || '',
      senderId: latest.senderId,
      stickerId: latest.stickerId || null,
      stickerLabel: latest.sticker?.label || null,
      createdAt: latest.createdAt
    } : null;

    // Strip raw privacySettings object; expose only safe fields
    const safeMembers = members.map((m) => {
      const u = m.user;
      if (!u) return m;
      const isPrivate = u.privacySettings?.profileVisibility === 'private';
      const studySummary = buildPublicStudySummary(u);
      return {
        id: m.id,
        conversationId: m.conversationId,
        userId: m.userId,
        role: m.role,
        lastReadAt: m.lastReadAt ? (m.lastReadAt instanceof Date ? m.lastReadAt.toISOString() : String(m.lastReadAt)) : null,
        joinedAt: m.joinedAt || null,
        user: {
          id: u.id,
          name: u.name || 'StudyOS User',
          username: u.username || null,
          studyOsId: u.studyOsId || null,
          isOnline: isPrivate ? false : Boolean(u.isOnline),
          lastSeenAt: isPrivate ? null : (u.lastSeenAt || null),
          profile: u.profile || null,
          studySummary
        }
      };
    });

    const otherSafe = otherMember ? safeMembers.find(m => m.userId === otherMember.userId)?.user || null : null;
    const readStates = buildReadStates(safeMembers);
    const otherMemberLastReadAt = otherMember?.lastReadAt
      ? (otherMember.lastReadAt instanceof Date ? otherMember.lastReadAt.toISOString() : String(otherMember.lastReadAt))
      : null;

    return {
      id: conv.id,
      type: conv.type,
      name: conv.name,
      icon: conv.icon,
      ownerId: conv.ownerId,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      members: safeMembers,
      readStates,
      otherMemberLastReadAt,
      messages: latest ? [lastMessage] : [],
      lastMessage,
      unreadCount,
      otherUser: otherSafe
    };
  }));

  return enriched;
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

async function getUnreadSummaryForUser(prisma, userId) {
  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    select: { conversationId: true, lastReadAt: true }
  });
  const byConversation = {};
  let totalUnreadMessages = 0;
  let unreadConversationsCount = 0;

  await Promise.all(memberships.map(async (m) => {
    const where = {
      conversationId: m.conversationId,
      deletedAt: null,
      senderId: { not: userId }
    };
    if (m.lastReadAt) {
      where.createdAt = { gt: m.lastReadAt };
    }
    const count = await prisma.message.count({ where }).catch(() => 0);
    if (count > 0) {
      byConversation[m.conversationId] = count;
      totalUnreadMessages += count;
      unreadConversationsCount += 1;
    }
  }));

  return { totalUnreadMessages, unreadConversationsCount, byConversation };
}

module.exports = {
  getOrCreateDirectConversation,
  createGroupConversation,
  assertRoomAccess,
  assertConversationAccess,
  buildReadStates,
  getConversationReadStates,
  emitReadReceipt,
  getUnreadSummaryForUser,
  listConversationsForUser,
  markConversationRead,
  sendMessage,
  toggleReaction,
  editMessage,
  deleteMessage,
  pinMessage
};
