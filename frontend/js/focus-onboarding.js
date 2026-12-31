// Regain-inspired animated "Screen Time Reality Check (Guilt Trap)" onboarding flow for StudyOS v4
// 60fps GPU-only animations (transform + opacity with cubic-bezier(0.22, 1, 0.36, 1)).
// Persisted per account in PostgreSQL via PUT /api/focus/onboarding (UserSettings.notificationsJson.focusOnboarding).
window.StudyFocusOnboarding = (function () {
  const SEEN_KEY = 'studyos.focusOnboarding.seen';
  const PENDING_KEY = 'studyos.focusOnboarding.pending';
  const TOTAL_STEPS = 6;

  const DISTRACTION_OPTIONS = [
    { id: 'instagram', label: 'Instagram', icon: '📸' },
    { id: 'youtube', label: 'YouTube', icon: '▶️' },
    { id: 'shorts', label: 'Shorts / Reels', icon: '🎬' },
    { id: 'reddit', label: 'Reddit', icon: '💬' },
    { id: 'x', label: 'X / Twitter', icon: '𝕏' },
    { id: 'gaming', label: 'Gaming', icon: '🎮' },
    { id: 'netflix', label: 'Netflix / OTT', icon: '🍿' },
    { id: 'snapchat', label: 'Snapchat', icon: '👻' },
    { id: 'whatsapp', label: 'WhatsApp', icon: '💭' }
  ];

  const TRIGGERS = [
    'Boredom or automatic habit',
    'Procrastinating hard topics',
    'A 5-min break turns into 2 hours',
    'Late-night scrolling in bed',
    'Notifications pulling me in'
  ];

  const EXAM_OPTIONS = ['JEE Main / Adv', 'JEE Paper 2 / NATA', 'NEET', 'Boards', 'UPSC', 'GATE', 'Other Exam'];

  const S = {
    open: false,
    step: 1,
    dir: 1,
    dailyScreenHours: 5,
    topDistractions: ['instagram', 'youtube'],
    distractionTrigger: TRIGGERS[2],
    targetExam: 'JEE Main / Adv',
    dailyStudyGoalHours: 6,
    applyToBlocker: true,
    saving: false
  };

  let rootEl = null;
  let checkedServerForUser = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isLoggedIn() {
    return Boolean(window.StudySession?.getUser?.());
  }

  function moodForHours(h) {
    if (h <= 2.5) return { label: 'Pretty chill', tone: 'ok' };
    if (h <= 4.5) return { label: 'Slipping away', tone: 'warn' };
    if (h <= 6.5) return { label: 'Danger zone', tone: 'danger' };
    return { label: 'Critical leak', tone: 'critical' };
  }

  function computeImpact(h) {
    const hrs = Math.max(0.5, Math.min(18, Number(h) || 5));
    const lostHoursPerYear = Math.round(hrs * 365);
    const lostDaysPerYear = Number((lostHoursPerYear / 24).toFixed(1));
    const yearsLostInLife = Number(((hrs / 24) * 55).toFixed(1));
    const reclaimHoursPerYear = Math.round((hrs * 0.5) * 365);
    return { lostHoursPerYear, lostDaysPerYear, yearsLostInLife, reclaimHoursPerYear };
  }

  function animateCount(el, target, decimals = 0, suffix = '') {
    if (!el) return;
    const start = performance.now();
    const duration = 900;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      const val = target * eased;
      el.textContent = (decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString()) + suffix;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function ensureRoot() {
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = 'focus-onboarding-root';
      document.body.appendChild(rootEl);
    }
    return rootEl;
  }

  function close() {
    S.open = false;
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
    if (rootEl) {
      rootEl.classList.remove('fo-visible');
      setTimeout(() => { if (!S.open && rootEl) rootEl.innerHTML = ''; }, 240);
    }
  }

  function open(startStep = 1) {
    S.open = true;
    S.step = startStep;
    S.dir = 1;
    const root = ensureRoot();
    render();
    requestAnimationFrame(() => root.classList.add('fo-visible'));
  }

  function buildStepHtml() {
    const loggedIn = isLoggedIn();
    if (S.step === 1) {
      return `
        <div class="fo-center">
          <div class="fo-orb" aria-hidden="true"><div class="fo-orb-core"></div></div>
          <div class="fo-eyebrow">StudyOS · 60-Second Reality Check</div>
          <h1 class="fo-h1">Before you start studying…<br>let's see where your time actually goes.</h1>
          <p class="fo-sub">Most aspirants lose 30+ full days every year to "just 5 minutes" of scrolling. Take a quick honest check.</p>
          <button type="button" class="fo-cta" data-fo="next">Let's check →</button>
        </div>`;
    }

    if (S.step === 2) {
      const mood = moodForHours(S.dailyScreenHours);
      return `
        <div class="fo-step-body">
          <div class="fo-eyebrow">Step 2 of ${TOTAL_STEPS}</div>
          <h2 class="fo-h2">Be honest — how many hours a day do you spend scrolling?</h2>
          <div class="fo-screen-readout">
            <span class="fo-big-num" id="fo-hrs-val">${S.dailyScreenHours.toFixed(1).replace(/\.0$/, '')}</span>
            <span class="fo-big-unit">hrs / day</span>
          </div>
          <div class="fo-mood fo-mood-${mood.tone}" id="fo-mood-pill">${mood.label}</div>
          <div class="fo-slider-wrap">
            <input id="fo-hrs-slider" class="fo-slider" type="range" min="1" max="12" step="0.5" value="${S.dailyScreenHours}" aria-label="Daily screen time hours">
            <div class="fo-slider-scale"><span>1h</span><span>4h</span><span>8h</span><span>12h</span></div>
          </div>
          <div class="fo-chip-row">
            ${[2, 3.5, 5, 6.5, 8].map(v => `<button type="button" class="fo-chip ${S.dailyScreenHours === v ? 'active' : ''}" data-fo="set-hours" data-val="${v}">${v}h</button>`).join('')}
          </div>
          <button type="button" class="fo-cta" data-fo="next">Continue →</button>
        </div>`;
    }

    if (S.step === 3) {
      return `
        <div class="fo-step-body">
          <div class="fo-eyebrow">Step 3 of ${TOTAL_STEPS}</div>
          <h2 class="fo-h2">Which apps steal most of your focus?</h2>
          <p class="fo-sub">Pick all that apply — we can shield them automatically when your Focus Timer runs.</p>
          <div class="fo-tile-grid">
            ${DISTRACTION_OPTIONS.map(opt => {
              const sel = S.topDistractions.includes(opt.id);
              return `<button type="button" class="fo-tile ${sel ? 'active' : ''}" data-fo="toggle-dist" data-id="${opt.id}">
                <span class="fo-tile-icon">${opt.icon}</span>
                <span class="fo-tile-label">${esc(opt.label)}</span>
                <span class="fo-tile-check">${sel ? '✓' : ''}</span>
              </button>`;
            }).join('')}
          </div>
          <button type="button" class="fo-cta" data-fo="next">Next →</button>
        </div>`;
    }

    if (S.step === 4) {
      return `
        <div class="fo-step-body">
          <div class="fo-eyebrow">Step 4 of ${TOTAL_STEPS}</div>
          <h2 class="fo-h2">What usually pulls you into scrolling?</h2>
          <p class="fo-sub">Spotting the trigger makes breaking the loop 10× easier.</p>
          <div class="fo-option-list">
            ${TRIGGERS.map(tr => {
              const sel = S.distractionTrigger === tr;
              return `<button type="button" class="fo-option ${sel ? 'active' : ''}" data-fo="set-trigger" data-val="${esc(tr)}">
                <span>${esc(tr)}</span>
                <span class="fo-radio">${sel ? '●' : ''}</span>
              </button>`;
            }).join('')}
          </div>
          <button type="button" class="fo-cta" data-fo="next">Show my reality check →</button>
        </div>`;
    }

    if (S.step === 5) {
      const impact = computeImpact(S.dailyScreenHours);
      return `
        <div class="fo-step-body fo-reveal">
          <div class="fo-eyebrow" style="color:#f87171">Your Reality Check</div>
          <h2 class="fo-h2">At ${S.dailyScreenHours} hrs/day, scrolling costs you…</h2>
          <div class="fo-stat-grid">
            <div class="fo-stat-card fo-stat-danger">
              <div class="fo-stat-num" id="fo-cnt-hrs">0</div>
              <div class="fo-stat-label">hours lost every year</div>
            </div>
            <div class="fo-stat-card fo-stat-danger">
              <div class="fo-stat-num" id="fo-cnt-days">0</div>
              <div class="fo-stat-label">full 24-hour days / year</div>
            </div>
            <div class="fo-stat-card fo-stat-danger">
              <div class="fo-stat-num" id="fo-cnt-yrs">0</div>
              <div class="fo-stat-label">years over your lifetime</div>
            </div>
          </div>
          <div class="fo-gain-card">
            <div class="fo-gain-kicker">If you reclaim just HALF</div>
            <div class="fo-gain-num">+<span id="fo-cnt-gain">0</span> study hours / year</div>
            <p class="fo-gain-sub">That's enough to finish your entire syllabus AND revise twice before ${esc(S.targetExam)}.</p>
          </div>
          <div class="fo-exam-row">
            <label class="fo-mini-label">Target Exam</label>
            <div class="fo-chip-row">
              ${EXAM_OPTIONS.map(ex => `<button type="button" class="fo-chip ${S.targetExam === ex ? 'active' : ''}" data-fo="set-exam" data-val="${esc(ex)}">${esc(ex)}</button>`).join('')}
            </div>
          </div>
          <button type="button" class="fo-cta" data-fo="next">Take back my time →</button>
        </div>`;
    }

    // Step 6: Commitment & Focus Shield Opt-In
    return `
      <div class="fo-step-body">
        <div class="fo-eyebrow" style="color:#34d399">Step 6 of ${TOTAL_STEPS} · Commitment</div>
        <h2 class="fo-h2">Set your daily focus goal</h2>
        <div class="fo-screen-readout">
          <span class="fo-big-num" id="fo-goal-val">${S.dailyStudyGoalHours}</span>
          <span class="fo-big-unit">hrs focused / day</span>
        </div>
        <div class="fo-slider-wrap">
          <input id="fo-goal-slider" class="fo-slider fo-slider-ok" type="range" min="1" max="14" step="0.5" value="${S.dailyStudyGoalHours}" aria-label="Daily study goal hours">
          <div class="fo-slider-scale"><span>1h</span><span>4h</span><span>8h</span><span>14h</span></div>
        </div>
        <button type="button" class="fo-toggle-card ${S.applyToBlocker ? 'active' : ''}" data-fo="toggle-shield">
          <div>
            <div class="fo-toggle-title">Shield my selected distractions during Focus</div>
            <div class="fo-toggle-sub">Auto-blocks ${S.topDistractions.length} selected app${S.topDistractions.length === 1 ? '' : 's'}/site${S.topDistractions.length === 1 ? '' : 's'} whenever your StudyOS timer runs.</div>
          </div>
          <span class="fo-toggle-badge">${S.applyToBlocker ? 'ON' : 'OFF'}</span>
        </button>
        <button type="button" class="fo-cta fo-cta-ok" data-fo="finish" ${S.saving ? 'disabled' : ''}>
          ${S.saving ? 'Locking in…' : (loggedIn ? 'Lock In My Goal →' : 'Lock In & Create Account →')}
        </button>
      </div>`;
  }

  function render() {
    const root = ensureRoot();
    const pct = Math.round((S.step / TOTAL_STEPS) * 100);
    const loggedIn = isLoggedIn();
    const dirClass = S.dir >= 0 ? 'fo-enter-right' : 'fo-enter-left';

    root.innerHTML = `
      <div class="fo-overlay" role="dialog" aria-modal="true" aria-label="Screen Time Reality Check">
        <div class="fo-topbar">
          <div class="fo-top-left">
            ${S.step > 1 ? `<button type="button" class="fo-icon-btn" data-fo="back" aria-label="Back">← Back</button>` : `<span class="fo-brand">StudyOS</span>`}
          </div>
          <div class="fo-progress"><span style="width:${pct}%"></span></div>
          <div class="fo-top-right">
            ${loggedIn
              ? `<button type="button" class="fo-skip-btn" data-fo="skip">Skip</button>`
              : `<button type="button" class="fo-skip-btn" data-fo="skip">Already have an account? Sign in</button>`}
          </div>
        </div>
        <div class="fo-stage">
          <div class="fo-panel ${dirClass}">
            ${buildStepHtml()}
          </div>
        </div>
      </div>`;

    // Bind live sliders without re-rendering whole DOM for buttery 60fps
    const hrsSlider = document.getElementById('fo-hrs-slider');
    if (hrsSlider) {
      hrsSlider.addEventListener('input', () => {
        S.dailyScreenHours = Number(hrsSlider.value) || 5;
        const valEl = document.getElementById('fo-hrs-val');
        const pillEl = document.getElementById('fo-mood-pill');
        if (valEl) valEl.textContent = S.dailyScreenHours.toFixed(1).replace(/\.0$/, '');
        if (pillEl) {
          const mood = moodForHours(S.dailyScreenHours);
          pillEl.textContent = mood.label;
          pillEl.className = `fo-mood fo-mood-${mood.tone}`;
        }
      });
    }

    const goalSlider = document.getElementById('fo-goal-slider');
    if (goalSlider) {
      goalSlider.addEventListener('input', () => {
        S.dailyStudyGoalHours = Number(goalSlider.value) || 6;
        const valEl = document.getElementById('fo-goal-val');
        if (valEl) valEl.textContent = String(S.dailyStudyGoalHours);
      });
    }

    // Trigger dramatic count-up on Step 5 reveal
    if (S.step === 5) {
      const impact = computeImpact(S.dailyScreenHours);
      animateCount(document.getElementById('fo-cnt-hrs'), impact.lostHoursPerYear, 0);
      animateCount(document.getElementById('fo-cnt-days'), impact.lostDaysPerYear, 1);
      animateCount(document.getElementById('fo-cnt-yrs'), impact.yearsLostInLife, 1);
      animateCount(document.getElementById('fo-cnt-gain'), impact.reclaimHoursPerYear, 0);
    }
  }

  async function saveToServer(payload) {
    if (!window.StudyAPI?.saveFocusOnboarding) return null;
    try {
      const res = await window.StudyAPI.saveFocusOnboarding(payload);
      try { localStorage.removeItem(PENDING_KEY); localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
      if (res?.blockerUpdated && window.StudyFocusBlocker?.loadFromServer) {
        window.StudyFocusBlocker.loadFromServer();
      }
      return res;
    } catch (_) {
      return null;
    }
  }

  async function finishFlow() {
    if (S.saving) return;
    S.saving = true;
    const payload = {
      dailyScreenHours: S.dailyScreenHours,
      topDistractions: [...S.topDistractions],
      distractionTrigger: S.distractionTrigger,
      targetExam: S.targetExam,
      dailyStudyGoalHours: S.dailyStudyGoalHours,
      applyToBlocker: Boolean(S.applyToBlocker)
    };

    try { localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}

    if (isLoggedIn()) {
      render();
      await saveToServer(payload);
      S.saving = false;
      close();
      if (window.StudyApp?.toast) {
        window.StudyApp.toast(`Goal locked in: ${S.dailyStudyGoalHours}h/day · Focus Shield ${S.applyToBlocker ? 'ON' : 'ready'}`, 'ok');
      }
    } else {
      try { localStorage.setItem(PENDING_KEY, JSON.stringify(payload)); } catch (_) {}
      S.saving = false;
      close();
    }
  }

  async function checkOnAuth() {
    const user = window.StudySession?.getUser?.();
    if (!user || checkedServerForUser === user.id) return;
    checkedServerForUser = user.id;

    // If user finished the quiz while logged out, sync those pending answers straight to PostgreSQL!
    let pending = null;
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      if (raw) pending = JSON.parse(raw);
    } catch (_) {}
    if (pending) {
      await saveToServer(pending);
      return;
    }

    // Otherwise check PostgreSQL so logged-in users see it EXACTLY once across all devices
    if (!window.StudyAPI?.getFocusOnboarding) return;
    try {
      const res = await window.StudyAPI.getFocusOnboarding();
      if (res && !res.completed) {
        setTimeout(() => { if (!S.open) open(1); }, 450);
      } else if (res?.completed) {
        try { localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
      }
    } catch (_) {}
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-fo]');
    if (!el) return;
    const act = el.dataset.fo;
    if (act === 'next') {
      if (S.step < TOTAL_STEPS) { S.dir = 1; S.step++; render(); }
      return;
    }
    if (act === 'back') {
      if (S.step > 1) { S.dir = -1; S.step--; render(); }
      return;
    }
    if (act === 'skip') { close(); return; }
    if (act === 'set-hours') {
      S.dailyScreenHours = Number(el.dataset.val) || 5;
      render();
      return;
    }
    if (act === 'toggle-dist') {
      const id = el.dataset.id;
      const idx = S.topDistractions.indexOf(id);
      if (idx >= 0) S.topDistractions.splice(idx, 1);
      else S.topDistractions.push(id);
      render();
      return;
    }
    if (act === 'set-trigger') {
      S.distractionTrigger = el.dataset.val || '';
      render();
      return;
    }
    if (act === 'set-exam') {
      S.targetExam = el.dataset.val || '';
      render();
      return;
    }
    if (act === 'toggle-shield') {
      S.applyToBlocker = !S.applyToBlocker;
      render();
      return;
    }
    if (act === 'finish') { finishFlow(); return; }
  });

  window.addEventListener('studyos:auth', (e) => {
    if (e.detail?.authenticated) {
      checkOnAuth();
    } else {
      checkedServerForUser = null;
      let seen = false;
      try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (_) {}
      if (!seen && !S.open) {
        setTimeout(() => { if (!isLoggedIn() && !S.open) open(1); }, 350);
      }
    }
  });

  return {
    open,
    close,
    checkOnAuth,
    computeImpact
  };
})();
