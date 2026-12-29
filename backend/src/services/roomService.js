// Multiplayer Study Rooms service with RBAC (owner / moderator / member), invitations, passwords & synced live timers
const { hashPassword, verifyPassword, makeId } = require('../utils/crypto');
const { badRequest, forbidden, notFound, conflict } = require('../utils/errors');
const { createNotification, isBlockedBetween } = require('./socialService');

async function createRoom(prisma, { ownerId, name, description, icon, visibility, inviteOnly, password, maxParticipants, durationMin }) {
  const slug = `room-${makeId('r').slice(2, 10)}`;
  return prisma.$transaction(async (tx) => {
    const room = await tx.studyRoom.create({
      data: {
        slug,
        ownerId,
        name: String(name || 'Study Room').trim(),
        description: String(description || '').trim(),
        icon: icon || 'users',
        visibility: visibility === 'public' ? 'public' : 'private',
        inviteOnly: Boolean(inviteOnly),
        passwordHash: password ? hashPassword(password) : null,
        maxParticipants: Math.max(2, Math.min(50, Number(maxParticipants) || 12)),
        durationMin: durationMin ? Math.max(15, Number(durationMin)) : null,
        isActive: true
      }
    });

    await tx.roomMember.create({
      data: { roomId: room.id, userId: ownerId, role: 'owner', timerStatus: 'idle' }
    });

    return room;
  });
}

async function joinRoom(prisma, { roomId, userId, password }) {
  const room = await prisma.studyRoom.findUnique({ where: { id: roomId }, include: { members: true } });
  if (!room || !room.isActive) throw notFound('Study room not found.');

  const existing = room.members.find(m => m.userId === userId);
  if (existing) return existing;

  if (room.members.length >= room.maxParticipants) {
    throw conflict('This study room is full.');
  }

  // Private or invite-only rooms require an accepted/pending invite (unless owner)
  if ((room.visibility === 'private' || room.inviteOnly) && room.ownerId !== userId) {
    const invite = await prisma.roomInvitation.findUnique({
      where: { roomId_inviteeId: { roomId: room.id, inviteeId: userId } }
    });
    if (!invite) {
      throw forbidden('This study room is private. Ask the host for an invitation.');
    }
    await prisma.roomInvitation.update({ where: { id: invite.id }, data: { status: 'accepted' } });
  }

  if (room.passwordHash && room.ownerId !== userId) {
    if (!password || !verifyPassword(password, room.passwordHash)) {
      throw forbidden('Incorrect room password.');
    }
  }

  return prisma.roomMember.create({
    data: { roomId: room.id, userId, role: 'member', timerStatus: 'idle' }
  });
}

async function inviteToRoom(prisma, { roomId, inviterId, inviteeId }) {
  const membership = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: inviterId } } });
  if (!membership || !['owner', 'moderator'].includes(membership.role)) {
    throw forbidden('Only the room owner or moderators can invite users.');
  }
  if (await isBlockedBetween(prisma, inviterId, inviteeId)) {
    throw forbidden('Cannot invite this user.');
  }
  const room = await prisma.studyRoom.findUnique({ where: { id: roomId } });
  if (!room) throw notFound('Room not found.');

  const invite = await prisma.roomInvitation.upsert({
    where: { roomId_inviteeId: { roomId, inviteeId } },
    update: { status: 'pending', inviterId },
    create: { roomId, inviterId, inviteeId, status: 'pending' }
  });

  const inviter = await prisma.user.findUnique({ where: { id: inviterId } });
  await createNotification(prisma, {
    userId: inviteeId,
    type: 'room_invite',
    title: 'Study room invitation',
    body: `${inviter?.name || 'A friend'} invited you to "${room.name}".`,
    payloadJson: { roomId: room.id, inviteId: invite.id }
  });

  return invite;
}

async function syncRoomMemberTimer(prisma, { userId, roomId, timerStatus, currentSubject, currentChapter, currentActivity, timerStartedAt, accumulatedSec, targetSec }) {
  if (!roomId) return null;
  const member = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } } });
  if (!member) throw forbidden('You are not a member of this room.');

  return prisma.roomMember.update({
    where: { id: member.id },
    data: {
      timerStatus: timerStatus || 'idle',
      currentSubject: String(currentSubject || ''),
      currentChapter: String(currentChapter || ''),
      currentActivity: String(currentActivity || ''),
      timerStartedAt: timerStartedAt ? new Date(timerStartedAt) : null,
      accumulatedSec: Math.max(0, Number(accumulatedSec) || 0),
      targetSec: Math.max(0, Number(targetSec) || 0)
    }
  });
}

async function removeRoomMember(prisma, { roomId, actorId, targetUserId }) {
  const actor = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: actorId } } });
  const target = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: targetUserId } } });
  if (!target) throw notFound('Member not in room.');
  if (actorId !== targetUserId) {
    if (!actor || !['owner', 'moderator'].includes(actor.role)) {
      throw forbidden('Insufficient room permissions.');
    }
    if (target.role === 'owner' || (actor.role === 'moderator' && target.role === 'moderator')) {
      throw forbidden('Cannot remove a member with equal or higher role.');
    }
  }
  await prisma.roomMember.delete({ where: { id: target.id } });
  return { ok: true };
}

async function updateMemberRole(prisma, { roomId, actorId, targetUserId, role }) {
  const actor = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: actorId } } });
  if (!actor || actor.role !== 'owner') {
    throw forbidden('Only the room owner can change roles.');
  }
  if (!['moderator', 'member'].includes(role)) throw badRequest('Invalid role.');
  const target = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: targetUserId } } });
  if (!target) throw notFound('Member not found.');
  return prisma.roomMember.update({ where: { id: target.id }, data: { role } });
}

async function deleteRoom(prisma, { roomId, actorId }) {
  const room = await prisma.studyRoom.findUnique({ where: { id: roomId } });
  if (!room) throw notFound('Room not found.');
  if (room.ownerId !== actorId) throw forbidden('Only the room owner can delete this room.');
  await prisma.studyRoom.delete({ where: { id: roomId } });
  return { ok: true };
}

module.exports = {
  createRoom,
  joinRoom,
  inviteToRoom,
  syncRoomMemberTimer,
  removeRoomMember,
  updateMemberRole,
  deleteRoom
};
