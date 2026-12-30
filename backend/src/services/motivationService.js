// Public Motivation Community Feed Service
// Uses idempotent PostgreSQL tables (studyos_motivation_posts & studyos_motivation_likes)
// created automatically via CREATE TABLE IF NOT EXISTS so Render never hits missing-table 500 errors
// and existing Prisma migrations stay completely untouched.
const crypto = require('node:crypto');
const { badRequest, forbidden, notFound } = require('../utils/errors');

const VALID_TAGS = Object.freeze(['Mindset', 'Study Win', 'Late Night', 'Exam Prep', 'Quote']);
const MAX_CONTENT_LEN = 500;

let tablesEnsured = false;

async function ensureMotivationTables(prisma) {
  if (tablesEnsured || !prisma || typeof prisma.$executeRawUnsafe !== 'function') return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS studyos_motivation_posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_username TEXT,
      author_studyos_id TEXT,
      author_avatar_url TEXT DEFAULT '',
      author_level INTEGER DEFAULT 1,
      author_streak INTEGER DEFAULT 0,
      content TEXT NOT NULL,
      tag TEXT NOT NULL DEFAULT 'Mindset',
      like_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_motivation_posts_created_at
    ON studyos_motivation_posts (created_at DESC);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_motivation_posts_likes
    ON studyos_motivation_posts (like_count DESC, created_at DESC);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS studyos_motivation_likes (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    );
  `);
  tablesEnsured = true;
}

function sanitizeContent(raw) {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, (ch) => (ch === '<' ? '‹' : '›'))
    .trim();
  if (!cleaned) throw badRequest('Write a short motivational thought before posting.');
  if (cleaned.length > MAX_CONTENT_LEN) {
    throw badRequest(`Keep your post within ${MAX_CONTENT_LEN} characters.`);
  }
  return cleaned;
}

function normalizeTag(raw) {
  const s = String(raw || '').trim();
  return VALID_TAGS.includes(s) ? s : 'Mindset';
}

function mapRow(row, likedSet) {
  return {
    id: row.id,
    content: row.content,
    tag: row.tag || 'Mindset',
    likeCount: Math.max(0, Number(row.like_count ?? row.likeCount) || 0),
    likedByMe: likedSet ? likedSet.has(row.id) : Boolean(row.likedByMe),
    createdAt: row.created_at instanceof Date
      ? row.created_at.toISOString()
      : (row.created_at || row.createdAt || new Date().toISOString()),
    author: {
      userId: row.author_id ?? row.authorId,
      displayName: row.author_name ?? row.authorName ?? 'Aspirant',
      username: row.author_username ?? row.authorUsername ?? null,
      studyOsId: row.author_studyos_id ?? row.authorStudyOsId ?? null,
      avatarUrl: row.author_avatar_url ?? row.authorAvatarUrl ?? '',
      level: Math.max(1, Number(row.author_level ?? row.authorLevel) || 1),
      streak: Math.max(0, Number(row.author_streak ?? row.authorStreak) || 0)
    }
  };
}

async function listPosts(prisma, userId, { filter = 'latest', tag = '', limit = 20, offset = 0 } = {}) {
  const take = Math.max(1, Math.min(50, Number(limit) || 20));
  const skip = Math.max(0, Number(offset) || 0);
  const safeTag = tag && VALID_TAGS.includes(tag) ? tag : '';

  // Support mock adapter in tests
  if (prisma._motivationStore) {
    let rows = [...prisma._motivationStore.posts];
    if (filter === 'mine') rows = rows.filter(r => r.author_id === userId);
    if (safeTag) rows = rows.filter(r => r.tag === safeTag);
    if (filter === 'top') rows.sort((a, b) => (b.like_count - a.like_count) || (new Date(b.created_at) - new Date(a.created_at)));
    else rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const likedSet = new Set(prisma._motivationStore.likes.filter(l => l.user_id === userId).map(l => l.post_id));
    return {
      posts: rows.slice(skip, skip + take).map(r => mapRow(r, likedSet)),
      hasMore: rows.length > skip + take,
      tags: VALID_TAGS
    };
  }

  await ensureMotivationTables(prisma);

  const clauses = [];
  const params = [];
  if (filter === 'mine') {
    params.push(userId);
    clauses.push(`author_id = $${params.length}`);
  }
  if (safeTag) {
    params.push(safeTag);
    clauses.push(`tag = $${params.length}`);
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const orderSql = filter === 'top'
    ? 'ORDER BY like_count DESC, created_at DESC'
    : 'ORDER BY created_at DESC';

  params.push(take + 1, skip);
  let rows;
  try {
    rows = await prisma.$queryRawUnsafe(
      `SELECT * FROM studyos_motivation_posts ${whereSql} ${orderSql} LIMIT $${params.length - 1}::int OFFSET $${params.length}::int`,
      ...params
    );
  } catch (err) {
    if (err?.code === '42P01' || /does not exist/i.test(err?.message || '')) {
      tablesEnsured = false;
      await ensureMotivationTables(prisma);
      rows = [];
    } else {
      throw err;
    }
  }

  const hasMore = rows.length > take;
  const page = hasMore ? rows.slice(0, take) : rows;
  const ids = page.map(r => r.id);
  const authorIds = [...new Set(page.map(r => r.author_id).filter(Boolean))];
  const likedSet = new Set();
  if (ids.length && userId) {
    const placeholders = ids.map((_, idx) => `$${idx + 2}`).join(',');
    const likes = await prisma.$queryRawUnsafe(
      `SELECT post_id FROM studyos_motivation_likes WHERE user_id = $1 AND post_id IN (${placeholders})`,
      userId,
      ...ids
    ).catch(() => []);
    for (const l of likes) likedSet.add(l.post_id);
  }

  // Enrich latest author display info cleanly via Prisma (never raw SQL join on Prisma tables)
  const authorMap = new Map();
  if (authorIds.length && prisma.user?.findMany) {
    const users = await prisma.user.findMany({
      where: { id: { in: authorIds } },
      select: {
        id: true,
        name: true,
        username: true,
        studyOsId: true,
        profile: { select: { displayName: true, avatarUrl: true } }
      }
    }).catch(() => []);
    for (const u of users) authorMap.set(u.id, u);
  }

  return {
    posts: page.map(r => {
      const mapped = mapRow(r, likedSet);
      const u = authorMap.get(r.author_id);
      if (u) {
        mapped.author.displayName = u.profile?.displayName || u.name || mapped.author.displayName;
        mapped.author.username = u.username || mapped.author.username;
        mapped.author.studyOsId = u.studyOsId || mapped.author.studyOsId;
        mapped.author.avatarUrl = u.profile?.avatarUrl || mapped.author.avatarUrl;
      }
      return mapped;
    }),
    hasMore,
    tags: VALID_TAGS
  };
}

async function createPost(prisma, user, { content, tag } = {}) {
  const cleanContent = sanitizeContent(content);
  const cleanTag = normalizeTag(tag);
  const id = `mot_${crypto.randomBytes(8).toString('hex')}`;
  const displayName = user.profile?.displayName || user.name || 'Aspirant';
  const username = user.username || null;
  const studyOsId = user.studyOsId || null;
  const avatarUrl = user.profile?.avatarUrl || '';
  const level = Math.max(1, Math.round(Number(user.level) || 1));
  const streak = Math.max(0, Math.round(Number(user.streak) || 0));
  const createdAt = new Date();

  const row = {
    id,
    author_id: user.id,
    author_name: displayName,
    author_username: username,
    author_studyos_id: studyOsId,
    author_avatar_url: avatarUrl,
    author_level: level,
    author_streak: streak,
    content: cleanContent,
    tag: cleanTag,
    like_count: 0,
    created_at: createdAt
  };

  if (prisma._motivationStore) {
    prisma._motivationStore.posts.unshift(row);
    return mapRow(row, new Set());
  }

  await ensureMotivationTables(prisma);
  await prisma.$executeRawUnsafe(
    `INSERT INTO studyos_motivation_posts
      (id, author_id, author_name, author_username, author_studyos_id, author_avatar_url, author_level, author_streak, content, tag, like_count, created_at)
     VALUES ($1::text,$2::text,$3::text,$4::text,$5::text,$6::text,$7::int,$8::int,$9::text,$10::text,0,NOW())`,
    id, user.id, displayName, username, studyOsId, avatarUrl, level, streak, cleanContent, cleanTag
  );
  return mapRow(row, new Set());
}

async function toggleLike(prisma, postId, userId) {
  if (!postId) throw badRequest('Post ID required.');

  if (prisma._motivationStore) {
    const post = prisma._motivationStore.posts.find(p => p.id === postId);
    if (!post) throw notFound('Post not found.');
    const idx = prisma._motivationStore.likes.findIndex(l => l.post_id === postId && l.user_id === userId);
    let likedByMe;
    if (idx !== -1) {
      prisma._motivationStore.likes.splice(idx, 1);
      post.like_count = Math.max(0, post.like_count - 1);
      likedByMe = false;
    } else {
      prisma._motivationStore.likes.push({ post_id: postId, user_id: userId });
      post.like_count += 1;
      likedByMe = true;
    }
    return { postId, likedByMe, likeCount: post.like_count };
  }

  await ensureMotivationTables(prisma);
  const posts = await prisma.$queryRawUnsafe(`SELECT id, like_count FROM studyos_motivation_posts WHERE id = $1`, postId);
  if (!posts.length) throw notFound('Post not found.');

  const existing = await prisma.$queryRawUnsafe(
    `SELECT post_id FROM studyos_motivation_likes WHERE post_id = $1 AND user_id = $2`,
    postId, userId
  );

  let likedByMe;
  if (existing.length) {
    await prisma.$executeRawUnsafe(`DELETE FROM studyos_motivation_likes WHERE post_id = $1 AND user_id = $2`, postId, userId);
    await prisma.$executeRawUnsafe(`UPDATE studyos_motivation_posts SET like_count = GREATEST(0, like_count - 1) WHERE id = $1`, postId);
    likedByMe = false;
  } else {
    await prisma.$executeRawUnsafe(`INSERT INTO studyos_motivation_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, postId, userId);
    await prisma.$executeRawUnsafe(`UPDATE studyos_motivation_posts SET like_count = like_count + 1 WHERE id = $1`, postId);
    likedByMe = true;
  }

  const updated = await prisma.$queryRawUnsafe(`SELECT like_count FROM studyos_motivation_posts WHERE id = $1`, postId);
  return { postId, likedByMe, likeCount: Math.max(0, Number(updated[0]?.like_count) || 0) };
}

async function deletePost(prisma, postId, user) {
  if (!postId) throw badRequest('Post ID required.');

  if (prisma._motivationStore) {
    const idx = prisma._motivationStore.posts.findIndex(p => p.id === postId);
    if (idx === -1) throw notFound('Post not found.');
    const post = prisma._motivationStore.posts[idx];
    if (post.author_id !== user.id && user.role !== 'admin') {
      throw forbidden('You can only delete your own posts.');
    }
    prisma._motivationStore.posts.splice(idx, 1);
    prisma._motivationStore.likes = prisma._motivationStore.likes.filter(l => l.post_id !== postId);
    return { ok: true, postId };
  }

  await ensureMotivationTables(prisma);
  const posts = await prisma.$queryRawUnsafe(`SELECT id, author_id FROM studyos_motivation_posts WHERE id = $1`, postId);
  if (!posts.length) throw notFound('Post not found.');
  if (posts[0].author_id !== user.id && user.role !== 'admin') {
    throw forbidden('You can only delete your own posts.');
  }
  await prisma.$executeRawUnsafe(`DELETE FROM studyos_motivation_likes WHERE post_id = $1`, postId);
  await prisma.$executeRawUnsafe(`DELETE FROM studyos_motivation_posts WHERE id = $1`, postId);
  return { ok: true, postId };
}

module.exports = {
  VALID_TAGS,
  MAX_CONTENT_LEN,
  sanitizeContent,
  normalizeTag,
  listPosts,
  createPost,
  toggleLike,
  deletePost
};
