// StudyOS v4 Bridge: Sync status pill, Google OAuth + Email Auth, Multi-Exam Onboarding, Migration Preview & AI Coach
(function () {
  const api = window.StudyAPI;
  const offline = window.StudyOffline;
  const pill = document.getElementById('sync-status-pill');
  const root = document.getElementById('bridge-modal-root');

  let backendOnline = false;
  let googleConfigured = false;
  let currentUser = null;
  let activeWorkspaceId = null;
  let socketLoader = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(message, isError = false) {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    if (isError) el.style.borderColor = 'var(--bad-border)';
    el.innerHTML = `<span style="width:8px;height:8px;border-radius:999px;background:${isError ? 'var(--bad)' : 'var(--ok)'};flex-shrink:0"></span><span>${esc(message)}</span>`;
    stack.appendChild(el);
    setTimeout(() => { el.remove(); }, 3200);
  }

  function emitAuth() {
    window.dispatchEvent(new CustomEvent('studyos:auth', {
      detail: { backendOnline, googleConfigured, user: currentUser, workspaceId: activeWorkspaceId }
    }));
  }

  function updatePill(status, pending) {
    if (!pill) return;
    const label = pending > 0 && status !== 'Saving' ? `${status} (${pending})` : status;
    pill.textContent = label;
    pill.className = 'badge hide-xs ' + (
      status === 'Saved' ? 'badge-ok'
        : status === 'Saving' ? 'badge-accent'
        : status === 'Pending sync' || status === 'Offline' ? 'badge-warn'
        : 'badge-bad'
    );
  }

  if (offline) offline.subscribe(updatePill);

  function loadSocketIoClient() {
    if (typeof window.io === 'function') return Promise.resolve(true);
    if (socketLoader) return socketLoader;
    socketLoader = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/socket.io/socket.io.js';
      s.async = true;
      s.onload = () => resolve(typeof window.io === 'function');
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    return socketLoader;
  }

  function openModal(title, bodyHtml, footHtml = '', wide = false) {
    root.innerHTML = `
      <div class="modal-backdrop" data-bridge="backdrop">
        <div class="modal-dialog ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head">
            <h2>${esc(title)}</h2>
            <button class="btn btn-ghost btn-icon btn-sm" data-bridge="close" aria-label="Close">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
        </div>
      </div>`;
  }

  function closeModal() {
    root.innerHTML = '';
  }

  async function detectBackend() {
    try {
      await api.health();
      backendOnline = true;
      loadSocketIoClient().then((ok) => {
        if (ok && currentUser && window.StudyRealtime) {
          window.StudyRealtime.connect();
        }
      });
      try {
        const gs = await api.googleStatus();
        googleConfigured = Boolean(gs?.configured);
      } catch (_) {
        googleConfigured = false;
      }
      try {
        const res = await api.me();
        currentUser = res.user;
        const ws = await api.workspaces();
        activeWorkspaceId = ws.workspaces[0]?.id || null;
        const accBtn = document.getElementById('account-btn');
        if (accBtn) accBtn.textContent = (currentUser.name || 'Account').split(/\s+/)[0];
        if (offline) offline.flush(api);
        // Load account-synced theme from backend
        if (window.StudyThemeStudio) {
          api.myThemes().then((tr) => {
            if (tr?.activeTheme) window.StudyThemeStudio.applyTheme(tr.activeTheme);
          }).catch(() => {});
        }
        // Connect Socket.IO when script is loaded
        if (typeof window.io === 'function' && window.StudyRealtime) {
          window.StudyRealtime.connect();
        }
        // Trigger onboarding automatically after first Google/Email sign-up
        const params = new URLSearchParams(window.location.search);
        if (currentUser && (currentUser.onboarded === false || params.get('onboarding') === '1')) {
          if (params.has('auth') || params.has('onboarding')) {
            history.replaceState({}, '', window.location.pathname);
          }
          openOnboardingModal();
        } else if (params.has('auth')) {
          history.replaceState({}, '', window.location.pathname);
        }
      } catch (_) {
        currentUser = null;
        activeWorkspaceId = null;
        if (window.StudyRealtime) window.StudyRealtime.disconnect();
      }
    } catch (_) {
      backendOnline = false;
      currentUser = null;
      activeWorkspaceId = null;
    }
    emitAuth();
  }

  async function openOnboardingModal() {
    if (!currentUser) return;
    let tracks = [];
    try {
      const r = await api.tracks();
      tracks = r.tracks || [];
    } catch (_) {}
    if (!tracks.length && window.StudyTracks) {
      tracks = window.StudyTracks.TRACKS || [];
    }
    const presetList = window.StudyThemeStudio?.PRESETS || [];
    const suggestedUser = (currentUser.username || currentUser.name || 'student')
      .toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 20) || 'aspirant';
    const guessedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

    openModal(
      'Welcome to StudyOS · Profile Setup',
      `<form id="bridge-onboard-form" class="stack" style="gap:14px">
        <div class="notice info">
          <span>Your public StudyOS ID is <strong>${esc(currentUser.studyOsId || 'generated on save')}</strong>. Choose one or more exam tracks to build your own isolated syllabus.</span>
        </div>
        <div id="bridge-onboard-err" style="font-size:12.5px;color:var(--bad)"></div>
        <div class="form-grid">
          <div class="field"><label>Display name</label><input class="input" name="displayName" value="${esc(currentUser.name || '')}" maxlength="60" required></div>
          <div class="field"><label>Unique username (@handle)</label><input class="input mono" name="username" value="${esc(suggestedUser)}" pattern="[a-z0-9_]{3,24}" minlength="3" maxlength="24" required></div>
          <div class="field"><label>Target exam year</label><input class="input mono" name="targetYear" value="2027" maxlength="10" required></div>
          <div class="field"><label>Daily study goal (hours)</label><input class="input mono" type="number" name="dailyGoalHours" min="1" max="16" step="0.5" value="6"></div>
          <div class="field"><label>Timezone</label><input class="input mono" name="timezone" value="${esc(currentUser.timezone || guessedTz)}"></div>
          <div class="field"><label>Starter theme</label>
            <select class="select" name="themeSlug">
              <option value="">Keep current theme</option>
              ${presetList.map(t => `<option value="${esc(t.slug)}">${esc(t.name)} (${esc(t.appearance)})</option>`).join('')}
            </select>
          </div>
          <div class="field span-2"><label>Avatar URL (optional)</label><input class="input" name="avatarUrl" placeholder="https://..."></div>
        </div>
        <div class="field">
          <label>Select target exam track(s) — multi-select allowed (e.g., JEE Paper 2 + NATA)</label>
          <div class="row-wrap" style="gap:8px;margin-top:4px">
            ${tracks.map((tr, i) => `
              <label class="badge" style="cursor:pointer;padding:7px 11px;gap:6px;border:1px solid var(--border);background:var(--surface-subtle)">
                <input type="checkbox" name="examTrackIds" value="${esc(tr.id)}" ${i === 0 ? 'checked' : ''}>
                <span>${esc(tr.name || tr.shortName || tr.id)}</span>
              </label>`).join('')}
          </div>
        </div>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button type="submit" class="btn btn-primary">Complete Setup</button>
        </div>
      </form>`,
      '',
      true
    );

    document.getElementById('bridge-onboard-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const errEl = document.getElementById('bridge-onboard-err');
      const selectedTracks = fd.getAll('examTrackIds').map(String);
      if (!selectedTracks.length) {
        errEl.textContent = 'Select at least one exam track.';
        return;
      }
      try {
        const res = await api.onboarding({
          displayName: String(fd.get('displayName')).trim(),
          username: String(fd.get('username')).trim().toLowerCase(),
          avatarUrl: String(fd.get('avatarUrl') || '').trim(),
          examTrackIds: selectedTracks,
          targetYear: String(fd.get('targetYear') || '2027'),
          timezone: String(fd.get('timezone') || 'Asia/Kolkata'),
          dailyGoalHours: Number(fd.get('dailyGoalHours')) || 6,
          themeSlug: String(fd.get('themeSlug') || '') || undefined
        });
        currentUser = { ...currentUser, ...res.user, onboarded: true };
        const themeSlug = String(fd.get('themeSlug') || '');
        if (themeSlug && window.StudyThemeStudio) {
          const found = window.StudyThemeStudio.PRESETS.find(p => p.slug === themeSlug);
          if (found) window.StudyThemeStudio.applyTheme(found);
        }
        closeModal();
        toast('Profile setup complete!');
        await detectBackend();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  function openMigrationModal() {
    if (!activeWorkspaceId) {
      toast('Sign in to migrate local StudyOS data.', true);
      return;
    }
    let parsedBackup = null;
    openModal(
      'Import StudyOS v2 Backup (JSON)',
      `<div class="stack" style="gap:12px">
        <p style="margin:0;font-size:13px;color:var(--text-secondary)">Upload a StudyOS v2 JSON export file to preview and safely import subjects, chapters, sessions, tests, mistakes, habits, and XP without duplicating existing records.</p>
        <input class="input" type="file" id="bridge-mig-file" accept=".json,application/json">
        <button class="btn" id="bridge-mig-local">Use Current Browser Local Data</button>
        <div id="bridge-mig-preview" style="font-size:13px"></div>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button class="btn" data-bridge="close">Cancel</button>
          <button class="btn btn-primary" id="bridge-mig-import" disabled>Import into PostgreSQL</button>
        </div>
      </div>`
    );

    async function runPreview(data) {
      parsedBackup = data;
      const box = document.getElementById('bridge-mig-preview');
      const impBtn = document.getElementById('bridge-mig-import');
      box.textContent = 'Validating backup…';
      try {
        const res = await api.previewMigration(activeWorkspaceId, data);
        const s = res.summary || res.preview || res;
        box.innerHTML = `<div class="notice ok"><span>Preview ready: ${esc(JSON.stringify(s))}</span></div>`;
        impBtn.disabled = false;
      } catch (err) {
        box.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
        impBtn.disabled = true;
      }
    }

    document.getElementById('bridge-mig-file')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const json = JSON.parse(await f.text());
        await runPreview(json);
      } catch (_) {
        document.getElementById('bridge-mig-preview').textContent = 'Invalid JSON file.';
      }
    });

    document.getElementById('bridge-mig-local')?.addEventListener('click', async () => {
      try {
        const idx = window.StudyStore.loadIndex();
        const active = idx.students.find(s => s.id === idx.activeId) || idx.students[0];
        const data = window.StudyStore.loadStudentData(active.id);
        await runPreview({ student: active, data });
      } catch (err) {
        document.getElementById('bridge-mig-preview').textContent = err.message;
      }
    });

    document.getElementById('bridge-mig-import')?.addEventListener('click', async () => {
      if (!parsedBackup) return;
      try {
        await api.importMigration(activeWorkspaceId, parsedBackup);
        toast('Backup imported safely into PostgreSQL!');
        closeModal();
      } catch (err) {
        document.getElementById('bridge-mig-preview').innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
      }
    });
  }

  function openAuthModal(tab = 'login') {
    if (!backendOnline) {
      openModal(
        'Cloud Backend Not Running',
        `<div class="notice info" style="margin-bottom:12px">
          <span>You are currently using StudyOS in <strong>local offline mode</strong>. Start the Node.js + Express + PostgreSQL server to enable Google Sign-In, Friends, Study Rooms, Messages, Events, and AI Study Coach.</span>
        </div>
        <pre style="padding:12px;border-radius:8px;background:var(--surface-subtle);font-family:var(--font-mono);font-size:12px;overflow-x:auto">docker compose up -d db
cd backend && npm install
npx prisma migrate dev --schema=../prisma/schema.prisma --name init
node ../prisma/seed.js
npm run dev</pre>`,
        `<button class="btn btn-primary" data-bridge="close">Got it</button>`
      );
      return;
    }

    if (currentUser) {
      openModal(
        'Account Settings',
        `<div class="stack" style="gap:12px">
          <div class="between" style="padding:12px;border:1px solid var(--border);border-radius:10px;flex-wrap:wrap;gap:8px">
            <div>
              <strong>${esc(currentUser.name)}</strong>
              <div style="font-size:12px;color:var(--text-muted)">${esc(currentUser.email)} · @${esc(currentUser.username || 'unset')} · <span class="mono">${esc(currentUser.studyOsId || '')}</span></div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">Role: ${esc(currentUser.role || 'user')} · ${esc(currentUser.timezone || 'Asia/Kolkata')}</div>
            </div>
            <span class="badge badge-ok">Signed in</span>
          </div>
          <div class="row-wrap" style="gap:8px">
            <button class="btn" data-bridge="open-onboarding">Edit Onboarding / Tracks</button>
            <button class="btn" data-bridge="open-migration">Import v2 Backup</button>
            <button class="btn" data-bridge="export-db">Export DB Backup (JSON)</button>
            <button class="btn btn-danger" data-bridge="logout">Sign out</button>
          </div>
        </div>`,
        `<button class="btn" data-bridge="close">Close</button>`
      );
      return;
    }

    const googleBlock = googleConfigured
      ? `<a class="btn" href="/api/auth/google" style="width:100%;justify-content:center;gap:8px;margin-bottom:12px;text-decoration:none">
           <svg width="16" height="16" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9z"/></svg>
           <span>Continue with Google</span>
         </a>
         <div style="text-align:center;font-size:11.5px;color:var(--text-muted);margin-bottom:12px">or use email &amp; password</div>`
      : `<div class="notice info" style="margin-bottom:12px;font-size:12px">
           <span><strong>Google Sign-In not configured yet.</strong> Add <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, and <code>GOOGLE_CALLBACK_URL</code> in <code>.env</code> to enable it. Email/password auth works right now.</span>
         </div>`;

    openModal(
      tab === 'register' ? 'Create StudyOS Account' : tab === 'forgot' ? 'Reset Password' : 'Sign in to StudyOS',
      `<div class="tabs" style="margin-bottom:14px">
        <button class="tab-btn ${tab === 'login' ? 'active' : ''}" data-bridge="auth-tab" data-tab="login">Sign in</button>
        <button class="tab-btn ${tab === 'register' ? 'active' : ''}" data-bridge="auth-tab" data-tab="register">Register</button>
        <button class="tab-btn ${tab === 'forgot' ? 'active' : ''}" data-bridge="auth-tab" data-tab="forgot">Forgot Password</button>
      </div>
      ${tab !== 'forgot' ? googleBlock : ''}
      <div id="bridge-auth-msg" style="font-size:12.5px;color:var(--bad);margin-bottom:10px"></div>
      ${tab === 'forgot' ? `
        <form id="bridge-auth-form" class="stack" style="gap:12px" data-mode="forgot">
          <div class="field"><label>Account email</label><input class="input" type="email" name="email" required></div>
          <button class="btn btn-primary" type="submit">Generate Reset Token</button>
        </form>
      ` : `
        <form id="bridge-auth-form" class="stack" style="gap:12px" data-mode="${tab}">
          ${tab === 'register' ? `<div class="field"><label>Full name</label><input class="input" name="name" required></div>` : ''}
          <div class="field"><label>Email</label><input class="input" type="email" name="email" required></div>
          <div class="field"><label>Password</label><input class="input" type="password" name="password" minlength="8" required></div>
          <button class="btn btn-primary" type="submit">${tab === 'register' ? 'Create Account' : 'Sign in'}</button>
        </form>
      `}`
    );

    document.getElementById('bridge-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const mode = e.target.dataset.mode;
      const msg = document.getElementById('bridge-auth-msg');
      try {
        if (mode === 'login') {
          const r = await api.login({ email: fd.get('email'), password: fd.get('password') });
          currentUser = r.user;
          closeModal();
          toast(`Welcome back, ${currentUser.name}`);
          await detectBackend();
        } else if (mode === 'register') {
          const r = await api.register({ name: fd.get('name'), email: fd.get('email'), password: fd.get('password') });
          currentUser = r.user;
          activeWorkspaceId = r.defaultWorkspaceId;
          closeModal();
          await detectBackend();
        } else {
          const r = await api.forgotPassword(fd.get('email'));
          msg.style.color = 'var(--ok)';
          msg.textContent = r.debugResetToken ? `Reset token (dev): ${r.debugResetToken}` : r.message;
        }
      } catch (err) {
        msg.style.color = 'var(--bad)';
        msg.textContent = err.message;
      }
    });
  }

  function openAiModal() {
    openModal(
      'AI Study Coach · FreeLLMAPI',
      `<div class="stack" style="gap:12px">
        <p style="margin:0;font-size:13px;color:var(--text-secondary)">Powered server-side by <strong>FreeLLMAPI</strong> (<code>FREELLMAPI_BASE_URL</code> + <code>FREELLMAPI_API_KEY</code>). No API keys are ever sent to your browser.</p>
        <form id="bridge-ai-form" class="stack" style="gap:10px">
          <textarea class="textarea" name="prompt" placeholder="Ask for a study plan, revision strategy, or mistake review…" required></textarea>
          <button class="btn btn-primary" type="submit">Ask Study Coach</button>
        </form>
        <div id="bridge-ai-reply" style="font-size:13px;white-space:pre-wrap;color:var(--text)"></div>
      </div>`
    );

    document.getElementById('bridge-ai-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = document.getElementById('bridge-ai-reply');
      if (!backendOnline || !currentUser || !activeWorkspaceId) {
        out.style.color = 'var(--warn)';
        out.textContent = 'Start the backend server, sign in, and set FREELLMAPI_API_KEY in .env to enable AI Study Coach.';
        return;
      }
      out.style.color = 'var(--text-muted)';
      out.textContent = 'Thinking…';
      try {
        const fd = new FormData(e.target);
        const r = await api.askAiCoach(activeWorkspaceId, fd.get('prompt'));
        out.style.color = 'var(--text)';
        out.textContent = `${r.reply}\n\n— Model: ${r.model}${r.routedVia ? ` via ${r.routedVia}` : ''}`;
      } catch (err) {
        out.style.color = 'var(--bad)';
        out.textContent = err.message;
      }
    });
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-bridge]');
    if (!el) return;
    const act = el.dataset.bridge;
    if (act === 'backdrop' && e.target !== el) return;
    if (act === 'close' || act === 'backdrop') return closeModal();
    if (act === 'open-auth') return openAuthModal('login');
    if (act === 'auth-tab') return openAuthModal(el.dataset.tab);
    if (act === 'open-onboarding') return openOnboardingModal();
    if (act === 'open-migration') return openMigrationModal();
    if (act === 'open-ai') return openAiModal();
    if (act === 'logout') {
      await api.logout().catch(() => {});
      currentUser = null;
      activeWorkspaceId = null;
      if (window.StudyRealtime) window.StudyRealtime.disconnect();
      const accBtn = document.getElementById('account-btn');
      if (accBtn) accBtn.textContent = 'Account';
      closeModal();
      toast('Signed out');
      emitAuth();
    }
    if (act === 'export-db' && activeWorkspaceId) {
      try {
        const data = await api.exportWorkspace(activeWorkspaceId);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `studyos-v4-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (err) {
        toast(err.message, true);
      }
    }
  });

  window.StudySession = {
    isOnline: () => backendOnline,
    isGoogleConfigured: () => googleConfigured,
    getUser: () => currentUser,
    getWorkspaceId: () => activeWorkspaceId,
    setWorkspaceId: (id) => { activeWorkspaceId = id; },
    openAuth: openAuthModal,
    openOnboarding: openOnboardingModal,
    openMigration: openMigrationModal,
    refresh: detectBackend,
    toast
  };

  detectBackend();
})();
