// StudyOS PostgreSQL Cloud Sync Adapter
// When signed in: PostgreSQL is the single source of truth for ALL original StudyOS tabs.
// When signed out / offline: original localStorage mode keeps working separately and untouched.
window.StudyCloudSync = (function () {
  const api = window.StudyAPI;
  const offline = window.StudyOffline;
  let active = false;
  let currentUserId = null;
  let index = null;
  const dataByWid = new Map();
  const prevByWid = new Map();
  let syncQueue = Promise.resolve();
  let socketsBound = false;
  let lastPullAtMs = 0;
  let lastStatus = 'Saved';

  function getDeviceId() {
    try {
      let id = localStorage.getItem('studyos.deviceId');
      if (!id) {
        id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-5);
        localStorage.setItem('studyos.deviceId', id);
      }
      return id;
    } catch (_) {
      return 'dev_mem_' + Date.now().toString(36);
    }
  }
  const DEVICE_ID = getDeviceId();

  function clone(v) {
    try { return structuredClone(v); } catch (_) { return JSON.parse(JSON.stringify(v)); }
  }

  function mapExportToStudentData(exp) {
    const ws = exp.workspace || {};
    const fs = exp.focusSettings || {};
    const completions = {};
    for (const c of (exp.completions || [])) {
      if (!c.completed) continue;
      if (!completions[c.localDate]) completions[c.localDate] = {};
      completions[c.localDate][c.subjectId] = true;
    }

    const freezesList = Array.isArray(exp.streakFreezes) ? exp.streakFreezes : [];
    const holidays = freezesList.filter(f => f.kind === 'holiday' || f.targetDate || f.localDate).map(f => f.targetDate || f.localDate).filter(Boolean);
    const weekStart = (() => {
      const d = new Date();
      d.setDate(d.getDate() - d.getDay());
      return d.toISOString().slice(0, 10);
    })();
    const usedThisWeek = freezesList.filter(f => (f.targetDate || f.localDate || '') >= weekStart).length;

    return {
      version: 2,
      trackId: ws.trackId || 'custom',
      trackName: ws.trackName || 'StudyOS Workspace',
      marking: {
        correct: Number(ws.markCorrect ?? 4),
        incorrect: Number(ws.markIncorrect ?? -1)
      },
      dailyGoalHours: Number(ws.dailyGoalHours || 6),
      gamification: ws.gamificationEnabled !== false,
      subjects: (exp.subjects || []).map(s => ({
        id: s.id,
        name: s.name,
        color: s.color || '#1f4db8',
        dailyMinutes: Number(s.dailyMinutes) || 60,
        dailyQuestions: Number(s.dailyQuestions) || 15,
        archived: Boolean(s.archived)
      })),
      chapters: (exp.chapters || []).map(c => ({
        id: c.id,
        subjectId: c.subjectId,
        name: c.name,
        status: c.status || 'In Progress',
        confidence: Number(c.confidence) || 3,
        lectureTotalMin: Math.max(0, Math.round(Number(c.lectureTotalMin) || 0)),
        practiceTarget: Math.max(0, Math.round(Number(c.practiceTarget) || 0)),
        notes: c.notes || '',
        url: c.resourceUrl || '',
        lastVideoTimestampSec: Math.max(0, Math.round(Number(c.lastVideoTimestampSec) || 0)),
        createdAt: c.createdAt ? new Date(c.createdAt).getTime() : Date.now()
      })),
      sessions: (exp.sessions || []).map(s => ({
        id: s.id,
        date: s.localDate,
        subjectId: s.subjectId || 'general',
        chapterId: s.chapterId || null,
        chapter: s.chapterName || '',
        activity: s.activity || 'Study',
        minutes: Math.max(0, Math.round(Number(s.minutes) || 0)),
        durationSec: Math.max(0, Math.round(Number(s.durationSec) || 0)),
        questions: Math.max(0, Math.round(Number(s.questions) || 0)),
        correct: Math.max(0, Math.round(Number(s.correct) || 0)),
        incorrect: Math.max(0, Math.round(Number(s.incorrect) || 0)),
        unanswered: Math.max(0, Math.round(Number(s.unanswered) || 0)),
        lectureStartSec: s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec))) : null,
        lectureEndSec: s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec))) : null,
        notes: s.notes || '',
        source: s.source || 'manual',
        createdAt: s.createdAt ? new Date(s.createdAt).getTime() : Date.now()
      })),
      tests: (exp.tests || []).map(t => ({
        id: t.id,
        date: t.localDate,
        name: t.name,
        subjectId: t.subjectId || 'all',
        totalQ: Number(t.totalQ) || 0,
        attempted: Number(t.attempted) || 0,
        correct: Number(t.correct) || 0,
        incorrect: Number(t.incorrect) || 0,
        minutes: Number(t.minutes) || 0,
        score: Number(t.score) || 0,
        maxScore: Number(t.maxScore) || 100,
        notes: t.notes || ''
      })),
      mistakes: (exp.mistakes || []).map(m => ({
        id: m.id,
        date: m.localDate,
        subjectId: m.subjectId || 'general',
        tag: m.tag || 'Conceptual',
        prompt: m.prompt || '',
        resolution: m.resolution || '',
        reviewed: Boolean(m.reviewed)
      })),
      habits: (exp.habits || []).map(h => ({
        id: h.id,
        name: h.name,
        target: Number(h.target) || 1,
        unit: h.unit || 'session',
        logs: h.logs && typeof h.logs === 'object' ? { ...h.logs } : {}
      })),
      milestones: (exp.milestones || []).map(ms => ({
        id: ms.id,
        name: ms.name,
        date: ms.targetDate,
        completed: Boolean(ms.completed)
      })),
      completions,
      xpLedger: (exp.xpLedger || []).map(e => ({
        id: e.id,
        date: e.localDate,
        xp: Number(e.xp) || 0,
        reason: e.reason || '',
        type: e.type || (Number(e.xp) >= 0 ? 'earn' : 'spend')
      })),
      shop: {
        freezes: Math.max(0, Number(exp.settings?.freezes || 0)),
        usedThisWeek,
        holidays
      },
      focusConfig: {
        focusMin: Math.max(1, Number(fs.focusMin) || 50),
        breakMin: Math.max(0, Number(fs.breakMin) || 10),
        rounds: Math.max(1, Math.min(12, Number(fs.rounds) || 3)),
        autoStart: fs.autoStart !== false,
        sound: fs.sound !== false
      }
    };
  }

  function setStatus(status) {
    lastStatus = status;
    const pill = document.getElementById('sync-status-pill');
    if (!pill) return;
    pill.textContent = status;
    pill.style.cursor = status.startsWith('Sync failed') ? 'pointer' : 'default';
    pill.title = status.startsWith('Sync failed') ? 'Tap to retry syncing with cloud' : 'Cloud sync status';
    pill.className = 'badge ' + (
      status === 'Saved' || status === 'Cloud DB' ? 'badge-ok'
        : status === 'Saving' || status === 'Syncing…' ? 'badge-accent'
        : status === 'Offline' || status === 'Pending sync' ? 'badge-warn'
        : 'badge-bad'
    );
  }

  const OUTBOX_KEY = 'studyos.syncOutbox.v1';
  let outboxFlushing = false;
  let remotePullTimer = null;
  let bgPollInterval = null;

  function loadOutbox() {
    try {
      const raw = localStorage.getItem(OUTBOX_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveOutbox(items) {
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(items)); } catch (_) {}
  }

  function enqueueOutbox(entry) {
    const q = loadOutbox();
    const key = entry.clientId || entry.idempotencyKey;
    if (key && q.some(x => (x.clientId || x.idempotencyKey) === key)) return q;
    q.push({ ...entry, queuedAt: Date.now() });
    saveOutbox(q);
    setStatus(navigator.onLine ? 'Pending sync' : 'Offline');
    return q;
  }

  function normalizeSessionPayload(s, wid) {
    const clientId = String(s.clientId || s.idempotencyKey || `ui:${s.id || Date.now()}`).slice(0, 100);
    const minutes = Math.max(1, Math.round(Number(s.minutes ?? s.durationMin) || 1));
    const questions = Math.max(0, Math.round(Number(s.questions) || 0));
    const correct = Math.max(0, Math.min(questions, Math.round(Number(s.correct) || 0)));
    const incorrect = s.incorrect != null ? Math.max(0, Math.round(Number(s.incorrect))) : Math.max(0, questions - correct);
    const unanswered = Math.max(0, Math.round(Number(s.unanswered) || 0));
    return {
      workspaceId: wid,
      clientId,
      idempotencyKey: clientId,
      deviceId: DEVICE_ID,
      subjectId: s.subjectId || null,
      chapterId: s.chapterId || null,
      chapterName: s.chapter || s.chapterName || '',
      localDate: s.date || s.localDate,
      activity: s.activity || 'Study',
      minutes,
      questions,
      correct,
      incorrect,
      unanswered,
      lectureStartSec: s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec))) : null,
      lectureEndSec: s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec))) : null,
      notes: s.notes || s.note || '',
      source: ['manual', 'focus', 'timer', 'migration'].includes(s.source) ? s.source : 'manual'
    };
  }

  async function flushOutbox() {
    if (outboxFlushing || !active || !api?.createSession) return { synced: 0, remaining: loadOutbox().length };
    const q = loadOutbox();
    if (!q.length) return { synced: 0, remaining: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('Offline');
      return { synced: 0, remaining: q.length };
    }
    outboxFlushing = true;
    const remaining = [];
    let synced = 0;
    try {
      for (const item of q) {
        const targetWid = item.workspaceId || index?.activeId;
        if (!targetWid) { remaining.push(item); continue; }
        try {
          await api.createSession(targetWid, item.payload);
          synced++;
        } catch (err) {
          console.error('[StudyOS Sync Outbox] Failed to flush session:', err?.status, err?.message, item.clientId);
          if (err && err.status >= 400 && err.status < 500 && err.status !== 429) {
            window.StudyApp?.toast?.(`Session sync rejected: ${err.message || 'Invalid data'}`, 'bad');
          } else {
            remaining.push(item);
          }
        }
      }
      saveOutbox(remaining);
      if (remaining.length) setStatus('Pending sync');
      else if (synced > 0) setStatus('Saved');
      return { synced, remaining: remaining.length };
    } finally {
      outboxFlushing = false;
    }
  }

  async function syncSessionNow(sessionObj, widOverride = null) {
    const wid = widOverride || index?.activeId || window.StudySession?.getWorkspaceId?.();
    if (!active || !wid || !api?.createSession) return { ok: false, offline: true };
    const payload = normalizeSessionPayload(sessionObj, wid);
    try {
      const res = await api.createSession(wid, payload);
      setStatus('Saved');
      if (res?.beatScreenTimeBonus?.awarded) {
        window.StudyApp?.toast?.('🏆 Study Time beat your Screen Time! +75 Bonus XP', 'ok');
      }
      // Refresh authoritative server state so IDs, XP & chapters stay aligned across devices
      setTimeout(() => { pullFromCloud(true).catch(() => {}); }, 250);
      return { ok: true, res, clientId: payload.clientId };
    } catch (err) {
      console.error('[StudyOS Sync] POST /sessions failed:', err?.status, err?.message, payload.clientId);
      const isClientErr = err && err.status >= 400 && err.status < 500 && err.status !== 429;
      if (isClientErr) {
        setStatus('Sync failed — Retry');
        window.StudyApp?.toast?.(`Could not sync session: ${err.message || 'Invalid data'}`, 'bad');
        return { ok: false, error: err };
      }
      enqueueOutbox({ workspaceId: wid, clientId: payload.clientId, payload });
      window.StudyApp?.toast?.('Saved locally — syncing when online', 'warn');
      return { ok: false, queued: true, clientId: payload.clientId };
    }
  }

  async function pullFromCloud(force = false) {
    if (!active || !index?.activeId) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('Offline');
      return null;
    }
    const now = Date.now();
    if (!force && now - lastPullAtMs < 2000) return null;
    lastPullAtMs = now;
    try {
      setStatus('Syncing…');
      await flushOutbox();
      const mapped = await refreshWorkspace(index.activeId, true);
      setStatus(loadOutbox().length ? 'Pending sync' : 'Saved');
      return mapped;
    } catch (err) {
      console.warn('[StudyOS Sync] pullFromCloud failed:', err?.message);
      setStatus('Sync failed — Retry');
      return null;
    }
  }

  async function refreshWorkspace(wid, rerender = true) {
    if (!active || !wid) return null;
    const exp = await api.exportWorkspace(wid);
    const mapped = mapExportToStudentData(exp);
    dataByWid.set(wid, mapped);
    prevByWid.set(wid, clone(mapped));
    if (rerender && window.StudyApp && index?.activeId === wid) {
      window.StudyApp.applyCloudState(index, mapped);
    }
    return mapped;
  }

  async function diffAndSync(wid, prev, next) {
    if (!prev || !next) return;
    setStatus('Saving');

    // 1. Workspace settings & marking
    if (
      prev.dailyGoalHours !== next.dailyGoalHours ||
      prev.gamification !== next.gamification ||
      prev.marking?.correct !== next.marking?.correct ||
      prev.marking?.incorrect !== next.marking?.incorrect
    ) {
      await api.updateWorkspace(wid, {
        dailyGoalHours: Number(next.dailyGoalHours) || 6,
        gamificationEnabled: next.gamification !== false,
        markCorrect: Number(next.marking?.correct ?? 4),
        markIncorrect: Number(next.marking?.incorrect ?? -1)
      });
    }

    // 2. Focus Timer settings
    if (JSON.stringify(prev.focusConfig) !== JSON.stringify(next.focusConfig)) {
      const fc = next.focusConfig || {};
      await api.saveFocusSettings(wid, {
        focusMin: Math.max(1, Number(fc.focusMin) || 50),
        breakMin: Math.max(0, Number(fc.breakMin) || 10),
        rounds: Math.max(1, Math.min(12, Number(fc.rounds) || 3)),
        autoStart: fc.autoStart !== false,
        sound: fc.sound !== false
      });
    }

    // 3. Subjects (add / archive / edit)
    const prevSubs = new Map((prev.subjects || []).map(s => [s.id, s]));
    for (const s of (next.subjects || [])) {
      const old = prevSubs.get(s.id);
      if (!old) {
        await api.createSubject(wid, { name: s.name, color: s.color, dailyMinutes: s.dailyMinutes, dailyQuestions: s.dailyQuestions });
      } else if (old.archived !== s.archived || old.name !== s.name || old.dailyMinutes !== s.dailyMinutes || old.dailyQuestions !== s.dailyQuestions) {
        await api.updateSubject(wid, s.id, { name: s.name, archived: Boolean(s.archived), dailyMinutes: s.dailyMinutes, dailyQuestions: s.dailyQuestions });
      }
    }

    // 4. Chapters (add / update status/notes/length/vpos/url / delete)
    const prevCh = new Map((prev.chapters || []).map(c => [c.id, c]));
    const nextChIds = new Set((next.chapters || []).map(c => c.id));
    for (const c of (next.chapters || [])) {
      const old = prevCh.get(c.id);
      if (!old) {
        await api.createChapter(wid, {
          subjectId: c.subjectId,
          name: c.name,
          status: c.status || 'In Progress',
          confidence: Number(c.confidence) || 3,
          lectureTotalMin: Math.max(0, Math.round(Number(c.lectureTotalMin) || 0)),
          lastVideoTimestampSec: Math.max(0, Math.round(Number(c.lastVideoTimestampSec) || 0)),
          practiceTarget: Math.max(0, Math.round(Number(c.practiceTarget) || 0)),
          notes: c.notes || '',
          resourceUrl: c.url || ''
        });
      } else if (
        old.status !== c.status ||
        old.notes !== c.notes ||
        old.name !== c.name ||
        old.confidence !== c.confidence ||
        old.lectureTotalMin !== c.lectureTotalMin ||
        old.lastVideoTimestampSec !== c.lastVideoTimestampSec ||
        old.url !== c.url
      ) {
        await api.updateChapter(wid, c.id, {
          status: c.status,
          notes: c.notes,
          name: c.name,
          confidence: Number(c.confidence) || 3,
          lectureTotalMin: Math.max(0, Math.round(Number(c.lectureTotalMin) || 0)),
          lastVideoTimestampSec: Math.max(0, Math.round(Number(c.lastVideoTimestampSec) || 0)),
          resourceUrl: c.url || ''
        });
      }
    }
    for (const old of (prev.chapters || [])) {
      if (!nextChIds.has(old.id)) await api.deleteChapter(wid, old.id).catch(() => {});
    }

    // 5. Study Sessions (add / edit / delete)
    const prevSesMap = new Map((prev.sessions || []).map(s => [s.id, s]));
    const nextSes = new Set((next.sessions || []).map(s => s.id));
    for (const s of (next.sessions || [])) {
      const old = prevSesMap.get(s.id);
      if (!old) {
        const clientId = String(s.clientId || s.idempotencyKey || `ui:${s.id}`).slice(0, 100);
        const payload = {
          clientId,
          idempotencyKey: clientId,
          deviceId: DEVICE_ID,
          subjectId: s.subjectId || null,
          chapterId: s.chapterId || null,
          chapterName: s.chapter || '',
          localDate: s.date,
          activity: s.activity || 'Study',
          minutes: Math.max(1, Math.round(Number(s.minutes) || 1)),
          questions: Math.max(0, Math.round(Number(s.questions) || 0)),
          correct: Math.max(0, Math.round(Number(s.correct) || 0)),
          incorrect: Math.max(0, Math.round(Number(s.incorrect) || 0)),
          unanswered: Math.max(0, Math.round(Number(s.unanswered) || 0)),
          lectureStartSec: s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec))) : null,
          lectureEndSec: s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec))) : null,
          notes: s.notes || '',
          source: ['manual', 'focus', 'timer', 'migration'].includes(s.source) ? s.source : 'manual'
        };
        try { await api.createSession(wid, payload); }
        catch (err) {
          console.error('[StudyOS Sync] diffAndSync POST /sessions failed:', err?.status, err?.message, clientId);
          if (!navigator.onLine || !err.status || err.status >= 500 || err.status === 429) {
            enqueueOutbox({ workspaceId: wid, clientId, payload });
            window.StudyApp?.toast?.('Saved locally — syncing when online', 'warn');
          } else {
            window.StudyApp?.toast?.(`Could not sync session: ${err.message || 'Invalid data'}`, 'bad');
            throw err;
          }
        }
      } else if (
        old.minutes !== s.minutes ||
        old.questions !== s.questions ||
        old.correct !== s.correct ||
        old.incorrect !== s.incorrect ||
        old.unanswered !== s.unanswered ||
        old.lectureStartSec !== s.lectureStartSec ||
        old.lectureEndSec !== s.lectureEndSec ||
        old.activity !== s.activity ||
        old.chapter !== s.chapter ||
        old.chapterId !== s.chapterId ||
        old.notes !== s.notes
      ) {
        await api.updateSession(wid, s.id, {
          subjectId: s.subjectId || null,
          chapterId: s.chapterId || null,
          chapterName: s.chapter || '',
          activity: s.activity || 'Study',
          minutes: Math.max(1, Math.round(Number(s.minutes) || 1)),
          questions: Math.max(0, Math.round(Number(s.questions) || 0)),
          correct: Math.max(0, Math.round(Number(s.correct) || 0)),
          incorrect: Math.max(0, Math.round(Number(s.incorrect) || 0)),
          unanswered: Math.max(0, Math.round(Number(s.unanswered) || 0)),
          lectureStartSec: s.lectureStartSec != null ? Math.max(0, Math.round(Number(s.lectureStartSec))) : null,
          lectureEndSec: s.lectureEndSec != null ? Math.max(0, Math.round(Number(s.lectureEndSec))) : null,
          notes: s.notes || ''
        }).catch((err) => {
          console.error('[StudyOS Sync] PATCH /sessions failed:', err?.status, err?.message, s.id);
          setStatus('Sync failed — Retry');
        });
      }
    }
    for (const old of (prev.sessions || [])) {
      if (!nextSes.has(old.id)) await api.deleteSession(wid, old.id).catch(() => {});
    }

    // 6. Daily Completions
    const allDates = new Set([...Object.keys(prev.completions || {}), ...Object.keys(next.completions || {})]);
    for (const date of allDates) {
      const pm = prev.completions?.[date] || {};
      const nm = next.completions?.[date] || {};
      const allSubs = new Set([...Object.keys(pm), ...Object.keys(nm)]);
      for (const sid of allSubs) {
        if (Boolean(pm[sid]) !== Boolean(nm[sid])) {
          await api.setCompletion(wid, { subjectId: sid, localDate: date, completed: Boolean(nm[sid]) });
        }
      }
    }

    // 7. Tests (add / delete)
    const prevT = new Set((prev.tests || []).map(t => t.id));
    const nextT = new Set((next.tests || []).map(t => t.id));
    for (const t of (next.tests || [])) {
      if (!prevT.has(t.id)) {
        await api.createTest(wid, {
          name: t.name,
          localDate: t.date,
          subjectId: t.subjectId === 'all' ? null : (t.subjectId || null),
          totalQ: Math.max(1, Number(t.totalQ) || 1),
          correct: Math.max(0, Number(t.correct) || 0),
          incorrect: Math.max(0, Number(t.incorrect) || 0),
          minutes: Math.max(0, Number(t.minutes) || 0),
          notes: t.notes || ''
        });
      }
    }
    for (const old of (prev.tests || [])) {
      if (!nextT.has(old.id)) await api.deleteTest(wid, old.id).catch(() => {});
    }

    // 8. Mistakes (add / toggle reviewed / delete)
    const prevM = new Map((prev.mistakes || []).map(m => [m.id, m]));
    const nextMIds = new Set((next.mistakes || []).map(m => m.id));
    for (const m of (next.mistakes || [])) {
      const old = prevM.get(m.id);
      if (!old) {
        await api.createMistake(wid, {
          subjectId: m.subjectId || null,
          tag: ['Conceptual', 'Silly Mistake', 'Time Pressure', 'Unattempted'].includes(m.tag) ? m.tag : 'Conceptual',
          prompt: m.prompt,
          resolution: m.resolution || ''
        });
      } else if (old.reviewed !== m.reviewed || old.resolution !== m.resolution) {
        await api.updateMistake(wid, m.id, { reviewed: Boolean(m.reviewed), resolution: m.resolution || '' });
      }
    }
    for (const old of (prev.mistakes || [])) {
      if (!nextMIds.has(old.id)) await api.deleteMistake(wid, old.id).catch(() => {});
    }

    // 9. Habits & Logs (create / edit / soft-delete / log)
    const prevH = new Map((prev.habits || []).map(h => [h.id || h.name, h]));
    const nextHIds = new Set((next.habits || []).map(h => h.id || h.name));
    for (const h of (next.habits || [])) {
      const key = h.id || h.name;
      const old = prevH.get(key);
      if (!old) {
        await api.createHabit(wid, { name: h.name, target: Math.max(1, Number(h.target) || 1), unit: h.unit || 'session' });
      } else if (h.id) {
        if (old.name !== h.name || Number(old.target) !== Number(h.target) || old.unit !== h.unit) {
          await api.updateHabit(wid, h.id, { name: h.name, target: Math.max(1, Number(h.target) || 1), unit: h.unit || 'session' });
        }
        const logDates = new Set([...Object.keys(old.logs || {}), ...Object.keys(h.logs || {})]);
        for (const d of logDates) {
          if (Number(old.logs?.[d] || 0) !== Number(h.logs?.[d] || 0)) {
            await api.logHabit(wid, h.id, { localDate: d, value: Math.max(0, Number(h.logs?.[d]) || 0) });
          }
        }
      }
    }
    for (const old of (prev.habits || [])) {
      const key = old.id || old.name;
      if (old.id && !nextHIds.has(key)) {
        await api.deleteHabit(wid, old.id).catch(() => {});
      }
    }

    // 10. Milestones (full CRUD: create, edit name/date/completed, delete)
    const prevMs = new Map((prev.milestones || []).map(ms => [ms.id, ms]));
    const nextMsIds = new Set();
    for (const ms of (next.milestones || [])) {
      nextMsIds.add(ms.id);
      const old = prevMs.get(ms.id);
      if (!old) {
        await api.createMilestone(wid, { name: ms.name, targetDate: ms.date, completed: Boolean(ms.completed) });
      } else if (old.completed !== ms.completed || old.name !== ms.name || old.date !== ms.date) {
        await api.updateMilestone(wid, ms.id, {
          name: ms.name,
          targetDate: ms.date,
          completed: Boolean(ms.completed)
        });
      }
    }
    for (const old of (prev.milestones || [])) {
      if (old.id && !nextMsIds.has(old.id)) {
        await api.deleteMilestone(wid, old.id).catch(() => {});
      }
    }

    // 11. XP Store purchases (Holiday Pass / Streak Freeze — server calculates & validates XP)
    const prevHol = new Set(prev.shop?.holidays || []);
    for (const d of (next.shop?.holidays || [])) {
      if (!prevHol.has(d)) {
        await api.purchaseXp(wid, { itemType: 'holiday', targetDate: d, idempotencyKey: `hol:${wid}:${d}` }).catch(() => {});
      }
    }
    if ((next.shop?.freezes || 0) > (prev.shop?.freezes || 0)) {
      await api.purchaseXp(wid, { itemType: 'freeze', idempotencyKey: `frz:${wid}:${Date.now()}` }).catch(() => {});
    }

    // Refresh from PostgreSQL so DB IDs, XP ledger & streaks stay strictly authoritative
    await refreshWorkspace(wid, true);
    setStatus('Saved');
  }

  function queueSave(wid, nextData) {
    if (!active || !wid) return;
    const snapNext = clone(nextData);
    dataByWid.set(wid, snapNext);
    syncQueue = syncQueue
      .then(() => {
        // Read latest prev INSIDE the queue so rapid sequential edits never diff against stale data
        const latestPrev = prevByWid.get(wid);
        return diffAndSync(wid, latestPrev, snapNext);
      })
      .catch((err) => {
        setStatus('Sync failed — Retry');
        window.StudySession?.toast?.(`Cloud sync failed: ${err.message}`, true);
      });
  }

  function bindCrossDeviceSync() {
    if (socketsBound) return;
    socketsBound = true;

    const rt = window.StudyRealtime;
    if (rt && typeof rt.on === 'function') {
      const handleRemoteUpdate = (p) => {
        if (!active || !index?.activeId) return;
        if (p?.sourceDeviceId && p.sourceDeviceId === DEVICE_ID) return; // ignore our own echo
        if (p?.workspaceId && p.workspaceId !== index.activeId) return;
        clearTimeout(remotePullTimer);
        remotePullTimer = setTimeout(() => { pullFromCloud(true); }, 400);
      };
      rt.on('sync:sessions_updated', handleRemoteUpdate);
      rt.on('workspace:updated', handleRemoteUpdate);
      rt.on('workspace:sync', handleRemoteUpdate);
      rt.on('study:updated', handleRemoteUpdate);
      rt.on('connect', () => { if (active) { flushOutbox(); pullFromCloud(false); } });
      rt.on('reconnect', () => { if (active) { flushOutbox(); pullFromCloud(true); } });
    }

    let wakeSyncTimer = null;
    const scheduleWakeSync = () => {
      clearTimeout(wakeSyncTimer);
      wakeSyncTimer = setTimeout(() => {
        if (!active || document.hidden) return;
        // Skip full rerender if user is actively typing in an input/textarea or has a modal open
        const tag = document.activeElement?.tagName;
        const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        const modalOpen = Boolean(document.getElementById('modal-root')?.innerHTML.trim());
        if (typing || modalOpen) return;
        pullFromCloud(false);
      }, 600);
    };

    if (!bgPollInterval) {
      bgPollInterval = setInterval(() => {
        if (!active || document.hidden) return;
        const tag = document.activeElement?.tagName;
        const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        const modalOpen = Boolean(document.getElementById('modal-root')?.innerHTML.trim());
        if (typing || modalOpen) return;
        pullFromCloud(false);
      }, 30000);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && active) scheduleWakeSync();
    });
    window.addEventListener('focus', () => {
      if (active) scheduleWakeSync();
    });
    window.addEventListener('pageshow', () => {
      if (active) scheduleWakeSync();
    });
    window.addEventListener('online', () => {
      if (active) { flushOutbox(); scheduleWakeSync(); }
    });
    document.addEventListener('click', (e) => {
      if (e.target?.id === 'sync-status-pill' && (lastStatus.startsWith('Sync failed') || lastStatus === 'Pending sync')) {
        pullFromCloud(true);
      }
    });
  }

  async function hydrateAccount(user, preferredWid) {
    if (!user) {
      active = false;
      currentUserId = null;
      index = null;
      dataByWid.clear();
      prevByWid.clear();
      window.StudyApp?.setCloudMode?.(false);
      return;
    }

    bindCrossDeviceSync();

    // Clear previous user's in-memory state immediately so accounts never mix
    if (currentUserId !== user.id) {
      dataByWid.clear();
      prevByWid.clear();
    }
    currentUserId = user.id;
    active = true;
    setStatus('Syncing…');

    try {
      const wsRes = await api.workspaces();
      const workspaces = wsRes.workspaces || [];
      if (!workspaces.length) {
        window.StudyApp?.setCloudMode?.(false);
        return;
      }

      const activeId = workspaces.some(w => w.id === preferredWid) ? preferredWid : workspaces[0].id;
      index = {
        activeId,
        students: workspaces.map(w => ({
          id: w.id,
          name: w.name,
          trackId: w.trackId || 'custom',
          targetYear: w.targetYear || '2027',
          createdAt: w.createdAt ? new Date(w.createdAt).getTime() : Date.now()
        }))
      };
      window.StudySession?.setWorkspaceId?.(activeId);

      await flushOutbox();
      const mapped = await refreshWorkspace(activeId, false);
      window.StudyApp?.setCloudMode?.(true, index, mapped);
      setStatus(loadOutbox().length ? 'Pending sync' : 'Saved');
    } catch (err) {
      setStatus('Sync failed — Retry');
      window.StudySession?.toast?.(`Failed to load cloud data: ${err.message}`, true);
    }
  }

  window.addEventListener('studyos:auth', (e) => {
    const d = e.detail || {};
    hydrateAccount(d.backendOnline ? d.user : null, d.workspaceId || null);
  });

  return {
    isActive: () => active,
    getDeviceId: () => DEVICE_ID,
    getIndex: () => index,
    getActiveWorkspaceId: () => index?.activeId || window.StudySession?.getWorkspaceId?.() || null,
    getOutboxCount: () => loadOutbox().length,
    syncSessionNow,
    flushOutbox,
    pullFromCloud,
    loadWorkspace: async (wid) => {
      if (!active) return null;
      index.activeId = wid;
      window.StudySession?.setWorkspaceId?.(wid);
      return refreshWorkspace(wid, false);
    },
    saveWorkspaceData: (wid, data) => queueSave(wid, data),
    refreshActive: () => (active && index?.activeId ? refreshWorkspace(index.activeId, true) : Promise.resolve(null)),
    createWorkspace: async ({ name, trackId, targetYear }) => {
      const res = await api.createWorkspace({ name, trackId, targetYear });
      const w = res.workspace;
      index.students.push({ id: w.id, name: w.name, trackId: w.trackId || trackId, targetYear: w.targetYear || targetYear, createdAt: Date.now() });
      index.activeId = w.id;
      window.StudySession?.setWorkspaceId?.(w.id);
      const data = await refreshWorkspace(w.id, false);
      return { idx: clone(index), stu: index.students[index.students.length - 1], data };
    },
    deleteWorkspace: async (wid) => {
      await api.deleteWorkspace(wid);
      index.students = index.students.filter(s => s.id !== wid);
      dataByWid.delete(wid);
      prevByWid.delete(wid);
      if (index.activeId === wid) index.activeId = index.students[0]?.id;
      window.StudySession?.setWorkspaceId?.(index.activeId);
      return clone(index);
    },
    renameWorkspace: async (wid, name, targetYear) => {
      await api.updateWorkspace(wid, { ...(name ? { name } : {}), ...(targetYear ? { targetYear } : {}) });
      const s = index.students.find(x => x.id === wid);
      if (s) { if (name) s.name = name; if (targetYear) s.targetYear = targetYear; }
      return clone(index);
    }
  };
})();
