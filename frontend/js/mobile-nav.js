// StudyOS Mobile Bottom Navigation & PWA Service Worker Registration
(function () {
  function syncActiveTab(view) {
    document.querySelectorAll('.mob-nav-btn').forEach((btn) => {
      const target = btn.dataset.mobView;
      btn.classList.toggle('active', Boolean(target && target === view));
    });
  }

  function bindBottomNav() {
    const bar = document.getElementById('mobile-bottom-nav');
    if (!bar) return;

    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('.mob-nav-btn');
      if (!btn) return;
      const action = btn.dataset.mobAction;
      const view = btn.dataset.mobView;

      if (action === 'more') {
        document.body.classList.toggle('nav-open');
        return;
      }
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

    // Keep bottom nav highlight synced when user navigates via sidebar/links
    document.addEventListener('click', (e) => {
      const goBtn = e.target.closest('[data-action="go"][data-view]');
      if (goBtn) syncActiveTab(goBtn.dataset.view);
      const socBtn = e.target.closest('[data-social="open"][data-view]');
      if (socBtn) syncActiveTab(socBtn.dataset.view);
      if (e.target.closest('#sidebar-nav .nav-btn, #v4-sidebar-social .nav-btn')) {
        document.body.classList.remove('nav-open');
      }
    });

    syncActiveTab('overview');
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then((reg) => {
          if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
        })
        .catch(() => {});
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindBottomNav);
  } else {
    bindBottomNav();
  }
  registerServiceWorker();
})();
