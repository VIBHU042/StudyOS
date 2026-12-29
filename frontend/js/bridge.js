// StudyOS v3 Bridge: Sync status pill, Auth modal, Migration Preview, and FreeLLMAPI AI Coach
(function () {
  const api = window.StudyAPI;
  const offline = window.StudyOffline;
  const pill = document.getElementById('sync-status-pill');
  const root = document.getElementById('bridge-modal-root');

  let backendOnline = false;
  let currentUser = null;
  let activeWorkspaceId = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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

  function openModal(title, bodyHtml, footHtml = '') {
    root.innerHTML = `
      <div class="modal-backdrop" data-bridge="backdrop">
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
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
      try {
        const res = await api.me();
        currentUser = res.user;
        const ws = await api.workspaces();
        activeWorkspaceId = ws.workspaces[0]?.id || null;
        const accBtn = document.getElementById('account-btn');
        if (accBtn) accBtn.textContent = currentUser.name.split(/\s+/)[0];
        if (offline) offline.flush(api);
      } catch (_) {
        currentUser = null;
      }
    } catch (_) {
      backendOnline = false;
    }
  }

  function openAuthModal(tab = 'login') {
    if (!backendOnline) {
      openModal(
        'Cloud Backend Not Running',
        `<div class="notice info" style="margin-bottom:12px">
          <span>You are currently using StudyOS in <strong>local offline mode</strong>. Start the Node.js + Express + PostgreSQL server to enable accounts, cloud sync, forgot password, and FreeLLMAPI AI Coach.</span>
        </div>
        <pre style="padding:12px;border-radius:8px;background:var(--surface-subtle);font-family:var(--font-mono);font-size:12px;overflow-x:auto">docker compose up -d db
cd backend && npm install
npx prisma migrate deploy --schema=../prisma/schema.prisma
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
          <div class="between" style="padding:12px;border:1px solid var(--border);border-radius:10px">
            <div>
              <strong>${esc(currentUser.name)}</strong>
              <div style="font-size:12px;color:var(--text-muted)">${esc(currentUser.email)} · ${esc(currentUser.timezone || 'Asia/Kolkata')}</div>
            </div>
            <span class="badge badge-ok">Signed in</span>
          </div>
          <div class="row-wrap">
            <button class="btn" data-bridge="export-db">Export DB Backup (JSON)</button>
            <button class="btn btn-danger" data-bridge="logout">Sign out</button>
          </div>
        </div>`,
        `<button class="btn" data-bridge="close">Close</button>`
      );
      return;
    }

    openModal(
      tab === 'register' ? 'Create StudyOS Account' : tab === 'forgot' ? 'Reset Password' : 'Sign in to StudyOS',
      `<div class="tabs" style="margin-bottom:14px">
        <button class="tab-btn ${tab === 'login' ? 'active' : ''}" data-bridge="auth-tab" data-tab="login">Sign in</button>
        <button class="tab-btn ${tab === 'register' ? 'active' : ''}" data-bridge="auth-tab" data-tab="register">Register</button>
        <button class="tab-btn ${tab === 'forgot' ? 'active' : ''}" data-bridge="auth-tab" data-tab="forgot">Forgot Password</button>
      </div>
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
          detectBackend();
        } else if (mode === 'register') {
          const r = await api.register({ name: fd.get('name'), email: fd.get('email'), password: fd.get('password') });
          currentUser = r.user;
          activeWorkspaceId = r.defaultWorkspaceId;
          closeModal();
          detectBackend();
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
    if (act === 'open-ai') return openAiModal();
    if (act === 'logout') {
      await api.logout().catch(() => {});
      currentUser = null;
      activeWorkspaceId = null;
      const accBtn = document.getElementById('account-btn');
      if (accBtn) accBtn.textContent = 'Account';
      closeModal();
    }
    if (act === 'export-db' && activeWorkspaceId) {
      const data = await api.exportWorkspace(activeWorkspaceId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `studyos-v3-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  });

  detectBackend();
})();
