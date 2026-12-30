const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  listPosts,
  createPost,
  toggleLike,
  deletePost,
  sanitizeContent
} = require('../backend/src/services/motivationService');
const { normalizeBackupPayload } = require('../backend/src/services/migrationService');

function makeMockMotivationPrisma() {
  return { _motivationStore: { posts: [], likes: [] } };
}

describe('Motivation Community Wall Service (4.7)', () => {
  it('sanitizes XSS brackets and validates length', () => {
    assert.equal(sanitizeContent('  <script>Keep going!</script>  '), '‹script›Keep going!‹/script›');
    assert.throws(() => sanitizeContent('   '), /short motivational thought/i);
    assert.throws(() => sanitizeContent('a'.repeat(501)), /500 characters/i);
  });

  it('supports create, filter (latest/top/mine/tag), Inspire like toggle, and ownership delete', async () => {
    const prisma = makeMockMotivationPrisma();
    const u1 = { id: 'u1', name: 'Aarav', username: 'aarav', studyOsId: 'SOS-111111' };
    const u2 = { id: 'u2', name: 'Diya', username: 'diya', studyOsId: 'SOS-222222' };
    const admin = { id: 'admin1', name: 'Admin', role: 'admin' };

    const p1 = await createPost(prisma, u1, { content: 'Finished 3h of Physics!', tag: 'Study Win' });
    const p2 = await createPost(prisma, u2, { content: 'Consistency beats intensity.', tag: 'Mindset' });

    const like1 = await toggleLike(prisma, p1.id, u2.id);
    assert.equal(like1.likedByMe, true);
    assert.equal(like1.likeCount, 1);

    const top = await listPosts(prisma, u2.id, { filter: 'top' });
    assert.equal(top.posts[0].id, p1.id);
    assert.equal(top.posts[0].likedByMe, true);

    const mine = await listPosts(prisma, u2.id, { filter: 'mine' });
    assert.equal(mine.posts.length, 1);
    assert.equal(mine.posts[0].id, p2.id);

    const byTag = await listPosts(prisma, u1.id, { tag: 'Mindset' });
    assert.equal(byTag.posts.length, 1);
    assert.equal(byTag.posts[0].id, p2.id);

    // Non-owner cannot delete
    await assert.rejects(() => deletePost(prisma, p1.id, u2), /only delete your own/i);

    // Toggle like off
    const unlike = await toggleLike(prisma, p1.id, u2.id);
    assert.equal(unlike.likedByMe, false);
    assert.equal(unlike.likeCount, 0);

    // Owner deletes own post
    const del1 = await deletePost(prisma, p1.id, u1);
    assert.equal(del1.ok, true);

    // Admin can delete any post
    const del2 = await deletePost(prisma, p2.id, admin);
    assert.equal(del2.ok, true);
  });
});

describe('StudyOS v1 -> v4 Lossless Normalization (4.7)', () => {
  it('maps all v1 subjects, string drawingScores, boardChapters, frenchSessions, examDates, and net XP', () => {
    const sample = {
      app: 'studyos',
      v: 1,
      data: {
        cfg: { lvlXP: 600 },
        theme: 'dark',
        pomo: { f: 180, s: 60, l: 75, n: 4 },
        msStreak: 10,
        ses: [
          { id: 's1', date: '2026-10-28', sub: 'drawing', act: 'prac', min: 90, note: 'Perspective' },
          { id: 's2', date: '2026-10-28', sub: 'lr', act: 'dpp', min: 45 },
          { id: 's3', date: '2026-10-28', sub: 'english', act: 'notes', min: 30 },
          { id: 's4', date: '2026-10-28', sub: 'gk', act: 'lec', min: 25 },
          { id: 's5', date: '2026-10-28', sub: 'maths', act: 'lec', min: 120 },
          { id: 's6', date: '2026-10-28', sub: 'physics', act: 'mod', min: 60 },
          { id: 's7', date: '2026-10-28', sub: 'chem', act: 'asg', min: 60 }
        ],
        chapters: {
          maths: [{ id: 'c1', sub: 'maths', name: 'Matrices', length: 180, url: 'https://example.com', questions: 20, correct: 17, qtime: 45, vpos: 1200 }]
        },
        boardChapters: {
          board_physics: [{ id: 'bc1', name: 'Ray Optics' }]
        },
        testReports: [
          { id: 't1', subject: 'drawing', name: 'Weekly 2', date: '2026-10-28', total: 100, per: 20, attempted: 4, questions: 5, score: 63, drawingScores: 'Q1-17/20, Q2-18/20', notes: 'Good' }
        ],
        led: [
          { id: 'l1', date: '2026-10-28', key: 'k1', xp: 150, why: 'Daily win' },
          { id: 'l2', date: '2026-10-28', key: 'k2', xp: -20, why: 'Correction' }
        ],
        examDates: { jee: '2027-01-22', nata: '2027-04-12' },
        examPhase: { boards: { exams: { board_physics: { examDate: '2027-02-24' } } } },
        frenchSessions: [{ id: 'f1', date: '2026-11-01', minutes: 40 }],
        restDays: { '2026-10-29': { enabled: true } }
      }
    };

    const norm = normalizeBackupPayload(sample);
    const subIds = norm.subjects.map(s => s.id).sort();
    assert.deepEqual(subIds, ['chem', 'drawing', 'english', 'gk', 'lr', 'maths', 'physics']);
    assert.equal(norm.sessions.length, 7);
    assert.equal(norm.chapters.length, 1);
    assert.equal(norm.chapters[0].lastVideoTimestampSec, 1200);
    assert.equal(norm.tests.length, 1);
    assert.ok(norm.tests[0].notes.includes('Q1-17/20, Q2-18/20'));
    assert.equal(norm.milestones.length, 3);
    assert.equal(norm.xpPerLevel, 600);
    assert.equal(norm.focusConfig.focusMin, 180);
    assert.equal(norm.focusConfig.breakMin, 60);
    assert.deepEqual(norm.v1Meta.boardChapters.board_physics, [{ id: 'bc1', name: 'Ray Optics' }]);
    assert.equal(norm.v1Meta.frenchSessions.length, 1);
    assert.deepEqual(norm.holidays, ['2026-10-29']);
  });
});

describe('v4.8 Stability Regression Guards', () => {
  it('ensures motivationService.js has zero fragile unquoted Prisma-table SQL joins', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.resolve(__dirname, '../backend/src/services/motivationService.js'), 'utf8');
    assert.ok(!/JOIN\s+(User|UserProfile|PrivacySettings)\b/i.test(src), 'Do not raw-SQL JOIN Prisma tables');
    assert.ok(!/FROM\s+(User|UserProfile|PrivacySettings)\b/i.test(src), 'Use Prisma model queries instead of raw SQL on Prisma tables');
  });

  it('never allows studyos-1-t3e9.onrender.com to be added to blockedWebsites', () => {
    const { normalizeDomain } = require('../backend/src/services/focusBlockerService');
    assert.equal(normalizeDomain('studyos-1-t3e9.onrender.com'), '');
    assert.equal(normalizeDomain('https://www.studyos-1-t3e9.onrender.com/focus'), '');
    assert.equal(normalizeDomain('instagram.com'), 'instagram.com');
  });

  it('verifies every StudyAPI.<method>() called across frontend/js/*.js is defined in frontend/js/api.js', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const jsDir = path.resolve(__dirname, '../frontend/js');
    const apiSrc = fs.readFileSync(path.join(jsDir, 'api.js'), 'utf8');
    const defined = new Set();
    for (const m of apiSrc.matchAll(/^\s*([a-zA-Z0-9_]+)\s*:\s*(?:\([^)]*\)|[a-zA-Z0-9_]+)\s*=>/gm)) {
      defined.add(m[1]);
    }
    const missing = [];
    for (const file of fs.readdirSync(jsDir)) {
      if (!file.endsWith('.js') || file === 'api.js') continue;
      const src = fs.readFileSync(path.join(jsDir, file), 'utf8');
      for (const m of src.matchAll(/\b(?:StudyAPI|api)\.([a-zA-Z0-9_]+)\s*\(/g)) {
        if (!defined.has(m[1])) missing.push(`${file}:${m[1]}`);
      }
    }
    assert.deepEqual(missing, [], `Undefined StudyAPI methods referenced: ${missing.join(', ')}`);
  });
});
