// StudyOS Private Admin Portal Client (/admin -> /api/admin-portal/*)
// Zero hardcoded credentials. Uses separate HTTP-only studyos_admin_session cookie.
(function () {
  const root = document.getElementById('admin-root');
  const BASE = '/api/admin-portal';
  let admin = null;
  let section = 'overview';
  let userSearch = '';
  let userStatus = 'all';
  let userPage = 1;
  let ticketFilter = 'all';
  let activeTicketId = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, isErr = false) {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    if (isErr) el.style.borderColor = 'var(--bad-border)';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function req(path, opts = {}) {
    const res = await fetch(`${BASE}${path}`, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    if (!res.ok) {
      const err = new Error(json?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  function renderLogin() {
    root.innerHTML = `
      <div class="auth-gate-screen">
        <div class="auth-gate-card">
          <div class="auth-gate-brand">
            <div class="brand-mark" style="width:38px;height:38px;background:var(--accent)">A</div>
            <div>
              <h1>StudyOS Admin</h1>
              <p>Private administrator portal · Separate session</p>
            </div>
          </div>
          <div id="admin-login-err" style="font-size:12.5px;color:var(--bad);margin-bottom:10px;min-height:16px"></div>
          <form id="admin-login-form" class="stack" style="gap:12px">
            <div class="field"><label>Admin username</label><input class="input" name="username" autocomplete="username" required></div>
            <div class="field"><label>Password</label><input class="input" type="password" name="password" autocomplete="current-password" required></div>
            <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center">Sign in to Admin</button>
          </form>
          <div style="margin-top:14px;text-align:center"><a href="/" style="font-size:12px;color:var(--text-muted)">← Back to StudyOS</a></div>
        </div>
      </div>`;

    document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const errEl = document.getElementById('admin-login-err');
      errEl.textContent = '';
      try {
        const r = await req('/login', { method: 'POST', body: { username: fd.get('username'), password: fd.get('password') } });
        admin = r.admin;
        if (admin.mustChangePassword) renderForcePasswordChange();
        else renderShell();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  function renderForcePasswordChange() {
    root.innerHTML = `
      <div class="auth-gate-screen">
        <div class="auth-gate-card">
          <h2 style="margin:0 0 6px">Change Initial Admin Password</h2>
          <p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">For security, you must set a new password before accessing the Admin Dashboard.</p>
          <div id="admin-pw-err" style="font-size:12.5px;color:var(--bad);margin-bottom:10px"></div>
          <form id="admin-pw-form" class="stack" style="gap:12px">
            <div class="field"><label>Current password</label><input class="input" type="password" name="currentPassword" required></div>
            <div class="field"><label>New password (min 8 chars)</label><input class="input" type="password" name="newPassword" minlength="8" required></div>
            <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center">Update Password &amp; Continue</button>
          </form>
        </div>
      </div>`;

    document.getElementById('admin-pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const errEl = document.getElementById('admin-pw-err');
      try {
        await req('/change-password', { method: 'POST', body: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') } });
        admin.mustChangePassword = false;
        toast('Password updated!');
        renderShell();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  function renderShell() {
    const items = [
      ['overview', 'Overview'],
      ['users', 'Users'],
      ['support', 'Support Inbox'],
      ['accounts', 'My Account Management'],
      ['activity', 'Activity Logs'],
      ['settings', 'Settings']
    ];
    root.innerHTML = `
      <div class="app-shell">
        <aside class="sidebar">
          <div class="brand">
            <div class="brand-mark" style="background:var(--accent)">A</div>
            <div class="brand-text"><strong>StudyOS Admin</strong><span>${esc(admin?.username || 'admin')}</span></div>
          </div>
          <div class="nav-list">
            ${items.map(([id, label]) => `<button class="nav-btn ${section === id ? 'active' : ''}" data-adm-nav="${id}">${label}</button>`).join('')}
          </div>
          <div style="margin-top:auto;padding-top:12px;border-top:1px solid var(--border)" class="stack">
            <a class="btn btn-sm" href="/" style="justify-content:center;text-decoration:none">Open StudyOS App</a>
            <button class="btn btn-sm btn-danger" id="admin-logout-btn">Sign out</button>
          </div>
        </aside>
        <div class="main-col">
          <header class="topbar">
            <div class="topbar-title" id="adm-title">Overview</div>
            <span class="badge badge-ok">Admin Session</span>
          </header>
          <main class="content" id="adm-content"><div style="color:var(--text-muted)">Loading…</div></main>
        </div>
      </div>`;

    root.querySelectorAll('[data-adm-nav]').forEach(btn => {
      btn.addEventListener('click', () => { section = btn.dataset.admNav; activeTicketId = null; renderShell(); });
    });
    document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
      await req('/logout', { method: 'POST' }).catch(() => {});
      admin = null;
      renderLogin();
    });

    loadSection();
  }

  async function loadSection() {
    const titleEl = document.getElementById('adm-title');
    const main = document.getElementById('adm-content');
    try {
      if (section === 'overview') {
        titleEl.textContent = 'Overview';
        const { overview: o } = await req('/overview');
        main.innerHTML = `
          <div class="participant-grid">
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Total Users</div><strong style="font-size:26px">${o.totalUsers}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Online Users</div><strong style="font-size:26px;color:var(--ok)">${o.onlineUsers}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Offline Users</div><strong style="font-size:26px">${o.offlineUsers}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Active Study Sessions</div><strong style="font-size:26px">${o.activeStudySessions}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Total Study Hours</div><strong style="font-size:26px">${o.totalStudyHours}h</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">New Signups (7d)</div><strong style="font-size:26px">${o.newRegistrations7d}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Pending Reports</div><strong style="font-size:26px;color:var(--warn)">${o.pendingReports}</strong></div>
            <div class="card" style="padding:16px"><div style="font-size:12px;color:var(--text-muted)">Resolved Reports</div><strong style="font-size:26px">${o.resolvedReports}</strong></div>
          </div>`;
      } else if (section === 'users') {
        titleEl.textContent = 'Users';
        const data = await req(`/users?q=${encodeURIComponent(userSearch)}&status=${encodeURIComponent(userStatus)}&page=${userPage}`);
        main.innerHTML = `
          <div class="stack" style="gap:12px">
            <form id="adm-user-search" class="row-wrap" style="gap:8px">
              <input class="input" name="q" value="${esc(userSearch)}" placeholder="Search username, email, or StudyOS ID" style="flex:1;min-width:220px">
              <select class="select" name="status">
                <option value="all" ${userStatus === 'all' ? 'selected' : ''}>All</option>
                <option value="online" ${userStatus === 'online' ? 'selected' : ''}>Online</option>
                <option value="offline" ${userStatus === 'offline' ? 'selected' : ''}>Offline</option>
                <option value="suspended" ${userStatus === 'suspended' ? 'selected' : ''}>Suspended</option>
              </select>
              <button class="btn btn-primary btn-sm" type="submit">Filter</button>
            </form>
            <div class="card" style="padding:12px;overflow-x:auto">
              <table style="width:100%;border-collapse:collapse;font-size:12.5px">
                <thead><tr style="border-bottom:1px solid var(--border);text-align:left"><th style="padding:6px">User</th><th>Email</th><th>Track</th><th>Hours</th><th>Streak</th><th>Tickets</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>${data.users.map(u => `
                  <tr style="border-bottom:1px solid var(--border)">
                    <td style="padding:6px"><strong>${esc(u.username || u.name)}</strong><div class="mono" style="font-size:10.5px;color:var(--text-muted)">${esc(u.studyOsId)}</div></td>
                    <td>${esc(u.email)}</td>
                    <td>${esc(u.examTrack)}</td>
                    <td class="mono">${u.totalStudyHours}h</td>
                    <td class="mono">${u.currentStreak}d</td>
                    <td class="mono">${u.supportTicketCount}</td>
                    <td><span class="badge ${u.suspended ? 'badge-bad' : u.isOnline ? 'badge-ok' : ''}">${u.suspended ? 'Suspended' : u.isOnline ? 'Online' : 'Offline'}</span></td>
                    <td>${u.suspended
                      ? `<button class="btn btn-sm" data-adm-reactivate="${esc(u.id)}">Reactivate</button>`
                      : `<button class="btn btn-sm btn-danger" data-adm-suspend="${esc(u.id)}">Suspend</button>`}</td>
                  </tr>`).join('')}</tbody>
              </table>
              <div class="between" style="margin-top:10px;font-size:12px;color:var(--text-muted)">
                <span>${data.total} users · Page ${data.page}/${data.pages}</span>
                <div class="row-wrap" style="gap:6px">
                  ${data.page > 1 ? `<button class="btn btn-sm" id="adm-prev-pg">Prev</button>` : ''}
                  ${data.page < data.pages ? `<button class="btn btn-sm" id="adm-next-pg">Next</button>` : ''}
                </div>
              </div>
            </div>
          </div>`;
        document.getElementById('adm-user-search')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          userSearch = String(fd.get('q') || '').trim();
          userStatus = String(fd.get('status') || 'all');
          userPage = 1;
          loadSection();
        });
        document.getElementById('adm-prev-pg')?.addEventListener('click', () => { userPage--; loadSection(); });
        document.getElementById('adm-next-pg')?.addEventListener('click', () => { userPage++; loadSection(); });
        main.querySelectorAll('[data-adm-suspend]').forEach(b => b.addEventListener('click', async () => {
          const reason = prompt('Reason for suspending this account:');
          if (!reason) return;
          try { await req(`/users/${b.dataset.admSuspend}/suspend`, { method: 'POST', body: { reason } }); toast('Account suspended.'); loadSection(); }
          catch (err) { toast(err.message, true); }
        }));
        main.querySelectorAll('[data-adm-reactivate]').forEach(b => b.addEventListener('click', async () => {
          try { await req(`/users/${b.dataset.admReactivate}/reactivate`, { method: 'POST' }); toast('Account reactivated.'); loadSection(); }
          catch (err) { toast(err.message, true); }
        }));
      } else if (section === 'support') {
        titleEl.textContent = 'Support Inbox';
        if (activeTicketId) {
          const { ticket: t } = await req(`/tickets/${activeTicketId}`);
          main.innerHTML = `
            <div class="stack" style="gap:12px">
              <button class="btn btn-sm" id="adm-back-tickets">← Back to Inbox</button>
              <div class="card stack" style="padding:16px;gap:10px">
                <div class="between" style="flex-wrap:wrap;gap:8px">
                  <div>
                    <h2 style="margin:0">${esc(t.title)}</h2>
                    <div style="font-size:12px;color:var(--text-muted)">${esc(t.user?.name)} (@${esc(t.user?.username || '')} · ${esc(t.user?.email)}) · ${esc(t.category)}</div>
                  </div>
                  <select class="select" id="adm-ticket-status">
                    ${['Open', 'In Progress', 'Waiting for User', 'Resolved'].map(s => `<option ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </div>
                <p style="margin:0;white-space:pre-wrap;font-size:13.5px">${esc(t.description)}</p>
                ${t.attachmentDataUrl ? `<div><img src="${esc(t.attachmentDataUrl)}" alt="Report attachment" style="max-width:100%;max-height:320px;border-radius:10px;border:1px solid var(--border)"></div>` : ''}
                <div class="row-wrap" style="gap:8px;padding-top:8px;border-top:1px solid var(--border)">
                  <button class="btn btn-sm" id="adm-req-consent">Request User Consent</button>
                  <button class="btn btn-sm" id="adm-view-consent">View Consented Data</button>
                </div>
                <div id="adm-consent-out" style="font-size:12.5px"></div>
                <div class="ig-mini-thread">
                  ${(t.messages || []).map(m => {
                    if (m.isInternalNote) {
                      return `<div class="ig-internal-note"><strong>Internal Note:</strong> ${esc(m.body)}</div>`;
                    }
                    const mine = m.senderType === 'admin';
                    return `
                      <div class="ig-msg-row ${mine ? 'mine' : 'theirs'} group-start group-end">
                        ${!mine ? `<span class="ig-msg-avatar">${esc((m.senderName || 'U').slice(0, 1).toUpperCase())}</span>` : ''}
                        <div class="ig-msg-col">
                          ${!mine ? `<div class="ig-msg-sender">${esc(m.senderName || 'User')}</div>` : ''}
                          <div class="ig-bubble"><div class="ig-bubble-text">${esc(m.body)}</div></div>
                        </div>
                      </div>`;
                  }).join('')}
                </div>
                <form id="adm-reply-form" class="stack" style="gap:8px">
                  <div class="ig-composer-pill">
                    <input class="ig-composer-input" name="body" placeholder="Message user or write internal note…" autocomplete="off" required>
                    <button type="submit" class="ig-send-btn">Send</button>
                  </div>
                  <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--ig-muted)"><input type="checkbox" name="isInternalNote"> Private internal note (hidden from user)</label>
                </form>
              </div>
            </div>`;
          document.getElementById('adm-back-tickets')?.addEventListener('click', () => { activeTicketId = null; loadSection(); });
          document.getElementById('adm-ticket-status')?.addEventListener('change', async (e) => {
            await req(`/tickets/${t.id}/status`, { method: 'PATCH', body: { status: e.target.value } });
            toast('Status updated.');
          });
          document.getElementById('adm-reply-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            await req(`/tickets/${t.id}/reply`, { method: 'POST', body: { body: fd.get('body'), isInternalNote: Boolean(fd.get('isInternalNote')) } });
            toast('Sent.');
            loadSection();
          });
          document.getElementById('adm-req-consent')?.addEventListener('click', async () => {
            const scope = prompt('Scope to request (study_summary | xp_ledger | exam_tracks):', 'study_summary');
            const reason = scope ? prompt('Reason shown to the user:') : '';
            if (!scope || !reason) return;
            try { await req(`/tickets/${t.id}/consent-request`, { method: 'POST', body: { scope, reason, hours: 2 } }); toast('Consent request sent.'); loadSection(); }
            catch (err) { toast(err.message, true); }
          });
          document.getElementById('adm-view-consent')?.addEventListener('click', async () => {
            const out = document.getElementById('adm-consent-out');
            try { const r = await req(`/tickets/${t.id}/consent-data`); out.innerHTML = `<div class="notice ok"><span>${esc(JSON.stringify(r.consentData))}</span></div>`; }
            catch (err) { out.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`; }
          });
          return;
        }
        const { tickets } = await req(`/tickets?status=${encodeURIComponent(ticketFilter)}`);
        main.innerHTML = `
          <div class="stack" style="gap:12px">
            <div class="row-wrap" style="gap:6px">
              ${['all', 'Open', 'In Progress', 'Waiting for User', 'Resolved'].map(st => `<button class="btn btn-sm ${ticketFilter === st ? 'btn-primary' : ''}" data-adm-tf="${st}">${st === 'all' ? 'All' : st}</button>`).join('')}
            </div>
            <div class="stack" style="gap:8px">
              ${tickets.length === 0 ? `<div class="card" style="padding:18px;color:var(--text-muted)">No tickets found.</div>` : tickets.map(t => `
                <div class="card between" style="padding:12px 14px;flex-wrap:wrap;gap:8px">
                  <div>
                    <strong>${esc(t.title)}</strong>
                    <div style="font-size:12px;color:var(--text-muted)">${esc(t.user?.name)} (${esc(t.user?.email)}) · ${esc(t.category)} · ${t._count.messages} msgs</div>
                  </div>
                  <div class="row-wrap" style="gap:6px">
                    <span class="badge ${t.status === 'Resolved' ? 'badge-ok' : 'badge-accent'}">${esc(t.status)}</span>
                    <button class="btn btn-sm btn-primary" data-adm-open-t="${esc(t.id)}">Open</button>
                  </div>
                </div>`).join('')}
            </div>
          </div>`;
        main.querySelectorAll('[data-adm-tf]').forEach(b => b.addEventListener('click', () => { ticketFilter = b.dataset.admTf; loadSection(); }));
        main.querySelectorAll('[data-adm-open-t]').forEach(b => b.addEventListener('click', () => { activeTicketId = b.dataset.admOpenT; loadSection(); }));
      } else if (section === 'accounts') {
        titleEl.textContent = 'My Account Management';
        const { links } = await req('/linked-accounts');
        main.innerHTML = `
          <div class="stack" style="gap:16px">
            <div class="notice info"><span>Link up to <strong>2 personally owned</strong> normal StudyOS accounts by verifying their password. Admin and user sessions remain completely separate.</span></div>
            <div class="participant-grid">
              ${links.length === 0 ? `<div class="card" style="padding:16px;color:var(--text-muted)">No linked accounts yet.</div>` : links.map(l => `
                <div class="participant-card">
                  <div class="between"><strong>${esc(l.label || `Slot ${l.slot}`)}</strong><span class="badge ${l.isActive ? 'badge-ok' : ''}">${l.isActive ? 'Active' : `Slot ${l.slot}`}</span></div>
                  <div style="font-size:13px">${esc(l.user?.name)} (@${esc(l.user?.username || '')})</div>
                  <div class="mono" style="font-size:11.5px;color:var(--text-muted)">${esc(l.user?.email)} · ${esc(l.user?.studyOsId)}</div>
                  <div class="row-wrap" style="gap:6px">
                    <button class="btn btn-sm btn-primary" data-adm-switch="${esc(l.id)}">Switch &amp; Open App</button>
                    <button class="btn btn-sm btn-danger" data-adm-unlink="${esc(l.id)}">Unlink</button>
                  </div>
                </div>`).join('')}
            </div>
            ${links.length < 2 ? `
              <form id="adm-link-form" class="card stack" style="padding:16px;gap:10px;max-width:460px">
                <strong>Link Personal StudyOS Account (${links.length}/2)</strong>
                <input class="input" name="label" placeholder="Label (e.g. Main JEE Account)">
                <input class="input" name="identifier" placeholder="Username or Email" required>
                <input class="input" type="password" name="password" placeholder="Account Password (verified)" required>
                <button type="submit" class="btn btn-primary btn-sm">Verify &amp; Link Account</button>
              </form>` : ''}
          </div>`;
        document.getElementById('adm-link-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try { await req('/linked-accounts/link', { method: 'POST', body: { label: fd.get('label'), identifier: fd.get('identifier'), password: fd.get('password') } }); toast('Account linked.'); loadSection(); }
          catch (err) { toast(err.message, true); }
        });
        main.querySelectorAll('[data-adm-switch]').forEach(b => b.addEventListener('click', async () => {
          try { await req(`/linked-accounts/${b.dataset.admSwitch}/switch`, { method: 'POST' }); toast('Switched active normal account.'); loadSection(); }
          catch (err) { toast(err.message, true); }
        }));
        main.querySelectorAll('[data-adm-unlink]').forEach(b => b.addEventListener('click', async () => {
          if (!confirm('Unlink this account?')) return;
          await req(`/linked-accounts/${b.dataset.admUnlink}`, { method: 'DELETE' });
          toast('Unlinked.');
          loadSection();
        }));
      } else if (section === 'activity') {
        titleEl.textContent = 'Activity & Audit Logs';
        const [act, aud] = await Promise.all([req('/activity'), req('/audit-logs')]);
        const maxC = Math.max(1, ...(act.registrationTrend || []).map(x => x.count));
        main.innerHTML = `
          <div class="stack" style="gap:16px">
            <div class="card" style="padding:16px">
              <strong>14-Day Registration Trend</strong>
              <div style="display:flex;align-items:flex-end;gap:6px;height:110px;margin-top:12px">
                ${(act.registrationTrend || []).map(d => `<div title="${esc(d.date)}: ${d.count}" style="flex:1;height:${Math.max(4, Math.round((d.count / maxC) * 100))}%;background:var(--accent);border-radius:4px 4px 0 0"></div>`).join('')}
              </div>
            </div>
            <div class="card" style="padding:16px">
              <strong>Active Study Timers (${(act.activeTimers || []).length})</strong>
              ${(act.activeTimers || []).map(t => `<div style="font-size:12.5px;padding:4px 0;border-bottom:1px solid var(--border)">${esc(t.user)} — ${esc(t.subject)} (${esc(t.mode)})</div>`).join('') || '<div style="font-size:12.5px;color:var(--text-muted)">No active timers.</div>'}
            </div>
            <div class="card" style="padding:16px">
              <strong>Admin Audit Log (${(aud.logs || []).length})</strong>
              ${(aud.logs || []).map(l => `<div style="font-size:12px;padding:5px 0;border-bottom:1px solid var(--border)"><span class="mono" style="color:var(--text-muted)">${esc(new Date(l.createdAt).toLocaleString())}</span> · <strong>${esc(l.action)}</strong> by ${esc(l.admin?.username || 'admin')}</div>`).join('') || '<div style="font-size:12.5px;color:var(--text-muted)">No audit entries yet.</div>'}
            </div>
          </div>`;
      } else if (section === 'settings') {
        titleEl.textContent = 'Admin Settings';
        main.innerHTML = `
          <form id="adm-settings-pw" class="card stack" style="padding:16px;gap:12px;max-width:440px">
            <strong>Change Admin Password</strong>
            <div class="field"><label>Current password</label><input class="input" type="password" name="currentPassword" required></div>
            <div class="field"><label>New password (min 8 chars)</label><input class="input" type="password" name="newPassword" minlength="8" required></div>
            <button type="submit" class="btn btn-primary btn-sm">Update Password</button>
          </form>`;
        document.getElementById('adm-settings-pw')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try { await req('/change-password', { method: 'POST', body: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') } }); toast('Admin password updated!'); e.target.reset(); }
          catch (err) { toast(err.message, true); }
        });
      }
    } catch (err) {
      if (err.status === 401) { admin = null; return renderLogin(); }
      main.innerHTML = `<div class="notice warn"><span>${esc(err.message)}</span></div>`;
    }
  }

  (async function boot() {
    try {
      const r = await req('/me');
      admin = r.admin;
      if (admin.mustChangePassword) renderForcePasswordChange();
      else renderShell();
    } catch (_) {
      renderLogin();
    }
  })();
})();
