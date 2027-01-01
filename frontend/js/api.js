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
    updateSession: (wid, sid, body) => request(`/workspaces/${wid}/sessions/${sid}`, { method: 'PATCH', body }),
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
    updateHabit: (wid, hid, body) => request(`/workspaces/${wid}/habits/${hid}`, { method: 'PATCH', body }),
    deleteHabit: (wid, hid) => request(`/workspaces/${wid}/habits/${hid}`, { method: 'DELETE' }),
    logHabit: (wid, hid, body) => request(`/workspaces/${wid}/habits/${hid}/log`, { method: 'PUT', body }),
    milestones: (wid) => request(`/workspaces/${wid}/milestones`),
    createMilestone: (wid, body) => request(`/workspaces/${wid}/milestones`, { method: 'POST', body }),
    updateMilestone: (wid, mid, body) => request(`/workspaces/${wid}/milestones/${mid}`, { method: 'PATCH', body }),
    deleteMilestone: (wid, mid) => request(`/workspaces/${wid}/milestones/${mid}`, { method: 'DELETE' }),
    xp: (wid) => request(`/workspaces/${wid}/xp`),
    purchaseXp: (wid, body) => request(`/workspaces/${wid}/xp/purchase`, { method: 'POST', body }),

    // Migration & AI Study Coach (FreeLLMAPI)
    previewMigration: (wid, backup) => request(`/workspaces/${wid}/migration/preview`, { method: 'POST', body: { backup } }),
    importMigration: (wid, backup, applySettings = false) => request(`/workspaces/${wid}/migration/import`, { method: 'POST', body: { backup, applySettings } }),
    previewBackup: (body) => request('/backup/preview', { method: 'POST', body }),
    importBackup: (body) => request('/backup/import', { method: 'POST', body }),
    exportWorkspace: (wid) => request(`/workspaces/${wid}/export`),
    aiStatus: (wid) => request(`/workspaces/${wid}/ai/status`),
    askAiCoach: (wid, prompt, model) => request(`/workspaces/${wid}/ai/coach`, { method: 'POST', body: { prompt, model } }),

    // v4 Google OAuth & Multi-Exam Onboarding
    googleStatus: () => request('/auth/google/status'),
    googleTokenLogin: (idToken) => request('/auth/google/token', { method: 'POST', body: { idToken } }),
    onboarding: (body) => request('/onboarding', { method: 'POST', body }),

    // v4 Profiles & Privacy
    searchUsers: (q) => request(`/users/search?q=${encodeURIComponent(q || '')}`),
    getMyProfile: () => request('/profile/me'),
    getProfile: (identifier) => request(`/profiles/${encodeURIComponent(identifier)}`),
    updateMyProfile: (body) => request('/profile/me', { method: 'PATCH', body }),
    getPrivacy: () => request('/privacy'),
    savePrivacy: (body) => request('/privacy', { method: 'PUT', body }),

    // v4 Friends & Blocking
    friends: () => request('/friends'),
    sendFriendRequest: (target) => request('/friends/requests', { method: 'POST', body: { target } }),
    respondFriendRequest: (requestId, action) => request(`/friends/requests/${requestId}/${action}`, { method: 'POST' }),
    removeFriend: (friendId) => request(`/friends/${friendId}`, { method: 'DELETE' }),
    blockUser: (userId) => request('/blocks', { method: 'POST', body: { userId } }),
    unblockUser: (userId) => request(`/blocks/${userId}`, { method: 'DELETE' }),

    // v4 Notifications
    notifications: () => request('/notifications'),
    markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
    markAllNotificationsRead: () => request('/notifications/read-all', { method: 'POST' }),

    // v4 Study Rooms
    rooms: () => request('/rooms'),
    createRoom: (body) => request('/rooms', { method: 'POST', body }),
    joinRoom: (roomId, password) => request(`/rooms/${roomId}/join`, { method: 'POST', body: password ? { password } : {} }),
    inviteToRoom: (roomId, userId) => request(`/rooms/${roomId}/invite`, { method: 'POST', body: { userId } }),
    roomInvitations: () => request('/rooms/invitations'),
    rejectRoomInvite: (inviteId) => request(`/rooms/invitations/${inviteId}/reject`, { method: 'POST' }),
    syncRoomTimer: (roomId, body) => request(`/rooms/${roomId}/timer-sync`, { method: 'POST', body }),
    updateRoomRole: (roomId, userId, role) => request(`/rooms/${roomId}/members/${userId}/role`, { method: 'PATCH', body: { role } }),
    removeRoomMember: (roomId, userId) => request(`/rooms/${roomId}/members/${userId}`, { method: 'DELETE' }),
    deleteRoom: (roomId) => request(`/rooms/${roomId}`, { method: 'DELETE' }),
    roomMessages: (roomId, limit = 50) => request(`/rooms/${roomId}/messages?limit=${limit}`),

    // v4 Direct & Group Messaging + Stickers
    conversations: () => request('/conversations'),
    unreadSummary: () => request('/conversations/unread-summary'),
    directConversation: (userId) => request('/conversations/direct', { method: 'POST', body: { userId } }),
    createGroupConversation: (body) => request('/conversations/group', { method: 'POST', body }),
    conversationMessages: (conversationId, opts = {}) => {
      const q = new URLSearchParams();
      if (opts.limit) q.set('limit', String(opts.limit));
      if (opts.before) q.set('before', String(opts.before));
      const qs = q.toString();
      return request(`/conversations/${conversationId}/messages${qs ? `?${qs}` : ''}`);
    },
    markConversationRead: (conversationId) => request(`/conversations/${conversationId}/read`, { method: 'POST' }),
    sendMessage: (body) => request('/messages', { method: 'POST', body }),
    editMessage: (messageId, body) => request(`/messages/${messageId}`, { method: 'PATCH', body: { body } }),
    deleteMessage: (messageId) => request(`/messages/${messageId}`, { method: 'DELETE' }),
    pinMessage: (messageId, pinned) => request(`/messages/${messageId}/pin`, { method: 'POST', body: { pinned } }),
    toggleReaction: (messageId, emoji) => request(`/messages/${messageId}/reactions`, { method: 'POST', body: { emoji } }),
    stickerPacks: () => request('/stickers/packs'),
    toggleFavoriteSticker: (stickerId) => request(`/stickers/${stickerId}/favorite`, { method: 'POST' }),

    // v4 Themes
    themePresets: () => request('/themes/presets'),
    myThemes: () => request('/themes/me'),
    saveCustomTheme: (body) => request('/themes/custom', { method: 'POST', body }),
    setActiveTheme: (body) => request('/themes/active', { method: 'PUT', body }),
    deleteCustomTheme: (id) => request(`/themes/custom/${id}`, { method: 'DELETE' }),

    // v4 Events, Rankings & Admin Dashboard
    events: () => request('/events'),
    claimEvent: (eventId) => request(`/events/${eventId}/claim`, { method: 'POST' }),
    rankingPrefs: () => request('/rankings/preferences'),
    saveRankingPrefs: (body) => request('/rankings/preferences', { method: 'PUT', body }),
    leaderboard: (scope = 'friends', metric = 'weekly', examTrackId = '') => {
      const qs = new URLSearchParams({ scope, metric });
      if (examTrackId) qs.set('examTrackId', examTrackId);
      return request(`/rankings/leaderboard?${qs.toString()}`);
    },
    adminStats: () => request('/admin/stats'),
    adminUsers: () => request('/admin/users'),
    adminCreateEvent: (body) => request('/admin/events', { method: 'POST', body }),
    adminAnnouncement: (body) => request('/admin/announcements', { method: 'POST', body }),

    // v4.1 Report to Admin — User Support Tickets & Consent Controls
    supportTickets: () => request('/support/tickets'),
    createSupportTicket: (body) => request('/support/tickets', { method: 'POST', body }),
    replySupportTicket: (ticketId, body) => request(`/support/tickets/${ticketId}/reply`, { method: 'POST', body: { body } }),
    respondSupportConsent: (consentId, action) => request(`/support/consents/${consentId}/respond`, { method: 'POST', body: { action } }),

    // v4.5 Unified Focus Blocker
    getFocusBlocker: () => request('/focus/blocker'),
    updateFocusBlocker: (body) => request('/focus/blocker', { method: 'PUT', body }),
    getFocusOnboarding: (q = '') => request(`/focus/onboarding${q}`),
    saveFocusOnboarding: (body) => request('/focus/onboarding', { method: 'PUT', body }),
    checkBeatScreenTimeXp: (body) => request('/focus/onboarding/check-xp', { method: 'POST', body }),

    // v4.6 Cross-Device Live Focus Timer Sync
    getActiveFocusTimer: () => request('/focus/timer'),
    updateActiveFocusTimer: (body) => request('/focus/timer', { method: 'PUT', body }),

    // v4.7 Motivation Community Feed
    motivationList: ({ filter = 'latest', tag = '', limit = 20, offset = 0 } = {}) => {
      const q = new URLSearchParams({ filter, limit: String(limit), offset: String(offset) });
      if (tag) q.set('tag', tag);
      return request(`/motivation?${q.toString()}`);
    },
    motivationCreate: (body) => request('/motivation', { method: 'POST', body }),
    motivationToggleLike: (postId) => request(`/motivation/${postId}/like`, { method: 'POST' }),
    motivationDelete: (postId) => request(`/motivation/${postId}`, { method: 'DELETE' })
  };
})();
