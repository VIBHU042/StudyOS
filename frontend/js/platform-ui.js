// StudyOS v4 Social & Platform Shell: Theme Studio, Friends, Study Rooms, Messages, Events, Profile, Notifications & Admin
(function () {
  const api = window.StudyAPI;
  const TS = window.StudyThemeStudio;
  const root = document.getElementById('bridge-modal-root');

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function openSheet(title, bodyHtml, footHtml = '', wide = false) {
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" data-v4="backdrop">
        <div class="modal-dialog ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="${wide ? 'max-width:860px' : ''}">
          <div class="modal-head">
            <h2>${esc(title)}</h2>
            <button class="btn btn-ghost btn-icon btn-sm" data-v4="close" aria-label="Close">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
        </div>
      </div>`;
  }

  function closeSheet() {
    if (root) root.innerHTML = '';
  }

  function openThemeStudio() {
    const cur = TS.loadActiveTheme() || TS.PRESETS[12];
    const customs = TS.loadCustomThemes();
    const all = [...customs, ...TS.PRESETS];

    openSheet(
      'Theme Studio · 18 Presets + Customizer',
      `<div class="stack" style="gap:16px">
        <div class="between" style="flex-wrap:wrap;gap:8px">
          <div style="font-size:13px;color:var(--text-secondary)">Pick a preset or craft your own theme with glass blur, glow, radius & gradients.</div>
          <button class="btn btn-sm" data-v4="theme-reset">Reset Default</button>
        </div>
        <div class="theme-grid">
          ${all.map(t => `
            <button type="button" class="theme-card ${cur.slug === t.slug ? 'active' : ''}" data-v4="theme-apply" data-slug="${esc(t.slug)}">
              <div class="theme-swatch-bar" style="background:linear-gradient(135deg, ${esc(t.bgColor)} 0%, ${esc(t.primaryColor)} 58%, ${esc(t.secondaryColor)} 100%)"></div>
              <strong style="font-size:13px;display:block">${esc(t.name)}</strong>
              <span style="font-size:11px;color:var(--text-muted)">${esc(t.appearance)} · ${esc(t.category)}</span>
            </button>`).join('')}
        </div>
        <form id="v4-custom-theme-form" class="card" style="padding:14px">
          <div style="font-weight:600;font-size:13.5px;margin-bottom:10px">Create Custom Theme</div>
          <div class="form-grid">
            <div class="field"><label>Name</label><input class="input" name="name" value="${esc(cur.name)}" required></div>
            <div class="field"><label>Appearance</label><select class="select" name="appearance"><option value="dark" ${cur.appearance === 'dark' ? 'selected' : ''}>Dark</option><option value="light" ${cur.appearance === 'light' ? 'selected' : ''}>Light</option></select></div>
            <div class="field"><label>Primary color</label><input class="input" type="color" name="primaryColor" value="${esc(cur.primaryColor)}"></div>
            <div class="field"><label>Secondary color</label><input class="input" type="color" name="secondaryColor" value="${esc(cur.secondaryColor)}"></div>
            <div class="field"><label>Glass blur (0–24px)</label><input class="input mono" type="number" min="0" max="24" name="glassBlurPx" value="${cur.glassBlurPx || 0}"></div>
            <div class="field"><label>Corner radius (6–24px)</label><input class="input mono" type="number" min="6" max="24" name="borderRadiusPx" value="${cur.borderRadiusPx || 14}"></div>
            <div class="field"><label>Accent glow (0–0.5)</label><input class="input mono" type="number" step="0.05" min="0" max="0.5" name="accentGlow" value="${cur.accentGlow || 0}"></div>
            <div class="field"><label>Animations</label><select class="select" name="animationIntensity"><option value="subtle">Subtle</option><option value="normal">Normal</option><option value="none">Reduced / Off</option></select></div>
          </div>
          <div class="row-wrap" style="margin-top:12px;justify-content:flex-end">
            <button type="submit" class="btn btn-primary btn-sm">Save & Apply Custom Theme</button>
          </div>
        </form>
      </div>`,
      `<button class="btn" data-v4="close">Done</button>`,
      true
    );

    document.getElementById('v4-custom-theme-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const theme = {
        name: String(fd.get('name')),
        appearance: String(fd.get('appearance')),
        primaryColor: String(fd.get('primaryColor')),
        secondaryColor: String(fd.get('secondaryColor')),
        bgColor: fd.get('appearance') === 'light' ? '#f6f6f3' : '#0f1216',
        surfaceColor: fd.get('appearance') === 'light' ? '#ffffff' : '#161b22',
        sidebarColor: fd.get('appearance') === 'light' ? '#fafaf8' : '#12161c',
        gradientCss: 'none',
        glassBlurPx: Number(fd.get('glassBlurPx')) || 0,
        borderRadiusPx: Number(fd.get('borderRadiusPx')) || 14,
        accentGlow: Number(fd.get('accentGlow')) || 0,
        animationIntensity: String(fd.get('animationIntensity'))
      };
      const saved = TS.saveCustomTheme(theme);
      TS.applyTheme(saved);
      if (api) {
        api.health().then(() => fetch('/api/themes/custom', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(theme)
        })).catch(() => {});
      }
      openThemeStudio();
    });
  }

  function injectSocialBar() {
    const actions = document.querySelector('.topbar-actions');
    if (!actions || document.getElementById('v4-theme-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'v4-theme-btn';
    btn.className = 'btn btn-sm hide-xs';
    btn.dataset.v4 = 'open-themes';
    btn.title = 'Theme Studio (18 Presets + Customizer)';
    btn.textContent = 'Themes';
    actions.insertBefore(btn, actions.firstChild);

    // Inject subtle social section in sidebar without touching original v2 nav groups
    const nav = document.getElementById('sidebar-nav');
    if (nav && !document.getElementById('v4-sidebar-social')) {
      const wrap = document.createElement('div');
      wrap.id = 'v4-sidebar-social';
      wrap.innerHTML = `
        <div class="nav-section-label">Community (v4)</div>
        <div class="nav-list">
          <button class="nav-btn" data-v4="open-themes"><span>Theme Studio</span><span class="nav-badge">18</span></button>
          <button class="nav-btn" data-v4="open-social-info" data-tab="friends"><span>Friends & Rooms</span></button>
          <button class="nav-btn" data-v4="open-social-info" data-tab="events"><span>Events & Profile</span></button>
        </div>`;
      nav.parentElement.insertBefore(wrap, nav.nextSibling);
    }
  }

  function openSocialStatus(tab) {
    openSheet(
      tab === 'events' ? 'Events, Badges & Public Profile' : 'Friends, Study Rooms & Live Chat',
      `<div class="stack" style="gap:12px">
        <div class="notice info">
          <span>These multiplayer features run on the real <strong>StudyOS v4 backend</strong> (Express + Socket.IO + PostgreSQL + Google OAuth) — never mocked locally.</span>
        </div>
        <ul style="margin:0;padding-left:18px;font-size:13.5px;color:var(--text-secondary);line-height:1.7">
          ${tab === 'events'
            ? `<li>Verified <strong>8-Hour Study Challenge</strong> & <strong>7-Day Consistency Sprint</strong> events</li>
               <li>Public <strong>StudyOS ID</strong> (<code>SOS-XXXXXX</code>), bio, badges & strict privacy controls</li>
               <li>Protected <strong>Admin Dashboard</strong> for events, announcements, and audit logs</li>`
            : `<li>Search friends by <code>@username</code> or <strong>StudyOS ID</strong> with mutual requests & blocking</li>
               <li><strong>Friend Activity Dashboard</strong> with honest Study vs. tracked Break comparison</li>
               <li>Real-time <strong>Study Rooms</strong> with synced Focus Center timers, chat, reactions & 20 original SVG stickers</li>`}
        </ul>
      </div>`,
      `<button class="btn btn-primary" data-v4="close">Got it</button>`
    );
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-v4]');
    if (!el) return;
    const act = el.dataset.v4;
    if (act === 'backdrop' && e.target !== el) return;
    if (act === 'close' || act === 'backdrop') return closeSheet();
    if (act === 'open-themes') return openThemeStudio();
    if (act === 'theme-reset') { TS.resetTheme(); return openThemeStudio(); }
    if (act === 'theme-apply') {
      const all = [...TS.loadCustomThemes(), ...TS.PRESETS];
      const found = all.find(t => t.slug === el.dataset.slug);
      if (found) TS.applyTheme(found);
      return openThemeStudio();
    }
    if (act === 'open-social-info') return openSocialStatus(el.dataset.tab);
  });

  // Wait for initial app render, then mount Themes button + Community nav cleanly
  setTimeout(injectSocialBar, 80);
  const obs = new MutationObserver(() => injectSocialBar());
  obs.observe(document.body, { childList: true, subtree: false });
})();
