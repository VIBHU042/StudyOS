// StudyOS v4 Platform Shell: Theme Studio (cloud-synced) + real sidebar navigation for Friends, Rooms, Messages, Events, Profile & Admin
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

  async function syncThemeSelectionToCloud(theme) {
    if (!window.StudySession?.isOnline() || !window.StudySession?.getUser() || !api) return;
    try {
      await api.setActiveTheme(theme.id ? { themeId: theme.id } : { slug: theme.slug });
    } catch (_) {}
  }

  async function openThemeStudio() {
    const cur = TS.loadActiveTheme() || TS.PRESETS[12];
    let customs = TS.loadCustomThemes();
    if (window.StudySession?.isOnline() && window.StudySession?.getUser() && api) {
      try {
        const res = await api.myThemes();
        if (Array.isArray(res?.customThemes) && res.customThemes.length) {
          const seen = new Set(customs.map(c => c.id || c.slug));
          for (const ct of res.customThemes) {
            if (!seen.has(ct.id) && !seen.has(ct.slug)) customs.push(ct);
          }
        }
      } catch (_) {}
    }
    const all = [...customs, ...TS.PRESETS];

    openSheet(
      'Theme Studio · 18 Presets + Customizer',
      `<div class="stack" style="gap:16px">
        <div class="between" style="flex-wrap:wrap;gap:8px">
          <div style="font-size:13px;color:var(--text-secondary)">Pick a preset or craft your own theme with glass blur, glow, radius &amp; gradients. Saved to your account when signed in.</div>
          <button class="btn btn-sm" data-v4="theme-reset">Reset Default</button>
        </div>
        <div class="theme-grid">
          ${all.map(t => `
            <button type="button" class="theme-card ${cur.slug === t.slug || (cur.id && cur.id === t.id) ? 'active' : ''}" data-v4="theme-apply" data-slug="${esc(t.slug || '')}" data-id="${esc(t.id || '')}">
              <div class="theme-swatch-bar" style="background:linear-gradient(135deg, ${esc(t.bgColor)} 0%, ${esc(t.primaryColor)} 58%, ${esc(t.secondaryColor)} 100%)"></div>
              <strong style="font-size:13px;display:block">${esc(t.name)}</strong>
              <span style="font-size:11px;color:var(--text-muted)">${esc(t.appearance)} · ${esc(t.category || 'custom')}</span>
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
            <button type="submit" class="btn btn-primary btn-sm">Save &amp; Apply Custom Theme</button>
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
      if (window.StudySession?.isOnline() && window.StudySession?.getUser() && api) {
        try {
          const r = await api.saveCustomTheme(theme);
          if (r?.theme?.id) await api.setActiveTheme({ themeId: r.theme.id });
        } catch (_) {}
      }
      openThemeStudio();
    });
  }

  function injectSocialBar() {
    const actions = document.querySelector('.topbar-actions');
    if (actions && !document.getElementById('v4-theme-btn')) {
      const btn = document.createElement('button');
      btn.id = 'v4-theme-btn';
      btn.className = 'btn btn-sm hide-xs';
      btn.dataset.v4 = 'open-themes';
      btn.title = 'Theme Studio (18 Presets + Customizer)';
      btn.textContent = 'Themes';
      actions.insertBefore(btn, actions.firstChild);
    }

    const nav = document.getElementById('sidebar-nav');
    if (!nav) return;
    const isAdmin = window.StudySession?.getUser()?.role === 'admin';
    let wrap = document.getElementById('v4-sidebar-social');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'v4-sidebar-social';
      nav.parentElement.insertBefore(wrap, nav.nextSibling);
    }
    const adminVisible = isAdmin ? '1' : '0';
    if (wrap.dataset.adminVisible === adminVisible && wrap.innerHTML) return;
    wrap.dataset.adminVisible = adminVisible;
    wrap.innerHTML = `
      <div class="nav-section-label">Community</div>
      <div class="nav-list">
        <button class="nav-btn" data-social="open" data-view="friends"><span>Friends</span></button>
        <button class="nav-btn" data-social="open" data-view="rooms"><span>Study Rooms</span></button>
        <button class="nav-btn" data-social="open" data-view="messages"><span>Messages</span></button>
        <button class="nav-btn" data-social="open" data-view="events"><span>Events &amp; Badges</span></button>
        <button class="nav-btn" data-social="open" data-view="rankings"><span>Rankings</span></button>
        <button class="nav-btn" data-social="open" data-view="profile"><span>Profile &amp; Privacy</span></button>
        <button class="nav-btn" data-social="open" data-view="support"><span>Report to Admin</span></button>
        <button class="nav-btn" data-v4="open-themes"><span>Theme Studio</span><span class="nav-badge">18</span></button>
        ${isAdmin ? `<button class="nav-btn" data-social="open" data-view="admin"><span>Admin</span><span class="nav-badge">RBAC</span></button>` : ''}
      </div>`;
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
      const found = all.find(t => (el.dataset.id && t.id === el.dataset.id) || (el.dataset.slug && t.slug === el.dataset.slug));
      if (found) {
        TS.applyTheme(found);
        syncThemeSelectionToCloud(found);
      }
      return openThemeStudio();
    }
  });

  window.addEventListener('studyos:auth', injectSocialBar);
  setTimeout(injectSocialBar, 80);
  const obs = new MutationObserver(() => injectSocialBar());
  obs.observe(document.body, { childList: true, subtree: false });
})();
