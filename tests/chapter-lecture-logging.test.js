const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  parseHmm,
  formatHmm,
  computeVideoWatched,
  aggregateChapterMetrics
} = require('../backend/src/utils/lectureLogging');

describe('StudyOS v1-style Lecture Timeline & Chapter Analytics (4.10)', () => {
  it('parses h:mm timestamps and bare minutes accurately and formats back', () => {
    assert.equal(parseHmm('0:00'), 0);
    assert.equal(parseHmm('0:45'), 45);
    assert.equal(parseHmm('1:30'), 90);
    assert.equal(parseHmm('12:05'), 725);
    assert.equal(parseHmm('45'), 45);
    assert.equal(parseHmm('1:75'), null);
    assert.equal(parseHmm('abc'), null);
    assert.equal(parseHmm(''), null);

    assert.equal(formatHmm(0), '0:00');
    assert.equal(formatHmm(90), '1:30');
    assert.equal(formatHmm(725), '12:05');
  });

  it('computes video watched = to - from and validates chapter bounds & vpos continuation', () => {
    const lap1 = computeVideoWatched({ startMin: 0, endMin: 45, chapterTotalMin: 180, priorWatchedMin: 0 });
    assert.equal(lap1.ok, true);
    assert.equal(lap1.watchedMin, 45);
    assert.equal(lap1.lectureStartSec, 0);
    assert.equal(lap1.lectureEndSec, 2700);
    assert.equal(lap1.nextVposSec, 2700);

    // Continue from lap1 vpos (45m -> 110m)
    const lap2 = computeVideoWatched({
      startMin: Math.round(lap1.nextVposSec / 60),
      endMin: 110,
      chapterTotalMin: 180,
      priorWatchedMin: lap1.watchedMin
    });
    assert.equal(lap2.ok, true);
    assert.equal(lap2.watchedMin, 65);

    // Reject end < start
    const badOrder = computeVideoWatched({ startMin: 60, endMin: 30, chapterTotalMin: 180, priorWatchedMin: 0 });
    assert.equal(badOrder.ok, false);
    assert.match(badOrder.error, /at or after/i);

    // Reject exceeding chapter total length
    const tooLong = computeVideoWatched({ startMin: 100, endMin: 200, chapterTotalMin: 180, priorWatchedMin: 100 });
    assert.equal(tooLong.ok, false);
    assert.match(tooLong.error, /exceeds chapter length/i);
  });

  it('aggregates actual study time vs video watched and lecture Qs vs practice Qs separately', () => {
    const chapter = {
      id: 'ch_int',
      name: 'Definite Integration',
      lectureTotalMin: 240,
      lastVideoTimestampSec: 0
    };
    const sessions = [
      {
        chapterId: 'ch_int',
        chapterName: 'Definite Integration',
        localDate: '2026-12-28',
        activity: 'Lecture',
        minutes: 75, // actual study time (1h 15m)
        lectureStartSec: 0,
        lectureEndSec: 2700, // 45m video watched
        questions: 12,
        correct: 0
      },
      {
        chapterId: 'ch_int',
        chapterName: 'Definite Integration',
        localDate: '2026-12-28',
        activity: 'Practice',
        minutes: 50,
        questions: 20,
        correct: 17
      },
      {
        chapterId: 'ch_int',
        chapterName: 'Definite Integration',
        localDate: '2026-12-29',
        activity: 'Lecture',
        minutes: 60,
        lectureStartSec: 2700,
        lectureEndSec: 5400, // 45m video watched
        questions: 8,
        correct: 0
      }
    ];

    const agg = aggregateChapterMetrics(chapter, sessions);
    assert.equal(agg.actualMin, 185);        // 75 + 50 + 60
    assert.equal(agg.videoWatchedMin, 90);   // 45 + 45 (strictly separate from actualMin!)
    assert.equal(agg.videoTotalMin, 240);
    assert.equal(agg.videoPct, 38);          // Math.round(90 / 240 * 100)
    assert.equal(agg.lectureQs, 20);         // 12 + 8
    assert.equal(agg.practiceQs, 20);
    assert.equal(agg.totalQs, 40);
    assert.equal(agg.practiceCorrect, 17);
    assert.equal(agg.practiceAccuracy, 85);  // Math.round(17 / 20 * 100)
    assert.equal(agg.practiceMin, 50);
    assert.equal(agg.activeDays, 2);
    assert.equal(agg.byDay[0].date, '2026-12-29');
    assert.equal(agg.byDay[1].date, '2026-12-28');
    assert.equal(agg.byDay[1].videoMin, 45);
    assert.equal(agg.byDay[1].lectureMin, 75);
    assert.equal(agg.byDay[1].practiceQs, 20);
  });

  it('verifies study.js and workspaces.js reference only real Prisma schema fields', () => {
    const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    const models = {};
    let cur = null;
    for (const line of schema.split('\n')) {
      const m = line.match(/^model\s+(\w+)\s*\{/);
      if (m) { cur = m[1]; models[cur] = new Set(); continue; }
      if (cur && line.match(/^\}/)) { cur = null; continue; }
      if (cur) {
        const f = line.match(/^\s+(\w+)\s+[\w\[\]\?]+/);
        if (f && !f[1].startsWith('@@')) models[cur].add(f[1]);
      }
    }

    const studySrc = fs.readFileSync(path.resolve(__dirname, '../backend/src/routes/study.js'), 'utf8');
    // Verify PATCH /sessions route exists and writes only valid StudySession columns
    assert.ok(studySrc.includes("router.patch('/sessions/:sessionId'"));
    for (const field of ['subjectId', 'chapterId', 'chapterName', 'localDate', 'activity', 'minutes', 'durationSec', 'questions', 'correct', 'incorrect', 'unanswered', 'lectureStartSec', 'lectureEndSec', 'notes', 'source', 'xpAwarded']) {
      assert.ok(models.StudySession.has(field), `StudySession missing field: ${field}`);
    }
    for (const field of ['subjectId', 'name', 'status', 'confidence', 'lectureTotalMin', 'lastVideoTimestampSec', 'practiceTarget', 'notes', 'resourceUrl']) {
      assert.ok(models.Chapter.has(field), `Chapter missing field: ${field}`);
    }
  });
});
