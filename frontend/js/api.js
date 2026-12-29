// StudyOS v3 Frontend REST API Client (cookie-based sessions, zero secrets stored in localStorage)
window.StudyAPI = (function () {
  const BASE = '/api';

  async function request(path, opts = {}) {
    const res = await fetch(`${BASE}${path}`, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.headers || {})
      },
      ...opts,
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    if (!res.ok) {
      const err = new Error(json?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = json?.error?.code || 'HTTP_ERROR';
      err.details = json?.error?.details;
      throw err;
    }
    return json;
  }

  return {
    // Health
    health: () => request('/health'),

    // Auth
    me: () => request('/auth/me'),
    register: (body) => request('/auth/register', { method: 'POST', body }),
    login: (body) => request('/auth/login', { method: 'POST', body }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    updateMe: (body) => request('/auth/me', { method: 'PATCH', body }),
    changePassword: (body) => request('/auth/change-password', { method: 'POST', body }),
    forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: { email } }),
    resetPassword: (body) => request('/auth/reset-password', { method: 'POST', body }),

    // Tracks & Workspaces
    tracks: () => request('/tracks'),
    workspaces: () => request('/workspaces'),
    createWorkspace: (body) => request('/workspaces', { method: 'POST', body }),
    updateWorkspace: (wid, body) => request(`/workspaces/${wid}`, { method: 'PATCH', body }),
    deleteWorkspace: (wid) => request(`/workspaces/${wid}`, { method: 'DELETE' }),
    saveFocusSettings: (wid, body) => request(`/workspaces/${wid}/focus-settings`, { method: 'PUT', body }),

    // Dashboard & Analytics
    dashboard: (wid) => request(`/workspaces/${wid}/dashboard`),
    analytics: (wid, days = 14) => request(`/workspaces/${wid}/analytics?days=${days}`),

    // Subjects, Chapters, Sessions, Completions
    subjects: (wid) => request(`/workspaces/${wid}/subjects`),
    createSubject: (wid, body) => request(`/workspaces/${wid}/subjects`, { method: 'POST', body }),
    updateSubject: (wid, sid, body) => request(`/workspaces/${wid}/subjects/${sid}`, { method: 'PATCH', body }),
    chapters: (wid, sid) => request(`/workspaces/${wid}/chapters${sid ? `?subjectId=${sid}` : ''}`),
    createChapter: (wid, body) => request(`/workspaces/${wid}/chapters`, { method: 'POST', body }),
    updateChapter: (wid, cid, body) => request(`/workspaces/${wid}/chapters/${cid}`, { method: 'PATCH', body }),
    deleteChapter: (wid, cid) => request(`/workspaces/${wid}/chapters/${cid}`, { method: 'DELETE' }),
    sessions: (wid, params = '') => request(`/workspaces/${wid}/sessions${params}`),
    createSession: (wid, body) => request(`/workspaces/${wid}/sessions`, { method: 'POST', body }),
    deleteSession: (wid, sid) => request(`/workspaces/${wid}/sessions/${sid}`, { method: 'DELETE' }),
    setCompletion: (wid, body) => request(`/workspaces/${wid}/completions`, { method: 'PUT', body }),

    // Focus Timer & Laps
    activeTimer: (wid) => request(`/workspaces/${wid}/timer/active`),
    startTimer: (wid, body) => request(`/workspaces/${wid}/timer/start`, { method: 'POST', body }),
    pauseTimer: (wid, tid) => request(`/workspaces/${wid}/timer/${tid}/pause`, { method: 'POST' }),
    resumeTimer: (wid, tid, tabId) => request(`/workspaces/${wid}/timer/${tid}/resume`, { method: 'POST', body: { tabId } }),
    heartbeatTimer: (wid, tid, tabId) => request(`/workspaces/${wid}/timer/${tid}/heartbeat`, { method: 'POST', body: { tabId } }),
    resolveSleep: (wid, tid, countGap) => request(`/workspaces/${wid}/timer/${tid}/resolve-sleep`, { method: 'POST', body: { countGap } }),
    createLap: (wid, tid, body) => request(`/workspaces/${wid}/timer/${tid}/laps`, { method: 'POST', body }),
    pendingLaps: (wid) => request(`/workspaces/${wid}/timer/laps/pending`),
    saveLap: (wid, lapId, body) => request(`/workspaces/${wid}/timer/laps/${lapId}/save`, { method: 'POST', body }),
    discardLap: (wid, lapId) => request(`/workspaces/${wid}/timer/laps/${lapId}`, { method: 'DELETE' }),
    finishTimer: (wid, tid, body) => request(`/workspaces/${wid}/timer/${tid}/finish`, { method: 'POST', body }),

    // Tests, Mistakes, Habits, Milestones, XP
    tests: (wid) => request(`/workspaces/${wid}/tests`),
    createTest: (wid, body) => request(`/workspaces/${wid}/tests`, { method: 'POST', body }),
    deleteTest: (wid, tid) => request(`/workspaces/${wid}/tests/${tid}`, { method: 'DELETE' }),
    mistakes: (wid) => request(`/workspaces/${wid}/mistakes`),
    createMistake: (wid, body) => request(`/workspaces/${wid}/mistakes`, { method: 'POST', body }),
    updateMistake: (wid, mid, body) => request(`/workspaces/${wid}/mistakes/${mid}`, { method: 'PATCH', body }),
    deleteMistake: (wid, mid) => request(`/workspaces/${wid}/mistakes/${mid}`, { method: 'DELETE' }),
    habits: (wid) => request(`/workspaces/${wid}/habits`),
    createHabit: (wid, body) => request(`/workspaces/${wid}/habits`, { method: 'POST', body }),
    logHabit: (wid, hid, body) => request(`/workspaces/${wid}/habits/${hid}/log`, { method: 'PUT', body }),
    milestones: (wid) => request(`/workspaces/${wid}/milestones`),
    createMilestone: (wid, body) => request(`/workspaces/${wid}/milestones`, { method: 'POST', body }),
    updateMilestone: (wid, mid, body) => request(`/workspaces/${wid}/milestones/${mid}`, { method: 'PATCH', body }),
    xp: (wid) => request(`/workspaces/${wid}/xp`),
    purchaseXp: (wid, body) => request(`/workspaces/${wid}/xp/purchase`, { method: 'POST', body }),

    // Migration & AI Study Coach (FreeLLMAPI)
    previewMigration: (wid, backup) => request(`/workspaces/${wid}/migration/preview`, { method: 'POST', body: { backup } }),
    importMigration: (wid, backup) => request(`/workspaces/${wid}/migration/import`, { method: 'POST', body: { backup } }),
    exportWorkspace: (wid) => request(`/workspaces/${wid}/export`),
    aiStatus: (wid) => request(`/workspaces/${wid}/ai/status`),
    askAiCoach: (wid, prompt, model) => request(`/workspaces/${wid}/ai/coach`, { method: 'POST', body: { prompt, model } })
  };
})();
