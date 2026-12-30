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
          clearAuthGate();
          openOnboardingModal();
        } else if (params.has('auth')) {
          history.replaceState({}, '', window.location.pathname);
          clearAuthGate();
        } else {
          clearAuthGate();
        }
      } catch (_) {
        currentUser = null;
        activeWorkspaceId = null;
        if (window.StudyRealtime) window.StudyRealtime.disconnect();
        renderAuthGateScreen('login');
      }
    } catch (_) {
      backendOnline = false;
      currentUser = null;
      activeWorkspaceId = null;
      clearAuthGate();
    }
    emitAuth();
  }

  function clearAuthGate() {
    document.body.classList.remove('auth-locked');
    const gate = document.getElementById('auth-gate-root');
    if (gate) gate.innerHTML = '';
  }

  function renderAuthGateScreen(tab = 'login') {
    const gate = document.getElementById('auth-gate-root');
    if (!gate) return;
    document.body.classList.add('auth-locked');
    const googleHtml = googleConfigured
      ? `<a class="btn" href="/api/auth/google" style="width:100%;justify-content:center;gap:8px;margin-bottom:12px;text-decoration:none">
           <svg width="16" height="16" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9z"/></svg>
           <span>Continue with Google</span>
         </a>
         <div style="text-align:center;font-size:11.5px;color:var(--text-muted);margin-bottom:12px">or continue with email</div>`
      : '';

    gate.innerHTML = `
      <div class="auth-gate-screen">
        <div class="auth-gate-card">
          <div class="auth-gate-brand">
            <div class="brand-mark" style="width:38px;height:38px;font-size:16px">S</div>
            <div>
              <h1>StudyOS</h1>
              <p>Sign in to access your private workspace &amp; study rooms</p>
            </div>
          </div>
          <div class="tabs" style="margin-bottom:14px">
            <button type="button" class="tab-btn ${tab === 'login' ? 'active' : ''}" data-bridge-gate-tab="login">Sign in</button>
            <button type="button" class="tab-btn ${tab === 'register' ? 'active' : ''}" data-bridge-gate-tab="register">Register</button>
            <button type="button" class="tab-btn ${tab === 'forgot' ? 'active' : ''}" data-bridge-gate-tab="forgot">Reset</button>
          </div>
          ${tab !== 'forgot' ? googleHtml : ''}
          <div id="auth-gate-msg" style="font-size:12.5px;color:var(--bad);margin-bottom:10px;min-height:16px"></div>
          ${tab === 'forgot' ? `
            <form id="auth-gate-form" class="stack" style="gap:12px" data-mode="forgot">
              <div class="field"><label>Account email</label><input class="input" type="email" name="email" autocomplete="email" required></div>
              <button class="btn btn-primary" type="submit" style="width:100%;justify-content:center">Generate Reset Token</button>
            </form>
          ` : `
            <form id="auth-gate-form" class="stack" style="gap:12px" data-mode="${tab}">
              ${tab === 'register' ? `
                <div class="field"><label>Full name</label><input class="input" name="name" autocomplete="name" required></div>
                <div class="field"><label>Username (@handle)</label><input class="input mono" name="username" minlength="3" maxlength="24" pattern="[a-zA-Z0-9_]{3,24}" placeholder="e.g. studymaster" autocomplete="username" required></div>
                <div class="field"><label>Email</label><input class="input" type="email" name="email" autocomplete="email" required></div>
              ` : `
                <div class="field"><label>Username or Email</label><input class="input" type="text" name="identifier" placeholder="username or you@example.com" autocomplete="username" required></div>
              `}
              <div class="field"><label>Password</label><input class="input" type="password" name="password" minlength="8" autocomplete="${tab === 'register' ? 'new-password' : 'current-password'}" required></div>
              <button class="btn btn-primary" type="submit" style="width:100%;justify-content:center">${tab === 'register' ? 'Create Account' : 'Sign in'}</button>
            </form>
          `}
        </div>
      </div>`;

    gate.querySelectorAll('[data-bridge-gate-tab]').forEach(btn => {
      btn.addEventListener('click', () => renderAuthGateScreen(btn.dataset.bridgeGateTab));
    });

    gate.querySelector('#auth-gate-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const mode = e.target.dataset.mode;
      const msg = document.getElementById('auth-gate-msg');
      msg.textContent = '';
      try {
        if (mode === 'login') {
          const r = await api.login({ identifier: fd.get('identifier'), password: fd.get('password') });
          currentUser = r.user;
          toast(`Welcome back, ${currentUser.name}`);
          await detectBackend();
        } else if (mode === 'register') {
          const r = await api.register({
            name: fd.get('name'),
            username: fd.get('username'),
            email: fd.get('email'),
            password: fd.get('password')
          });
          currentUser = r.user;
          activeWorkspaceId = r.defaultWorkspaceId;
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

  async function openOnboardingModal() {
    if (!currentUser) return;
    let tracks = [];
    let trackErr = '';
    try {
      const r = await api.tracks();
      tracks = Array.isArray(r?.tracks) ? r.tracks : [];
    } catch (err) {
      trackErr = err.message || 'Failed to load exam tracks from server.';
    }
    if (!tracks.length && window.StudyTracks && typeof window.StudyTracks.list === 'function') {
      tracks = window.StudyTracks.list();
    }

    let existingSelected = new Set();
    try {
      const profRes = await api.getMyProfile();
      const arr = profRes?.profile?.examTrackIds || [];
      if (Array.isArray(arr)) existingSelected = new Set(arr);
    } catch (_) {}
    if (!existingSelected.size && tracks[0]) existingSelected.add(tracks[0].id);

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
        ${trackErr ? `<div class="notice warn"><span>${esc(trackErr)} Showing available local tracks.</span></div>` : ''}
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
          <label>Select target exam track(s) — multi-select allowed (${tracks.length} available)</label>
          ${tracks.length === 0
            ? `<div class="notice warn"><span>No exam tracks found. Run <code>npm run seed</code> inside <code>backend/</code>.</span></div>`
            : `<div class="row-wrap" style="gap:8px;margin-top:4px">
                ${tracks.map(tr => `
                  <label class="badge" style="cursor:pointer;padding:7px 11px;gap:6px;border:1px solid var(--border);background:var(--surface-subtle)">
                    <input type="checkbox" name="examTrackIds" value="${esc(tr.id)}" ${existingSelected.has(tr.id) ? 'checked' : ''}>
                    <span>${esc(tr.name || tr.shortName || tr.short || tr.id)}</span>
                  </label>`).join('')}
              </div>`}
        </div>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button type="submit" class="btn btn-primary" ${tracks.length === 0 ? 'disabled' : ''}>Complete Setup</button>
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

  function downloadJsonFile(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function openMigrationModal() {
    if (!activeWorkspaceId) {
      toast('Sign in to migrate local StudyOS data.', true);
      return;
    }
    const rawV1 = (() => { try { return localStorage.getItem('studyos.v1'); } catch (_) { return null; } })();
    let parsedBackup = null;
    let sourceLabel = '';

    openModal(
      'Safe Import · localStorage (studyos.v1) → PostgreSQL',
      `<div class="stack" style="gap:12px">
        <div class="notice info">
          <span>Your existing <code>localStorage</code> data (including <code>studyos.v1</code>) is <strong>never deleted or overwritten</strong>. Always download a backup before importing.</span>
        </div>
        <div class="row-wrap" style="gap:8px">
          ${rawV1 ? `<button class="btn btn-primary btn-sm" id="bridge-mig-v1">Load studyos.v1 from browser</button>` : `<span class="badge">studyos.v1 not found in this browser</span>`}
          <button class="btn btn-sm" id="bridge-mig-local">Load current v2 local student</button>
          <label class="btn btn-sm" style="cursor:pointer">Upload JSON<input type="file" id="bridge-mig-file" accept=".json,application/json" style="display:none"></label>
        </div>
        <div class="row-wrap" style="gap:8px;align-items:center">
          <button class="btn btn-sm" id="bridge-mig-download" disabled>1. Download Backup (JSON)</button>
          <span id="bridge-mig-source" style="font-size:12px;color:var(--text-muted)"></span>
        </div>
        <div id="bridge-mig-preview" style="font-size:12.5px"></div>
        <div id="bridge-mig-confirm-box" style="display:none" class="card stack">
          <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;padding:10px 12px 2px">
            <input type="checkbox" id="bridge-mig-apply-settings">
            <span>Also apply backup daily goal, marking scheme &amp; focus timer settings (unchecked keeps current cloud settings).</span>
          </label>
          <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;padding:4px 12px 10px">
            <input type="checkbox" id="bridge-mig-confirm">
            <span>I understand this merges new records into my cloud workspace, skips duplicates, and leaves my browser <code>localStorage</code> untouched.</span>
          </label>
        </div>
        <div id="bridge-mig-result"></div>
        <div class="row-wrap" style="justify-content:flex-end;gap:8px">
          <button class="btn" data-bridge="close">Close</button>
          <button class="btn btn-primary" id="bridge-mig-import" disabled>2. Confirm &amp; Import to PostgreSQL</button>
        </div>
      </div>`,
      '',
      true
    );

    const dlBtn = document.getElementById('bridge-mig-download');
    const srcEl = document.getElementById('bridge-mig-source');
    const box = document.getElementById('bridge-mig-preview');
    const confirmBox = document.getElementById('bridge-mig-confirm-box');
    const confirmChk = document.getElementById('bridge-mig-confirm');
    const settingsChk = document.getElementById('bridge-mig-apply-settings');
    const impBtn = document.getElementById('bridge-mig-import');
    const resultBox = document.getElementById('bridge-mig-result');

    confirmChk?.addEventListener('change', () => {
      impBtn.disabled = !(parsedBackup && confirmChk.checked);
    });

    dlBtn?.addEventListener('click', () => {
      if (!parsedBackup) return;
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJsonFile(parsedBackup, `studyos-backup-before-import-${stamp}.json`);
      toast('Backup downloaded.');
    });

    async function runPreview(data, label) {
      parsedBackup = data;
      sourceLabel = label;
      srcEl.textContent = label;
      dlBtn.disabled = false;
      resultBox.innerHTML = '';
      confirmChk.checked = false;
      impBtn.disabled = true;
      box.textContent = 'Validating backup and checking duplicates…';
      try {
        const res = await api.previewMigration(activeWorkspaceId, data);
        const p = res.preview || res;
        const c = p.counts || {};
        const d = p.duplicates || {};
        const ex = p.existing?.counts || {};
        const xp = p.xpTotals || {};
        const conflictsHtml = (p.conflicts || []).map(msg => `<div class="notice warn" style="margin-top:6px"><span>${esc(msg)}</span></div>`).join('');

        box.innerHTML = `
          <div class="card" style="padding:12px">
            <div class="between" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
              <strong>Import Preview · StudyOS v${esc(p.sourceVersion || 1)}</strong>
              <span class="badge badge-accent">${esc(p.trackName || '')}</span>
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:12px">
              <thead><tr style="border-bottom:1px solid var(--border);text-align:left"><th style="padding:4px">Entity</th><th>Cloud Now</th><th>In Backup</th><th>Duplicates (Skip)</th></tr></thead>
              <tbody>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Sessions</td><td>${ex.sessions ?? 0}</td><td>${c.sessions ?? 0}</td><td>${d.sessions ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Chapters</td><td>${ex.chapters ?? 0}</td><td>${c.chapters ?? 0}</td><td>${d.chapters ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Tests</td><td>${ex.tests ?? 0}</td><td>${c.tests ?? 0}</td><td>${d.tests ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Mistakes</td><td>${ex.mistakes ?? 0}</td><td>${c.mistakes ?? 0}</td><td>${d.mistakes ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Habits</td><td>${ex.habits ?? 0}</td><td>${c.habits ?? 0}</td><td>${d.habits ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">Milestones</td><td>${ex.milestones ?? 0}</td><td>${c.milestones ?? 0}</td><td>${d.milestones ?? 0}</td></tr>
                <tr style="border-bottom:1px solid var(--border)"><td style="padding:4px">XP Entries</td><td>${ex.xpLedger ?? 0}</td><td>${c.xpLedger ?? 0}</td><td>${d.xpLedger ?? 0}</td></tr>
                <tr><td style="padding:4px"><strong>Net XP Total</strong></td><td><strong>${xp.existingBalance ?? 0}</strong></td><td><strong>+${xp.incomingNet ?? 0}</strong></td><td>Adding: <strong>${xp.newNetToAdd ?? 0}</strong> → Projected: <strong>${xp.projectedBalance ?? 0}</strong></td></tr>
              </tbody>
            </table>
            ${conflictsHtml}
          </div>`;
        confirmBox.style.display = 'block';
      } catch (err) {
        box.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
        confirmBox.style.display = 'none';
      }
    }

    document.getElementById('bridge-mig-v1')?.addEventListener('click', () => {
      try { runPreview(JSON.parse(rawV1), 'Source: localStorage["studyos.v1"]'); }
      catch (_) { box.innerHTML = '<div class="notice warn"><span>Could not parse studyos.v1 JSON.</span></div>'; }
    });

    document.getElementById('bridge-mig-local')?.addEventListener('click', () => {
      try {
        const idx = window.StudyStore.loadIndex();
        const active = idx.students.find(s => s.id === idx.activeId) || idx.students[0];
        const data = window.StudyStore.loadStudentData(active.id);
        runPreview({ version: 2, student: active, data }, `Source: local student "${active.name}"`);
      } catch (err) {
        box.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
      }
    });

    document.getElementById('bridge-mig-file')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try { runPreview(JSON.parse(await f.text()), `Source: file "${f.name}"`); }
      catch (_) { box.innerHTML = '<div class="notice warn"><span>Invalid JSON file.</span></div>'; }
    });

    impBtn?.addEventListener('click', async () => {
      if (!parsedBackup || !confirmChk.checked) return;
      impBtn.disabled = true;
      resultBox.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted)">Importing into PostgreSQL and verifying totals…</div>';
      try {
        const res = await api.importMigration(activeWorkspaceId, parsedBackup, Boolean(settingsChk?.checked));
        const s = res.summary || {};
        const v = s.verification || {};
        const after = v.after || {};
        const ok = v.verified !== false;
        resultBox.innerHTML = `
          <div class="notice ${ok ? 'ok' : 'warn'}">
            <span><strong>${ok ? 'VERIFIED' : 'CHECK TOTALS'}</strong> — Imported <strong>${s.sessionsImported ?? s.sessions ?? 0}</strong> sessions, <strong>${s.chaptersImported ?? s.chapters ?? 0}</strong> chapters, <strong>${s.testReportsImported ?? s.tests ?? 0}</strong> test reports, <strong>${s.milestonesImported ?? s.milestones ?? 0}</strong> milestones, and <strong>${s.xpLedger ?? 0}</strong> XP entries (XP delta: <strong>${(s.xpDelta ?? 0) >= 0 ? '+' : ''}${s.xpDelta ?? 0}</strong>). Skipped <strong>${s.skippedDuplicates ?? 0}</strong> duplicates. Cloud totals now: <strong>${after.counts?.sessions ?? 0} sessions</strong>, <strong>${after.counts?.tests ?? 0} tests</strong>, <strong>${s.totalXp ?? after.xpBalance ?? 0} XP</strong> (Level <strong>${s.level ?? 1}</strong>). Your <code>localStorage</code> was left untouched.</span>
          </div>`;
        toast(ok ? 'Import complete & verified!' : 'Import finished — please check totals.', !ok);
        if (window.StudyCloudSync?.isActive()) {
          await window.StudyCloudSync.refreshActive();
        }
      } catch (err) {
        resultBox.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
        impBtn.disabled = false;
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
      `<div class="ig-chat" style="border-radius:14px">
        <div class="ig-mini-thread" id="bridge-ai-thread" style="min-height:180px;max-height:360px;padding:12px">
          <div class="ig-msg-row theirs group-start group-end">
            <span class="ig-msg-avatar">AI</span>
            <div class="ig-msg-col">
              <div class="ig-bubble"><div class="ig-bubble-text">Ask me for a study plan, revision strategy, or mistake review.</div></div>
            </div>
          </div>
        </div>
        <div class="ig-composer-zone" style="padding:8px 0 0">
          <form id="bridge-ai-form" class="ig-composer-pill">
            <input class="ig-composer-input" name="prompt" placeholder="Message Study Coach…" autocomplete="off" required>
            <button class="ig-send-btn" type="submit">Send</button>
          </form>
        </div>
      </div>`
    );

    const thread = document.getElementById('bridge-ai-thread');
    const appendBubble = (text, mine) => {
      if (!thread) return null;
      const row = document.createElement('div');
      row.className = `ig-msg-row ${mine ? 'mine' : 'theirs'} group-start group-end`;
      row.innerHTML = `${!mine ? '<span class="ig-msg-avatar">AI</span>' : ''}<div class="ig-msg-col"><div class="ig-bubble"><div class="ig-bubble-text"></div></div></div>`;
      row.querySelector('.ig-bubble-text').textContent = text;
      thread.appendChild(row);
      thread.scrollTop = thread.scrollHeight;
      return row.querySelector('.ig-bubble-text');
    };

    document.getElementById('bridge-ai-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = e.target.querySelector('input[name="prompt"]');
      const prompt = String(input?.value || '').trim();
      if (!prompt) return;
      appendBubble(prompt, true);
      if (input) input.value = '';
      if (!backendOnline || !currentUser || !activeWorkspaceId) {
        appendBubble('Start the backend server, sign in, and set FREELLMAPI_API_KEY in .env to enable AI Study Coach.', false);
        return;
      }
      const replyEl = appendBubble('Thinking…', false);
      try {
        const r = await api.askAiCoach(activeWorkspaceId, prompt);
        if (replyEl) replyEl.textContent = `${r.reply}\n\n— ${r.model}${r.routedVia ? ` via ${r.routedVia}` : ''}`;
      } catch (err) {
        if (replyEl) replyEl.textContent = err.message;
      }
      if (thread) thread.scrollTop = thread.scrollHeight;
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
      if (backendOnline) renderAuthGateScreen('login');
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
