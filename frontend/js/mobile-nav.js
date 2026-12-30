// StudyOS Mobile Bottom Navigation & PWA Service Worker Registration
(function () {
  function syncActiveTab(view) {
    document.querySelectorAll('.mob-nav-btn').forEach((btn) => {
      const target = btn.dataset.mobView;
      btn.classList.toggle('active', Boolean(target && target === view));
    });
  }

  function closeMenuSheet() {
    const root = document.getElementById('ux-menu-sheet-root');
    if (root) root.innerHTML = '';
  }

  function openMenuSheet() {
    const root = document.getElementById('ux-menu-sheet-root');
    if (!root) return;
    if (root.innerHTML) { closeMenuSheet(); return; }
    root.innerHTML = `
      <div class="ux-sheet-backdrop" data-menu-close="1">
        <div class="ux-sheet-panel" role="dialog" aria-modal="true" aria-label="All sections">
          <div class="ux-sheet-handle"></div>
          <div class="ux-sheet-head">
            <strong>Menu</strong>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-menu-close="1" aria-label="Close menu">×</button>
          </div>
          <div class="ux-sheet-group">
            <div class="ux-sheet-label">Study</div>
            <div class="ux-sheet-grid">
              <button type="button" class="ux-tile" data-menu-go="planner">Planner</button>
              <button type="button" class="ux-tile" data-menu-go="subjects">Chapters</button>
              <button type="button" class="ux-tile" data-menu-go="tests">Tests</button>
              <button type="button" class="ux-tile" data-menu-go="analytics">Analytics</button>
              <button type="button" class="ux-tile" data-menu-go="habits">Habits</button>
              <button type="button" class="ux-tile" data-menu-go="history">History</button>
            </div>
          </div>
          <div class="ux-sheet-group">
            <div class="ux-sheet-label">Social &amp; More</div>
            <div class="ux-sheet-grid">
              <button type="button" class="ux-tile" data-menu-mot="1">Motivation</button>
              <button type="button" class="ux-tile" data-menu-social="friends">Friends</button>
              <button type="button" class="ux-tile" data-menu-social="rankings">Leaderboard</button>
              <button type="button" class="ux-tile" data-menu-social="events">Store &amp; Events</button>
              <button type="button" class="ux-tile" data-menu-v4="open-themes">Themes</button>
              <button type="button" class="ux-tile" data-menu-go="settings">Settings</button>
              <button type="button" class="ux-tile" data-menu-social="support">Support</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  function bindBottomNav() {
    const bar = document.getElementById('mobile-bottom-nav');
    if (!bar) return;

    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('.mob-nav-btn');
      if (!btn) return;
      const action = btn.dataset.mobAction;
      const view = btn.dataset.mobView;

      if (action === 'menu-sheet') {
        openMenuSheet();
        return;
      }
      if (action === 'more') {
        document.body.classList.toggle('nav-open');
        return;
      }
      closeMenuSheet();
      document.body.classList.remove('nav-open');

      if (action === 'go' && view) {
        const navBtn = document.querySelector(`#sidebar-nav [data-action="go"][data-view="${view}"]`);
        if (navBtn) navBtn.click();
        syncActiveTab(view);
      } else if (action === 'social' && view && window.StudySocialApp) {
        window.StudySocialApp.openView(view);
        syncActiveTab(view);
      }
    });

    document.addEventListener('click', (e) => {
      const closeEl = e.target.closest('[data-menu-close]');
      if (closeEl && (closeEl.classList.contains('ux-sheet-backdrop') ? e.target === closeEl : true)) {
        closeMenuSheet();
        return;
      }
      const mGo = e.target.closest('[data-menu-go]');
      if (mGo) {
        closeMenuSheet();
        const view = mGo.dataset.menuGo;
        const navBtn = document.querySelector(`#sidebar-nav [data-action="go"][data-view="${view}"]`);
        if (navBtn) navBtn.click();
        syncActiveTab(view);
        return;
      }
      const mMot = e.target.closest('[data-menu-mot]');
      if (mMot) {
        closeMenuSheet();
        window.StudyMotivationUI?.open?.();
        return;
      }
      const mSoc = e.target.closest('[data-menu-social]');
      if (mSoc) {
        closeMenuSheet();
        window.StudySocialApp?.openView(mSoc.dataset.menuSocial);
        syncActiveTab(mSoc.dataset.menuSocial);
        return;
      }
      const mV4 = e.target.closest('[data-menu-v4]');
      if (mV4) {
        closeMenuSheet();
        const tBtn = document.querySelector(`[data-v4="${mV4.dataset.menuV4}"]`);
        if (tBtn) tBtn.click();
        return;
      }
      const goBtn = e.target.closest('[data-action="go"][data-view]');
      if (goBtn) syncActiveTab(goBtn.dataset.view);
      const socBtn = e.target.closest('[data-social="open"][data-view]');
      if (socBtn) syncActiveTab(socBtn.dataset.view);
      if (e.target.closest('#sidebar-nav .nav-btn, #v4-sidebar-social .nav-btn')) {
        document.body.classList.remove('nav-open');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenuSheet();
    });

    syncActiveTab('overview');
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) return;

    // One-shot OTA reload when a new Service Worker takes control (never loops)
    const RELOAD_KEY = 'studyos_sw_ota_reloaded_46';
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      try {
        if (sessionStorage.getItem(RELOAD_KEY)) return;
        sessionStorage.setItem(RELOAD_KEY, '1');
      } catch (_) {}
      window.location.reload();
    });

    let activeReg = null;
    const checkUpdate = () => {
      if (activeReg && typeof activeReg.update === 'function') {
        activeReg.update().catch(() => {});
      }
    };

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then((reg) => {
          activeReg = reg;
          checkUpdate();
        })
        .catch(() => {});
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkUpdate();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindBottomNav);
  } else {
    bindBottomNav();
  }
  registerServiceWorker();
})();
