// Pure helpers for StudyOS v1-style Lecture Timeline (h:mm), validation & chapter analytics aggregation.
// Reused by backend routes/tests and mirrors the frontend SubjectHub calculations.

function parseHmm(input) {
  if (input == null) return null;
  const s = String(input).trim();
  if (!s) return null;
  if (/^\d{1,3}:[0-5]\d$/.test(s)) {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  }
  if (/^\d{1,4}$/.test(s)) {
    return Number(s);
  }
  return null;
}

function formatHmm(totalMinutes) {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function computeVideoWatched({ startMin, endMin, chapterTotalMin = 0, priorWatchedMin = 0 }) {
  if (startMin == null || endMin == null || !Number.isFinite(startMin) || !Number.isFinite(endMin)) {
    return { ok: false, error: 'Enter valid video timestamps in h:mm format (e.g. 1:30).' };
  }
  if (startMin < 0 || endMin < 0) {
    return { ok: false, error: 'Video timestamps cannot be negative.' };
  }
  if (endMin < startMin) {
    return { ok: false, error: 'Video end time must be at or after start time.' };
  }
  const watchedMin = Math.round(endMin - startMin);
  const total = Math.max(0, Math.round(Number(chapterTotalMin) || 0));
  const prior = Math.max(0, Math.round(Number(priorWatchedMin) || 0));
  if (total > 0 && endMin > total) {
    return {
      ok: false,
      error: `Video timestamp (${formatHmm(endMin)}) exceeds chapter length (${formatHmm(total)}).`
    };
  }
  if (total > 0 && prior + watchedMin > total + 1) {
    return {
      ok: false,
      error: `Total watched video (${formatHmm(prior + watchedMin)}) would exceed chapter length (${formatHmm(total)}).`
    };
  }
  return {
    ok: true,
    startMin: Math.round(startMin),
    endMin: Math.round(endMin),
    watchedMin,
    lectureStartSec: Math.round(startMin * 60),
    lectureEndSec: Math.round(endMin * 60),
    nextVposSec: Math.round(endMin * 60)
  };
}

function isLectureActivity(act) {
  const k = String(act || '').trim().toLowerCase();
  return k === 'lec' || k === 'lecture' || k.includes('lecture');
}

function isPracticeActivity(act) {
  const k = String(act || '').trim().toLowerCase();
  return k === 'prac' || k === 'practice' || k === 'dpp' || k === 'mod' || k === 'module' || k === 'asg' || k === 'assignment' || k.includes('practice');
}

function aggregateChapterMetrics(chapter, sessions = []) {
  const chId = chapter?.id || '';
  const chName = String(chapter?.name || '').trim().toLowerCase();
  const matched = sessions.filter((s) => {
    if (!s) return false;
    if (chId && s.chapterId && s.chapterId === chId) return true;
    const sName = String(s.chapterName || s.chapter || '').trim().toLowerCase();
    return Boolean(chName && sName && sName === chName);
  });

  let actualMin = 0;
  let videoWatchedMin = 0;
  let lectureQs = 0;
  let practiceQs = 0;
  let practiceCorrect = 0;
  let practiceMin = 0;
  const byDayMap = new Map();

  for (const s of matched) {
    const mins = Math.max(0, Math.round(Number(s.minutes) || 0));
    const qs = Math.max(0, Math.round(Number(s.questions) || 0));
    const cor = Math.max(0, Math.min(qs, Math.round(Number(s.correct) || 0)));
    const isLec = isLectureActivity(s.activity);
    const isPrac = !isLec && isPracticeActivity(s.activity);

    let vidMin = 0;
    if (s.lectureStartSec != null && s.lectureEndSec != null && Number(s.lectureEndSec) >= Number(s.lectureStartSec)) {
      vidMin = Math.round((Number(s.lectureEndSec) - Number(s.lectureStartSec)) / 60);
    }

    actualMin += mins;
    videoWatchedMin += vidMin;
    if (isLec) {
      lectureQs += qs;
    } else if (isPrac) {
      practiceQs += qs;
      practiceCorrect += cor;
      practiceMin += mins;
    } else if (qs > 0) {
      practiceQs += qs;
      practiceCorrect += cor;
      practiceMin += mins;
    }

    const day = String(s.localDate || s.date || '').slice(0, 10) || 'Unknown';
    if (!byDayMap.has(day)) {
      byDayMap.set(day, {
        date: day,
        lectureMin: 0,
        videoMin: 0,
        practiceMin: 0,
        practiceQs: 0,
        practiceCorrect: 0,
        lectureQs: 0,
        sessions: []
      });
    }
    const bucket = byDayMap.get(day);
    if (isLec) {
      bucket.lectureMin += mins;
      bucket.videoMin += vidMin;
      bucket.lectureQs += qs;
    } else {
      bucket.practiceMin += mins;
      bucket.practiceQs += qs;
      bucket.practiceCorrect += cor;
    }
    bucket.sessions.push(s);
  }

  const vposMin = Math.round((Number(chapter?.lastVideoTimestampSec) || 0) / 60);
  if (videoWatchedMin === 0 && vposMin > 0) {
    videoWatchedMin = vposMin;
  }

  const videoTotalMin = Math.max(0, Math.round(Number(chapter?.lectureTotalMin) || 0));
  const videoPct = videoTotalMin > 0 ? Math.min(100, Math.round((videoWatchedMin / videoTotalMin) * 100)) : 0;
  const totalQs = lectureQs + practiceQs;
  const practiceAccuracy = practiceQs > 0 ? Math.round((practiceCorrect / practiceQs) * 100) : null;
  const byDay = Array.from(byDayMap.values()).sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    actualMin,
    videoWatchedMin,
    videoTotalMin,
    videoPct,
    lectureQs,
    practiceQs,
    totalQs,
    practiceCorrect,
    practiceAccuracy,
    practiceMin,
    activeDays: byDay.length,
    byDay,
    sessionCount: matched.length
  };
}

module.exports = {
  parseHmm,
  formatHmm,
  computeVideoWatched,
  isLectureActivity,
  isPracticeActivity,
  aggregateChapterMetrics
};
