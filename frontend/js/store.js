// Multi-student Storage Adapter (localStorage today, drop-in Firestore/Auth ready)
window.StudyStore = (function () {
  const INDEX_KEY = 'studyos_v2_index';
  const DATA_PREFIX = 'studyos_v2_student_';
  const THEME_KEY = 'studyos_v2_theme';

  function uid() {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function todayYMD() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDays(ymd, delta) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function formatDateShort(ymd) {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  function formatDateLong(ymd) {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function daysUntil(ymd) {
    if (!ymd) return null;
    const [y, m, d] = ymd.split('-').map(Number);
    const [ty, tm, td] = todayYMD().split('-').map(Number);
    const diff = (new Date(y, m - 1, d) - new Date(ty, tm - 1, td)) / 86400000;
    return Math.round(diff);
  }

  function hm(min) {
    const m = Math.max(0, Math.round(Number(min) || 0));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (!h) return `${r}m`;
    if (!r) return `${h}h`;
    return `${h}h ${r}m`;
  }

  function initials(name) {
    return (name || 'S')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(p => p[0] ? p[0].toUpperCase() : '')
      .join('') || 'S';
  }

  function createEmptyStudentData(trackId, opts = {}) {
    const track = window.StudyTracks.get(trackId);
    const t = todayYMD();
    return {
      version: 2,
      trackId: track.id,
      trackName: track.name,
      marking: { ...track.marking },
      dailyGoalHours: opts.dailyGoalHours || track.defaultDailyHours,
      gamification: true,
      subjects: track.subjects.map(s => ({ ...s, archived: !!s.archived })),
      milestones: track.milestones.map(ms => ({
        id: ms.id || uid(),
        name: ms.name,
        date: addDays(t, ms.dateOffsetDays || 30),
        completed: !!ms.completed
      })),
      chapters: [],
      sessions: [],
      tests: [],
      mistakes: [],
      habits: track.habits.map(h => ({ ...h, logs: {} })),
      completions: {}, // date -> { subjectId: true }
      xpLedger: [],
      shop: { freezes: 1, usedThisWeek: 0, holidays: [] },
      focusConfig: { focusMin: 50, breakMin: 10, rounds: 3, autoStart: true, sound: true }
    };
  }

  function seedSampleData(data, variant) {
    const t = todayYMD();
    const subs = data.subjects.filter(s => !s.archived);
    if (!subs.length) return data;

    // Seed 10 days of realistic aspirant study sessions
    const pattern = variant === 'neet'
      ? [380, 410, 320, 430, 390, 240, 400, 360, 420, 260]
      : [310, 365, 290, 390, 340, 180, 410, 355, 385, 215];

    const acts = ['Lecture', 'Practice', 'Revision', 'Mock Review'];
    for (let i = 9; i >= 0; i--) {
      const date = addDays(t, -i);
      const dayTotal = pattern[9 - i];
      const perSub = Math.round(dayTotal / Math.min(subs.length, 3));
      const daySubs = i === 0 ? subs.slice(0, 2) : subs.slice(0, Math.min(subs.length, 3));
      data.completions[date] = {};

      daySubs.forEach((s, idx) => {
        const min = Math.max(25, perSub + (idx % 2 === 0 ? 15 : -10));
        const q = s.id === 'drawing' ? 2 : Math.round(min / 4);
        const cor = s.id === 'drawing' ? 2 : Math.round(q * (0.72 + (idx % 3) * 0.06));
        const act = acts[(i + idx) % acts.length];
        data.sessions.push({
          id: uid(),
          date,
          subjectId: s.id,
          chapter: '',
          activity: act,
          minutes: min,
          questions: q,
          correct: Math.min(q, cor),
          notes: '',
          createdAt: Date.now() - i * 86400000 - idx * 3600000
        });
        if (i > 0 || idx === 0) data.completions[date][s.id] = true;
      });

      const xp = Math.round(dayTotal * 0.45);
      data.xpLedger.push({
        id: uid(),
        date,
        xp,
        reason: `Daily study (${hm(dayTotal)})`,
        type: 'earn'
      });

      // Habit logs
      data.habits.forEach((h, hIdx) => {
        if (i === 0 && hIdx > 0) return;
        if (i !== 4) h.logs[date] = h.target;
      });
    }

    // Seed syllabus chapters
    if (variant === 'neet') {
      data.chapters = [
        { id: uid(), subjectId: 'botany', name: 'Cell: The Unit of Life', status: 'Mastered', confidence: 5, notes: 'NCERT diagrams revised twice.', url: '' },
        { id: uid(), subjectId: 'zoology', name: 'Human Reproduction', status: 'Revised', confidence: 4, notes: 'Review hormonal regulation chart.', url: '' },
        { id: uid(), subjectId: 'physics', name: 'Electrostatics', status: 'In Progress', confidence: 3, notes: 'Practice Gauss law problems.', url: '' },
        { id: uid(), subjectId: 'chem', name: 'Chemical Bonding', status: 'Mastered', confidence: 5, notes: 'VSEPR & MOT complete.', url: '' }
      ];
      data.tests = [
        { id: uid(), date: addDays(t, -12), name: 'NEET Part Test 03', subjectId: 'all', totalQ: 180, attempted: 162, correct: 138, incorrect: 24, minutes: 175, score: 528, maxScore: 720, notes: 'Lost time in Physics numericals.' },
        { id: uid(), date: addDays(t, -5), name: 'NEET Part Test 04', subjectId: 'all', totalQ: 180, attempted: 168, correct: 148, incorrect: 20, minutes: 170, score: 572, maxScore: 720, notes: 'Biology accuracy jumped to 92%.' }
      ];
      data.mistakes = [
        { id: uid(), date: addDays(t, -5), subjectId: 'physics', tag: 'Silly Mistake', prompt: 'Forgot factor of 1/2 in capacitor energy expression.', reviewed: false },
        { id: uid(), date: addDays(t, -5), subjectId: 'chem', tag: 'Conceptual', prompt: 'Hybridization exception in odd-electron species.', reviewed: true }
      ];
    } else {
      data.chapters = [
        { id: uid(), subjectId: 'maths', name: 'Definite Integration', status: 'Revised', confidence: 4, notes: 'King property & Leibniz rule strong.', url: '' },
        { id: uid(), subjectId: 'maths', name: '3D Geometry & Vectors', status: 'In Progress', confidence: 3, notes: 'Shortest distance formula practice pending.', url: '' },
        { id: uid(), subjectId: 'drawing', name: '2-Point Perspective', status: 'Mastered', confidence: 5, notes: 'Eye-level & human proportion crisp.', url: '' },
        { id: uid(), subjectId: 'lr', name: 'Visual & Spatial Reasoning', status: 'Revised', confidence: 4, notes: 'Mirror & top-view questions.', url: '' },
        { id: uid(), subjectId: 'gk', name: 'Famous World Architects', status: 'In Progress', confidence: 3, notes: 'Revise Pritzker winners 2018–2026.', url: '' }
      ];
      data.tests = [
        { id: uid(), date: addDays(t, -14), name: 'B.Arch Mock 01', subjectId: 'all', totalQ: 75, attempted: 62, correct: 48, incorrect: 14, minutes: 150, score: 178, maxScore: 300, notes: 'Need faster time-boxing on Maths section.' },
        { id: uid(), date: addDays(t, -7), name: 'Maths Sectional DPP', subjectId: 'maths', totalQ: 25, attempted: 22, correct: 18, incorrect: 4, minutes: 58, score: 68, maxScore: 100, notes: 'Clean accuracy on Calculus.' },
        { id: uid(), date: addDays(t, -2), name: 'B.Arch Mock 02', subjectId: 'all', totalQ: 75, attempted: 68, correct: 55, incorrect: 13, minutes: 148, score: 207, maxScore: 300, notes: 'Strong jump in Aptitude and Drawing.' }
      ];
      data.mistakes = [
        { id: uid(), date: addDays(t, -2), subjectId: 'maths', tag: 'Time Pressure', prompt: 'Skipped definite integral symmetry shortcut; spent 6 minutes expanding.', reviewed: false },
        { id: uid(), date: addDays(t, -7), subjectId: 'lr', tag: 'Silly Mistake', prompt: 'Misread clockwise vs. counter-clockwise rotation in plan view.', reviewed: false },
        { id: uid(), date: addDays(t, -14), subjectId: 'gk', tag: 'Conceptual', prompt: 'Confused Brutalism vs. Modernist concrete facades.', reviewed: true }
      ];
    }

    return data;
  }

  function loadIndex() {
    try {
      const raw = localStorage.getItem(INDEX_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.students) && parsed.students.length) return parsed;
      }
    } catch (_) {}

    // First-time seed: two aspirant profiles so multi-student flows are immediately usable
    const s1 = { id: 'stu_aarav', name: 'Aarav Patel', trackId: 'jee_barch', targetYear: '2027', createdAt: Date.now() - 864000000 };
    const s2 = { id: 'stu_diya', name: 'Diya Sharma', trackId: 'neet', targetYear: '2027', createdAt: Date.now() - 764000000 };

    const d1 = seedSampleData(createEmptyStudentData('jee_barch', { dailyGoalHours: 6 }), 'barch');
    const d2 = seedSampleData(createEmptyStudentData('neet', { dailyGoalHours: 7 }), 'neet');

    saveStudentData(s1.id, d1);
    saveStudentData(s2.id, d2);

    const idx = { activeId: s1.id, students: [s1, s2] };
    saveIndex(idx);
    return idx;
  }

  function saveIndex(idx) {
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(idx));
    } catch (e) {
      console.warn('Could not save index', e);
    }
  }

  function loadStudentData(studentId) {
    try {
      const raw = localStorage.getItem(DATA_PREFIX + studentId);
      if (raw) return normalizeData(JSON.parse(raw));
    } catch (_) {}
    const idx = loadIndex();
    const stu = idx.students.find(s => s.id === studentId);
    const fresh = createEmptyStudentData(stu ? stu.trackId : 'custom');
    saveStudentData(studentId, fresh);
    return fresh;
  }

  function saveStudentData(studentId, data) {
    try {
      localStorage.setItem(DATA_PREFIX + studentId, JSON.stringify(data));
    } catch (e) {
      console.warn('Could not save student data', e);
    }
  }

  function normalizeData(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const base = createEmptyStudentData(d.trackId || 'custom');
    return {
      ...base,
      ...d,
      marking: { ...base.marking, ...(d.marking || {}) },
      subjects: Array.isArray(d.subjects) && d.subjects.length ? d.subjects : base.subjects,
      milestones: Array.isArray(d.milestones) ? d.milestones : base.milestones,
      chapters: Array.isArray(d.chapters) ? d.chapters : [],
      sessions: Array.isArray(d.sessions) ? d.sessions : [],
      tests: Array.isArray(d.tests) ? d.tests : [],
      mistakes: Array.isArray(d.mistakes) ? d.mistakes : [],
      habits: Array.isArray(d.habits) ? d.habits : base.habits,
      completions: d.completions && typeof d.completions === 'object' ? d.completions : {},
      xpLedger: Array.isArray(d.xpLedger) ? d.xpLedger : [],
      shop: { freezes: 0, usedThisWeek: 0, holidays: [], ...(d.shop || {}) },
      focusConfig: { ...base.focusConfig, ...(d.focusConfig || {}) }
    };
  }

  function addStudent({ name, trackId, targetYear, dailyGoalHours }) {
    const idx = loadIndex();
    const stu = {
      id: 'stu_' + uid(),
      name: (name || 'New Student').trim(),
      trackId: trackId || 'custom',
      targetYear: targetYear || '2027',
      createdAt: Date.now()
    };
    const data = createEmptyStudentData(trackId, { dailyGoalHours: Number(dailyGoalHours) || undefined });
    idx.students.push(stu);
    idx.activeId = stu.id;
    saveStudentData(stu.id, data);
    saveIndex(idx);
    return { idx, stu, data };
  }

  function deleteStudent(studentId) {
    const idx = loadIndex();
    if (idx.students.length <= 1) return false;
    idx.students = idx.students.filter(s => s.id !== studentId);
    try { localStorage.removeItem(DATA_PREFIX + studentId); } catch (_) {}
    if (idx.activeId === studentId) idx.activeId = idx.students[0].id;
    saveIndex(idx);
    return idx;
  }

  function renameStudent(studentId, name, targetYear) {
    const idx = loadIndex();
    const stu = idx.students.find(s => s.id === studentId);
    if (!stu) return idx;
    if (name && name.trim()) stu.name = name.trim();
    if (targetYear) stu.targetYear = targetYear;
    saveIndex(idx);
    return idx;
  }

  function setActiveStudent(studentId) {
    const idx = loadIndex();
    if (idx.students.some(s => s.id === studentId)) {
      idx.activeId = studentId;
      saveIndex(idx);
    }
    return idx;
  }

  // Import original StudyOS v1 backup JSON cleanly
  function importLegacyV1(v1, currentData) {
    const out = structuredClone(currentData);
    let importedSessions = 0;
    let importedTests = 0;
    if (Array.isArray(v1.ses)) {
      v1.ses.forEach(s => {
        if (!s || !s.date) return;
        out.sessions.push({
          id: s.id || uid(),
          date: s.date,
          subjectId: s.sub || (out.subjects[0] && out.subjects[0].id) || 'general',
          chapter: s.chapterName || '',
          activity: s.act === 'lec' ? 'Lecture' : s.act === 'prac' ? 'Practice' : (s.act || 'Study'),
          minutes: Number(s.min) || 0,
          questions: Number(s.q) || Number(s.lectureQuestions) || 0,
          correct: Number(s.c) || 0,
          notes: s.notes || '',
          createdAt: s.createdAt || Date.now()
        });
        importedSessions++;
      });
    }
    if (Array.isArray(v1.testReports)) {
      v1.testReports.forEach(r => {
        if (!r || !r.date) return;
        out.tests.push({
          id: r.id || uid(),
          date: r.date,
          name: r.name || r.title || 'Imported Test',
          subjectId: r.subject || 'all',
          totalQ: Number(r.total || r.questions) || 0,
          attempted: Number(r.attempted) || 0,
          correct: Number(r.correct) || 0,
          incorrect: Number(r.incorrect) || 0,
          minutes: Number(r.minutes) || 0,
          score: Number(r.score) || 0,
          maxScore: Number(r.maxScore || r.max || r.total) || 100,
          notes: r.notes || ''
        });
        importedTests++;
      });
    }
    if (v1.chapters && typeof v1.chapters === 'object') {
      Object.entries(v1.chapters).forEach(([subId, arr]) => {
        if (!Array.isArray(arr)) return;
        arr.forEach(ch => {
          if (!ch || !ch.name) return;
          out.chapters.push({
            id: ch.id || uid(),
            subjectId: subId,
            name: ch.name,
            status: ch.done ? 'Mastered' : 'In Progress',
            confidence: ch.done ? 4 : 3,
            notes: ch.notes || '',
            url: ch.url || ''
          });
        });
      });
    }
    if (Array.isArray(v1.led)) {
      v1.led.forEach(e => {
        if (!e || !e.date) return;
        out.xpLedger.push({
          id: e.id || uid(),
          date: e.date,
          xp: Number(e.xp) || 0,
          reason: e.why || e.reason || 'Imported XP',
          type: (Number(e.xp) || 0) >= 0 ? 'earn' : 'spend'
        });
      });
    }
    if (v1.examDates && typeof v1.examDates === 'object') {
      Object.entries(v1.examDates).forEach(([k, date]) => {
        if (!date) return;
        const label = k === 'jee' ? 'JEE Main' : k === 'nata' ? 'NATA' : k;
        if (!out.milestones.some(m => m.date === date)) {
          out.milestones.push({ id: uid(), name: label, date, completed: false });
        }
      });
    }
    return { data: out, importedSessions, importedTests };
  }

  // Analytics helpers
  function computeStats(data, fromDate, toDate) {
    const sessions = data.sessions.filter(s => (!fromDate || s.date >= fromDate) && (!toDate || s.date <= toDate));
    let minutes = 0, questions = 0, correct = 0;
    const bySub = {};
    const byDate = {};

    sessions.forEach(s => {
      const min = Number(s.minutes) || 0;
      const q = Number(s.questions) || 0;
      const c = Number(s.correct) || 0;
      minutes += min;
      questions += q;
      correct += c;
      if (!bySub[s.subjectId]) bySub[s.subjectId] = { minutes: 0, questions: 0, correct: 0, sessions: 0 };
      bySub[s.subjectId].minutes += min;
      bySub[s.subjectId].questions += q;
      bySub[s.subjectId].correct += c;
      bySub[s.subjectId].sessions += 1;

      if (!byDate[s.date]) byDate[s.date] = { minutes: 0, questions: 0, correct: 0 };
      byDate[s.date].minutes += min;
      byDate[s.date].questions += q;
      byDate[s.date].correct += c;
    });

    const accuracy = questions > 0 ? Math.round((correct / questions) * 100) : null;
    return { sessions, minutes, questions, correct, accuracy, bySub, byDate };
  }

  function getAllTimeBounds(data, fallbackToday) {
    const today = fallbackToday || todayYMD();
    let earliest = null;
    for (const s of (data?.sessions || [])) {
      if (s?.date && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && (!earliest || s.date < earliest)) {
        earliest = s.date;
      }
    }
    for (const t of (data?.tests || [])) {
      if (t?.date && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && (!earliest || t.date < earliest)) {
        earliest = t.date;
      }
    }
    const from = earliest || today;
    const spanDays = Math.max(1, Math.round((new Date(today + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000) + 1);
    return { from, to: today, spanDays };
  }

  function bucketStudyBars(st, from, to, dailyGoalHours = 6) {
    const goalMin = (Number(dailyGoalHours) || 6) * 60;
    const startMs = new Date(from + 'T00:00:00').getTime();
    const endMs = new Date(to + 'T00:00:00').getTime();
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    const items = [];
    if (spanDays <= 45) {
      for (let i = 0; i < spanDays; i++) {
        const d = addDays(from, i);
        const mins = (st.byDate[d] && st.byDate[d].minutes) || 0;
        items.push({
          label: spanDays <= 14 ? formatDateShort(d).replace(/\s.*/, '') : formatDateShort(d).split(' ')[0],
          value: Number((mins / 60).toFixed(1)),
          highlight: mins >= goalMin,
          title: `${formatDateShort(d)}: ${hm(mins)}`
        });
      }
      return { mode: 'daily', spanDays, items };
    }
    // Auto-bucket by 7-day weeks when spanning > 45 days so SVG bars stay crisp & fast
    for (let i = 0; i < spanDays; i += 7) {
      const ws = addDays(from, i);
      const we = addDays(from, Math.min(spanDays - 1, i + 6));
      let mins = 0;
      let daysInBucket = 0;
      for (let j = i; j <= Math.min(spanDays - 1, i + 6); j++) {
        const d = addDays(from, j);
        mins += (st.byDate[d] && st.byDate[d].minutes) || 0;
        daysInBucket++;
      }
      items.push({
        label: formatDateShort(ws),
        value: Number((mins / 60).toFixed(1)),
        highlight: mins >= goalMin * Math.min(daysInBucket, 5),
        title: `${formatDateShort(ws)} – ${formatDateShort(we)}: ${hm(mins)}`
      });
    }
    return { mode: 'weekly', spanDays, items };
  }

  function computeStreak(data) {
    const t = todayYMD();
    let streak = 0;
    let best = 0;
    const holidays = new Set(data.shop && Array.isArray(data.shop.holidays) ? data.shop.holidays : []);
    const activeDates = new Set(data.sessions.filter(s => s.minutes > 0).map(s => s.date));

    // Check current streak going backwards (allow today to be in-progress)
    let cursor = t;
    if (!activeDates.has(cursor) && !holidays.has(cursor)) {
      cursor = addDays(cursor, -1);
    }
    while (activeDates.has(cursor) || holidays.has(cursor)) {
      streak++;
      cursor = addDays(cursor, -1);
      if (streak > 3650) break;
    }

    // Best streak across recorded dates
    const sorted = [...new Set([...activeDates, ...holidays])].sort();
    let run = 0, prev = null;
    sorted.forEach(d => {
      if (prev && addDays(prev, 1) === d) run++;
      else run = 1;
      if (run > best) best = run;
      prev = d;
    });

    return { current: streak, best };
  }

  function xpBalance(data) {
    const lifetime = data.xpLedger.filter(e => e.xp > 0).reduce((a, b) => a + b.xp, 0);
    const balance = data.xpLedger.reduce((a, b) => a + b.xp, 0);
    return { lifetime, balance };
  }

  function completionPct(data, date) {
    const active = data.subjects.filter(s => !s.archived);
    if (!active.length) return 0;
    const doneMap = data.completions[date] || {};
    const logged = new Set(data.sessions.filter(s => s.date === date && s.minutes > 0).map(s => s.subjectId));
    const doneCount = active.filter(s => doneMap[s.id] || logged.has(s.id)).length;
    return Math.round((doneCount / active.length) * 100);
  }

  function loadTheme() {
    try {
      return localStorage.getItem(THEME_KEY) || 'light';
    } catch (_) {
      return 'light';
    }
  }

  function saveTheme(theme) {
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
  }

  return {
    uid, todayYMD, addDays, formatDateShort, formatDateLong, daysUntil, hm, initials,
    loadIndex, saveIndex, loadStudentData, saveStudentData, normalizeData,
    createEmptyStudentData, addStudent, deleteStudent, renameStudent, setActiveStudent,
    importLegacyV1, computeStats, getAllTimeBounds, bucketStudyBars, computeStreak, xpBalance, completionPct,
    loadTheme, saveTheme
  };
})();
