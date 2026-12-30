const express = require('express');
const { getPrisma } = require('../db/prisma');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/validate');
const motivationService = require('../services/motivationService');

const router = express.Router();

router.get('/motivation', requireAuth, asyncHandler(async (req, res) => {
  const filter = ['latest', 'top', 'mine'].includes(req.query.filter) ? req.query.filter : 'latest';
  const tag = String(req.query.tag || '').trim();
  const limit = Number(req.query.limit) || 20;
  const offset = Number(req.query.offset) || 0;
  const data = await motivationService.listPosts(getPrisma(), req.user.id, { filter, tag, limit, offset });
  res.json(data);
}));

router.post('/motivation', requireAuth, asyncHandler(async (req, res) => {
  const prisma = getPrisma();
  const profile = prisma.userProfile?.findUnique
    ? await prisma.userProfile.findUnique({ where: { userId: req.user.id } }).catch(() => null)
    : null;
  const userWithProfile = { ...req.user, profile };
  const post = await motivationService.createPost(prisma, userWithProfile, {
    content: req.body?.content,
    tag: req.body?.tag
  });
  const io = req.app.get('io');
  if (io) io.emit('motivation:new_post', { post });
  res.status(201).json({ post });
}));

router.post('/motivation/:postId/like', requireAuth, asyncHandler(async (req, res) => {
  const result = await motivationService.toggleLike(getPrisma(), req.params.postId, req.user.id);
  const io = req.app.get('io');
  if (io) io.emit('motivation:like_updated', { postId: result.postId, likeCount: result.likeCount });
  res.json(result);
}));

router.delete('/motivation/:postId', requireAuth, asyncHandler(async (req, res) => {
  const result = await motivationService.deletePost(getPrisma(), req.params.postId, req.user);
  res.json(result);
}));

module.exports = router;
