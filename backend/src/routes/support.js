// User Support Ticket API ("Report to Admin") & Consent-Based Temporary Access Controls
const express = require('express');
const { z } = require('zod');
const { getPrisma } = require('../db/prisma');
const { requireAuth } = require('../middleware/auth');
const { validateBody, asyncHandler } = require('../middleware/validate');
const { badRequest, notFound, forbidden } = require('../utils/errors');

const router = express.Router();
router.use(requireAuth);

const ALLOWED_CATEGORIES = ['bug', 'login', 'tracker', 'xp_streak', 'events_rankings', 'feature', 'other'];
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_CHARS = 2_800_000; // ~2MB binary encoded in base64

function validateAttachment(dataUrl) {
  if (!dataUrl) return { dataUrl: null, mime: null };
  const s = String(dataUrl).trim();
  if (s.length > MAX_IMAGE_CHARS) throw badRequest('Attachment image is too large (max 2 MB).');
  const m = s.match(/^data:(image\/(?:png|jpeg|webp));base64,[A-Za-z0-9+/=]+$/);
  if (!m || !ALLOWED_MIME.has(m[1])) {
    throw badRequest('Only PNG, JPEG, or WebP screenshot attachments are allowed.');
  }
  return { dataUrl: s, mime: m[1] };
}

const createTicketSchema = z.object({
  title: z.string().min(3).max(140),
  category: z.enum(ALLOWED_CATEGORIES).default('bug'),
  description: z.string().min(5).max(4000),
  attachmentDataUrl: z.string().optional().nullable()
});

// List ONLY the signed-in user's own tickets (never returns admin internal notes!)
router.get('/tickets', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const tickets = await prisma.supportTicket.findMany({
    where: { userId: req.user.id },
    orderBy: { updatedAt: 'desc' },
    include: {
      messages: {
        where: { isInternalNote: false },
        orderBy: { createdAt: 'asc' }
      },
      consents: {
        orderBy: { createdAt: 'desc' }
      }
    }
  });
  res.json({ tickets });
}));

router.post('/tickets', validateBody(createTicketSchema), asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const att = validateAttachment(req.body.attachmentDataUrl);
  const ticket = await prisma.supportTicket.create({
    data: {
      userId: req.user.id,
      title: req.body.title.trim(),
      category: req.body.category,
      description: req.body.description.trim(),
      attachmentDataUrl: att.dataUrl,
      attachmentMime: att.mime,
      status: 'Open'
    }
  });
  res.status(201).json({ ticket });
}));

router.post('/tickets/:ticketId/reply', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const body = String(req.body?.body || '').trim().slice(0, 2000);
  if (!body) throw badRequest('Reply text is required.');
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: req.params.ticketId, userId: req.user.id }
  });
  if (!ticket) throw notFound('Support ticket not found.');

  const msg = await prisma.supportMessage.create({
    data: {
      ticketId: ticket.id,
      senderType: 'user',
      senderName: req.user.name || req.user.username || 'User',
      body,
      isInternalNote: false
    }
  });
  await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: { status: ticket.status === 'Waiting for User' ? 'In Progress' : ticket.status, updatedAt: new Date() }
  });
  res.status(201).json({ message: msg });
}));

// User explicitly grants or revokes temporary support consent
router.post('/consents/:consentId/respond', asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const action = String(req.body?.action || '').toLowerCase();
  if (!['grant', 'revoke'].includes(action)) throw badRequest('Action must be grant or revoke.');

  const grant = await prisma.supportConsentGrant.findUnique({ where: { id: req.params.consentId } });
  if (!grant) throw notFound('Consent request not found.');
  if (grant.userId !== req.user.id) throw forbidden('You can only respond to your own consent requests.');

  const now = new Date();
  if (action === 'grant' && grant.expiresAt <= now) {
    await prisma.supportConsentGrant.update({ where: { id: grant.id }, data: { status: 'expired' } });
    throw badRequest('This consent request has already expired.');
  }

  const updated = await prisma.supportConsentGrant.update({
    where: { id: grant.id },
    data: action === 'grant'
      ? { status: 'granted', grantedAt: now }
      : { status: 'revoked', revokedAt: now }
  });
  res.json({ consent: updated });
}));

module.exports = router;
