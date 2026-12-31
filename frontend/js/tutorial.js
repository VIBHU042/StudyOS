// StudyOS Interactive 6-Step Spotlight Tutorial (first-time aspirant walkthrough)
(function () {
  const DONE_KEY = 'studyos.tutorialCompleted.v1';

  const STEPS = [
    {
      title: 'Welcome to StudyOS',
      body: 'This is your calm daily home. See today’s study progress, streak, and next exam countdown at a glance.',
      selector: '.ux-hero, #main-content'
    },
    {
      title: 'Your Subjects & Custom Targets',
      body: 'Every subject has its own daily goal. Tap the edit pencil on any subject to change its target (15m to 10h) or tap Start right away.',
      selector: '[data-action="edit-subject"], [data-action="start-focus-subject"], #main-content'
    },
    {
      title: 'Start Focus Timer',
      body: 'Pick any duration (25m to 180m or custom) and press Start. Your live timer syncs automatically across your phone and laptop.',
      selector: '[data-action="go"][data-view="focus"], [data-mob-view="focus"]'
    },
    {
      title: 'Focus Shield (Distraction Blocker)',
      body: 'Turn on Focus Shield to automatically block distracting websites and apps while your Focus Timer is running.',
      selector: '.regain-shield-strip, [data-action="open-settings-tab"][data-tab="blocker"]'
    },
    {
      title: 'Log Study in 5 Seconds',
      body: 'Studied offline or finished a lecture? Tap Log Study, pick your subject + minutes, and you are done.',
      selector: '[data-action="open-log-session"]'
    },
    {
      title: 'Community, Chat & Progress',
      body: 'Join live Study Rooms, message friends, share wins on the Motivation Wall, and track chapters, tests, and exam dates anytime.',
      selector: '#v4-sidebar-social, #mobile-bottom-nav, #ux-profile-menu-btn'
    }
  ];

  let idx = 0;
  let active = false;
  let rootEl = null;

  function isCompleted() {
    try { return localStorage.getItem(DONE_KEY) === '1'; } catch (_) { return false; }
  }

  function markCompleted() {
    try { localStorage.setItem(DONE_KEY, '1'); } catch (_) {}
  }

  function findTarget(selectorStr) {
    const parts = String(selectorStr || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const sel of parts) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  function ensureRoot() {
    if (rootEl && document.body.contains(rootEl)) return rootEl;
    rootEl = document.createElement('div');
    rootEl.id = 'studyos-tour-root';
    rootEl.className = 'tour-root';
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-label', 'StudyOS App Guide');
    document.body.appendChild(rootEl);
    return rootEl;
  }

  function close(completed = true) {
    active = false;
    if (completed) markCompleted();
    if (rootEl) {
      rootEl.remove();
      rootEl = null;
    }
  }

  function renderStep() {
    if (!active) return;
    const step = STEPS[idx];
    if (!step) return close(true);

    const root = ensureRoot();
    const target = findTarget(step.selector);
    if (target && typeof target.scrollIntoView === 'function') {
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); } catch (_) {}
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let spotStyle = 'display:none';
    let cardTop = Math.max(20, Math.round(vh / 2 - 110));
    let cardLeft = Math.max(12, Math.round((vw - Math.min(340, vw - 24)) / 2));
    const cardWidth = Math.min(340, vw - 24);

    if (target) {
      const r = target.getBoundingClientRect();
      const pad = 6;
      const sx = Math.max(4, r.left - pad);
      const sy = Math.max(4, r.top - pad);
      const sw = Math.min(vw - sx - 4, r.width + pad * 2);
      const sh = Math.min(vh - sy - 4, r.height + pad * 2);
      spotStyle = `top:${Math.round(sy)}px;left:${Math.round(sx)}px;width:${Math.round(Math.max(24, sw))}px;height:${Math.round(Math.max(24, sh))}px;`;

      const estH = 196;
      if (sy + sh + 16 + estH < vh - 12) {
        cardTop = Math.round(sy + sh + 14);
      } else if (sy - estH - 14 > 12) {
        cardTop = Math.round(sy - estH - 14);
      } else {
        cardTop = Math.max(16, Math.round(vh - estH - 20));
      }
      cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, Math.round(sx + sw / 2 - cardWidth / 2)));
    }

    const dots = STEPS.map((_, i) => `<span class="tour-dot ${i === idx ? 'active' : (i < idx ? 'done' : '')}"></span>`).join('');
    const isLast = idx === STEPS.length - 1;

    root.innerHTML = `
      <div class="tour-backdrop" data-tour="skip"></div>
      <div class="tour-spotlight" style="${spotStyle}"></div>
      <div class="tour-card" style="top:${cardTop}px;left:${cardLeft}px;width:${cardWidth}px">
        <div class="tour-head">
          <span class="tour-step-label">Step ${idx + 1} of ${STEPS.length}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-tour="skip" style="padding:2px 8px">Skip</button>
        </div>
        <h3 class="tour-title">${step.title}</h3>
        <p class="tour-body">${step.body}</p>
        <div class="tour-dots">${dots}</div>
        <div class="tour-foot">
          <button type="button" class="btn btn-sm" data-tour="back" ${idx === 0 ? 'disabled' : ''}>Back</button>
          <button type="button" class="btn btn-primary btn-sm" data-tour="next">${isLast ? 'Start Studying' : 'Next'}</button>
        </div>
      </div>`;
  }

  function start(force = false) {
    if (!force && isCompleted()) return;
    if (document.body.classList.contains('auth-locked')) return;
    if (window.StudyFocusOnboarding?.isMandatoryOpen?.()) return;
    idx = 0;
    active = true;
    renderStep();
  }

  document.addEventListener('click', (e) => {
    if (!active) return;
    const el = e.target.closest('[data-tour]');
    if (!el) return;
    const act = el.dataset.tour;
    if (act === 'skip') return close(true);
    if (act === 'back') { idx = Math.max(0, idx - 1); return renderStep(); }
    if (act === 'next') {
      if (idx >= STEPS.length - 1) return close(true);
      idx += 1;
      return renderStep();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (active && e.key === 'Escape') close(true);
  });

  window.addEventListener('resize', () => {
    if (active) renderStep();
  });

  // Auto-launch once for brand-new users (after auth succeeds, never blocking login modal or mandatory Reality Check)
  window.addEventListener('studyos:auth', (e) => {
    const d = e.detail || {};
    if (d.user && !isCompleted()) {
      setTimeout(() => {
        if (!active && !document.body.classList.contains('auth-locked') && !window.StudyFocusOnboarding?.isMandatoryOpen?.()) {
          start(false);
        }
      }, 1200);
    }
  });

  window.StudyTutorial = { start, close, isCompleted };
})();
