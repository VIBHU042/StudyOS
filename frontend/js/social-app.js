// StudyOS v4 Interactive Social & Platform Frontend
// Connects directly to real Express REST APIs + Socket.IO (zero mock data, zero placeholder screens)
(function () {
  const api = window.StudyAPI;
  const rt = window.StudyRealtime;
  const modalRoot = document.getElementById('social-modal-root');

  const S = {
    view: null,          // 'friends' | 'friend-profile' | 'rooms' | 'room' | 'messages' | 'events' | 'profile' | 'admin'
    roomId: null,
    roomData: null,
    roomMessages: [],
    roomSearch: '',
    replyTo: null,
    editingMsgId: null,
    convId: null,
    mobileConvOpen: false,
    dmSearch: '',
    dmShowSearchBar: false,
    dmInChatSearch: '',
    dmInfoOpen: (() => {
      try {
        const saved = localStorage.getItem('studyos.dm.infoOpen');
        if (saved === '0') return false;
        if (saved === '1') return true;
      } catch (_) {}
      return typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
    })(),
    dmInfoData: null,
    dmInfoLoading: false,
    dmHasMore: false,
    dmLoadingMore: false,
    dmReplyTo: null,
    dmTypingName: '',
    dmTypingClearTimer: null,
    roomTypingClearTimer: null,
    dmLastTypingSentAt: 0,
    dmTypingStopTimer: null,
    conversations: [],
    convMessages: [],
    convReadStates: [],
    convOtherLastReadAt: null,
    friendsData: { friends: [], incoming: [], outgoing: [], blocked: [] },
    searchResults: [],
    searchQuery: '',
    friendProfile: null,
    rooms: [],
    roomInvites: [],
    stickerData: { packs: [], favorites: [], recents: [] },
    stickerPackTab: 'all',
    showStickerPicker: false,
    stickerTarget: null, // 'room' | 'conv'
    events: [],
    earnedBadges: [],
    myProfile: null,
    myPrivacy: null,
    myRanking: null,
    mySubjects: [],
    myChapters: [],
    activeTimer: null,
    pendingLaps: [],
    adminData: null,
    typingText: '',
    timerTickId: null,
    typingTimeout: null,
    socketsBound: false,
    serverOffsetMs: 0,
    unreadNotifs: 0
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function safeSvg(svg) {
    const raw = String(svg || '');
    if (!raw.trim().startsWith('<svg')) return '';
    return raw.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
  }

  function fmtHMS(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map(v => String(v).padStart(2, '0')).join(':');
  }

  function fmtMin(min) {
    const m = Math.max(0, Math.round(Number(min) || 0));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  }

  function fmtTime(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
    catch (_) { return ''; }
  }

  function initials(name) {
    return String(name || 'S').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase() || 'S';
  }

  function sess() { return window.StudySession; }
  function toast(msg, isErr = false) { sess()?.toast ? sess().toast(msg, isErr) : console.log(msg); }

  function setHeader(title, sub) {
    const t = document.getElementById('topbar-title');
    const s = document.getElementById('topbar-sub');
    if (t) t.textContent = title;
    if (s) s.textContent = sub || '';
  }

  function setActiveNav(view) {
    document.querySelectorAll('#sidebar-nav .nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#v4-sidebar-social .nav-btn').forEach(b => {
      const v = b.dataset.view;
      b.classList.toggle('active', v === view || (view === 'friend-profile' && v === 'friends') || (view === 'room' && v === 'rooms'));
    });
    if (view !== 'messages') {
      document.body.classList.remove('dm-thread-open');
    }
  }

  function closeSocialModal() { if (modalRoot) modalRoot.innerHTML = ''; }

  function openSocialModal(title, bodyHtml, footHtml = '', wide = false) {
    if (!modalRoot) return;
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-social="backdrop">
        <div class="modal-dialog ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="${wide ? 'max-width:720px' : ''}">
          <div class="modal-head">
            <h2>${esc(title)}</h2>
            <button class="btn btn-ghost btn-icon btn-sm" data-social="close-modal" aria-label="Close">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
        </div>
      </div>`;
  }

  function renderMain(html) {
    const main = document.getElementById('main-content');
    if (main) main.innerHTML = html;
  }

  function renderAuthGate(featureLabel) {
    const online = sess()?.isOnline();
    setHeader(featureLabel, online ? 'Sign in required' : 'Backend offline');
    if (!online) {
      renderMain(`
        <div class="card" style="max-width:680px;margin:18px auto;padding:22px">
          <h2 style="margin:0 0 8px">${esc(featureLabel)} requires the StudyOS v4 backend</h2>
          <p style="margin:0 0 14px;color:var(--text-secondary);font-size:13.5px">No mock data is shown here. Start PostgreSQL and the Express + Socket.IO server to use real accounts, friends, live study rooms, chat, stickers, events, and admin controls.</p>
          <pre style="padding:12px;border-radius:8px;background:var(--surface-subtle);font-family:var(--font-mono);font-size:12px;overflow-x:auto">docker compose up -d db
cd backend &amp;&amp; npm install
npx prisma migrate dev --schema=../prisma/schema.prisma --name init
node ../prisma/seed.js
npm run dev</pre>
          <div class="row-wrap" style="margin-top:14px;gap:8px">
            <button class="btn btn-primary" data-social="retry-backend">Retry Connection</button>
            <button class="btn" data-action="go" data-view="overview">Back to Overview</button>
          </div>
        </div>`);
      return false;
    }
    if (!sess()?.getUser()) {
      renderMain(`
        <div class="card" style="max-width:540px;margin:24px auto;padding:22px;text-align:center">
          <h2 style="margin:0 0 8px">Sign in to open ${esc(featureLabel)}</h2>
          <p style="margin:0 0 16px;color:var(--text-secondary);font-size:13.5px">Sign in with Google or email/password so your friends, rooms, messages, privacy toggles, and rewards stay isolated to your own account.</p>
          <div class="row-wrap" style="justify-content:center;gap:8px">
            <button class="btn btn-primary" data-bridge="open-auth">Sign in / Register</button>
            <button class="btn" data-action="go" data-view="overview">Back to Overview</button>
          </div>
        </div>`);
      return false;
    }
    return true;
  }

  // ---- Local timestamp ticker (zero network polling!) ----
  function stopTicker() {
    if (S.timerTickId) { clearInterval(S.timerTickId); S.timerTickId = null; }
  }

  function startTicker() {
    stopTicker();
    const tick = () => {
      const nowMs = Date.now() + S.serverOffsetMs;
      document.querySelectorAll('[data-live-timer]').forEach(el => {
        const status = el.dataset.status;
        const acc = Number(el.dataset.acc) || 0;
        const started = el.dataset.started ? new Date(el.dataset.started).getTime() : 0;
        const elapsed = (status === 'studying' || status === 'active' || status === 'break') && started
          ? acc + Math.max(0, Math.floor((nowMs - started) / 1000))
          : acc;
        el.textContent = fmtHMS(elapsed);
      });
    };
    tick();
    S.timerTickId = setInterval(tick, 1000);
  }

  // ---- Socket.IO Real-time Event Listeners ----
  function bindSocketEvents() {
    if (S.socketsBound || !rt) return;
    S.socketsBound = true;

    rt.on('notification:new', () => {
      refreshNotifBadge();
      if (S.view === 'friends') loadFriends();
      if (S.view === 'rooms') loadRooms();
    });

    rt.on('room:invite', () => {
      toast('You received a Study Room invitation!');
      refreshNotifBadge();
      if (S.view === 'rooms') loadRooms();
    });

    rt.on('room:timer_update', (p) => {
      if (p.serverNow) S.serverOffsetMs = new Date(p.serverNow).getTime() - Date.now();
      if (S.view === 'room' && S.roomId === p.roomId && S.roomData) {
        const m = (S.roomData.members || []).find(x => x.userId === p.userId);
        if (m) {
          m.timerStatus = p.timerStatus;
          m.currentSubject = p.currentSubject;
          m.currentChapter = p.currentChapter;
          m.currentActivity = p.currentActivity;
          m.timerStartedAt = p.timerStartedAt;
          m.accumulatedSec = p.accumulatedSec;
          m.targetSec = p.targetSec;
          renderRoomParticipants();
        } else {
          openRoom(S.roomId);
        }
      }
    });

    rt.on('room:member_update', (p) => {
      if (S.view === 'room' && S.roomId === p.roomId) {
        if (p.action === 'deleted') {
          toast('Room was deleted by its owner.');
          loadRooms();
        } else {
          openRoom(S.roomId);
        }
      }
    });

    rt.on('presence:update', (p) => {
      if (S.friendsData?.friends) {
        for (const f of S.friendsData.friends) {
          if (f.studyOsId === p.studyOsId) f.isOnline = p.isOnline;
        }
        if (S.view === 'friends') renderFriends();
      }
      let touched = false;
      for (const c of (S.conversations || [])) {
        for (const m of (c.members || [])) {
          if (m.user?.studyOsId === p.studyOsId) {
            m.user.isOnline = p.isOnline;
            touched = true;
          }
        }
        if (c.otherUser?.studyOsId === p.studyOsId) {
          c.otherUser.isOnline = p.isOnline;
          touched = true;
        }
      }
      if (touched && S.view === 'messages') {
        refreshDmSidebarOnly();
        refreshDmHeaderStatusOnly();
      }
    });

    rt.on('message:new', (msg) => {
      if (S.view === 'room' && msg.roomId && msg.roomId === S.roomId) {
        if (!S.roomMessages.some(m => m.id === msg.id)) {
          S.roomMessages.push(msg);
          renderRoomChatFeed();
        }
      } else if (msg.conversationId) {
        // Update conversation preview in sidebar
        const conv = S.conversations.find(c => c.id === msg.conversationId);
        if (conv) {
          conv.lastMessage = {
            id: msg.id,
            body: msg.body || '',
            senderId: msg.senderId,
            stickerId: msg.stickerId || null,
            createdAt: msg.createdAt
          };
          conv.updatedAt = msg.createdAt || new Date().toISOString();
        }
        if (S.view === 'messages' && msg.conversationId === S.convId) {
          const meId = sess()?.getUser()?.id;
          // Reconcile optimistic pending message if same sender & body
          const optIdx = S.convMessages.findIndex(m =>
            m._pending && m.senderId === msg.senderId && String(m.body || '').trim() === String(msg.body || '').trim()
          );
          if (optIdx !== -1) {
            S.convMessages[optIdx] = msg;
          } else if (!S.convMessages.some(m => m.id === msg.id)) {
            S.convMessages.push(msg);
          }
          if (conv) conv.unreadCount = 0;
          if (msg.senderId !== meId) {
            clearTimeout(S.dmTypingClearTimer);
            S.dmTypingName = '';
            updateDmTypingIndicator();
            maybeMarkActiveConvRead();
          }
          renderConvChatFeed(true);
          refreshDmSidebarOnly();
        } else if (conv && msg.senderId !== sess()?.getUser()?.id) {
          conv.unreadCount = (Number(conv.unreadCount) || 0) + 1;
          S.conversations.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
          if (S.view === 'messages') refreshDmSidebarOnly();
          else recomputeGlobalUnreadFromList();
        } else if (!conv && msg.senderId !== sess()?.getUser()?.id) {
          refreshGlobalUnreadSummary();
        }
      }
    });

    rt.on('conv:updated', (p) => {
      if (!p?.conversationId) return;
      const conv = S.conversations.find(c => c.id === p.conversationId);
      if (conv) {
        if (p.lastMessage) {
          conv.lastMessage = p.lastMessage;
          conv.updatedAt = p.lastMessage.createdAt || new Date().toISOString();
        }
        const isOpen = S.view === 'messages' && S.convId === p.conversationId && (window.innerWidth > 1024 || S.mobileConvOpen);
        if (!isOpen && p.lastMessage?.senderId !== sess()?.getUser()?.id) {
          conv.unreadCount = (Number(conv.unreadCount) || 0) + 1;
        }
        sortConversations();
        if (S.view === 'messages') refreshDmSidebarOnly();
        else recomputeGlobalUnreadFromList();
      } else if (S.view === 'messages') {
        api.conversations().then(r => {
          S.conversations = r.conversations || [];
          refreshDmSidebarOnly();
        }).catch(() => {});
      } else {
        refreshGlobalUnreadSummary();
      }
    });

    rt.on('connect', () => refreshGlobalUnreadSummary());
    rt.on('reconnect', () => refreshGlobalUnreadSummary());

    const onReadReceipt = (p) => applyReadReceipt(p);
    rt.on('conv:read_receipt', onReadReceipt);
    rt.on('conv:read', onReadReceipt);
    rt.on('dm:seen', onReadReceipt);

    rt.on('message:updated', (msg) => {
      const updateList = (arr) => {
        const idx = arr.findIndex(m => m.id === msg.id);
        if (idx !== -1) arr[idx] = { ...arr[idx], ...msg };
      };
      updateList(S.roomMessages);
      updateList(S.convMessages);
      if (S.view === 'room' && msg.roomId === S.roomId) renderRoomChatFeed();
      if (S.view === 'messages' && msg.conversationId === S.convId) renderConvChatFeed(false);
    });

    rt.on('message:deleted', (p) => {
      S.roomMessages = S.roomMessages.filter(m => m.id !== p.id);
      S.convMessages = S.convMessages.filter(m => m.id !== p.id);
      if (S.view === 'room' && p.roomId === S.roomId) renderRoomChatFeed();
      if (S.view === 'messages' && p.conversationId === S.convId) renderConvChatFeed(false);
    });

    rt.on('message:reaction', (p) => {
      const patch = (arr) => {
        const msg = arr.find(m => m.id === p.messageId);
        if (!msg) return false;
        msg.reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
        if (p.action === 'added') {
          if (!msg.reactions.some(r => r.userId === p.userId && r.emoji === p.emoji)) {
            msg.reactions.push({ userId: p.userId, emoji: p.emoji });
          }
        } else {
          msg.reactions = msg.reactions.filter(r => !(r.userId === p.userId && r.emoji === p.emoji));
        }
        return true;
      };
      if (S.view === 'room' && patch(S.roomMessages)) renderRoomChatFeed();
      if (S.view === 'messages' && patch(S.convMessages)) renderConvChatFeed(false);
    });

    const handleTypingEvent = (p) => {
      const matchRoom = S.view === 'room' && p.roomId && p.roomId === S.roomId;
      const matchConv = S.view === 'messages' && p.conversationId && p.conversationId === S.convId;
      if (!matchRoom && !matchConv) return;
      if (matchRoom) {
        clearTimeout(S.roomTypingClearTimer);
        S.typingText = p.isTyping ? `${p.user?.name || 'Someone'} is typing…` : '';
        const el = document.getElementById('social-typing-ind');
        if (el) el.textContent = S.typingText;
        if (p.isTyping) {
          S.roomTypingClearTimer = setTimeout(() => {
            S.typingText = '';
            const tEl = document.getElementById('social-typing-ind');
            if (tEl) tEl.textContent = '';
          }, 4500);
        }
      } else {
        clearTimeout(S.dmTypingClearTimer);
        S.dmTypingName = p.isTyping ? (p.user?.name || 'Friend') : '';
        updateDmTypingIndicator();
        if (p.isTyping) {
          S.dmTypingClearTimer = setTimeout(() => {
            S.dmTypingName = '';
            updateDmTypingIndicator();
          }, 4500);
        }
      }
    };
    rt.on('chat:typing', handleTypingEvent);
    rt.on('dm:typing', (p) => handleTypingEvent({ ...p, isTyping: true }));
    rt.on('dm:stop_typing', (p) => handleTypingEvent({ ...p, isTyping: false }));

    rt.on('timer:lap_saved', () => {
      if (S.view === 'room') loadPersonalTimerData().then(() => renderRoomTimerPanel());
    });
  }

  async function refreshNotifBadge() {
    if (!sess()?.isOnline() || !sess()?.getUser()) {
      const dot = document.getElementById('v4-notif-dot');
      if (dot) dot.style.display = 'none';
      return;
    }
    try {
      const r = await api.notifications();
      S.unreadNotifs = r.unreadCount || 0;
      const dot = document.getElementById('v4-notif-dot');
      if (dot) dot.style.display = S.unreadNotifs > 0 ? 'block' : 'none';
    } catch (_) {}
  }

  // ---- NOTIFICATIONS MODAL ----
  async function openNotifications() {
    if (!sess()?.isOnline() || !sess()?.getUser()) return sess()?.openAuth('login');
    try {
      const r = await api.notifications();
      const list = r.notifications || [];
      S.unreadNotifs = r.unreadCount || 0;
      const dot = document.getElementById('v4-notif-dot');
      if (dot) dot.style.display = S.unreadNotifs > 0 ? 'block' : 'none';

      openSocialModal(
        `Notifications (${S.unreadNotifs} unread)`,
        `<div class="stack" style="gap:8px">
          ${list.length === 0 ? `<div style="color:var(--text-muted);font-size:13px;padding:12px 0;text-align:center">No notifications yet.</div>` : list.map(n => `
            <div class="between" style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:${n.readAt ? 'var(--surface)' : 'var(--accent-soft)'};gap:10px;flex-wrap:wrap">
              <div style="min-width:0;flex:1">
                <strong style="font-size:13px">${esc(n.title)}</strong>
                <div style="font-size:12.5px;color:var(--text-secondary)">${esc(n.body)}</div>
                <div style="font-size:11px;color:var(--text-muted)">${esc(fmtTime(n.createdAt))} · ${esc(n.type)}</div>
              </div>
              <div class="row-wrap" style="gap:6px">
                ${n.type === 'room_invite' && n.payloadJson?.roomId ? `<button class="btn btn-sm btn-primary" data-social="accept-invite-notif" data-room="${esc(n.payloadJson.roomId)}">Join Room</button>` : ''}
                ${n.type === 'friend_request' ? `<button class="btn btn-sm btn-primary" data-social="open" data-view="friends">View</button>` : ''}
                ${!n.readAt ? `<button class="btn btn-sm" data-social="mark-notif-read" data-id="${esc(n.id)}">Read</button>` : ''}
              </div>
            </div>`).join('')}
        </div>`,
        `${S.unreadNotifs > 0 ? `<button class="btn btn-sm" data-social="mark-all-notifs">Mark all read</button>` : ''}<button class="btn btn-primary btn-sm" data-social="close-modal">Close</button>`
      );
    } catch (err) {
      toast(err.message, true);
    }
  }

  // ---- STICKER HELPERS ----
  async function ensureStickersLoaded() {
    if (S.stickerData.packs.length) return;
    try {
      const r = await api.stickerPacks();
      S.stickerData = { packs: r.packs || [], favorites: r.favorites || [], recents: r.recents || [] };
    } catch (_) {}
  }

  function renderStickerPickerHtml() {
    if (!S.showStickerPicker) return '';
    const packs = S.stickerData.packs || [];
    const favIds = new Set((S.stickerData.favorites || []).map(s => s.id));
    let items = [];
    if (S.stickerPackTab === 'favorites') items = S.stickerData.favorites || [];
    else if (S.stickerPackTab === 'recents') items = S.stickerData.recents || [];
    else if (S.stickerPackTab === 'all') items = packs.flatMap(p => p.stickers || []);
    else items = (packs.find(p => p.id === S.stickerPackTab)?.stickers) || [];

    return `
      <div class="card" style="padding:10px;border-top:1px solid var(--border);border-radius:0;background:var(--surface)">
        <div class="row-wrap" style="gap:4px;margin-bottom:8px">
          <button class="btn btn-sm ${S.stickerPackTab === 'all' ? 'btn-primary' : ''}" data-social="sticker-tab" data-tab="all">All</button>
          <button class="btn btn-sm ${S.stickerPackTab === 'favorites' ? 'btn-primary' : ''}" data-social="sticker-tab" data-tab="favorites">Favs</button>
          <button class="btn btn-sm ${S.stickerPackTab === 'recents' ? 'btn-primary' : ''}" data-social="sticker-tab" data-tab="recents">Recent</button>
          ${packs.map(p => `<button class="btn btn-sm ${S.stickerPackTab === p.id ? 'btn-primary' : ''}" data-social="sticker-tab" data-tab="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
        </div>
        ${items.length === 0
          ? `<div style="font-size:12px;color:var(--text-muted);padding:10px 0">No stickers in this tab yet. Run <code>node ../prisma/seed.js</code> if packs are empty.</div>`
          : `<div class="sticker-grid" style="max-height:190px;overflow-y:auto">
              ${items.map(st => `
                <div style="position:relative">
                  <button type="button" class="sticker-tile" style="width:100%" data-social="send-sticker" data-sticker-id="${esc(st.id)}" title="${esc(st.label)}">
                    ${safeSvg(st.svgContent)}
                  </button>
                  <button type="button" data-social="fav-sticker" data-sticker-id="${esc(st.id)}" title="Toggle favorite" style="position:absolute;top:2px;right:2px;border:none;background:transparent;cursor:pointer;font-size:12px;color:${favIds.has(st.id) ? 'var(--warn)' : 'var(--text-muted)'}">${favIds.has(st.id) ? '★' : '☆'}</button>
                </div>`).join('')}
            </div>`}
      </div>`;
  }

  const IG_QUICK_REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👍'];

  function igIcon(name) {
    const map = {
      search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
      info: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
      back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
      smile: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/></svg>',
      smileSm: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/></svg>',
      reply: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
      more: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
      pin: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1 1 1 0 0 0 0-2H8a1 1 0 0 0 0 2 1 1 0 0 1 1 1z"/></svg>',
      plus: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      down: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
      close: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
    };
    return map[name] || '';
  }

  function igDividerLabel(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return `Today ${time}`;
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return `Yesterday ${time}`;
    const datePart = d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
    return `${datePart} · ${time}`;
  }

  function closeIgPopovers() {
    document.querySelectorAll('.ig-rx-bar, .ig-more-menu').forEach(el => el.remove());
    document.querySelectorAll('.ig-msg-row.actions-open').forEach(el => el.classList.remove('actions-open'));
  }

  function openIgReactionBar(anchorEl, msgId) {
    closeIgPopovers();
    const bar = document.createElement('div');
    bar.className = 'ig-rx-bar';
    bar.innerHTML = IG_QUICK_REACTIONS.map(em =>
      `<button type="button" class="ig-rx-emoji" data-social="react-msg" data-id="${esc(msgId)}" data-emoji="${esc(em)}" aria-label="React ${esc(em)}">${em}</button>`
    ).join('');
    document.body.appendChild(bar);
    const rect = anchorEl.getBoundingClientRect();
    const bw = bar.offsetWidth || 228;
    const bh = bar.offsetHeight || 44;
    const left = Math.max(10, Math.min(window.innerWidth - bw - 10, rect.left + rect.width / 2 - bw / 2));
    const top = rect.top > bh + 16 ? rect.top - bh - 8 : Math.min(window.innerHeight - bh - 10, rect.bottom + 8);
    bar.style.left = `${left}px`;
    bar.style.top = `${top}px`;
    anchorEl.closest('.ig-msg-row')?.classList.add('actions-open');
  }

  function openIgMoreMenu(anchorEl, opts) {
    closeIgPopovers();
    const menu = document.createElement('div');
    menu.className = 'ig-more-menu';
    const items = [];
    if (opts.body) {
      items.push(`<button type="button" class="ig-more-item" data-social="dm-copy" data-text="${esc(opts.body)}"><span>Copy</span></button>`);
    }
    if (opts.isRoom && opts.canMod) {
      items.push(`<button type="button" class="ig-more-item" data-social="pin-msg" data-id="${esc(opts.id)}" data-pinned="${opts.pinned ? '0' : '1'}"><span>${opts.pinned ? 'Unpin' : 'Pin message'}</span></button>`);
    }
    if (opts.canDelete) {
      items.push(`<button type="button" class="ig-more-item danger" data-social="del-msg" data-id="${esc(opts.id)}"><span>Delete</span></button>`);
    }
    if (!items.length) return;
    menu.innerHTML = items.join('');
    document.body.appendChild(menu);
    const rect = anchorEl.getBoundingClientRect();
    const mw = menu.offsetWidth || 155;
    const mh = menu.offsetHeight || 110;
    const left = Math.max(10, Math.min(window.innerWidth - mw - 10, rect.left + rect.width / 2 - mw / 2));
    const top = rect.top > mh + 16 ? rect.top - mh - 8 : Math.min(window.innerHeight - mh - 10, rect.bottom + 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    anchorEl.closest('.ig-msg-row')?.classList.add('actions-open');
  }

  function renderIgMessageList(messages, opts = {}) {
    const meId = sess()?.getUser()?.id;
    const showSenderNames = Boolean(opts.showSenderNames);
    const isRoom = Boolean(opts.isRoom);
    const canMod = Boolean(opts.canMod);
    const byId = new Map(messages.map(m => [m.id, m]));
    const GROUP_GAP_MS = 3 * 60 * 1000;
    const DIVIDER_GAP_MS = 15 * 60 * 1000;

    // Find last outgoing message for subtle Instagram "Sent" / "Seen" indicator
    let lastOutgoingIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].senderId === meId) { lastOutgoingIdx = i; break; }
    }

    const parts = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const prev = i > 0 ? messages[i - 1] : null;
      const next = i < messages.length - 1 ? messages[i + 1] : null;
      const curTs = new Date(m.createdAt).getTime();
      const prevTs = prev ? new Date(prev.createdAt).getTime() : 0;
      const nextTs = next ? new Date(next.createdAt).getTime() : 0;
      const curDay = new Date(m.createdAt).toDateString();
      const prevDay = prev ? new Date(prev.createdAt).toDateString() : null;
      const nextDay = next ? new Date(next.createdAt).toDateString() : null;

      const showDivider = !prev || curDay !== prevDay || Math.abs(curTs - prevTs) >= DIVIDER_GAP_MS;
      const samePrev = Boolean(prev && !showDivider && prev.senderId === m.senderId && Math.abs(curTs - prevTs) <= GROUP_GAP_MS);
      const sameNext = Boolean(next && nextDay === curDay && next.senderId === m.senderId && Math.abs(nextTs - curTs) <= GROUP_GAP_MS);

      const mine = m.senderId === meId;
      const senderName = m.sender?.profile?.displayName || m.sender?.name || 'Member';
      const replySource = m.replyToId ? byId.get(m.replyToId) : null;
      const isStickerOnly = Boolean(m.sticker && !m.body);
      const exactTime = fmtTime(m.createdAt);
      const canDelete = !m._pending && (mine || (isRoom && canMod));

      // Compact overlapping reaction pill
      const rxMap = {};
      for (const r of (m.reactions || [])) {
        rxMap[r.emoji] = rxMap[r.emoji] || 0;
        rxMap[r.emoji]++;
      }
      const rxEntries = Object.entries(rxMap);
      const rxTotal = rxEntries.reduce((s, [, c]) => s + c, 0);
      const rxHtml = rxEntries.length
        ? `<button type="button" class="ig-reactions-pill" data-social="ig-open-rx" data-id="${esc(m.id)}" title="${esc(rxEntries.map(([e, c]) => `${e} ${c}`).join(' · '))}">${rxEntries.slice(0, 3).map(([e]) => e).join('')}${rxTotal > 1 ? `<small>${rxTotal}</small>` : ''}</button>`
        : '';

      const groupCls = `${!samePrev ? 'group-start' : 'group-cont'} ${!sameNext ? 'group-end' : 'group-mid'}`;
      const replyAct = isRoom ? 'reply-msg' : 'dm-reply';

      parts.push(`
        ${showDivider ? `<div class="ig-date-divider"><span>${esc(igDividerLabel(m.createdAt))}</span></div>` : ''}
        <div class="ig-msg-row ${mine ? 'mine' : 'theirs'} ${groupCls} ${m._pending ? 'pending' : ''} ${rxHtml ? 'has-rx' : ''}" data-msg-id="${esc(m.id)}">
          ${!mine ? (!sameNext
            ? `<span class="ig-msg-avatar" title="${esc(senderName)}">${esc(initials(senderName))}</span>`
            : `<span class="ig-msg-avatar-spacer" aria-hidden="true"></span>`) : ''}
          <div class="ig-msg-col">
            ${!mine && showSenderNames && !samePrev ? `<div class="ig-msg-sender">${esc(senderName)}</div>` : ''}
            ${m.pinned ? `<div class="ig-pin-dot">Pinned</div>` : ''}
            ${replySource ? `
              <div class="ig-reply-ref">
                <span class="ig-reply-label">${mine ? 'You replied to' : `${esc(senderName)} replied to`} ${esc(replySource.sender?.profile?.displayName || replySource.sender?.name || 'message')}</span>
                <span class="ig-reply-snippet">${esc(String(replySource.body || (replySource.sticker ? 'Sticker' : '')).slice(0, 90))}</span>
              </div>` : ''}
            <div class="ig-bubble-wrap">
              ${isStickerOnly
                ? `<div class="ig-sticker-float" data-ig-dblreact="${esc(m.id)}" title="${esc(m.sticker.label || '')} · ${esc(exactTime)}">${safeSvg(m.sticker.svgContent)}</div>`
                : `<div class="ig-bubble" data-ig-dblreact="${esc(m.id)}" title="${esc(exactTime)}${m.editedAt ? ' · edited' : ''}">
                    ${m.sticker ? `<div class="ig-sticker-float">${safeSvg(m.sticker.svgContent)}</div>` : ''}
                    ${m.body ? `<div class="ig-bubble-text">${esc(m.body)}</div>` : ''}
                  </div>`}
              ${!m._pending ? `
                <div class="ig-action-rail" role="toolbar" aria-label="Message actions">
                  <button type="button" class="ig-rail-btn" data-social="ig-open-rx" data-id="${esc(m.id)}" aria-label="React" title="React">${igIcon('smileSm')}</button>
                  <button type="button" class="ig-rail-btn" data-social="${replyAct}" data-id="${esc(m.id)}" data-sender="${esc(senderName)}" aria-label="Reply" title="Reply">${igIcon('reply')}</button>
                  <button type="button" class="ig-rail-btn" data-social="ig-open-more" data-id="${esc(m.id)}" data-body="${esc(m.body || '')}" data-is-room="${isRoom ? '1' : '0'}" data-can-mod="${canMod ? '1' : '0'}" data-can-del="${canDelete ? '1' : '0'}" data-pinned="${m.pinned ? '1' : '0'}" aria-label="More" title="More">${igIcon('more')}</button>
                </div>` : ''}
            </div>
            ${rxHtml}
            ${i === lastOutgoingIdx ? `<div class="ig-seen-state ${opts.seenIsRead && !m._pending ? 'is-seen' : ''}" data-ig-seen-for="${esc(m.id)}">${m._pending ? 'Sending…' : (opts.seenHtml || esc(opts.seenLabel || 'Sent'))}</div>` : ''}
          </div>
        </div>`);
    }
    return parts.join('');
  }

  function bindIgDoubleTap(containerEl) {
    if (!containerEl || containerEl._igDblBound) return;
    containerEl._igDblBound = true;
    let lastTap = { id: null, time: 0 };
    containerEl.addEventListener('click', (e) => {
      const bubble = e.target.closest('[data-ig-dblreact]');
      if (!bubble) return;
      const id = bubble.dataset.igDblreact;
      const now = Date.now();
      if (lastTap.id === id && now - lastTap.time < 320) {
        lastTap = { id: null, time: 0 };
        const pop = document.createElement('span');
        pop.className = 'ig-doubletap-pop';
        pop.textContent = '❤️';
        bubble.appendChild(pop);
        setTimeout(() => pop.remove(), 540);
        api.toggleReaction(id, '❤️').then(async () => {
          if (S.view === 'room' && S.roomId) {
            const mr = await api.roomMessages(S.roomId);
            S.roomMessages = mr.messages || [];
            renderRoomChatFeed();
          } else if (S.view === 'messages' && S.convId) {
            const mr = await api.conversationMessages(S.convId, { limit: 60 });
            S.convMessages = mr.messages || [];
            renderConvChatFeed(false);
          }
        }).catch(() => {});
      } else {
        lastTap = { id, time: now };
      }
    });
  }

  // Close floating Instagram popovers on outside click / Escape
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.ig-rx-bar, .ig-more-menu, [data-social="ig-open-rx"], [data-social="ig-open-more"]')) {
      closeIgPopovers();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeIgPopovers();
  });

  function renderMessageBubble(m, opts = {}) {
    return renderIgMessageList([m], { ...opts, showSenderNames: Boolean(opts.isRoom) });
  }

  // ---- VIEW 1: FRIENDS ----
  async function loadFriends() {
    S.view = 'friends';
    setActiveNav('friends');
    stopTicker();
    if (!renderAuthGate('Friends')) return;
    setHeader('Friends', 'Search by StudyOS ID (SOS-XXXXXX) or @username');
    try {
      S.friendsData = await api.friends();
      renderFriends();
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  function renderFriends() {
    const { friends = [], incoming = [], outgoing = [], blocked = [] } = S.friendsData;
    renderMain(`
      <div class="stack" style="gap:16px">
        <div class="card" style="padding:16px">
          <div style="font-weight:600;margin-bottom:8px">Find Aspirants by StudyOS ID or @username</div>
          <form id="social-friend-search-form" class="row-wrap" style="gap:8px">
            <input class="input" name="q" value="${esc(S.searchQuery)}" placeholder="e.g. SOS-AB12CD or @diya_neet" style="flex:1;min-width:220px" required>
            <button type="submit" class="btn btn-primary">Search</button>
          </form>
          ${S.searchResults.length > 0 ? `
            <div class="participant-grid" style="margin-top:12px">
              ${S.searchResults.map(u => `
                <div class="participant-card">
                  <div class="between">
                    <div style="display:flex;align-items:center;gap:8px">
                      <span class="avatar">${esc(initials(u.displayName))}</span>
                      <div>
                        <strong style="font-size:13px">${esc(u.displayName)}</strong>
                        <div style="font-size:11.5px;color:var(--text-muted)">@${esc(u.username || 'user')} · <span class="mono">${esc(u.studyOsId)}</span></div>
                      </div>
                    </div>
                    <span class="presence-dot ${u.isOnline ? 'online' : ''}"></span>
                  </div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-social="send-friend-req" data-target="${esc(u.studyOsId)}">Add Friend</button>
                    <button class="btn btn-sm" data-social="view-profile" data-id="${esc(u.studyOsId)}">Profile</button>
                  </div>
                </div>`).join('')}
            </div>` : (S.searchQuery ? `<div style="margin-top:10px;font-size:12.5px;color:var(--text-muted)">No matching users found for "${esc(S.searchQuery)}".</div>` : '')}
        </div>

        ${incoming.length ? `
          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:10px">Incoming Friend Requests (${incoming.length})</div>
            <div class="stack" style="gap:8px">
              ${incoming.map(r => `
                <div class="between" style="padding:10px;border:1px solid var(--border);border-radius:10px;flex-wrap:wrap;gap:8px">
                  <div>
                    <strong>${esc(r.sender?.profile?.displayName || r.sender?.name)}</strong>
                    <span style="font-size:12px;color:var(--text-muted)"> @${esc(r.sender?.username || '')} · <span class="mono">${esc(r.sender?.studyOsId)}</span></span>
                  </div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-social="resp-friend-req" data-id="${esc(r.id)}" data-act="accept">Accept</button>
                    <button class="btn btn-sm" data-social="resp-friend-req" data-id="${esc(r.id)}" data-act="reject">Reject</button>
                  </div>
                </div>`).join('')}
            </div>
          </div>` : ''}

        <div class="card" style="padding:16px">
          <div style="font-weight:600;margin-bottom:10px">My Friends (${friends.length})</div>
          ${friends.length === 0 ? `<div style="color:var(--text-muted);font-size:13px">No friends yet. Search by StudyOS ID above to connect.</div>` : `
            <div class="participant-grid">
              ${friends.map(f => `
                <div class="participant-card">
                  <div class="between">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0">
                      <span class="avatar">${esc(initials(f.profile?.displayName || f.name))}</span>
                      <div style="min-width:0">
                        <strong style="font-size:13.5px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.profile?.displayName || f.name)}</strong>
                        <div style="font-size:11.5px;color:var(--text-muted)">@${esc(f.username || '')} · <span class="mono">${esc(f.studyOsId)}</span></div>
                      </div>
                    </div>
                    <span class="presence-dot ${f.isOnline ? 'online' : ''}" title="${f.isOnline ? 'Online' : 'Offline'}"></span>
                  </div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-social="view-profile" data-id="${esc(f.studyOsId)}">Activity</button>
                    <button class="btn btn-sm" data-social="open-dm" data-uid="${esc(f.id)}">Message</button>
                    <button class="btn btn-sm" data-social="remove-friend" data-uid="${esc(f.id)}">Remove</button>
                    <button class="btn btn-sm btn-ghost" style="color:var(--bad)" data-social="block-user" data-uid="${esc(f.id)}">Block</button>
                  </div>
                </div>`).join('')}
            </div>`}
        </div>

        ${outgoing.length ? `
          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:8px">Sent Requests (${outgoing.length})</div>
            ${outgoing.map(r => `
              <div class="between" style="padding:8px 0;border-bottom:1px solid var(--border)">
                <span style="font-size:13px">${esc(r.receiver?.profile?.displayName || r.receiver?.name)} <span class="mono" style="color:var(--text-muted)">(${esc(r.receiver?.studyOsId)})</span></span>
                <button class="btn btn-sm" data-social="resp-friend-req" data-id="${esc(r.id)}" data-act="cancel">Cancel</button>
              </div>`).join('')}
          </div>` : ''}

        ${blocked.length ? `
          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:8px">Blocked Users (${blocked.length})</div>
            ${blocked.map(u => `
              <div class="between" style="padding:8px 0;border-bottom:1px solid var(--border)">
                <span style="font-size:13px">${esc(u.name)} (@${esc(u.username || '')} · ${esc(u.studyOsId)})</span>
                <button class="btn btn-sm" data-social="unblock-user" data-uid="${esc(u.id)}">Unblock</button>
              </div>`).join('')}
          </div>` : ''}
      </div>`);

    document.getElementById('social-friend-search-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = new FormData(e.target).get('q');
      S.searchQuery = String(q || '').trim();
      try {
        const res = await api.searchUsers(S.searchQuery);
        S.searchResults = res.users || [];
        renderFriends();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---- VIEW 2: FRIEND ACTIVITY PROFILE (STRICTLY PRIVACY-FILTERED) ----
  async function openFriendProfile(identifier) {
    S.view = 'friend-profile';
    setActiveNav('friends');
    stopTicker();
    if (!renderAuthGate('Friend Profile')) return;
    try {
      const r = await api.getProfile(identifier);
      const p = r.profile;
      S.friendProfile = p;
      setHeader(p.displayName, `@${p.username || 'user'} · ${p.studyOsId}`);

      if (p.limited) {
        renderMain(`
          <div class="card" style="max-width:560px;margin:16px auto;padding:20px">
            <button class="btn btn-sm" data-social="open" data-view="friends" style="margin-bottom:12px">← Back to Friends</button>
            <h2 style="margin:0 0 6px">${esc(p.displayName)}</h2>
            <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px">@${esc(p.username || '')} · <span class="mono">${esc(p.studyOsId)}</span></div>
            <div class="notice info"><span>This profile is visible to friends only. Send a friend request to view their shared study activity.</span></div>
            <button class="btn btn-primary" style="margin-top:12px" data-social="send-friend-req" data-target="${esc(p.studyOsId)}">Send Friend Request</button>
          </div>`);
        return;
      }

      const a = p.activity || {};
      const hasStudy = a.todayStudyMinutes !== undefined;
      const hasGoal = a.dailyGoalMinutes !== undefined;
      const studyM = Number(a.todayStudyMinutes) || 0;
      const breakM = Number(a.trackedBreakMinutes) || 0;
      const totalBar = Math.max(1, studyM + breakM);
      const studyPct = Math.round((studyM / totalBar) * 100);
      const breakPct = 100 - studyPct;

      renderMain(`
        <div class="stack" style="gap:16px">
          <div class="between" style="flex-wrap:wrap;gap:8px">
            <button class="btn btn-sm" data-social="open" data-view="friends">← Back to Friends</button>
            <span class="badge ${p.isOnline ? 'badge-ok' : ''}">${p.isOnline ? 'Online' : 'Offline'}</span>
          </div>

          <div class="card" style="padding:18px">
            <div class="between" style="flex-wrap:wrap;gap:12px">
              <div style="display:flex;align-items:center;gap:12px">
                <span class="avatar" style="width:46px;height:46px;font-size:17px">${esc(initials(p.displayName))}</span>
                <div>
                  <h2 style="margin:0">${esc(p.displayName)}</h2>
                  <div style="font-size:12.5px;color:var(--text-muted)">@${esc(p.username || '')} · <span class="mono">${esc(p.studyOsId)}</span></div>
                  ${p.bio ? `<p style="margin:6px 0 0;font-size:13px;color:var(--text-secondary)">${esc(p.bio)}</p>` : ''}
                </div>
              </div>
              <div class="row-wrap" style="gap:6px">
                ${p.examTrackIds ? p.examTrackIds.map(t => `<span class="badge badge-accent">${esc(t)}</span>`).join('') : '<span class="badge">Exam tracks private</span>'}
                ${p.targetYear ? `<span class="badge">${esc(p.targetYear)}</span>` : ''}
              </div>
            </div>
            ${p.xp ? `<div style="margin-top:12px;font-size:13px"><strong>Level ${esc(p.xp.level)}</strong> · <span class="mono">${esc(p.xp.available)} XP</span></div>` : ''}
          </div>

          <div class="notice info">
            <span>Only activity this user chose to share is displayed. Hidden fields are omitted by the backend.</span>
          </div>

          <div class="participant-grid">
            <div class="card" style="padding:14px">
              <div style="font-size:12px;color:var(--text-muted)">Today's Study Time</div>
              <strong style="font-size:22px">${hasStudy ? esc(fmtMin(studyM)) : 'Private'}</strong>
              ${hasStudy ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px">Tracked break: ${esc(fmtMin(breakM))} · Streak: ${esc(a.streak || 0)}d</div>` : ''}
            </div>
            <div class="card" style="padding:14px">
              <div style="font-size:12px;color:var(--text-muted)">Daily Goal Progress</div>
              <strong style="font-size:22px">${hasGoal ? `${esc(a.goalProgressPct)}%` : 'Private'}</strong>
              ${hasGoal ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px">${esc(fmtMin(a.dailyGoalMinutes))} goal · ${esc(a.tasksCompleted)}/${esc(a.tasksTotal)} tasks</div>` : ''}
            </div>
            ${a.currentTimer ? `
              <div class="card" style="padding:14px;border-color:var(--accent-border)">
                <div style="font-size:12px;color:var(--accent)">Live Focus Timer (${esc(a.currentTimer.status)})</div>
                <strong class="mono" style="font-size:22px" data-live-timer data-status="${esc(a.currentTimer.status)}" data-acc="${esc(a.currentTimer.accumulatedSec || 0)}" data-started="${esc(a.currentTimer.startedAt || '')}">00:00:00</strong>
                <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${esc(a.currentTimer.subject || 'Studying')}</div>
              </div>` : ''}
          </div>

          ${hasStudy ? `
            <div class="card" style="padding:16px">
              <div style="font-weight:600;margin-bottom:8px">Study vs. Tracked Break Time (Today)</div>
              <div style="display:flex;height:18px;border-radius:9px;overflow:hidden;border:1px solid var(--border);background:var(--surface-subtle)">
                <div style="width:${studyPct}%;background:var(--accent)" title="Study: ${fmtMin(studyM)}"></div>
                <div style="width:${breakPct}%;background:var(--ok)" title="Tracked break: ${fmtMin(breakM)}"></div>
              </div>
              <div class="row-wrap" style="gap:16px;font-size:12px;color:var(--text-secondary);margin-top:8px">
                <span>■ Study: <strong>${esc(fmtMin(studyM))}</strong></span>
                <span>■ Tracked Break: <strong>${esc(fmtMin(breakM))}</strong></span>
                <span style="color:var(--text-muted)">Untracked time is never counted as wasted time.</span>
              </div>
            </div>` : ''}

          <div class="room-layout">
            <div class="card" style="padding:16px">
              <div style="font-weight:600;margin-bottom:8px">Subject Breakdown</div>
              ${a.subjectBreakdown
                ? (Object.keys(a.subjectBreakdown).length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">No sessions logged today.</div>`
                  : Object.entries(a.subjectBreakdown).map(([name, m]) => `
                    <div class="between" style="padding:6px 0;border-bottom:1px solid var(--border);font-size:13px">
                      <span>${esc(name)}</span><strong class="mono">${esc(fmtMin(m))}</strong>
                    </div>`).join(''))
                : `<div style="font-size:12.5px;color:var(--text-muted)">Hidden by privacy settings.</div>`}
            </div>

            <div class="card" style="padding:16px">
              <div style="font-weight:600;margin-bottom:8px">Shared Habits</div>
              ${a.habits
                ? (a.habits.length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">No shared habits today.</div>`
                  : a.habits.map(h => `
                    <div class="between" style="padding:6px 0;border-bottom:1px solid var(--border);font-size:13px">
                      <span>${h.done ? '✓ ' : '○ '}${esc(h.name)}</span>
                      <span class="mono" style="color:var(--text-muted)">${esc(h.value)}/${esc(h.target)} ${esc(h.unit)}</span>
                    </div>`).join(''))
                : `<div style="font-size:12.5px;color:var(--text-muted)">Hidden by privacy settings.</div>`}
            </div>
          </div>

          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:8px">Activity Timeline</div>
            ${a.timeline
              ? (a.timeline.length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">No sessions today.</div>`
                : a.timeline.map(t => `<div style="padding:6px 0;border-bottom:1px solid var(--border);font-size:13px"><span class="mono" style="color:var(--text-muted)">${esc(fmtTime(t.time))}</span> — ${esc(t.subject)} (${esc(t.activity)} · <strong>${esc(fmtMin(t.minutes))}</strong>)</div>`).join(''))
              : `<div style="font-size:12.5px;color:var(--text-muted)">Hidden by privacy settings.</div>`}
          </div>
        </div>`);
      startTicker();
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div><button class="btn" style="margin-top:10px" data-social="open" data-view="friends">Back to Friends</button>`);
    }
  }

  // ---- VIEW 3: STUDY ROOMS LIST ----
  async function loadRooms() {
    S.view = 'rooms';
    if (S.roomId) { rt?.emit('room:leave', { roomId: S.roomId }); S.roomId = null; }
    setActiveNav('rooms');
    stopTicker();
    if (!renderAuthGate('Study Rooms')) return;
    setHeader('Study Rooms', 'Study together with synced Focus Center timers, live chat & SVG stickers');
    try {
      const [rr, ir, fr] = await Promise.all([
        api.rooms(),
        api.roomInvitations().catch(() => ({ invitations: [] })),
        api.friends().catch(() => ({ friends: [] }))
      ]);
      S.rooms = rr.rooms || [];
      S.roomInvites = ir.invitations || [];
      S.friendsData = fr;
      renderRoomsList();
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  function renderRoomsList() {
    const meId = sess()?.getUser()?.id;
    renderMain(`
      <div class="stack" style="gap:16px">
        ${S.roomInvites.length ? `
          <div class="card" style="padding:16px;border-color:var(--accent-border)">
            <div style="font-weight:600;margin-bottom:8px">Pending Room Invitations (${S.roomInvites.length})</div>
            <div class="stack" style="gap:8px">
              ${S.roomInvites.map(inv => `
                <div class="between" style="padding:10px;border:1px solid var(--border);border-radius:10px;flex-wrap:wrap;gap:8px">
                  <div>
                    <strong>${esc(inv.room?.name || 'Study Room')}</strong>
                    <div style="font-size:12px;color:var(--text-muted)">Invited by ${esc(inv.inviter?.profile?.displayName || inv.inviter?.name)} (@${esc(inv.inviter?.username || '')}) · ${esc(inv.room?.visibility || 'private')}</div>
                  </div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-social="join-room" data-room="${esc(inv.roomId)}">Accept &amp; Join</button>
                    <button class="btn btn-sm" data-social="reject-invite" data-invite="${esc(inv.id)}">Decline</button>
                  </div>
                </div>`).join('')}
            </div>
          </div>` : ''}

        <div class="between" style="flex-wrap:wrap;gap:8px">
          <div style="font-size:13.5px;color:var(--text-secondary)">Your rooms &amp; public rooms (${S.rooms.length})</div>
          <button class="btn btn-primary" data-social="open-create-room">+ Create Study Room</button>
        </div>

        ${S.rooms.length === 0 ? `
          <div class="card" style="padding:24px;text-align:center;color:var(--text-muted)">
            No active study rooms yet. Create a private room and invite your friends!
          </div>` : `
          <div class="participant-grid">
            ${S.rooms.map(rm => {
              const isMember = (rm.members || []).some(m => m.userId === meId);
              return `
                <div class="participant-card">
                  <div class="between">
                    <strong style="font-size:14.5px">${esc(rm.name)}</strong>
                    <span class="badge ${rm.visibility === 'public' ? 'badge-ok' : 'badge-accent'}">${esc(rm.visibility)}</span>
                  </div>
                  ${rm.description ? `<div style="font-size:12.5px;color:var(--text-secondary)">${esc(rm.description)}</div>` : ''}
                  <div style="font-size:12px;color:var(--text-muted)">${(rm.members || []).length}/${esc(rm.maxParticipants)} members${rm.inviteOnly ? ' · invite-only' : ''}</div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-social="${isMember ? 'enter-room' : 'join-room'}" data-room="${esc(rm.id)}" data-has-pw="${rm.passwordHash ? '1' : '0'}">${isMember ? 'Open Room' : 'Join Room'}</button>
                  </div>
                </div>`;
            }).join('')}
          </div>`}
      </div>`);
  }

  function openCreateRoomModal() {
    openSocialModal(
      'Create Study Room',
      `<form id="social-create-room-form" class="stack" style="gap:12px">
        <div class="field"><label>Room name</label><input class="input" name="name" placeholder="e.g. JEE & NEET Grind" required></div>
        <div class="field"><label>Description</label><input class="input" name="description" placeholder="Optional study goal"></div>
        <div class="form-grid">
          <div class="field"><label>Visibility</label>
            <select class="select" name="visibility"><option value="private">Private</option><option value="public">Public</option></select>
          </div>
          <div class="field"><label>Max participants</label><input class="input mono" type="number" name="maxParticipants" min="2" max="50" value="8"></div>
          <div class="field"><label>Optional password</label><input class="input" type="password" name="password" placeholder="Leave blank for none"></div>
          <div class="field"><label>Room duration (min)</label><input class="input mono" type="number" name="durationMin" placeholder="Optional"></div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" name="inviteOnly" checked> Invite-only mode</label>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button type="button" class="btn" data-social="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Room</button>
        </div>
      </form>`
    );

    document.getElementById('social-create-room-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api.createRoom({
          name: String(fd.get('name')).trim(),
          description: String(fd.get('description') || '').trim(),
          visibility: String(fd.get('visibility')),
          inviteOnly: Boolean(fd.get('inviteOnly')),
          password: String(fd.get('password') || '') || undefined,
          maxParticipants: Number(fd.get('maxParticipants')) || 8,
          durationMin: fd.get('durationMin') ? Number(fd.get('durationMin')) : undefined
        });
        closeSocialModal();
        toast('Study room created!');
        openRoom(res.room.id);
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---- VIEW 4: LIVE STUDY ROOM ----
  async function loadPersonalTimerData() {
    const wid = sess()?.getWorkspaceId();
    if (!wid) return;
    try {
      const [subRes, chRes, tmRes, lapRes] = await Promise.all([
        api.subjects(wid).catch(() => ({ subjects: [] })),
        api.chapters(wid).catch(() => ({ chapters: [] })),
        api.activeTimer(wid).catch(() => ({ timer: null })),
        api.pendingLaps(wid).catch(() => ({ laps: [] }))
      ]);
      S.mySubjects = (subRes.subjects || []).filter(s => !s.archived);
      S.myChapters = chRes.chapters || [];
      S.activeTimer = tmRes.timer || null;
      S.pendingLaps = lapRes.laps || [];
    } catch (_) {}
  }

  async function openRoom(roomId) {
    S.view = 'room';
    S.roomId = roomId;
    S.replyTo = null;
    S.editingMsgId = null;
    S.showStickerPicker = false;
    S.stickerTarget = 'room';
    setActiveNav('rooms');
    if (!renderAuthGate('Study Room')) return;

    try {
      await ensureStickersLoaded();
      const [rr, mr, fr] = await Promise.all([
        api.rooms(),
        api.roomMessages(roomId, 60),
        api.friends().catch(() => ({ friends: [] }))
      ]);
      S.rooms = rr.rooms || [];
      S.roomData = S.rooms.find(r => r.id === roomId) || null;
      S.roomMessages = mr.messages || [];
      S.friendsData = fr;
      await loadPersonalTimerData();

      if (!S.roomData) {
        renderMain(`<div class="notice warn"><span>Room not found or access denied.</span></div><button class="btn" data-social="open" data-view="rooms">Back to Rooms</button>`);
        return;
      }

      rt?.emit('room:join', { roomId });
      setHeader(S.roomData.name, `${S.roomData.visibility} room · ${(S.roomData.members || []).length}/${S.roomData.maxParticipants} participants`);
      renderRoomScreen();
      startTicker();
    } catch (err) {
      toast(err.message, true);
      loadRooms();
    }
  }

  function roomMemberRole(room, userId) {
    return room?.members?.find(m => m.userId === userId)?.role || 'member';
  }

  function renderRoomParticipants() {
    const grid = document.getElementById('social-room-participants');
    if (!grid || !S.roomData) return;
    const meId = sess()?.getUser()?.id;
    const myRole = roomMemberRole(S.roomData, meId);
    const isOwner = myRole === 'owner';
    const isMod = isOwner || myRole === 'moderator';

    grid.innerHTML = (S.roomData.members || []).map(m => {
      const u = m.user || {};
      const st = m.timerStatus || 'idle';
      return `
        <div class="participant-card ${st === 'studying' ? 'studying' : st === 'break' ? 'break' : ''}">
          <div class="between">
            <div style="display:flex;align-items:center;gap:8px;min-width:0">
              <span class="avatar">${esc(initials(u.profile?.displayName || u.name))}</span>
              <div style="min-width:0">
                <strong style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(u.profile?.displayName || u.name)}</strong>
                <div style="font-size:11px;color:var(--text-muted)">${esc(m.role)} · ${u.isOnline ? 'online' : 'away'}</div>
              </div>
            </div>
            <span class="badge ${st === 'studying' ? 'badge-accent' : st === 'break' ? 'badge-ok' : ''}">${esc(st)}</span>
          </div>
          <div class="mono" style="font-size:20px;font-weight:700" data-live-timer data-status="${esc(st)}" data-acc="${esc(m.accumulatedSec || 0)}" data-started="${esc(m.timerStartedAt || '')}">00:00:00</div>
          <div style="font-size:12px;color:var(--text-secondary)">${esc(m.currentSubject || 'Idle')}${m.currentActivity ? ` · ${esc(m.currentActivity)}` : ''}</div>
          ${isMod && m.userId !== meId && m.role !== 'owner' ? `
            <div class="row-wrap" style="gap:4px">
              ${isOwner ? `<button class="btn btn-sm" data-social="room-role" data-uid="${esc(m.userId)}" data-role="${m.role === 'moderator' ? 'member' : 'moderator'}">${m.role === 'moderator' ? 'Demote' : 'Make Mod'}</button>` : ''}
              <button class="btn btn-sm btn-ghost" style="color:var(--bad)" data-social="room-kick" data-uid="${esc(m.userId)}">Remove</button>
            </div>` : ''}
        </div>`;
    }).join('');
  }

  function renderRoomTimerPanel() {
    const box = document.getElementById('social-room-timer');
    if (!box) return;
    const t = S.activeTimer;
    const isRunning = t && t.status === 'active';
    const isPaused = t && t.status === 'paused';
    const elapsed = t ? (t.elapsedSec || t.accumulatedSec || 0) : 0;
    const started = isRunning ? (t.lastResumedAt || t.startedAt) : '';

    box.innerHTML = `
      <div class="between" style="flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <strong style="font-size:13.5px">My Linked Focus Center Timer</strong>
        <span class="mono" style="font-size:20px;font-weight:700" data-live-timer data-status="${isRunning ? 'active' : 'paused'}" data-acc="${isRunning ? (t.accumulatedSec || 0) : elapsed}" data-started="${esc(started)}">${fmtHMS(elapsed)}</span>
      </div>
      <div class="row-wrap" style="gap:8px;align-items:center">
        <select class="select" id="room-timer-subject" style="min-width:150px;flex:1">
          ${S.mySubjects.map(s => `<option value="${esc(s.id)}" ${t?.subjectId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        ${!t ? `<button class="btn btn-primary btn-sm" data-social="rt-start">Start Focus</button>` : ''}
        ${isRunning ? `<button class="btn btn-sm" data-social="rt-pause">Pause</button>` : ''}
        ${isPaused ? `<button class="btn btn-primary btn-sm" data-social="rt-resume">Resume</button>` : ''}
        ${t ? `<button class="btn btn-sm" data-social="rt-lap">Lap &amp; Log</button>` : ''}
        ${t ? `<button class="btn btn-sm btn-danger" data-social="rt-finish">Finish</button>` : ''}
      </div>
      ${S.pendingLaps.length ? `
        <div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px">
          <div style="font-size:12px;font-weight:600;margin-bottom:6px">Pending Laps (${S.pendingLaps.length}) — saved to your account</div>
          ${S.pendingLaps.map(l => `
            <div class="between" style="font-size:12.5px;padding:4px 0;gap:6px">
              <span>Lap #${esc(l.lapNumber)} · <strong>${esc(l.durationMin)}m</strong> (${esc(l.activity)})</span>
              <div class="row-wrap" style="gap:4px">
                <button class="btn btn-sm btn-primary" data-social="open-lap-modal" data-lap-id="${esc(l.id)}">Save Details</button>
                <button class="btn btn-sm btn-ghost" style="color:var(--bad)" data-social="discard-lap" data-lap-id="${esc(l.id)}">Discard</button>
              </div>
            </div>`).join('')}
        </div>` : ''}`;
  }

  function renderRoomChatFeed() {
    const feed = document.getElementById('social-room-chat-feed');
    if (!feed) return;
    const meId = sess()?.getUser()?.id;
    const canMod = ['owner', 'moderator'].includes(roomMemberRole(S.roomData, meId));
    const q = S.roomSearch.trim().toLowerCase();
    const list = q ? S.roomMessages.filter(m => String(m.body || '').toLowerCase().includes(q) || String(m.sender?.name || '').toLowerCase().includes(q)) : S.roomMessages;
    feed.innerHTML = list.length === 0
      ? `<div class="dm-empty-state"><strong>${q ? 'No matching messages' : 'Say hello'}</strong><span>${q ? `No messages match "${esc(S.roomSearch)}".` : 'Send a message or floating sticker to the room.'}</span></div>`
      : renderIgMessageList(list, { isRoom: true, canMod, showSenderNames: true });
    bindIgDoubleTap(feed);
    feed.scrollTop = feed.scrollHeight;
  }

  function renderRoomScreen() {
    const meId = sess()?.getUser()?.id;
    const isOwner = roomMemberRole(S.roomData, meId) === 'owner';
    const members = S.roomData?.members || [];
    const studyingCount = members.filter(m => m.timerStatus === 'running' || m.timerStatus === 'studying').length;
    const roomSub = studyingCount > 0 ? `${studyingCount} studying · ${members.length} in room` : `${members.length} in room`;

    renderMain(`
      <div class="stack" style="gap:14px">
        <div class="between" style="flex-wrap:wrap;gap:8px">
          <div class="row-wrap" style="gap:8px">
            <button class="btn btn-sm" data-social="open" data-view="rooms">← All Rooms</button>
            <span class="badge badge-accent">${esc(S.roomData.visibility)}</span>
          </div>
          <div class="row-wrap" style="gap:6px">
            <button class="btn btn-sm btn-primary" data-social="open-invite-modal">Invite Friend</button>
            <button class="btn btn-sm" data-social="leave-room">Leave Room</button>
            ${isOwner ? `<button class="btn btn-sm btn-danger" data-social="delete-room">Delete Room</button>` : ''}
          </div>
        </div>

        <div class="room-layout">
          <div class="stack" style="gap:12px">
            <div class="card" style="padding:14px" id="social-room-timer"></div>
            <div class="participant-grid" id="social-room-participants"></div>
          </div>

          <section class="ig-chat ig-room-chat" aria-label="Room chat">
            <header class="ig-chat-header">
              <span class="ig-msg-avatar">${esc(initials(S.roomData?.name || 'R'))}</span>
              <div class="ig-head-title">
                <strong>${esc(S.roomData?.name || 'Room Chat')}</strong>
                <span class="ig-head-status ${studyingCount > 0 ? 'online' : ''}">${esc(roomSub)}</span>
              </div>
              <div class="ig-head-actions">
                <button type="button" class="ig-icon-btn ${S.roomShowSearch ? 'active' : ''}" data-social="toggle-room-search" title="Search chat" aria-label="Search chat">${igIcon('search')}</button>
              </div>
            </header>

            ${S.roomShowSearch ? `
              <div class="ig-search-drawer">
                <input class="ig-search-input" id="room-chat-search" type="search" placeholder="Search room chat…" value="${esc(S.roomSearch)}" autocomplete="off">
                <button type="button" class="ig-icon-btn" data-social="toggle-room-search" aria-label="Close search">${igIcon('close')}</button>
              </div>` : ''}

            <div class="ig-feed-wrap">
              <div class="ig-feed" id="social-room-chat-feed"></div>
            </div>

            <div id="social-typing-ind" class="ig-typing-bar ${S.typingText ? 'visible' : ''}">${esc(S.typingText)}</div>
            <div id="social-room-sticker-host">${S.stickerTarget === 'room' ? renderStickerPickerHtml() : ''}</div>

            <div class="ig-composer-zone">
              ${S.replyTo ? `<div class="ig-reply-banner"><span>Replying to <strong>${esc(S.replyTo.sender || 'message')}</strong></span><button type="button" class="ig-icon-btn" data-social="cancel-reply" aria-label="Cancel reply">${igIcon('close')}</button></div>` : ''}
              <form class="ig-composer-pill" id="social-room-chat-form">
                <button type="button" class="ig-composer-icon" data-social="toggle-sticker" data-target="room" title="Stickers" aria-label="Stickers">${igIcon('smile')}</button>
                <textarea class="ig-composer-input" id="room-composer-ta" name="body" rows="1" placeholder="Message…" enterkeyhint="send"></textarea>
                <button type="submit" class="ig-send-btn is-heart" id="room-send-btn" aria-label="Send">❤️</button>
              </form>
            </div>
          </section>
        </div>
      </div>`);

    renderRoomTimerPanel();
    renderRoomParticipants();
    renderRoomChatFeed();

    document.getElementById('room-chat-search')?.addEventListener('input', (e) => {
      S.roomSearch = e.target.value;
      renderRoomChatFeed();
    });

    const ta = document.getElementById('room-composer-ta');
    const sendBtn = document.getElementById('room-send-btn');
    const syncRoomComposer = () => {
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
      const hasText = Boolean(ta.value.trim());
      if (sendBtn) {
        sendBtn.textContent = hasText ? 'Send' : '❤️';
        sendBtn.classList.toggle('is-heart', !hasText);
      }
    };
    ta?.addEventListener('input', () => {
      syncRoomComposer();
      rt?.emit('chat:typing', { roomId: S.roomId, isTyping: true });
      clearTimeout(S.typingTimeout);
      S.typingTimeout = setTimeout(() => rt?.emit('chat:typing', { roomId: S.roomId, isTyping: false }), 1500);
    });
    ta?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        document.getElementById('social-room-chat-form')?.requestSubmit?.();
      }
    });

    document.getElementById('social-room-chat-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = String(ta?.value || '').trim();
      const body = raw || '❤️';
      try {
        const res = await api.sendMessage({ roomId: S.roomId, body, replyToId: S.replyTo?.id || undefined });
        if (res?.message && !S.roomMessages.some(m => m.id === res.message.id)) {
          S.roomMessages.push(res.message);
        }
        if (ta) { ta.value = ''; syncRoomComposer(); }
        S.replyTo = null;
        rt?.emit('chat:typing', { roomId: S.roomId, isTyping: false });
        renderRoomChatFeed();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  async function syncRoomTimerBoth(payload) {
    if (!S.roomId) return;
    const meId = sess()?.getUser()?.id;
    const meMember = S.roomData?.members?.find(m => m.userId === meId);
    if (meMember) Object.assign(meMember, payload);
    try {
      await api.syncRoomTimer(S.roomId, payload);
      rt?.emit('timer:sync', { roomId: S.roomId, ...payload });
    } catch (_) {}
  }

  function openLapModal(lapId) {
    const lap = S.pendingLaps.find(l => l.id === lapId);
    if (!lap) return;
    openSocialModal(
      `Log Lap #${lap.lapNumber} · ${lap.durationMin} min`,
      `<form id="social-lap-form" class="stack" style="gap:12px">
        <div class="notice info"><span>Duration <strong>${esc(lap.durationMin)} minutes</strong> (${esc(fmtHMS(lap.durationSec))}) was captured automatically. Saving updates <strong>only your</strong> Daily Routine, History, Analytics, and XP.</span></div>
        <div class="form-grid">
          <div class="field"><label>Subject</label>
            <select class="select" name="subjectId">
              ${S.mySubjects.map(s => `<option value="${esc(s.id)}" ${lap.subjectId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Chapter</label>
            <select class="select" name="chapterId">
              <option value="">None / General</option>
              ${S.myChapters.map(c => `<option value="${esc(c.id)}" ${lap.chapterId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Activity</label>
            <select class="select" name="activity">
              <option>Lecture</option><option>Practice</option><option>Revision</option><option>Mock Review</option><option>Drawing</option><option selected>Focus Block</option>
            </select>
          </div>
          <div class="field"><label>Questions attempted</label><input class="input mono" type="number" name="questions" min="0" value="0"></div>
          <div class="field"><label>Correct answers</label><input class="input mono" type="number" name="correct" min="0" value="0"></div>
          <div class="field"><label>Notes</label><input class="input" name="notes" placeholder="Optional notes"></div>
        </div>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button type="button" class="btn" data-social="close-modal">Save Later</button>
          <button type="submit" class="btn btn-primary">Save to Routine &amp; XP</button>
        </div>
      </form>`
    );

    document.getElementById('social-lap-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const wid = sess()?.getWorkspaceId();
      const fd = new FormData(e.target);
      try {
        const res = await api.saveLap(wid, lap.id, {
          subjectId: fd.get('subjectId') || null,
          chapterId: fd.get('chapterId') || null,
          activity: String(fd.get('activity') || 'Focus Block'),
          questions: Number(fd.get('questions')) || 0,
          correct: Number(fd.get('correct')) || 0,
          notes: String(fd.get('notes') || '')
        });
        closeSocialModal();
        toast(res.deduplicated ? 'Lap already saved (no duplicate XP).' : `Saved! +${res.xpAwarded || 0} XP awarded to your account.`);
        await loadPersonalTimerData();
        renderRoomTimerPanel();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---- VIEW 5: MESSAGES (Flagship 3-Pane Desktop + Native Mobile Chat) ----
  const DM_STARTER_CHIPS = [
    'Ready for a study sprint?',
    'What chapter are you doing?',
    'Want to join a Focus Room?',
    'Starting Pomodoro'
  ];

  function dmIcon(name) {
    const svgs = {
      search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
      plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
      back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
      send: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
      smile: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/></svg>',
      down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
      copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
      reply: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
      trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
      link: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
      close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
    };
    return svgs[name] || '';
  }

  function formatRelTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    if (diffMs < 60000) return 'now';
    if (diffMs < 3600000) return `${Math.floor(diffMs / 60000)}m`;
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  function formatDayDivider(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    const opts = { day: 'numeric', month: 'short' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString([], opts);
  }

  function extractSharedLinks(messages) {
    const urlRe = /https?:\/\/[^\s<>"')]+/gi;
    const seen = new Set();
    const links = [];
    for (let i = messages.length - 1; i >= 0 && links.length < 8; i--) {
      const m = messages[i];
      if (!m?.body) continue;
      const matches = String(m.body).match(urlRe);
      if (!matches) continue;
      for (const raw of matches) {
        const clean = raw.replace(/[.,;:!?]+$/, '');
        if (seen.has(clean)) continue;
        seen.add(clean);
        let host = clean;
        try { host = new URL(clean).hostname.replace(/^www\./, ''); } catch (_) {}
        links.push({ url: clean, host, createdAt: m.createdAt });
        if (links.length >= 8) break;
      }
    }
    return links;
  }

  function syncDmBodyClass() {
    const isThreadOpen = S.view === 'messages' && Boolean(S.mobileConvOpen && S.convId);
    document.body.classList.toggle('dm-thread-open', isThreadOpen);
  }

  function toMs(val) {
    if (!val) return 0;
    const t = new Date(val).getTime();
    return Number.isNaN(t) ? 0 : t;
  }

  function formatSeenLabel(readAtIso) {
    const readMs = toMs(readAtIso);
    if (!readMs) return 'Seen';
    const diffSec = Math.max(0, Math.floor((Date.now() - readMs) / 1000));
    if (diffSec < 60) return 'Seen just now';
    if (diffSec < 3600) return `Seen ${Math.floor(diffSec / 60)}m ago`;
    return `Seen ${fmtTime(readAtIso)}`;
  }

  function maybeMarkActiveConvRead() {
    if (S.view !== 'messages' || !S.convId) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 1024 && !S.mobileConvOpen) return;
    const conv = S.conversations.find(c => c.id === S.convId);
    if (conv) conv.unreadCount = 0;
    if (rt && rt.isConnected && rt.isConnected()) {
      rt.emit('conv:read', { conversationId: S.convId });
    } else if (api.markConversationRead) {
      api.markConversationRead(S.convId).catch(() => {});
    }
  }

  function computeConvSeenInfo(conv, lastOutgoingMsg) {
    if (!conv || !lastOutgoingMsg || lastOutgoingMsg._pending) {
      return { isRead: false, label: lastOutgoingMsg?._pending ? 'Sending…' : 'Sent', html: '' };
    }
    const meId = sess()?.getUser()?.id;
    const msgMs = toMs(lastOutgoingMsg.createdAt);
    if (!msgMs) return { isRead: false, label: 'Sent', html: '' };

    const states = (Array.isArray(S.convReadStates) && S.convReadStates.length && conv.id === S.convId)
      ? S.convReadStates
      : (Array.isArray(conv.readStates) ? conv.readStates : (conv.members || []).map(m => ({
          userId: m.userId,
          displayName: m.user?.profile?.displayName || m.user?.name || 'Member',
          avatarUrl: m.user?.profile?.avatarUrl || '',
          lastReadAt: m.lastReadAt || null
        })));

    if (conv.type === 'group') {
      const readers = states.filter(rs => rs.userId !== meId && toMs(rs.lastReadAt) >= msgMs);
      if (!readers.length) {
        return { isRead: false, label: 'Sent', html: '<span class="ig-seen-check" aria-hidden="true">✓</span><span>Sent</span>' };
      }
      const names = readers.map(r => r.displayName || 'Member');
      const shortLabel = names.length <= 2
        ? `Seen by ${names.join(', ')}`
        : `Seen by ${names[0]}, ${names[1]} +${names.length - 2}`;
      const avatarsHtml = readers.slice(0, 3).map(r =>
        r.avatarUrl
          ? `<img class="ig-seen-avatar" src="${esc(r.avatarUrl)}" alt="${esc(r.displayName)}" title="${esc(r.displayName)}">`
          : `<span class="ig-seen-avatar" title="${esc(r.displayName)}">${esc(initials(r.displayName))}</span>`
      ).join('');
      return {
        isRead: true,
        label: shortLabel,
        html: `<span class="ig-seen-group-avatars">${avatarsHtml}</span><span title="${esc(names.join(', '))}">${esc(shortLabel)}</span>`
      };
    }

    // 1-on-1 Direct Message
    const otherState = states.find(rs => rs.userId !== meId);
    const otherReadIso = otherState?.lastReadAt
      || (conv.id === S.convId ? S.convOtherLastReadAt : null)
      || conv.otherMemberLastReadAt
      || null;
    if (otherReadIso && toMs(otherReadIso) >= msgMs) {
      const otherName = otherState?.displayName || convOtherUser(conv)?.profile?.displayName || convOtherUser(conv)?.name || 'Friend';
      const otherAvatar = otherState?.avatarUrl || convOtherUser(conv)?.profile?.avatarUrl || '';
      const label = formatSeenLabel(otherReadIso);
      const avatarHtml = otherAvatar
        ? `<img class="ig-seen-avatar" src="${esc(otherAvatar)}" alt="${esc(otherName)}" title="${esc(otherName)} · ${esc(label)}">`
        : `<span class="ig-seen-avatar" title="${esc(otherName)} · ${esc(label)}">${esc(initials(otherName))}</span>`;
      return {
        isRead: true,
        label,
        html: `<span title="${esc(otherName)} · ${esc(label)}">${esc(label)}</span>${avatarHtml}`
      };
    }
    return { isRead: false, label: 'Sent', html: '<span class="ig-seen-check" aria-hidden="true">✓</span><span>Sent</span>' };
  }

  function updateConvSeenIndicatorOnly() {
    const conv = S.conversations.find(c => c.id === S.convId);
    const meId = sess()?.getUser()?.id;
    if (!conv || !Array.isArray(S.convMessages) || !S.convMessages.length) return;
    let lastOut = null;
    for (let i = S.convMessages.length - 1; i >= 0; i--) {
      if (S.convMessages[i].senderId === meId) { lastOut = S.convMessages[i]; break; }
    }
    if (!lastOut) return;
    const escId = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(String(lastOut.id)) : String(lastOut.id);
    const el = document.querySelector(`[data-ig-seen-for="${escId}"]`) || document.querySelector('.ig-seen-state');
    if (!el) return;
    const info = computeConvSeenInfo(conv, lastOut);
    el.classList.toggle('is-seen', Boolean(info.isRead));
    el.innerHTML = info.html || esc(info.label);
  }

  function applyReadReceipt(payload) {
    if (!payload?.conversationId || !payload?.userId || !payload?.lastReadAt) return;
    const meId = sess()?.getUser()?.id;
    const conv = S.conversations.find(c => c.id === payload.conversationId);
    if (conv) {
      if (Array.isArray(conv.members)) {
        const mem = conv.members.find(m => m.userId === payload.userId);
        if (mem) mem.lastReadAt = payload.lastReadAt;
      }
      if (Array.isArray(conv.readStates)) {
        const rs = conv.readStates.find(r => r.userId === payload.userId);
        if (rs) {
          rs.lastReadAt = payload.lastReadAt;
          if (payload.displayName) rs.displayName = payload.displayName;
          if (payload.avatarUrl) rs.avatarUrl = payload.avatarUrl;
        } else {
          conv.readStates.push({
            userId: payload.userId,
            displayName: payload.displayName || 'Member',
            avatarUrl: payload.avatarUrl || '',
            lastReadAt: payload.lastReadAt
          });
        }
      }
      if (conv.type === 'direct' && payload.userId !== meId) {
        conv.otherMemberLastReadAt = payload.lastReadAt;
      }
    }
    if (S.convId === payload.conversationId) {
      if (Array.isArray(S.convReadStates)) {
        const rs = S.convReadStates.find(r => r.userId === payload.userId);
        if (rs) {
          rs.lastReadAt = payload.lastReadAt;
          if (payload.displayName) rs.displayName = payload.displayName;
          if (payload.avatarUrl) rs.avatarUrl = payload.avatarUrl;
        } else {
          S.convReadStates.push({
            userId: payload.userId,
            displayName: payload.displayName || 'Member',
            avatarUrl: payload.avatarUrl || '',
            lastReadAt: payload.lastReadAt
          });
        }
      }
      if (conv?.type === 'direct' && payload.userId !== meId) {
        S.convOtherLastReadAt = payload.lastReadAt;
      }
      if (S.view === 'messages' && payload.userId !== meId) {
        updateConvSeenIndicatorOnly();
      }
    }
  }

  async function loadMessages(selectConvId = null) {
    S.view = 'messages';
    S.showStickerPicker = false;
    S.stickerTarget = 'conv';
    clearTimeout(S.dmTypingClearTimer);
    S.dmTypingName = '';
    S.dmReplyTo = null;
    S.dmShowSearchBar = false;
    S.dmInChatSearch = '';
    setActiveNav('messages');
    stopTicker();
    if (!renderAuthGate('Messages')) return;
    setHeader('Messages', 'Friends-only direct chats & study group conversations');
    try {
      await ensureStickersLoaded().catch((err) => console.error('[DM] Failed to load stickers:', err));
      const [cr, fr] = await Promise.all([
        api.conversations().catch((err) => {
          console.error('[DM] GET /api/conversations failed:', err);
          toast(`Could not load conversations: ${err.message}`, true);
          return { conversations: [], _failed: true };
        }),
        api.friends().catch((err) => {
          console.error('[DM] GET /api/friends failed:', err);
          return { friends: [] };
        })
      ]);
      S.conversations = cr.conversations || [];
      S.friendsData = fr;
      if (selectConvId) {
        S.convId = selectConvId;
        S.mobileConvOpen = true;
      } else {
        S.mobileConvOpen = false;
        if (!S.convId && S.conversations[0]) S.convId = S.conversations[0].id;
      }
      syncDmBodyClass();
      if (S.convId && !cr._failed) {
        const activeConv = S.conversations.find(c => c.id === S.convId);
        if (activeConv) activeConv.unreadCount = 0;
        try {
          const mr = await api.conversationMessages(S.convId, { limit: 60 });
          S.convMessages = mr.messages || [];
          S.dmHasMore = Boolean(mr.hasMore);
          S.convReadStates = Array.isArray(mr.readStates) ? mr.readStates : (activeConv?.readStates || []);
          S.convOtherLastReadAt = mr.otherMemberLastReadAt || activeConv?.otherMemberLastReadAt || null;
        } catch (err) {
          console.error(`[DM] GET /api/conversations/${S.convId}/messages failed:`, err);
          S.convMessages = [];
          S.dmHasMore = false;
          S.convReadStates = [];
          S.convOtherLastReadAt = null;
          toast(`Could not load messages: ${err.message}`, true);
        }
        rt?.emit('conv:join', { conversationId: S.convId });
        maybeMarkActiveConvRead();
        loadDmInfoPanelData();
      } else {
        S.convMessages = [];
        S.dmHasMore = false;
        S.convReadStates = [];
        S.convOtherLastReadAt = null;
        S.dmInfoData = null;
      }
      renderMessagesScreen();
    } catch (err) {
      console.error('[DM] loadMessages error:', err);
      renderMain(`<div class="notice warn"><span>${esc(err.message || 'Could not load Messages.')}</span></div>`);
    }
  }

  async function loadDmInfoPanelData() {
    const active = S.conversations.find(c => c.id === S.convId);
    const other = active ? convOtherUser(active) : null;
    if (!other || (!other.studyOsId && !other.username)) {
      S.dmInfoData = null;
      refreshDmInfoPaneOnly();
      return;
    }
    S.dmInfoLoading = true;
    refreshDmInfoPaneOnly();
    try {
      const ident = other.studyOsId || other.username;
      const res = await api.getProfile(ident);
      if (S.convId === active.id) {
        S.dmInfoData = res.profile || res || null;
      }
    } catch (_) {
      if (S.convId === active.id) S.dmInfoData = null;
    } finally {
      S.dmInfoLoading = false;
      refreshDmInfoPaneOnly();
    }
  }

  function convOtherUser(c) {
    if (!c) return null;
    if (c.otherUser) return c.otherUser;
    if (c.type === 'group') return null;
    const meId = sess()?.getUser()?.id;
    return (c.members || []).find(m => m.userId !== meId)?.user || null;
  }

  function convTitle(c) {
    if (c.type === 'group') return c.name || 'Study Group';
    const other = convOtherUser(c);
    return other?.profile?.displayName || other?.name || 'Direct Chat';
  }

  const BASE_DOC_TITLE = (typeof document !== 'undefined' && document.title) ? document.title.replace(/^\(\d+\+?\)\s*/, '') : 'StudyOS';

  function formatUnreadNavBadge(total) {
    const n = Math.max(0, Math.floor(Number(total) || 0));
    if (n <= 0) return '';
    return n > 9 ? '9+' : String(n);
  }

  function applyGlobalUnreadCounts(totalUnread) {
    const n = Math.max(0, Math.floor(Number(totalUnread) || 0));
    const label = formatUnreadNavBadge(n);

    const deskBadge = document.getElementById('nav-dm-unread-badge');
    if (deskBadge) {
      deskBadge.textContent = label;
      deskBadge.hidden = n <= 0;
    }
    const mobBadge = document.getElementById('mob-dm-unread-badge');
    if (mobBadge) {
      mobBadge.textContent = label;
      mobBadge.hidden = n <= 0;
    }
    if (typeof document !== 'undefined') {
      document.title = n > 0 ? `(${n > 99 ? '99+' : n}) ${BASE_DOC_TITLE}` : BASE_DOC_TITLE;
    }
  }

  function recomputeGlobalUnreadFromList() {
    const total = (S.conversations || []).reduce((sum, c) => sum + Math.max(0, Number(c.unreadCount) || 0), 0);
    S.totalUnreadMessages = total;
    applyGlobalUnreadCounts(total);
  }

  async function refreshGlobalUnreadSummary() {
    if (!sess()?.isOnline?.() || !sess()?.getUser?.()) {
      applyGlobalUnreadCounts(0);
      return;
    }
    try {
      const res = api.unreadSummary
        ? await api.unreadSummary()
        : null;
      if (res && typeof res.totalUnreadMessages === 'number') {
        S.totalUnreadMessages = Math.max(0, res.totalUnreadMessages);
        if (res.byConversation && typeof res.byConversation === 'object') {
          for (const c of (S.conversations || [])) {
            c.unreadCount = Math.max(0, Number(res.byConversation[c.id]) || 0);
          }
          if (S.view === 'messages') refreshDmSidebarOnly();
        }
        applyGlobalUnreadCounts(S.totalUnreadMessages);
      }
    } catch (_) {}
  }

  function convSubtitle(c) {
    const meId = sess()?.getUser()?.id;
    const unread = Math.max(0, Number(c.unreadCount) || 0);
    // Exact Instagram Direct unread preview pattern
    if (unread >= 4) return '4+ new messages';
    if (unread === 2 || unread === 3) return `${unread} new messages`;

    const lastMsg = c.lastMessage || (Array.isArray(c.messages) && c.messages[0]) || null;
    if (lastMsg?.body) {
      const prefix = (unread === 0 && lastMsg.senderId === meId) ? 'You: ' : '';
      return `${prefix}${String(lastMsg.body).replace(/\s+/g, ' ').trim()}`;
    }
    if (lastMsg?.sticker || lastMsg?.stickerId) {
      return (unread === 0 && lastMsg.senderId === meId) ? 'You sent a sticker' : 'Sent a sticker';
    }
    if (c.type === 'group') {
      const count = (c.members || []).length;
      return count > 0 ? `${count} members` : 'Study group';
    }
    const other = convOtherUser(c);
    return other?.username ? `@${other.username}` : 'Start a conversation';
  }

  function convLastTime(c) {
    const lastMsg = c.lastMessage || (Array.isArray(c.messages) && c.messages[0]) || null;
    const ts = lastMsg?.createdAt || c.updatedAt;
    return formatRelTime(ts);
  }

  function convIsOnline(c) {
    if (c.type === 'group') return false;
    const other = convOtherUser(c);
    return Boolean(other?.isOnline || other?.online || other?.presence?.online);
  }

  function sortConversations() {
    S.conversations.sort((a, b) => {
      const aTime = new Date(a.lastMessage?.createdAt || a.updatedAt || 0).getTime();
      const bTime = new Date(b.lastMessage?.createdAt || b.updatedAt || 0).getTime();
      return bTime - aTime;
    });
  }

  function filteredConversations() {
    sortConversations();
    const q = String(S.dmSearch || '').trim().toLowerCase();
    if (!q) return S.conversations;
    return S.conversations.filter(c => {
      const title = convTitle(c).toLowerCase();
      const other = convOtherUser(c);
      const uname = String(other?.username || '').toLowerCase();
      const preview = convSubtitle(c).toLowerCase();
      return title.includes(q) || uname.includes(q) || preview.includes(q);
    });
  }

  function renderDmConvListHtml() {
    const list = filteredConversations();
    if (list.length === 0) {
      return `<div class="dm-empty-state compact">
        <strong>${S.dmSearch ? 'No matches found' : 'No conversations yet'}</strong>
        <span>${S.dmSearch ? 'Try another name or @username.' : 'Open a friend in Friends or tap an online friend above to chat.'}</span>
      </div>`;
    }
    return list.map(c => {
      const title = convTitle(c);
      const online = convIsOnline(c);
      const unread = Math.max(0, Number(c.unreadCount) || 0);
      const timeLabel = convLastTime(c);
      const isActive = c.id === S.convId;
      return `
        <button type="button" class="dm-conv-item ${isActive ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}" data-social="select-conv" data-id="${esc(c.id)}">
          <span class="dm-avatar-wrap">
            <span class="avatar dm-avatar">${esc(initials(title))}</span>
            ${c.type !== 'group' ? `<span class="presence-dot dm-dot ${online ? 'online' : ''}" aria-label="${online ? 'Online' : 'Offline'}"></span>` : ''}
          </span>
          <span class="dm-conv-body">
            <span class="dm-conv-top">
              <span class="dm-conv-name">${esc(title)}</span>
              ${timeLabel ? `<span class="dm-conv-time ${unread > 0 ? 'unread' : ''}">${esc(timeLabel)}</span>` : ''}
            </span>
            <span class="dm-conv-bottom">
              <span class="dm-conv-preview">${esc(convSubtitle(c))}</span>
              ${unread > 0 ? `<span class="dm-unread-dot" aria-label="${unread} unread"></span>` : ''}
            </span>
          </span>
        </button>`;
    }).join('');
  }

  function refreshDmSidebarOnly() {
    const el = document.getElementById('dm-conv-list');
    if (el) el.innerHTML = renderDmConvListHtml();
    const countEl = document.getElementById('dm-conv-count');
    if (countEl) countEl.textContent = String(S.conversations.length);
    recomputeGlobalUnreadFromList();
  }

  function refreshDmHeaderStatusOnly() {
    const active = S.conversations.find(c => c.id === S.convId);
    if (!active) return;
    const online = convIsOnline(active);
    const other = convOtherUser(active);
    const dot = document.getElementById('dm-header-dot');
    if (dot) dot.classList.toggle('online', online);
    const status = document.getElementById('dm-header-status');
    if (status && active.type !== 'group') {
      const subText = online
        ? (S.dmInfoData?.currentActivity ? `Focusing · ${S.dmInfoData.currentActivity}` : 'Online')
        : (other?.lastSeenAt ? `Last seen ${formatRelTime(other.lastSeenAt)}` : (other?.username ? `@${other.username}` : 'Offline'));
      status.textContent = subText;
      status.classList.toggle('online', online);
    }
  }

  function updateDmTypingIndicator() {
    const el = document.getElementById('social-dm-typing');
    if (!el) return;
    if (S.dmTypingName) {
      el.innerHTML = `<span class="dm-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(S.dmTypingName)} is typing…</span>`;
      el.classList.add('visible');
    } else {
      el.innerHTML = '';
      el.classList.remove('visible');
    }
  }

  function renderDmMessageItem(m, meta) {
    const meId = sess()?.getUser()?.id;
    const mine = m.senderId === meId;
    const { isGroupStart, isGroupEnd, showDivider, dividerLabel, replySource } = meta;
    const rxMap = {};
    for (const r of (m.reactions || [])) {
      rxMap[r.emoji] = rxMap[r.emoji] || { count: 0, mine: false };
      rxMap[r.emoji].count++;
      if (r.userId === meId) rxMap[r.emoji].mine = true;
    }
    const rxHtml = Object.entries(rxMap).map(([em, info]) =>
      `<button type="button" class="dm-rx-chip ${info.mine ? 'mine' : ''}" data-social="react-msg" data-id="${esc(m.id)}" data-emoji="${esc(em)}">${esc(em)} <span>${info.count}</span></button>`
    ).join('');

    const senderName = m.sender?.profile?.displayName || m.sender?.name || 'Member';
    const timeStr = fmtTime(m.createdAt);
    const groupCls = `${isGroupStart ? 'group-start' : 'group-cont'} ${isGroupEnd ? 'group-end' : 'group-mid'}`;

    return `
      ${showDivider ? `<div class="dm-date-divider"><span>${esc(dividerLabel)}</span></div>` : ''}
      <div class="dm-msg-row ${mine ? 'mine' : 'theirs'} ${groupCls} ${m._pending ? 'pending' : ''}" data-msg-id="${esc(m.id)}">
        ${!mine ? (isGroupEnd
          ? `<span class="avatar dm-msg-avatar">${esc(initials(senderName))}</span>`
          : `<span class="dm-msg-avatar-spacer" aria-hidden="true"></span>`) : ''}
        <div class="dm-msg-col">
          ${!mine && isGroupStart ? `<div class="dm-msg-sender">${esc(senderName)}</div>` : ''}
          <div class="dm-msg-bubble-wrap">
            <div class="dm-msg-bubble ${m.sticker && !m.body ? 'sticker-only' : ''}">
              ${replySource ? `<div class="dm-reply-quote"><strong>${esc(replySource.sender?.profile?.displayName || replySource.sender?.name || 'Message')}</strong><span>${esc(String(replySource.body || (replySource.sticker ? 'Sticker' : '')).slice(0, 80))}</span></div>` : ''}
              ${m.sticker ? `<div class="sticker-msg" title="${esc(m.sticker.label || '')}">${safeSvg(m.sticker.svgContent)}</div>` : ''}
              ${m.body ? `<div class="dm-msg-text">${esc(m.body)}</div>` : ''}
            </div>
            ${!m._pending ? `
              <div class="dm-msg-actions" role="toolbar" aria-label="Message actions">
                <button type="button" class="dm-act-btn" data-social="react-msg" data-id="${esc(m.id)}" data-emoji="🔥" title="Fire reaction">🔥</button>
                <button type="button" class="dm-act-btn" data-social="dm-reply" data-id="${esc(m.id)}" data-sender="${esc(senderName)}" title="Reply">${dmIcon('reply')}</button>
                ${m.body ? `<button type="button" class="dm-act-btn" data-social="dm-copy" data-text="${esc(m.body)}" title="Copy">${dmIcon('copy')}</button>` : ''}
                ${mine ? `<button type="button" class="dm-act-btn danger" data-social="del-msg" data-id="${esc(m.id)}" title="Delete">${dmIcon('trash')}</button>` : ''}
              </div>` : ''}
          </div>
          ${rxHtml ? `<div class="dm-rx-row">${rxHtml}</div>` : ''}
          ${isGroupEnd || m._pending ? `<div class="dm-msg-meta"><span>${esc(m._pending ? 'Sending…' : timeStr)}${m.editedAt ? ' · edited' : ''}</span>${mine && !m._pending ? `<span class="dm-tick" aria-label="Sent">✓</span>` : ''}</div>` : ''}
        </div>
      </div>`;
  }

  function renderConvChatFeed(smooth = false) {
    const feed = document.getElementById('social-conv-chat-feed');
    if (!feed) return;
    const wasNearBottom = (feed.scrollHeight - feed.scrollTop - feed.clientHeight) < 120;
    const q = String(S.dmInChatSearch || '').trim().toLowerCase();
    const list = q
      ? S.convMessages.filter(m => String(m.body || '').toLowerCase().includes(q))
      : S.convMessages;
    const active = S.conversations.find(c => c.id === S.convId);
    const isGroup = active?.type === 'group';

    if (list.length === 0) {
      feed.innerHTML = q
        ? `<div class="dm-empty-state"><strong>No matching messages</strong><span>No messages contain "${esc(S.dmInChatSearch)}".</span></div>`
        : `<div class="dm-empty-state dm-starter-empty">
            <div class="dm-starter-badge">👋</div>
            <strong>Start the conversation</strong>
            <span>Say hi or kick off a study session together.</span>
            <div class="dm-starter-chips">
              ${DM_STARTER_CHIPS.map(txt => `<button type="button" class="dm-chip" data-social="dm-quick-send" data-text="${esc(txt)}">${esc(txt)}</button>`).join('')}
            </div>
          </div>`;
    } else {
      const loadMoreHtml = S.dmHasMore && !q
        ? `<div class="dm-load-more-wrap"><button type="button" class="btn btn-sm" data-social="dm-load-more" ${S.dmLoadingMore ? 'disabled' : ''}>${S.dmLoadingMore ? 'Loading…' : 'Load older messages'}</button></div>`
        : '';
      const meId = sess()?.getUser()?.id;
      let lastOutgoingMsg = null;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].senderId === meId) { lastOutgoingMsg = list[i]; break; }
      }
      const seenInfo = computeConvSeenInfo(active, lastOutgoingMsg);
      feed.innerHTML = loadMoreHtml + renderIgMessageList(list, {
        isRoom: false,
        showSenderNames: Boolean(isGroup),
        seenLabel: seenInfo.label,
        seenHtml: seenInfo.html,
        seenIsRead: seenInfo.isRead
      });
    }

    bindIgDoubleTap(feed);
    if (smooth || wasNearBottom) {
      if (smooth && typeof feed.scrollTo === 'function') {
        feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      } else {
        feed.scrollTop = feed.scrollHeight;
      }
    }
    updateScrollBottomBtn();
    refreshDmInfoPaneOnly();
  }

  function updateScrollBottomBtn() {
    const feed = document.getElementById('social-conv-chat-feed');
    const btn = document.getElementById('dm-scroll-bottom-btn');
    if (!feed || !btn) return;
    const dist = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    btn.classList.toggle('visible', dist > 180);
  }

  function renderDmInfoPaneHtml() {
    const active = S.conversations.find(c => c.id === S.convId);
    if (!active) return '';
    const title = convTitle(active);
    const other = convOtherUser(active);
    const online = convIsOnline(active);
    const info = S.dmInfoData || {};
    const activity = info.activity || {};
    const xpObj = info.xp || {};
    const streak = activity.streak ?? info.stats?.currentStreak ?? info.streak ?? null;
    const level = xpObj.level ?? info.stats?.level ?? info.level ?? null;
    const xp = xpObj.balance ?? xpObj.totalXp ?? info.stats?.totalXp ?? info.xp?.total ?? null;
    const todayMin = activity.todayStudyMinutes ?? info.stats?.todayMinutes ?? info.todayMinutes ?? null;
    const links = extractSharedLinks(S.convMessages);
    const hasStats = streak !== null || level !== null || todayMin !== null || xp !== null;

    return `
      <div class="dm-info-head">
        <strong>Details</strong>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-social="toggle-dm-info" aria-label="Close details">${dmIcon('close')}</button>
      </div>
      <div class="dm-info-scroll">
        <div class="dm-info-profile">
          <span class="dm-avatar-wrap">
            <span class="avatar dm-avatar lg">${esc(initials(title))}</span>
            ${active.type !== 'group' ? `<span class="presence-dot dm-dot lg ${online ? 'online' : ''}"></span>` : ''}
          </span>
          <strong>${esc(title)}</strong>
          ${other?.username ? `<span class="dm-info-handle">@${esc(other.username)}</span>` : ''}
          <span class="dm-status-pill ${online ? 'online' : ''}">${active.type === 'group' ? `${(active.members || []).length} members` : (online ? 'Online' : 'Offline')}</span>
          ${info.bio ? `<p class="dm-info-bio">${esc(info.bio)}</p>` : ''}
        </div>

        ${active.type !== 'group' ? `
          <div class="dm-info-section">
            <div class="dm-info-label">Study Snapshot</div>
            ${S.dmInfoLoading ? `<div class="dm-info-muted">Loading stats…</div>` : hasStats ? `
              <div class="dm-info-stats">
                ${streak !== null ? `<div class="dm-stat-tile"><span>Streak</span><strong>${esc(streak)}d</strong></div>` : ''}
                ${level !== null ? `<div class="dm-stat-tile"><span>Level</span><strong>Lv ${esc(level)}</strong></div>` : ''}
                ${todayMin !== null ? `<div class="dm-stat-tile"><span>Today</span><strong>${esc(todayMin)}m</strong></div>` : ''}
                ${xp !== null ? `<div class="dm-stat-tile"><span>XP</span><strong>${esc(xp)}</strong></div>` : ''}
              </div>` : `<div class="dm-info-muted">Stats are hidden by privacy settings.</div>`}
          </div>

          <div class="dm-info-section">
            <div class="dm-info-label">Quick Actions</div>
            <div class="dm-info-actions">
              ${other?.studyOsId ? `<button type="button" class="btn btn-sm" data-social="view-friend-profile" data-id="${esc(other.studyOsId)}">View Full Profile</button>` : ''}
              <button type="button" class="btn btn-sm" data-social="go-rooms">Study Rooms</button>
              <button type="button" class="btn btn-sm" data-social="open-create-group">New Group Chat</button>
            </div>
          </div>` : ''}

        <div class="dm-info-section">
          <div class="dm-info-label">Shared Links (${links.length})</div>
          ${links.length === 0 ? `<div class="dm-info-muted">No links shared in this chat yet.</div>` : `
            <div class="dm-shared-links">
              ${links.map(l => `
                <a class="dm-shared-link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
                  ${dmIcon('link')}
                  <span><strong>${esc(l.host)}</strong><small>${esc(l.url)}</small></span>
                </a>`).join('')}
            </div>`}
        </div>
      </div>`;
  }

  function refreshDmInfoPaneOnly() {
    const pane = document.getElementById('dm-info-pane');
    if (pane) pane.innerHTML = renderDmInfoPaneHtml();
  }

  function renderOnlineFriendsStrip() {
    const friends = (S.friendsData?.friends || []).filter(f => f.isOnline);
    if (friends.length === 0) return '';
    return `
      <div class="dm-online-strip" aria-label="Online friends">
        ${friends.slice(0, 12).map(f => {
          const name = f.profile?.displayName || f.name || 'Friend';
          return `
            <button type="button" class="dm-online-chip" data-social="start-dm" data-user-id="${esc(f.id)}">
              <span class="dm-avatar-wrap">
                <span class="avatar dm-avatar sm">${esc(initials(name))}</span>
                <span class="presence-dot dm-dot online"></span>
              </span>
              <span>${esc(name.split(' ')[0])}</span>
            </button>`;
        }).join('')}
      </div>`;
  }

  function renderMessagesScreen() {
    const active = S.conversations.find(c => c.id === S.convId);
    const activeOnline = active ? convIsOnline(active) : false;
    const activeTitle = active ? convTitle(active) : 'Messages';
    const other = active ? convOtherUser(active) : null;
    const activeMeta = active
      ? (active.type === 'group'
          ? `${(active.members || []).length || 1} members`
          : (activeOnline
              ? 'Online'
              : (other?.lastSeenAt ? `Last seen ${formatRelTime(other.lastSeenAt)}` : (other?.username ? `@${other.username}` : 'Offline'))))
      : '';

    syncDmBodyClass();
    renderMain(`
      <div class="dm-shell ${S.mobileConvOpen && active ? 'thread-open' : ''} ${S.dmInfoOpen && active ? 'info-open' : ''}">
        <aside class="dm-sidebar" aria-label="Conversations">
          <div class="dm-sidebar-head">
            <div class="dm-sidebar-title">
              <strong>Messages</strong>
              <span class="dm-count" id="dm-conv-count">${S.conversations.length}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-social="open-create-group" title="New Group / DM" aria-label="New group chat">${dmIcon('plus')}</button>
          </div>
          <div class="dm-search-wrap">
            <span class="dm-search-ico">${dmIcon('search')}</span>
            <input id="dm-conv-search" class="dm-search-input" type="search" value="${esc(S.dmSearch)}" placeholder="Search chats or @username" autocomplete="off">
          </div>
          ${renderOnlineFriendsStrip()}
          <div class="dm-conv-list" id="dm-conv-list">
            ${renderDmConvListHtml()}
          </div>
        </aside>

        <section class="ig-chat" aria-label="Chat thread">
          <header class="ig-chat-header">
            <button type="button" class="ig-icon-btn ig-back-btn" data-social="conv-back" aria-label="Back to conversations">${igIcon('back')}</button>
            ${active ? `
              <span class="dm-avatar-wrap">
                <span class="avatar dm-avatar sm">${esc(initials(activeTitle))}</span>
                ${active.type !== 'group' ? `<span id="dm-header-dot" class="presence-dot dm-dot ${activeOnline ? 'online' : ''}"></span>` : ''}
              </span>
              <div class="ig-head-title">
                <strong>${esc(activeTitle)}</strong>
                <span id="dm-header-status" class="ig-head-status ${activeOnline ? 'online' : ''}">${esc(activeMeta)}</span>
              </div>
              <div class="ig-head-actions">
                <button type="button" class="ig-icon-btn ${S.dmShowSearchBar ? 'active' : ''}" data-social="toggle-dm-search" title="Search in chat" aria-label="Search in chat">${igIcon('search')}</button>
                <button type="button" class="ig-icon-btn ${S.dmInfoOpen ? 'active' : ''}" data-social="toggle-dm-info" title="Conversation info" aria-label="Conversation info">${igIcon('info')}</button>
              </div>
            ` : `
              <div class="ig-head-title">
                <strong>Messages</strong>
                <span class="ig-head-status">Select a conversation</span>
              </div>
            `}
          </header>

          ${active && S.dmShowSearchBar ? `
            <div class="ig-search-drawer">
              <input id="dm-inchat-search-input" class="ig-search-input" type="search" value="${esc(S.dmInChatSearch)}" placeholder="Search conversation…" autocomplete="off">
              <button type="button" class="ig-icon-btn" data-social="toggle-dm-search" aria-label="Close search">${igIcon('close')}</button>
            </div>` : ''}

          <div class="ig-feed-wrap">
            <div class="ig-feed" id="social-conv-chat-feed"></div>
            <button type="button" id="dm-scroll-bottom-btn" class="ig-scroll-bottom" data-social="dm-scroll-bottom" aria-label="Scroll to latest">${igIcon('down')}</button>
          </div>

          <div id="social-dm-typing" class="ig-typing-bar" aria-live="polite"></div>
          <div id="social-conv-sticker-host">${S.stickerTarget === 'conv' ? renderStickerPickerHtml() : ''}</div>

          ${active ? `
            <div class="ig-composer-zone">
              ${S.dmReplyTo ? `
                <div class="ig-reply-banner">
                  <span>Replying to <strong>${esc(S.dmReplyTo.sender)}</strong></span>
                  <button type="button" class="ig-icon-btn" data-social="dm-clear-reply" aria-label="Cancel reply">${igIcon('close')}</button>
                </div>` : ''}
              <form class="ig-composer-pill" id="social-conv-chat-form">
                <button type="button" class="ig-composer-icon" data-social="toggle-sticker" data-target="conv" title="Stickers" aria-label="Stickers">${igIcon('smile')}</button>
                <textarea class="ig-composer-input" id="dm-composer-textarea" name="body" rows="1" placeholder="Message…" enterkeyhint="send"></textarea>
                <button type="submit" class="ig-send-btn is-heart" id="dm-send-btn" aria-label="Send">❤️</button>
              </form>
            </div>` : `
            <div class="dm-no-active-footer">Pick a conversation from the sidebar to start chatting.</div>`}
        </section>

        ${active ? `<aside class="dm-info-pane" id="dm-info-pane" aria-label="Friend details">${renderDmInfoPaneHtml()}</aside>` : ''}
      </div>`);

    renderConvChatFeed(false);
    updateDmTypingIndicator();

    // Live filter conversation sidebar
    document.getElementById('dm-conv-search')?.addEventListener('input', (e) => {
      S.dmSearch = e.target.value;
      refreshDmSidebarOnly();
    });

    // Live in-chat search
    document.getElementById('dm-inchat-search-input')?.addEventListener('input', (e) => {
      S.dmInChatSearch = e.target.value;
      renderConvChatFeed(false);
    });

    // Scroll-to-bottom button visibility
    document.getElementById('social-conv-chat-feed')?.addEventListener('scroll', updateScrollBottomBtn, { passive: true });

    // Auto-expanding textarea + Enter to send + throttled typing events
    const textarea = document.getElementById('dm-composer-textarea');
    const sendBtn = document.getElementById('dm-send-btn');
    const syncComposer = () => {
      if (!textarea) return;
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
      const hasText = Boolean(textarea.value.trim());
      if (sendBtn) {
        sendBtn.textContent = hasText ? 'Send' : '❤️';
        sendBtn.classList.toggle('is-heart', !hasText);
      }
    };
    textarea?.addEventListener('input', () => {
      syncComposer();
      if (!S.convId) return;
      const now = Date.now();
      if (now - S.dmLastTypingSentAt > 1800) {
        S.dmLastTypingSentAt = now;
        rt?.emit('dm:typing', { conversationId: S.convId });
      }
      clearTimeout(S.dmTypingStopTimer);
      S.dmTypingStopTimer = setTimeout(() => {
        rt?.emit('dm:stop_typing', { conversationId: S.convId });
      }, 2200);
    });
    textarea?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        document.getElementById('social-conv-chat-form')?.requestSubmit?.();
      }
    });

    document.getElementById('social-conv-chat-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = String(textarea?.value || '').trim();
      const body = raw || '❤️';
      if (!S.convId) return;
      clearTimeout(S.dmTypingStopTimer);
      rt?.emit('dm:stop_typing', { conversationId: S.convId });

      const replyToId = S.dmReplyTo?.id || null;
      const tempId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const me = sess()?.getUser() || {};
      const optimistic = {
        id: tempId,
        conversationId: S.convId,
        senderId: me.id,
        sender: { id: me.id, name: me.name || 'You', profile: me.profile || null },
        body,
        replyToId,
        reactions: [],
        createdAt: new Date().toISOString(),
        _pending: true
      };
      S.convMessages.push(optimistic);
      S.dmReplyTo = null;
      const conv = S.conversations.find(c => c.id === S.convId);
      if (conv) {
        conv.lastMessage = { id: tempId, body, senderId: me.id, createdAt: optimistic.createdAt };
        conv.updatedAt = optimistic.createdAt;
      }
      if (textarea) { textarea.value = ''; syncComposer(); }
      renderConvChatFeed(true);
      refreshDmSidebarOnly();

      try {
        const res = await api.sendMessage({ conversationId: S.convId, body, ...(replyToId ? { replyToId } : {}) });
        if (res?.message) {
          const idx = S.convMessages.findIndex(m => m.id === tempId);
          if (idx !== -1) S.convMessages[idx] = res.message;
          else if (!S.convMessages.some(m => m.id === res.message.id)) S.convMessages.push(res.message);
          if (conv) conv.lastMessage = { id: res.message.id, body: res.message.body, senderId: res.message.senderId, createdAt: res.message.createdAt };
          renderConvChatFeed(false);
          refreshDmSidebarOnly();
        }
      } catch (err) {
        S.convMessages = S.convMessages.filter(m => m.id !== tempId);
        renderConvChatFeed(false);
        toast(err.message, true);
      }
      textarea?.focus();
    });
  }

  // ---- VIEW 6: EVENTS & BADGES ----
  async function loadEvents() {
    S.view = 'events';
    setActiveNav('events');
    stopTicker();
    if (!renderAuthGate('Events & Badges')) return;
    setHeader('Events & Badges', 'Verified study challenges & rewards');
    try {
      const r = await api.events();
      S.events = r.events || [];
      S.earnedBadges = r.earnedBadges || [];
      renderMain(`
        <div class="stack" style="gap:16px">
          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:10px">Active Events (${S.events.length})</div>
            ${S.events.length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">No active events yet.</div>` : `
              <div class="participant-grid">
                ${S.events.map(ev => `
                  <div class="participant-card">
                    <div style="height:6px;border-radius:4px;background:${esc(ev.bannerColor || '#1f4db8')}"></div>
                    <strong style="font-size:14.5px">${esc(ev.name)}</strong>
                    <div style="font-size:12.5px;color:var(--text-secondary)">${esc(ev.description || '')}</div>
                    <div style="font-size:12px" class="mono">${esc(ev.progressValue)} / ${esc(ev.targetValue)} (${esc(ev.progressPct)}%)</div>
                    <div style="height:8px;border-radius:4px;background:var(--surface-subtle);overflow:hidden"><div style="height:100%;width:${ev.progressPct}%;background:var(--accent)"></div></div>
                    <div class="between" style="font-size:12px">
                      <span class="badge badge-accent">+${esc(ev.rewardXp)} XP</span>
                      ${ev.rewardClaimed ? `<span class="badge badge-ok">Claimed</span>` : ev.completed ? `<button class="btn btn-sm btn-primary" data-social="claim-event" data-id="${esc(ev.id)}">Claim Reward</button>` : `<span style="color:var(--text-muted)">In progress</span>`}
                    </div>
                  </div>`).join('')}
              </div>`}
          </div>
          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:10px">Earned Badges (${S.earnedBadges.length})</div>
            ${S.earnedBadges.length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">Complete events to earn badges.</div>` : `
              <div class="row-wrap" style="gap:8px">${S.earnedBadges.map(b => `<span class="badge badge-ok">${esc(b.name)}</span>`).join('')}</div>`}
          </div>
        </div>`);
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  // ---- VIEW 7: PROFILE & PRIVACY ----
  async function loadMyProfile() {
    S.view = 'profile';
    setActiveNav('profile');
    stopTicker();
    if (!renderAuthGate('Profile & Privacy')) return;
    setHeader('Profile & Privacy', 'Control your public StudyOS ID and what friends can see');
    try {
      const r = await api.getMyProfile();
      S.myProfile = r.profile;
      S.myPrivacy = r.privacy || {};
      S.myRanking = r.rankingPreferences || {};
      const u = r.user || sess()?.getUser() || {};
      const pv = S.myPrivacy;
      const toggles = [
        ['showStudyHours', 'Share today’s study & tracked break hours'],
        ['showDailyGoals', 'Share daily goal progress & tasks'],
        ['showSubjectBreakdown', 'Share subject-wise breakdown'],
        ['showHabits', 'Share public habit tracker'],
        ['showActivityTimeline', 'Share activity timeline'],
        ['showCurrentTimer', 'Share live active timer'],
        ['showExamTargets', 'Share exam tracks & target year'],
        ['showXpLevel', 'Share XP & level']
      ];
      renderMain(`
        <div class="stack" style="gap:16px">
          <div class="card" style="padding:16px">
            <div class="between" style="flex-wrap:wrap;gap:8px">
              <div>
                <div style="font-size:12px;color:var(--text-muted)">Your public StudyOS ID (share with friends)</div>
                <strong class="mono" style="font-size:22px">${esc(u.studyOsId || S.myProfile?.studyOsId)}</strong>
                <div style="font-size:12.5px;color:var(--text-muted)">@${esc(u.username || S.myProfile?.username || 'unset')}</div>
              </div>
              <button class="btn" data-social="copy-id" data-id="${esc(u.studyOsId || S.myProfile?.studyOsId || '')}">Copy StudyOS ID</button>
            </div>
          </div>

          <form id="social-profile-form" class="card stack" style="padding:16px;gap:12px">
            <strong>Edit Profile</strong>
            <div class="form-grid">
              <div class="field"><label>Display name</label><input class="input" name="displayName" value="${esc(S.myProfile?.displayName || u.name || '')}"></div>
              <div class="field"><label>Avatar URL</label><input class="input" name="avatarUrl" value="${esc(S.myProfile?.avatarUrl || '')}" placeholder="https://..."></div>
              <div class="field span-2"><label>Bio</label><textarea class="textarea" name="bio" maxlength="300">${esc(S.myProfile?.bio || '')}</textarea></div>
            </div>
            <div class="row-wrap" style="justify-content:flex-end"><button type="submit" class="btn btn-primary btn-sm">Save Profile</button></div>
          </form>

          <form id="social-privacy-form" class="card stack" style="padding:16px;gap:10px">
            <strong>Privacy Controls (Default: Private)</strong>
            <div class="field" style="max-width:260px"><label>Profile visibility</label>
              <select class="select" name="profileVisibility">
                <option value="friends" ${pv.profileVisibility === 'friends' ? 'selected' : ''}>Friends only</option>
                <option value="public" ${pv.profileVisibility === 'public' ? 'selected' : ''}>Public</option>
                <option value="private" ${pv.profileVisibility === 'private' ? 'selected' : ''}>Private (nobody else)</option>
              </select>
            </div>
            ${toggles.map(([k, label]) => `
              <label style="display:flex;align-items:center;gap:8px;font-size:13px">
                <input type="checkbox" name="${k}" ${pv[k] ? 'checked' : ''}> <span>${esc(label)}</span>
              </label>`).join('')}
            <div class="row-wrap" style="justify-content:flex-end"><button type="submit" class="btn btn-primary btn-sm">Save Privacy Settings</button></div>
          </form>

          <form id="social-ranking-form" class="card stack" style="padding:16px;gap:10px">
            <strong>Future Rankings (Opt-In Only)</strong>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" name="optInFriend" ${S.myRanking.optInFriend ? 'checked' : ''}> Opt into Friends rankings</label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" name="optInGlobal" ${S.myRanking.optInGlobal ? 'checked' : ''}> Opt into Global rankings</label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" name="optInExam" ${S.myRanking.optInExam ? 'checked' : ''}> Opt into Exam-specific rankings</label>
            <div class="row-wrap" style="justify-content:flex-end"><button type="submit" class="btn btn-sm">Save Ranking Prefs</button></div>
          </form>
        </div>`);

      document.getElementById('social-profile-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.updateMyProfile({ displayName: fd.get('displayName'), avatarUrl: fd.get('avatarUrl'), bio: fd.get('bio') });
          toast('Profile updated!');
        } catch (err) { toast(err.message, true); }
      });
      document.getElementById('social-privacy-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = { profileVisibility: fd.get('profileVisibility') };
        toggles.forEach(([k]) => { body[k] = Boolean(fd.get(k)); });
        try {
          await api.savePrivacy(body);
          toast('Privacy settings saved!');
        } catch (err) { toast(err.message, true); }
      });
      document.getElementById('social-ranking-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.saveRankingPrefs({ optInFriend: Boolean(fd.get('optInFriend')), optInGlobal: Boolean(fd.get('optInGlobal')), optInExam: Boolean(fd.get('optInExam')) });
          toast('Ranking preferences saved!');
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  // ---- VIEW 8: ADMIN DASHBOARD ----
  async function loadAdmin() {
    S.view = 'admin';
    setActiveNav('admin');
    stopTicker();
    if (!renderAuthGate('Admin Dashboard')) return;
    setHeader('Admin Dashboard', 'Protected platform management & audit logs');
    try {
      const [st, us] = await Promise.all([api.adminStats(), api.adminUsers()]);
      const stats = st.stats || {};
      const logs = st.auditLogs || [];
      const users = us.users || [];
      renderMain(`
        <div class="stack" style="gap:16px">
          <div class="participant-grid">
            <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Total Users</div><strong style="font-size:22px">${esc(stats.totalUsers || 0)}</strong></div>
            <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Online Now</div><strong style="font-size:22px">${esc(stats.activeUsers || 0)}</strong></div>
            <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Study Sessions</div><strong style="font-size:22px">${esc(stats.totalSessions || 0)}</strong></div>
            <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Active Rooms</div><strong style="font-size:22px">${esc(stats.totalRooms || 0)}</strong></div>
            <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Active Events</div><strong style="font-size:22px">${esc(stats.totalEvents || 0)}</strong></div>
          </div>

          <div class="room-layout">
            <form id="social-admin-event-form" class="card stack" style="padding:16px;gap:10px">
              <strong>Create Event</strong>
              <input class="input" name="name" placeholder="Event name" required>
              <input class="input" name="description" placeholder="Short description">
              <div class="form-grid">
                <select class="select" name="metric"><option value="study_minutes">Study minutes</option><option value="streak_days">Streak days</option><option value="chapters_completed">Chapters completed</option></select>
                <input class="input mono" type="number" name="targetValue" placeholder="Target" min="1" required>
                <input class="input mono" type="number" name="rewardXp" placeholder="Reward XP" value="300">
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Publish Event</button>
            </form>

            <form id="social-admin-announce-form" class="card stack" style="padding:16px;gap:10px">
              <strong>Broadcast Announcement</strong>
              <input class="input" name="title" placeholder="Announcement title" required>
              <textarea class="textarea" name="body" placeholder="Message to all StudyOS users"></textarea>
              <button type="submit" class="btn btn-primary btn-sm">Send to All Users</button>
            </form>
          </div>

          <div class="card" style="padding:16px;overflow-x:auto">
            <div style="font-weight:600;margin-bottom:8px">Registered Users (${users.length})</div>
            <table style="width:100%;border-collapse:collapse;font-size:12.5px">
              <thead><tr style="border-bottom:1px solid var(--border);text-align:left"><th>Name</th><th>Email</th><th>StudyOS ID</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>${users.map(u => `<tr style="border-bottom:1px solid var(--border)"><td style="padding:6px 4px">${esc(u.name)}</td><td>${esc(u.email)}</td><td class="mono">${esc(u.studyOsId)}</td><td>${esc(u.role)}</td><td>${u.isOnline ? 'Online' : 'Offline'}</td></tr>`).join('')}</tbody>
            </table>
          </div>

          <div class="card" style="padding:16px">
            <div style="font-weight:600;margin-bottom:8px">Audit Log (${logs.length})</div>
            ${logs.map(l => `<div style="font-size:12px;padding:4px 0;border-bottom:1px solid var(--border)"><span class="mono" style="color:var(--text-muted)">${esc(fmtTime(l.createdAt))}</span> · <strong>${esc(l.action)}</strong> by ${esc(l.admin?.name || 'Admin')}</div>`).join('')}
          </div>
        </div>`);

      document.getElementById('social-admin-event-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.adminCreateEvent({ name: fd.get('name'), description: fd.get('description'), metric: fd.get('metric'), targetValue: Number(fd.get('targetValue')), rewardXp: Number(fd.get('rewardXp')) });
          toast('Event published!');
          loadAdmin();
        } catch (err) { toast(err.message, true); }
      });
      document.getElementById('social-admin-announce-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const r = await api.adminAnnouncement({ title: fd.get('title'), body: fd.get('body') });
          toast(`Announcement sent to ${r.sent} users.`);
          e.target.reset();
        } catch (err) { toast(err.message, true); }
      });
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  // ---- GLOBAL CLICK DELEGATION ----
  document.addEventListener('click', async (e) => {
    // Clear active state on social nav when user clicks a StudyOS v2 personal nav item
    if (e.target.closest('[data-action="go"]')) {
      S.view = null;
      if (S.roomId) { rt?.emit('room:leave', { roomId: S.roomId }); S.roomId = null; }
      stopTicker();
      document.querySelectorAll('#v4-sidebar-social .nav-btn').forEach(b => b.classList.remove('active'));
      return;
    }

    const el = e.target.closest('[data-social]');
    if (!el) return;
    const act = el.dataset.social;
    if (act === 'backdrop' && e.target !== el) return;
    if (act === 'close-modal' || act === 'backdrop') return closeSocialModal();
    if (act === 'retry-backend') { await sess()?.refresh(); if (S.view) openSocialView(S.view); return; }
    if (act === 'open-notifications') return openNotifications();
    if (act === 'mark-notif-read') { await api.markNotificationRead(el.dataset.id).catch(() => {}); return openNotifications(); }
    if (act === 'mark-all-notifs') { await api.markAllNotificationsRead().catch(() => {}); return openNotifications(); }
    if (act === 'accept-invite-notif') { closeSocialModal(); await api.joinRoom(el.dataset.room).catch(() => {}); return openRoom(el.dataset.room); }
    if (act === 'open') { closeSocialModal(); return openSocialView(el.dataset.view); }
    if (act === 'copy-id') { navigator.clipboard?.writeText(el.dataset.id || ''); return toast('StudyOS ID copied!'); }

    // Friends
    if (act === 'send-friend-req') {
      try { await api.sendFriendRequest(el.dataset.target); toast('Friend request sent!'); loadFriends(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'resp-friend-req') {
      try { await api.respondFriendRequest(el.dataset.id, el.dataset.act); toast(`Request ${el.dataset.act}ed.`); loadFriends(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'remove-friend') {
      if (!confirm('Remove this friend?')) return;
      try { await api.removeFriend(el.dataset.uid); toast('Friend removed.'); loadFriends(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'block-user') {
      if (!confirm('Block this user? They will not be able to message you or view your profile.')) return;
      try { await api.blockUser(el.dataset.uid); toast('User blocked.'); loadFriends(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'unblock-user') {
      try { await api.unblockUser(el.dataset.uid); toast('User unblocked.'); loadFriends(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'view-profile') return openFriendProfile(el.dataset.id);
    if (act === 'open-dm') {
      try {
        const r = await api.directConversation(el.dataset.uid);
        return loadMessages(r.conversation.id);
      } catch (err) { return toast(err.message, true); }
    }

    // Rooms
    if (act === 'open-create-room') return openCreateRoomModal();
    if (act === 'enter-room') return openRoom(el.dataset.room);
    if (act === 'join-room') {
      let pw;
      if (el.dataset.hasPw === '1') {
        pw = prompt('Enter room password:');
        if (pw === null) return;
      }
      try {
        await api.joinRoom(el.dataset.room, pw || undefined);
        return openRoom(el.dataset.room);
      } catch (err) { return toast(err.message, true); }
    }
    if (act === 'reject-invite') {
      await api.rejectRoomInvite(el.dataset.invite).catch(() => {});
      return loadRooms();
    }
    if (act === 'open-invite-modal') {
      const friends = S.friendsData?.friends || [];
      return openSocialModal(
        'Invite Friends to Room',
        friends.length === 0 ? `<div style="color:var(--text-muted);font-size:13px">Add friends first to invite them here.</div>` :
        `<div class="stack" style="gap:8px">${friends.map(f => `
          <div class="between" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px">
            <span><strong>${esc(f.profile?.displayName || f.name)}</strong> <span class="mono" style="font-size:11.5px;color:var(--text-muted)">${esc(f.studyOsId)}</span></span>
            <button class="btn btn-sm btn-primary" data-social="send-room-invite" data-uid="${esc(f.id)}">Invite</button>
          </div>`).join('')}</div>`
      );
    }
    if (act === 'send-room-invite') {
      try { await api.inviteToRoom(S.roomId, el.dataset.uid); toast('Invitation sent!'); closeSocialModal(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'leave-room') {
      const meId = sess()?.getUser()?.id;
      try { await api.removeRoomMember(S.roomId, meId); rt?.emit('room:leave', { roomId: S.roomId }); toast('Left room.'); loadRooms(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'delete-room') {
      if (!confirm('Delete this study room for everyone?')) return;
      try { await api.deleteRoom(S.roomId); toast('Room deleted.'); loadRooms(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'room-role') {
      try { await api.updateRoomRole(S.roomId, el.dataset.uid, el.dataset.role); openRoom(S.roomId); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'room-kick') {
      if (!confirm('Remove this member from the room?')) return;
      try { await api.removeRoomMember(S.roomId, el.dataset.uid); openRoom(S.roomId); }
      catch (err) { toast(err.message, true); }
      return;
    }

    // Linked Room Focus Center Timer
    if (act === 'rt-start') {
      const wid = sess()?.getWorkspaceId();
      const subId = document.getElementById('room-timer-subject')?.value || null;
      const subName = S.mySubjects.find(s => s.id === subId)?.name || 'Study';
      try {
        const res = await api.startTimer(wid, { clientId: `tm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, roomId: S.roomId, mode: 'stopwatch', subjectId: subId });
        S.activeTimer = res.timer;
        await syncRoomTimerBoth({ timerStatus: 'studying', currentSubject: subName, currentActivity: 'Focus Block', timerStartedAt: res.timer.lastResumedAt, accumulatedSec: 0 });
        renderRoomTimerPanel();
        openRoom(S.roomId);
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'rt-pause' && S.activeTimer) {
      const wid = sess()?.getWorkspaceId();
      try {
        const res = await api.pauseTimer(wid, S.activeTimer.id);
        S.activeTimer = res.timer;
        await syncRoomTimerBoth({ timerStatus: 'paused', accumulatedSec: res.timer.accumulatedSec || 0, timerStartedAt: null });
        renderRoomTimerPanel();
        renderRoomParticipants();
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'rt-resume' && S.activeTimer) {
      const wid = sess()?.getWorkspaceId();
      try {
        const res = await api.resumeTimer(wid, S.activeTimer.id);
        S.activeTimer = res.timer;
        const subName = S.mySubjects.find(s => s.id === res.timer.subjectId)?.name || 'Study';
        await syncRoomTimerBoth({ timerStatus: 'studying', currentSubject: subName, accumulatedSec: res.timer.accumulatedSec || 0, timerStartedAt: res.timer.lastResumedAt });
        renderRoomTimerPanel();
        renderRoomParticipants();
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'rt-lap' && S.activeTimer) {
      const wid = sess()?.getWorkspaceId();
      const subId = document.getElementById('room-timer-subject')?.value || S.activeTimer.subjectId;
      try {
        const res = await api.createLap(wid, S.activeTimer.id, { idempotencyKey: `lap_${S.activeTimer.id}_${Date.now()}`, subjectId: subId });
        await loadPersonalTimerData();
        renderRoomTimerPanel();
        if (res?.lap?.id) openLapModal(res.lap.id);
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'open-lap-modal') return openLapModal(el.dataset.lapId);
    if (act === 'discard-lap') {
      const wid = sess()?.getWorkspaceId();
      await api.discardLap(wid, el.dataset.lapId).catch(() => {});
      await loadPersonalTimerData();
      return renderRoomTimerPanel();
    }
    if (act === 'rt-finish' && S.activeTimer) {
      const wid = sess()?.getWorkspaceId();
      try {
        const res = await api.finishTimer(wid, S.activeTimer.id, { idempotencyKey: `fin_${S.activeTimer.id}_${Date.now()}` });
        S.activeTimer = null;
        await syncRoomTimerBoth({ timerStatus: 'idle', currentSubject: '', currentActivity: '', accumulatedSec: 0, timerStartedAt: null });
        await loadPersonalTimerData();
        renderRoomTimerPanel();
        renderRoomParticipants();
        if (res?.remainderLap?.id) openLapModal(res.remainderLap.id);
        else toast('Timer finished.');
      } catch (err) { toast(err.message, true); }
      return;
    }

    // Chat actions & Stickers
    if (act === 'toggle-sticker') {
      S.stickerTarget = el.dataset.target;
      S.showStickerPicker = !S.showStickerPicker;
      const host = document.getElementById(S.stickerTarget === 'room' ? 'social-room-sticker-host' : 'social-conv-sticker-host');
      if (host) host.innerHTML = renderStickerPickerHtml();
      return;
    }
    if (act === 'sticker-tab') {
      S.stickerPackTab = el.dataset.tab;
      const host = document.getElementById(S.stickerTarget === 'room' ? 'social-room-sticker-host' : 'social-conv-sticker-host');
      if (host) host.innerHTML = renderStickerPickerHtml();
      return;
    }
    if (act === 'fav-sticker') {
      await api.toggleFavoriteSticker(el.dataset.stickerId).catch(() => {});
      S.stickerData.packs = [];
      await ensureStickersLoaded();
      const host = document.getElementById(S.stickerTarget === 'room' ? 'social-room-sticker-host' : 'social-conv-sticker-host');
      if (host) host.innerHTML = renderStickerPickerHtml();
      return;
    }
    if (act === 'send-sticker') {
      try {
        const payload = { stickerId: el.dataset.stickerId };
        if (S.stickerTarget === 'room' && S.roomId) payload.roomId = S.roomId;
        else if (S.stickerTarget === 'conv' && S.convId) payload.conversationId = S.convId;
        else return;
        const res = await api.sendMessage(payload);
        if (S.stickerTarget === 'room') {
          if (res?.message && !S.roomMessages.some(m => m.id === res.message.id)) S.roomMessages.push(res.message);
          renderRoomChatFeed();
        } else {
          if (res?.message && !S.convMessages.some(m => m.id === res.message.id)) S.convMessages.push(res.message);
          const conv = S.conversations.find(c => c.id === S.convId);
          if (conv && res?.message) {
            conv.lastMessage = {
              id: res.message.id,
              body: res.message.body || '',
              senderId: res.message.senderId,
              stickerId: res.message.stickerId || null,
              stickerLabel: res.message.sticker?.label || 'Sticker',
              createdAt: res.message.createdAt
            };
            conv.updatedAt = res.message.createdAt || new Date().toISOString();
          }
          renderConvChatFeed(true);
          refreshDmSidebarOnly();
        }
        S.showStickerPicker = false;
        const host = document.getElementById(S.stickerTarget === 'room' ? 'social-room-sticker-host' : 'social-conv-sticker-host');
        if (host) host.innerHTML = '';
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'react-msg') {
      try {
        await api.toggleReaction(el.dataset.id, el.dataset.emoji);
        if (S.view === 'room') { const mr = await api.roomMessages(S.roomId, 60); S.roomMessages = mr.messages || []; renderRoomChatFeed(); }
        if (S.view === 'messages') { const mr = await api.conversationMessages(S.convId); S.convMessages = mr.messages || []; renderConvChatFeed(); }
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'reply-msg') {
      S.replyTo = { id: el.dataset.id, sender: el.dataset.sender };
      if (S.view === 'room') renderRoomScreen();
      return;
    }
    if (act === 'cancel-reply') { S.replyTo = null; if (S.view === 'room') renderRoomScreen(); return; }
    if (act === 'pin-msg') {
      try { await api.pinMessage(el.dataset.id, el.dataset.pinned === '1'); const mr = await api.roomMessages(S.roomId, 60); S.roomMessages = mr.messages || []; renderRoomChatFeed(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'edit-msg') {
      const next = prompt('Edit message:');
      if (!next) return;
      try {
        await api.editMessage(el.dataset.id, next);
        if (S.view === 'room') { const mr = await api.roomMessages(S.roomId, 60); S.roomMessages = mr.messages || []; renderRoomChatFeed(); }
        if (S.view === 'messages') { const mr = await api.conversationMessages(S.convId); S.convMessages = mr.messages || []; renderConvChatFeed(); }
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'del-msg') {
      if (!confirm('Delete this message?')) return;
      try {
        await api.deleteMessage(el.dataset.id);
        S.roomMessages = S.roomMessages.filter(m => m.id !== el.dataset.id);
        S.convMessages = S.convMessages.filter(m => m.id !== el.dataset.id);
        if (S.view === 'room') renderRoomChatFeed();
        if (S.view === 'messages') renderConvChatFeed();
      } catch (err) { toast(err.message, true); }
      return;
    }

    // Conversations
    if (act === 'select-conv') return loadMessages(el.dataset.id);
    if (act === 'conv-back') {
      S.mobileConvOpen = false;
      syncDmBodyClass();
      renderMessagesScreen();
      return;
    }
    if (act === 'toggle-dm-info') {
      S.dmInfoOpen = !S.dmInfoOpen;
      try { localStorage.setItem('studyos.dm.infoOpen', S.dmInfoOpen ? '1' : '0'); } catch (_) {}
      const shell = document.querySelector('.dm-shell');
      if (shell) shell.classList.toggle('info-open', S.dmInfoOpen);
      el.classList.toggle('active', S.dmInfoOpen);
      if (S.dmInfoOpen && !S.dmInfoData) loadDmInfoPanelData();
      return;
    }
    if (act === 'ig-open-rx') {
      openIgReactionBar(el, el.dataset.id);
      return;
    }
    if (act === 'ig-open-more') {
      openIgMoreMenu(el, {
        id: el.dataset.id,
        body: el.dataset.body || '',
        isRoom: el.dataset.isRoom === '1',
        canMod: el.dataset.canMod === '1',
        canDelete: el.dataset.canDel === '1',
        pinned: el.dataset.pinned === '1'
      });
      return;
    }
    if (act === 'toggle-room-search') {
      S.roomShowSearch = !S.roomShowSearch;
      if (!S.roomShowSearch) S.roomSearch = '';
      renderRoomScreen();
      if (S.roomShowSearch) document.getElementById('room-chat-search')?.focus();
      return;
    }
    if (act === 'toggle-dm-search') {
      S.dmShowSearchBar = !S.dmShowSearchBar;
      if (!S.dmShowSearchBar) S.dmInChatSearch = '';
      renderMessagesScreen();
      if (S.dmShowSearchBar) document.getElementById('dm-inchat-search-input')?.focus();
      return;
    }
    if (act === 'dm-scroll-bottom') {
      const feed = document.getElementById('social-conv-chat-feed');
      if (feed && typeof feed.scrollTo === 'function') feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      else if (feed) feed.scrollTop = feed.scrollHeight;
      return;
    }
    if (act === 'dm-copy') {
      const txt = el.dataset.text || '';
      if (txt && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(() => toast('Copied to clipboard')).catch(() => toast('Copy failed', true));
      }
      return;
    }
    if (act === 'dm-reply') {
      S.dmReplyTo = { id: el.dataset.id, sender: el.dataset.sender || 'Message' };
      renderMessagesScreen();
      document.getElementById('dm-composer-textarea')?.focus();
      return;
    }
    if (act === 'dm-clear-reply') {
      S.dmReplyTo = null;
      renderMessagesScreen();
      return;
    }
    if (act === 'dm-quick-send') {
      const ta = document.getElementById('dm-composer-textarea');
      if (ta) {
        ta.value = el.dataset.text || '';
        document.getElementById('social-conv-chat-form')?.requestSubmit?.();
      }
      return;
    }
    if (act === 'dm-load-more') {
      if (!S.convId || S.dmLoadingMore || !S.dmHasMore || !S.convMessages.length) return;
      S.dmLoadingMore = true;
      renderConvChatFeed(false);
      const oldest = S.convMessages[0]?.createdAt;
      try {
        const mr = await api.conversationMessages(S.convId, { limit: 60, before: oldest });
        const older = (mr.messages || []).filter(m => !S.convMessages.some(ex => ex.id === m.id));
        const feed = document.getElementById('social-conv-chat-feed');
        const prevHeight = feed ? feed.scrollHeight : 0;
        S.convMessages = [...older, ...S.convMessages];
        S.dmHasMore = Boolean(mr.hasMore);
        S.dmLoadingMore = false;
        renderConvChatFeed(false);
        if (feed) feed.scrollTop = Math.max(0, feed.scrollHeight - prevHeight);
      } catch (err) {
        S.dmLoadingMore = false;
        renderConvChatFeed(false);
        toast(err.message, true);
      }
      return;
    }
    if (act === 'start-dm') {
      try {
        const r = await api.directConversation(el.dataset.userId);
        return loadMessages(r.conversation.id);
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (act === 'view-friend-profile') {
      document.body.classList.remove('dm-thread-open');
      return openFriendProfile(el.dataset.id);
    }
    if (act === 'go-rooms') {
      document.body.classList.remove('dm-thread-open');
      return loadRooms();
    }
    if (act === 'open-create-group') {
      const friends = S.friendsData?.friends || [];
      openSocialModal(
        'New Group Chat',
        `<form id="social-group-form" class="stack" style="gap:10px">
          <div class="field"><label>Group name</label><input class="input" name="name" required></div>
          <div class="field"><label>Select friends</label>
            <div class="stack" style="gap:6px">${friends.map(f => `<label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" name="memberIds" value="${esc(f.id)}"> ${esc(f.profile?.displayName || f.name)} (@${esc(f.username || '')})</label>`).join('') || '<span style="font-size:12px;color:var(--text-muted)">Add friends first.</span>'}</div>
          </div>
          <button type="submit" class="btn btn-primary">Create Group</button>
        </form>`
      );
      document.getElementById('social-group-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const r = await api.createGroupConversation({ name: fd.get('name'), memberIds: fd.getAll('memberIds') });
          closeSocialModal();
          loadMessages(r.conversation.id);
        } catch (err) { toast(err.message, true); }
      });
      return;
    }

    // Events
    if (act === 'claim-event') {
      try {
        const r = await api.claimEvent(el.dataset.id);
        toast(`Reward claimed! +${r.rewardXp} XP`);
        loadEvents();
      } catch (err) { toast(err.message, true); }
    }
  });

  // ---- VIEW 6b: RANKINGS & LEADERBOARDS (Opt-in & Privacy Filtered) ----
  async function loadRankings(scope = S.rankScope || 'friends', metric = S.rankMetric || 'weekly') {
    S.view = 'rankings';
    S.rankScope = scope;
    S.rankMetric = metric;
    setActiveNav('rankings');
    stopTicker();
    if (!renderAuthGate('Rankings')) return;
    setHeader('Rankings', 'Opt-in leaderboards respecting your privacy settings');
    try {
      const r = await api.leaderboard(scope, metric);
      const entries = r.entries || [];
      const metricLabel = { weekly: 'Weekly (7d)', monthly: 'Monthly (30d)', xp: 'Lifetime XP', consistency: 'Streak' }[metric] || metric;
      const scopeLabel = { friends: 'Friends', global: 'Global', exam: 'Exam Track' }[scope] || scope;
      const fmtVal = (row) => row.unit === 'min' ? fmtMin(row.value) : `${row.value} ${row.unit}`;

      renderMain(`
        <div class="stack" style="gap:16px">
          <div class="card" style="padding:14px">
            <div class="between" style="flex-wrap:wrap;gap:10px">
              <div class="row-wrap" style="gap:6px">
                <span style="font-size:12px;color:var(--text-muted);margin-right:4px">Scope:</span>
                ${['friends', 'global', 'exam'].map(sc => `
                  <button type="button" class="btn btn-sm ${scope === sc ? 'btn-primary' : ''}" data-social="rank-filter" data-scope="${sc}" data-metric="${esc(metric)}">${sc === 'exam' ? 'Exam Track' : sc[0].toUpperCase() + sc.slice(1)}</button>
                `).join('')}
              </div>
              <div class="row-wrap" style="gap:6px">
                <span style="font-size:12px;color:var(--text-muted);margin-right:4px">Metric:</span>
                ${[['weekly', 'Weekly'], ['monthly', 'Monthly'], ['xp', 'XP'], ['consistency', 'Consistency']].map(([m, label]) => `
                  <button type="button" class="btn btn-sm ${metric === m ? 'btn-primary' : ''}" data-social="rank-filter" data-scope="${esc(scope)}" data-metric="${m}">${label}</button>
                `).join('')}
              </div>
            </div>
          </div>

          ${!r.viewerOptedIn ? `
            <div class="notice info">
              <span>You are currently opted <strong>out</strong> of ${esc(scopeLabel)} rankings. You can opt in anytime in <button type="button" class="btn btn-sm" style="margin-left:6px" data-social="open" data-view="profile">Profile &amp; Privacy</button>.</span>
            </div>` : ''}

          <div class="card" style="padding:16px;overflow-x:auto">
            <div class="between" style="margin-bottom:10px;flex-wrap:wrap;gap:6px">
              <strong>${esc(scopeLabel)} Leaderboard · ${esc(metricLabel)}</strong>
              <span class="badge">${entries.length} opted-in</span>
            </div>
            ${entries.length === 0
              ? `<div style="font-size:13px;color:var(--text-muted);padding:16px 0;text-align:center">No opted-in users match this ranking filter yet.</div>`
              : `<table style="width:100%;border-collapse:collapse;font-size:13px">
                  <thead>
                    <tr style="border-bottom:1px solid var(--border);text-align:left">
                      <th style="padding:8px 6px;width:56px">Rank</th>
                      <th style="padding:8px 6px">Aspirant</th>
                      <th style="padding:8px 6px">StudyOS ID</th>
                      <th style="padding:8px 6px;text-align:right">${esc(metricLabel)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${entries.map(row => `
                      <tr style="border-bottom:1px solid var(--border);background:${row.isSelf ? 'var(--accent-soft)' : 'transparent'}">
                        <td class="mono" style="padding:8px 6px;font-weight:700">#${esc(row.rank)}</td>
                        <td style="padding:8px 6px">
                          <div style="display:flex;align-items:center;gap:8px">
                            <span class="avatar" style="width:26px;height:26px;font-size:11px">${esc(initials(row.displayName))}</span>
                            <div>
                              <strong>${esc(row.displayName)}${row.isSelf ? ' (You)' : ''}</strong>
                              ${row.username ? `<div style="font-size:11px;color:var(--text-muted)">@${esc(row.username)}</div>` : ''}
                            </div>
                          </div>
                        </td>
                        <td class="mono" style="padding:8px 6px;color:var(--text-muted)">${esc(row.studyOsId)}</td>
                        <td class="mono" style="padding:8px 6px;text-align:right;font-weight:600">${esc(fmtVal(row))}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>`}
          </div>
          <div style="font-size:11.5px;color:var(--text-muted)">Only opted-in users who allow the corresponding visibility setting appear here. Ties share the same rank (standard competition ranking).</div>
        </div>`);
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  // ---- VIEW 7b: REPORT TO ADMIN — SUPPORT SYSTEM ----
  async function loadSupport() {
    S.view = 'support';
    setActiveNav('support');
    stopTicker();
    if (!renderAuthGate('Report to Admin')) return;
    setHeader('Report to Admin', 'Submit bugs, issues, or feature requests directly to StudyOS Support');
    try {
      const r = await api.supportTickets();
      const tickets = r.tickets || [];
      let pendingAttachment = null;

      renderMain(`
        <div class="stack" style="gap:16px">
          <form id="social-support-form" class="card stack" style="padding:16px;gap:12px">
            <strong>New Support Report</strong>
            <div class="form-grid">
              <div class="field"><label>Title</label><input class="input" name="title" minlength="3" maxlength="140" placeholder="Short summary of the issue" required></div>
              <div class="field"><label>Category</label>
                <select class="select" name="category">
                  <option value="bug">Bug / Error</option>
                  <option value="login">Login / Account</option>
                  <option value="tracker">Study Tracker / Timer</option>
                  <option value="xp_streak">XP / Streak</option>
                  <option value="events_rankings">Events &amp; Rankings</option>
                  <option value="feature">Feature Request</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div class="field span-2"><label>Description</label><textarea class="textarea" name="description" minlength="5" maxlength="4000" placeholder="What happened? Steps to reproduce help us fix it faster." required></textarea></div>
              <div class="field span-2"><label>Optional screenshot (PNG / JPEG / WebP, max 2 MB)</label><input class="input" type="file" id="support-file" accept="image/png,image/jpeg,image/webp"></div>
            </div>
            <div id="support-file-info" style="font-size:12px;color:var(--text-muted)"></div>
            <div class="row-wrap" style="justify-content:flex-end">
              <button type="submit" class="btn btn-primary">Submit Report</button>
            </div>
          </form>

          <div class="card" style="padding:16px">
            <strong style="display:block;margin-bottom:10px">My Submitted Reports (${tickets.length})</strong>
            ${tickets.length === 0 ? `<div style="font-size:13px;color:var(--text-muted)">No support reports submitted yet.</div>` : `
              <div class="stack" style="gap:12px">
                ${tickets.map(t => `
                  <div style="border:1px solid var(--border);border-radius:12px;padding:12px">
                    <div class="between" style="flex-wrap:wrap;gap:6px;margin-bottom:6px">
                      <strong>${esc(t.title)}</strong>
                      <div class="row-wrap" style="gap:6px">
                        <span class="badge">${esc(t.category)}</span>
                        <span class="badge ${t.status === 'Resolved' ? 'badge-ok' : 'badge-accent'}">${esc(t.status)}</span>
                      </div>
                    </div>
                    <p style="margin:0 0 8px;font-size:13px;color:var(--text-secondary);white-space:pre-wrap">${esc(t.description)}</p>
                    <div style="font-size:11px;color:var(--text-muted);margin-bottom:8px">Submitted ${esc(new Date(t.createdAt).toLocaleString())}</div>
                    ${(t.consents || []).filter(c => c.status === 'pending' || c.status === 'granted').map(c => `
                      <div class="notice info" style="margin-bottom:8px;justify-content:space-between;flex-wrap:wrap;gap:8px">
                        <span>Admin requested temporary <strong>${esc(c.scope)}</strong> access: ${esc(c.reason)} (expires ${esc(new Date(c.expiresAt).toLocaleString())}) — <strong>${esc(c.status)}</strong></span>
                        <div class="row-wrap" style="gap:6px">
                          ${c.status === 'pending' ? `<button type="button" class="btn btn-sm btn-primary" data-social="consent-resp" data-id="${esc(c.id)}" data-act="grant">Grant Consent</button>` : ''}
                          <button type="button" class="btn btn-sm btn-danger" data-social="consent-resp" data-id="${esc(c.id)}" data-act="revoke">Revoke</button>
                        </div>
                      </div>`).join('')}
                    ${(t.messages || []).length ? `
                      <div class="ig-mini-thread">
                        ${t.messages.map(m => {
                          const mine = m.senderType !== 'admin';
                          return `
                            <div class="ig-msg-row ${mine ? 'mine' : 'theirs'} group-start group-end">
                              ${!mine ? `<span class="ig-msg-avatar">S</span>` : ''}
                              <div class="ig-msg-col">
                                ${!mine ? `<div class="ig-msg-sender">Support</div>` : ''}
                                <div class="ig-bubble" title="${esc(fmtTime(m.createdAt))}"><div class="ig-bubble-text">${esc(m.body)}</div></div>
                              </div>
                            </div>`;
                        }).join('')}
                      </div>` : ''}
                    <form class="ig-composer-pill support-reply-form" data-ticket-id="${esc(t.id)}" style="margin-top:8px">
                      <input class="ig-composer-input" name="body" placeholder="Message support…" autocomplete="off" required>
                      <button type="submit" class="ig-send-btn">Send</button>
                    </form>
                  </div>`).join('')}
              </div>`}
          </div>
        </div>`);

      document.getElementById('support-file')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        const info = document.getElementById('support-file-info');
        if (!f) { pendingAttachment = null; info.textContent = ''; return; }
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
          toast('Only PNG, JPEG, or WebP screenshots are allowed.', true);
          e.target.value = '';
          pendingAttachment = null;
          return;
        }
        if (f.size > 2 * 1024 * 1024) {
          toast('Screenshot must be under 2 MB.', true);
          e.target.value = '';
          pendingAttachment = null;
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          pendingAttachment = String(reader.result);
          info.textContent = `Attached: ${f.name} (${Math.round(f.size / 1024)} KB)`;
        };
        reader.readAsDataURL(f);
      });

      document.getElementById('social-support-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.createSupportTicket({
            title: String(fd.get('title')).trim(),
            category: String(fd.get('category')),
            description: String(fd.get('description')).trim(),
            attachmentDataUrl: pendingAttachment
          });
          toast('Support report submitted!');
          loadSupport();
        } catch (err) { toast(err.message, true); }
      });

      document.querySelectorAll('.support-reply-form').forEach(form => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = String(new FormData(form).get('body') || '').trim();
          if (!body) return;
          try {
            await api.replySupportTicket(form.dataset.ticketId, body);
            toast('Reply sent.');
            loadSupport();
          } catch (err) { toast(err.message, true); }
        });
      });
    } catch (err) {
      renderMain(`<div class="notice warn"><span>${esc(err.message)}</span></div>`);
    }
  }

  function openSocialView(view) {
    if (view === 'friends') return loadFriends();
    if (view === 'rooms') return loadRooms();
    if (view === 'messages') return loadMessages();
    if (view === 'events') return loadEvents();
    if (view === 'rankings') return loadRankings();
    if (view === 'profile') return loadMyProfile();
    if (view === 'support') return loadSupport();
    if (view === 'admin') return loadAdmin();
  }

  document.addEventListener('click', async (e) => {
    const cBtn = e.target.closest('[data-social="consent-resp"]');
    if (cBtn) {
      try {
        await api.respondSupportConsent(cBtn.dataset.id, cBtn.dataset.act);
        toast(cBtn.dataset.act === 'grant' ? 'Temporary consent granted.' : 'Consent revoked.');
        loadSupport();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const el = e.target.closest('[data-social="rank-filter"]');
    if (!el) return;
    loadRankings(el.dataset.scope, el.dataset.metric);
  });

  async function mountOverviewPulse() {
    if (!sess()?.isOnline() || !sess()?.getUser()) return;
    const main = document.getElementById('main-content');
    if (!main || document.getElementById('overview-live-pulse')) return;
    const title = document.getElementById('topbar-title')?.textContent || '';
    if ((title !== 'Today' && title !== 'Overview') || S.view !== null) return;

    const host = document.createElement('section');
    host.id = 'overview-live-pulse';
    host.style.marginTop = '16px';
    host.innerHTML = `<div class="pulse-grid">
      <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Upcoming Events</div><strong style="font-size:15px">Loading…</strong></div>
      <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Friends Activity</div><strong style="font-size:15px">Loading…</strong></div>
      <div class="card" style="padding:14px"><div style="font-size:12px;color:var(--text-muted)">Active Study Rooms</div><strong style="font-size:15px">Loading…</strong></div>
    </div>`;
    main.appendChild(host);

    try {
      const [evRes, frRes, rmRes] = await Promise.all([
        api.events().catch(() => ({ events: [], earnedBadges: [] })),
        api.friends().catch(() => ({ friends: [] })),
        api.rooms().catch(() => ({ rooms: [] }))
      ]);
      const events = evRes.events || [];
      const badges = evRes.earnedBadges || [];
      const friends = frRes.friends || [];
      const onlineFriends = friends.filter(f => f.isOnline);
      const rooms = rmRes.rooms || [];
      const topEv = events[0];

      host.innerHTML = `<div class="pulse-grid">
        <div class="card" style="padding:14px">
          <div class="between" style="margin-bottom:6px">
            <span style="font-size:12px;font-weight:600;color:var(--text-muted)">Events &amp; Badges</span>
            <button type="button" class="btn btn-ghost btn-sm" data-social="open" data-view="events">Open →</button>
          </div>
          ${topEv
            ? `<div style="font-weight:600;font-size:13.5px">${esc(topEv.name)}</div>
               <div style="font-size:12px;color:var(--text-secondary);margin:2px 0 6px">${esc(topEv.progressValue)} / ${esc(topEv.targetValue)} (${esc(topEv.progressPct)}%) · ${badges.length} badge${badges.length === 1 ? '' : 's'}</div>
               <div style="height:6px;border-radius:4px;background:var(--surface-subtle);overflow:hidden"><div style="height:100%;width:${topEv.progressPct}%;background:var(--accent)"></div></div>`
            : `<div style="font-size:12.5px;color:var(--text-muted)">No active events right now.</div>`}
        </div>
        <div class="card" style="padding:14px">
          <div class="between" style="margin-bottom:6px">
            <span style="font-size:12px;font-weight:600;color:var(--text-muted)">Friends Activity</span>
            <button type="button" class="btn btn-ghost btn-sm" data-social="open" data-view="friends">Open →</button>
          </div>
          <div style="font-weight:600;font-size:13.5px">${onlineFriends.length} online · ${friends.length} total</div>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">${onlineFriends.length ? onlineFriends.slice(0, 3).map(f => esc(f.profile?.displayName || f.name)).join(', ') : (friends.length ? 'No friends online right now.' : 'Add friends by StudyOS ID to study together.')}</div>
        </div>
        <div class="card" style="padding:14px">
          <div class="between" style="margin-bottom:6px">
            <span style="font-size:12px;font-weight:600;color:var(--text-muted)">Active Study Rooms</span>
            <button type="button" class="btn btn-ghost btn-sm" data-social="open" data-view="rooms">Open →</button>
          </div>
          <div style="font-weight:600;font-size:13.5px">${rooms.length} room${rooms.length === 1 ? '' : 's'} available</div>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">${rooms.length ? esc(rooms.slice(0, 2).map(r => r.name).join(' · ')) : 'Create a private room and invite friends.'}</div>
        </div>
      </div>`;
    } catch (_) {
      host.remove();
    }
  }

  window.addEventListener('studyos:auth', () => {
    bindSocketEvents();
    refreshNotifBadge();
    refreshGlobalUnreadSummary();
    if (S.view) openSocialView(S.view);
    else setTimeout(mountOverviewPulse, 120);
  });

  document.addEventListener('click', (e) => {
    const goBtn = e.target.closest('[data-action="go"]');
    if (goBtn && goBtn.dataset.view === 'overview') {
      setTimeout(mountOverviewPulse, 120);
    }
  });

  window.addEventListener('studyos:timer-changed', (e) => {
    const d = e.detail || {};
    if (!S.roomId || !sess()?.getUser()) return;
    syncRoomTimerBoth({
      timerStatus: d.status || 'idle',
      currentSubject: d.subjectName || '',
      currentActivity: d.activity || '',
      accumulatedSec: Math.max(0, Number(d.accumulatedSec) || 0),
      timerStartedAt: d.timerStartedAt || null
    });
    if (S.view === 'room') renderRoomParticipants();
  });

  let unreadWakeTimer = null;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (S.view === 'messages' && S.convId) maybeMarkActiveConvRead();
      clearTimeout(unreadWakeTimer);
      unreadWakeTimer = setTimeout(() => {
        if (!document.hidden) refreshGlobalUnreadSummary();
      }, 800);
    }
  });
  window.addEventListener('focus', () => {
    if (S.view === 'messages' && S.convId) {
      maybeMarkActiveConvRead();
    }
    clearTimeout(unreadWakeTimer);
    unreadWakeTimer = setTimeout(() => refreshGlobalUnreadSummary(), 800);
  });

  window.StudySocialApp = {
    openView: openSocialView,
    openRoom,
    openFriendProfile,
    openNotifications,
    mountOverviewPulse,
    refreshGlobalUnreadSummary
  };
})();
