// Regain-inspired animated "Screen Time Reality Check (Guilt Trap)" onboarding flow for StudyOS v4
// 100% MANDATORY for all already logged-in users until properly completed once per account (version 2).
// 60fps GPU-only animations (transform + opacity with cubic-bezier(0.22, 1, 0.36, 1)).
// Persisted permanently per account in PostgreSQL via PUT /api/focus/onboarding.
window.StudyFocusOnboarding = (function () {
  const LEGACY_SEEN_KEY = 'studyos.focusOnboarding.seen';
  const DONE_KEY_PREFIX = 'studyos.focusOnboardingDone.v2.';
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
    { id: 'none', label: 'None of these', icon: '✅' }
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
    mode: 'logged-out', // 'logged-in' (mandatory, zero skip) | 'logged-out' (escape to Sign in)
    step: 1,
    dir: 1,
    dailyScreenHours: 5,
    topDistractions: ['instagram', 'youtube'],
    distractionTrigger: TRIGGERS[2],
    targetExam: 'JEE Main / Adv',
    dailyStudyGoalHours: 6,
    applyToBlocker: true,
    saving: false,
    error: '',
    savedData: null,
    awardedToday: false,
    awardedDate: ''
  };

  let rootEl = null;
  let editorEl = null;
  let checking = false;
  let checkingXp = false;
  let authResolved = false;
  let confirmedDoneUserId = null;
  let prevBodyOverflow = '';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function todayYMD() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function fmtMin(min) {
    const m = Math.max(0, Math.round(Number(min) || 0));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h === 0) return `${r}m`;
    if (r === 0) return `${h}h`;
    return `${h}h ${r}m`;
  }

  function currentUser() {
    return window.StudySession?.getUser?.() || null;
  }

  function isLoggedIn() {
    const u = currentUser();
    return Boolean(u && u.id);
  }

  function doneKey(userId) {
    return DONE_KEY_PREFIX + String(userId || 'anon');
  }

  function readLocalDoneV2(userId) {
    if (!userId) return null;
    try {
      const raw = localStorage.getItem(doneKey(userId));
      if (!raw) return null;
      if (raw === '1') return { completed: true, data: null };
      const parsed = JSON.parse(raw);
      if (parsed && parsed.completed) return parsed;
    } catch (_) {}
    return null;
  }

  function isLocallyDoneV2(userId) {
    const rec = readLocalDoneV2(userId);
    return Boolean(rec && rec.completed);
  }

  function markLocallyDoneV2(userId, data = null, awardedToday = false) {
    if (!userId) return;
    const payload = {
      completed: true,
      data: data || S.savedData || null,
      awardedToday: Boolean(awardedToday),
      awardedDate: awardedToday ? todayYMD() : ''
    };
    if (payload.data) S.savedData = payload.data;
    if (awardedToday) {
      S.awardedToday = true;
      S.awardedDate = todayYMD();
    }
    try {
      localStorage.setItem(doneKey(userId), JSON.stringify(payload));
      localStorage.removeItem(PENDING_KEY);
    } catch (_) {}
  }

  function hydrateLocalStateForCurrentUser() {
    const uid = currentUser()?.id || null;
    if (!uid) return;
    const rec = readLocalDoneV2(uid);
    if (rec && rec.data && !S.savedData) {
      S.savedData = rec.data;
      if (rec.awardedToday && rec.awardedDate === todayYMD()) {
        S.awardedToday = true;
        S.awardedDate = rec.awardedDate;
      }
    }
  }

  function isMandatoryOpen() {
    return Boolean(S.open && S.mode === 'logged-in');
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

  function animateCount(el, target, decimals = 0) {
    if (!el) return;
    const start = performance.now();
    const duration = 900;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = target * eased;
      el.textContent = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString();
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

  function lockScroll() {
    prevBodyOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    document.body.dataset.mandatoryOnboarding = S.mode === 'logged-in' ? '1' : '0';
  }

  function unlockScroll() {
    document.body.style.overflow = prevBodyOverflow || '';
    delete document.body.dataset.mandatoryOnboarding;
  }

  function closeInternal() {
    S.open = false;
    S.error = '';
    unlockScroll();
    if (rootEl) {
      rootEl.classList.remove('fo-visible');
      setTimeout(() => { if (!S.open && rootEl) rootEl.innerHTML = ''; }, 240);
    }
  }

  function open(startStep = 1, modeOverride = null) {
    S.mode = modeOverride || (isLoggedIn() ? 'logged-in' : 'logged-out');
    S.open = true;
    S.step = startStep;
    S.dir = 1;
    S.error = '';
    const root = ensureRoot();
    lockScroll();
    if (S.mode === 'logged-in') {
      try { window.history.pushState({ foLock: true }, '', window.location.href); } catch (_) {}
    }
    render();
    requestAnimationFrame(() => root.classList.add('fo-visible'));
  }

  function buildStepHtml() {
    const mandatory = S.mode === 'logged-in';

    if (S.step === 1) {
      return `
        <div class="fo-center">
          <div class="fo-orb" aria-hidden="true"><div class="fo-orb-core"></div></div>
          <div class="fo-eyebrow">StudyOS · 60-Second Reality Check</div>
          <h1 class="fo-h1">Before you start studying…<br>let's see where your time actually goes.</h1>
          <p class="fo-sub">Most aspirants lose 30+ full days every year to "just 5 minutes" of scrolling. Complete this quick one-time check to unlock your plan.</p>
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
          ${S.error ? `<div style="color:#fca5a5;font-size:12.5px;font-weight:600">${esc(S.error)}</div>` : ''}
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

    const shieldCount = S.topDistractions.filter(x => x !== 'none').length;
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
            <div class="fo-toggle-sub">${shieldCount ? `Auto-blocks ${shieldCount} selected app${shieldCount === 1 ? '' : 's'}/site${shieldCount === 1 ? '' : 's'} whenever your StudyOS timer runs.` : 'Turns on Focus Shield with your blocked websites list.'}</div>
          </div>
          <span class="fo-toggle-badge">${S.applyToBlocker ? 'ON' : 'OFF'}</span>
        </button>
        ${S.error ? `<div style="color:#fca5a5;font-size:12.5px;font-weight:600">${esc(S.error)}</div>` : ''}
        <button type="button" class="fo-cta fo-cta-ok" data-fo="finish" ${S.saving ? 'disabled' : ''}>
          ${S.saving ? 'Locking in…' : (mandatory ? 'Lock In My Plan & Enter StudyOS →' : 'Lock In & Create Account →')}
        </button>
      </div>`;
  }

  function render() {
    const root = ensureRoot();
    const pct = Math.round((S.step / TOTAL_STEPS) * 100);
    const mandatory = S.mode === 'logged-in';
    const dirClass = S.dir >= 0 ? 'fo-enter-right' : 'fo-enter-left';

    root.innerHTML = `
      <div class="fo-overlay" role="dialog" aria-modal="true" aria-label="Screen Time Reality Check" data-mandatory="${mandatory ? '1' : '0'}">
        <div class="fo-topbar">
          <div class="fo-top-left">
            ${S.step > 1 ? `<button type="button" class="fo-icon-btn" data-fo="back" aria-label="Back">← Back</button>` : `<span class="fo-brand">StudyOS</span>`}
          </div>
          <div class="fo-progress"><span style="width:${pct}%"></span></div>
          <div class="fo-top-right">
            ${mandatory
              ? `<span style="font-size:11px;font-weight:700;color:rgba(248,250,252,.5);white-space:nowrap">One-time check</span>`
              : `<button type="button" class="fo-skip-btn" data-fo="signin-escape">Already have an account? Sign in</button>`}
          </div>
        </div>
        <div class="fo-stage">
          <div class="fo-panel ${dirClass}">
            ${buildStepHtml()}
          </div>
        </div>
      </div>`;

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

    if (S.step === 5) {
      const impact = computeImpact(S.dailyScreenHours);
      animateCount(document.getElementById('fo-cnt-hrs'), impact.lostHoursPerYear, 0);
      animateCount(document.getElementById('fo-cnt-days'), impact.lostDaysPerYear, 1);
      animateCount(document.getElementById('fo-cnt-yrs'), impact.yearsLostInLife, 1);
      animateCount(document.getElementById('fo-cnt-gain'), impact.reclaimHoursPerYear, 0);
    }
  }

  async function saveToServer(payload, userId) {
    if (!window.StudyAPI?.saveFocusOnboarding) return null;
    const res = await window.StudyAPI.saveFocusOnboarding(payload);
    if (res && res.completed && !res.mandatory) {
      confirmedDoneUserId = userId || confirmedDoneUserId;
      S.savedData = res.data || payload;
      markLocallyDoneV2(userId, S.savedData, S.awardedToday && S.awardedDate === todayYMD());
      if (res.blockerUpdated && window.StudyFocusBlocker?.loadFromServer) {
        window.StudyFocusBlocker.loadFromServer();
      }
      if (window.StudyApp?.render) {
        try { window.StudyApp.render(); } catch (_) {}
      }
      return res;
    }
    throw new Error('Could not save your Reality Check. Please try again.');
  }

  async function finishFlow() {
    if (S.saving) return;
    S.error = '';
    if (!S.topDistractions.length) {
      S.error = 'Go back to Step 3 and select at least one option.';
      render();
      return;
    }

    const payload = {
      dailyScreenHours: S.dailyScreenHours,
      topDistractions: [...S.topDistractions],
      distractionTrigger: S.distractionTrigger,
      targetExam: S.targetExam,
      dailyStudyGoalHours: S.dailyStudyGoalHours,
      applyToBlocker: Boolean(S.applyToBlocker)
    };

    if (S.mode === 'logged-in' || isLoggedIn()) {
      S.saving = true;
      render();
      try {
        const uid = currentUser()?.id || null;
        await saveToServer(payload, uid);
        S.saving = false;
        closeInternal();
        if (window.StudyApp?.toast) {
          window.StudyApp.toast("✓ Plan locked in — let's reclaim your time!", 'ok');
        }
      } catch (err) {
        S.saving = false;
        S.error = err?.message || 'Connection issue — please tap again to lock in your plan.';
        render();
      }
    } else {
      // Logged-out visitor finishing before signup/login: store pending answers, NEVER mark account done yet
      try { localStorage.setItem(PENDING_KEY, JSON.stringify(payload)); } catch (_) {}
      closeInternal();
    }
  }

  async function checkBeatScreenTimeXpIfEligible(todayStudyMin) {
    if (checkingXp || !isLoggedIn() || !S.savedData?.dailyScreenHours) return;
    const screenTimeMin = Math.round(Number(S.savedData.dailyScreenHours) * 60);
    if (screenTimeMin < 30 || Number(todayStudyMin) <= screenTimeMin) return;
    const today = todayYMD();
    if (S.awardedToday && S.awardedDate === today) return;
    if (!window.StudyAPI?.checkBeatScreenTimeXp) return;

    checkingXp = true;
    try {
      const wsId = window.StudySession?.getWorkspaceId?.() || window.StudyApp?.getState?.()?.workspaceId || null;
      const res = await window.StudyAPI.checkBeatScreenTimeXp({
        workspaceId: wsId || undefined,
        localDate: today
      });
      if (res && (res.awarded || res.alreadyAwarded)) {
        const uid = currentUser()?.id || null;
        S.awardedToday = true;
        S.awardedDate = today;
        markLocallyDoneV2(uid, S.savedData, true);
        if (res.awarded) {
          if (window.StudyApp?.toast) {
            window.StudyApp.toast('🏆 Study Time beat your Screen Time! +75 Bonus XP', 'ok');
          }
          if (window.StudyCloudSync?.pullFromCloud) {
            window.StudyCloudSync.pullFromCloud({ silent: true }).catch(() => {});
          }
        }
        if (window.StudyApp?.render) {
          try { window.StudyApp.render(); } catch (_) {}
        }
      }
    } catch (_) {
    } finally {
      checkingXp = false;
    }
  }

  function renderDashboardCardHtml(todayStudyMin = 0) {
    if (!isLoggedIn()) return '';
    hydrateLocalStateForCurrentUser();
    const d = S.savedData;
    if (!d || !d.dailyScreenHours) return '';

    const screenHrs = Math.max(0.5, Number(d.dailyScreenHours) || 0);
    const screenMin = Math.round(screenHrs * 60);
    const studyMin = Math.max(0, Math.round(Number(todayStudyMin) || 0));
    const beaten = studyMin > screenMin;
    const pct = Math.min(100, Math.round((studyMin / Math.max(1, screenMin)) * 100));
    const gapMin = Math.max(0, screenMin - studyMin + 1);
    const awarded = beaten && S.awardedToday && S.awardedDate === todayYMD();

    if (beaten && !awarded) {
      setTimeout(() => { checkBeatScreenTimeXpIfEligible(studyMin); }, 50);
    }

    return `
      <section class="card" style="padding:14px 16px;margin-top:12px;border-color:${beaten ? 'rgba(52,211,153,.38)' : 'var(--border)'};background:${beaten ? 'linear-gradient(135deg, rgba(16,185,129,.10), rgba(245,158,11,.06))' : 'var(--card)'}">
        <div class="between" style="gap:10px;margin-bottom:10px;flex-wrap:wrap">
          <div style="min-width:0">
            <div style="font-size:13.5px;font-weight:700;display:flex;align-items:center;gap:6px">
              <span>${beaten ? '🏆' : '⏱️'}</span>
              <span>Screen Time vs Study Time</span>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px">
              Daily baseline: <strong>${fmtMin(screenMin)}</strong> · Studied today: <strong>${fmtMin(studyMin)}</strong>
            </div>
          </div>
          <div class="row" style="gap:6px">
            ${beaten ? `<span class="badge badge-ok" style="font-weight:700;white-space:nowrap">${awarded ? '+75 Bonus XP' : 'Beaten!'}</span>` : `<span class="badge" style="white-space:nowrap">${pct}%</span>`}
            <button type="button" class="btn btn-ghost btn-sm" data-fo="edit-baseline" style="padding:4px 8px;font-size:12px">Edit</button>
          </div>
        </div>
        <div class="progress ${beaten ? 'ok' : ''}" style="height:8px">
          <span style="width:${pct}%"></span>
        </div>
        <div style="font-size:12px;margin-top:8px;color:${beaten ? '#10b981' : 'var(--text-muted)'};font-weight:${beaten ? '600' : '400'}">
          ${beaten
            ? '🏆 Screen Time Beaten! +75 Bonus XP earned today'
            : `${fmtMin(gapMin)} more to beat your screen time and earn +75 Bonus XP`}
        </div>
      </section>`;
  }

  function closeBaselineEditor() {
    if (editorEl) {
      editorEl.remove();
      editorEl = null;
    }
  }

  function openBaselineEditor() {
    hydrateLocalStateForCurrentUser();
    const d = S.savedData || {};
    const curHrs = Number(d.dailyScreenHours) || S.dailyScreenHours || 5;
    closeBaselineEditor();
    editorEl = document.createElement('div');
    editorEl.id = 'fo-baseline-editor';
    editorEl.style.cssText = 'position:fixed;inset:0;z-index:10100;background:rgba(2,6,23,.65);display:flex;align-items:center;justify-content:center;padding:16px';
    editorEl.innerHTML = `
      <div class="card" role="dialog" aria-modal="true" aria-label="Edit Daily Screen Time" style="width:100%;max-width:380px;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,.45)">
        <div class="between" style="margin-bottom:10px">
          <strong style="font-size:15px">Edit Daily Screen Time</strong>
          <button type="button" class="btn btn-ghost btn-sm" id="fo-ed-close" aria-label="Close">✕</button>
        </div>
        <p style="font-size:12.5px;color:var(--text-muted);margin:0 0 12px">
          Beat this baseline with Study Time on any day to automatically earn <strong>+75 Bonus XP</strong>.
        </p>
        <div style="text-align:center;margin:8px 0 6px">
          <span id="fo-ed-val" style="font-size:28px;font-weight:800">${curHrs.toFixed(1).replace(/\.0$/, '')}</span>
          <span style="font-size:13px;color:var(--text-muted)"> hrs / day</span>
        </div>
        <input id="fo-ed-slider" type="range" min="0.5" max="16" step="0.5" value="${curHrs}" style="width:100%;margin:8px 0 12px">
        <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:center;margin-bottom:14px">
          ${[2, 3, 4, 5, 6, 8].map(v => `<button type="button" class="btn btn-sm fo-ed-chip" data-hrs="${v}">${v}h</button>`).join('')}
        </div>
        <div id="fo-ed-err" style="display:none;color:#ef4444;font-size:12px;margin-bottom:8px"></div>
        <div class="row" style="gap:8px;justify-content:flex-end">
          <button type="button" class="btn btn-sm" id="fo-ed-cancel">Cancel</button>
          <button type="button" class="btn btn-sm btn-primary" id="fo-ed-save">Save Baseline</button>
        </div>
      </div>`;
    document.body.appendChild(editorEl);

    const slider = editorEl.querySelector('#fo-ed-slider');
    const valEl = editorEl.querySelector('#fo-ed-val');
    const errEl = editorEl.querySelector('#fo-ed-err');
    const saveBtn = editorEl.querySelector('#fo-ed-save');

    slider.addEventListener('input', () => {
      valEl.textContent = Number(slider.value).toFixed(1).replace(/\.0$/, '');
    });
    editorEl.querySelectorAll('.fo-ed-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        slider.value = btn.dataset.hrs;
        valEl.textContent = btn.dataset.hrs;
      });
    });
    editorEl.querySelector('#fo-ed-close').addEventListener('click', closeBaselineEditor);
    editorEl.querySelector('#fo-ed-cancel').addEventListener('click', closeBaselineEditor);
    editorEl.addEventListener('click', (e) => { if (e.target === editorEl) closeBaselineEditor(); });

    saveBtn.addEventListener('click', async () => {
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      errEl.style.display = 'none';
      try {
        const uid = currentUser()?.id || null;
        const hrs = Math.max(0.5, Math.min(16, Number(slider.value) || 5));
        const payload = {
          dailyScreenHours: hrs,
          topDistractions: (Array.isArray(d.topDistractions) && d.topDistractions.length) ? d.topDistractions : ['none'],
          distractionTrigger: d.distractionTrigger || '',
          targetExam: d.targetExam || 'Other Exam',
          dailyStudyGoalHours: Number(d.dailyStudyGoalHours) || 6,
          applyToBlocker: false
        };
        await saveToServer(payload, uid);
        closeBaselineEditor();
        if (window.StudyApp?.toast) {
          window.StudyApp.toast(`✓ Daily screen time updated to ${hrs}h`, 'ok');
        }
      } catch (err) {
        errEl.textContent = err?.message || 'Could not update baseline. Please try again.';
        errEl.style.display = 'block';
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Baseline';
      }
    });
  }

  async function checkAndShowMandatoryOnboarding() {
    if (checking || S.open) return;
    const user = currentUser();
    const uid = user?.id || null;
    if (!isLoggedIn()) return;
    hydrateLocalStateForCurrentUser();
    if (!window.StudyAPI?.getFocusOnboarding) return;

    checking = true;
    try {
      // If user completed the flow right before signing up/in, sync pending answers straight to PostgreSQL
      let pending = null;
      try {
        const raw = localStorage.getItem(PENDING_KEY);
        if (raw) pending = JSON.parse(raw);
      } catch (_) {}
      if (pending && pending.dailyScreenHours && pending.topDistractions?.length) {
        try {
          await saveToServer(pending, uid);
          return;
        } catch (_) {}
      }

      const wsId = window.StudySession?.getWorkspaceId?.() || window.StudyApp?.getState?.()?.workspaceId || '';
      const q = wsId ? `?workspaceId=${encodeURIComponent(wsId)}&localDate=${encodeURIComponent(todayYMD())}` : `?localDate=${encodeURIComponent(todayYMD())}`;
      const res = await window.StudyAPI.getFocusOnboarding(q);
      if (res && res.completed && res.mandatory === false) {
        confirmedDoneUserId = uid;
        S.savedData = res.data || S.savedData;
        const awardedToday = Boolean(res.beatScreenTimeAwardedToday);
        S.awardedToday = awardedToday;
        S.awardedDate = awardedToday ? todayYMD() : '';
        markLocallyDoneV2(uid, S.savedData, awardedToday);
        if (window.StudyApp?.render) {
          try { window.StudyApp.render(); } catch (_) {}
        }
      } else if (!isLocallyDoneV2(uid) && confirmedDoneUserId !== uid) {
        open(1, 'logged-in');
      }
    } catch (_) {
      // On temporary offline/error, do not falsely mark completed — retry on next wake-up
    } finally {
      checking = false;
    }
  }

  // Block Escape dismissal while mandatory logged-in flow is open
  document.addEventListener('keydown', (e) => {
    if (isMandatoryOpen() && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  // Block browser Back navigation bypass while mandatory logged-in flow is open
  window.addEventListener('popstate', () => {
    if (isMandatoryOpen()) {
      try { window.history.pushState({ foLock: true }, '', window.location.href); } catch (_) {}
    }
  });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-fo]');
    if (!el) return;
    const act = el.dataset.fo;
    if (act === 'edit-baseline') { openBaselineEditor(); return; }
    if (act === 'next') {
      S.error = '';
      if (S.step === 3 && !S.topDistractions.length) {
        S.error = 'Select at least one option (or "None of these") to continue.';
        render();
        return;
      }
      if (S.step < TOTAL_STEPS) { S.dir = 1; S.step++; render(); }
      return;
    }
    if (act === 'back') {
      S.error = '';
      if (S.step > 1) { S.dir = -1; S.step--; render(); }
      return;
    }
    // Only exists in logged-out mode so returning users can reach Sign in
    if (act === 'signin-escape' && S.mode === 'logged-out') {
      try { localStorage.setItem(LEGACY_SEEN_KEY, '1'); } catch (_) {}
      closeInternal();
      return;
    }
    if (act === 'set-hours') {
      S.dailyScreenHours = Number(el.dataset.val) || 5;
      render();
      return;
    }
    if (act === 'toggle-dist') {
      const id = el.dataset.id;
      if (id === 'none') {
        S.topDistractions = ['none'];
      } else {
        S.topDistractions = S.topDistractions.filter(x => x !== 'none');
        const idx = S.topDistractions.indexOf(id);
        if (idx >= 0) S.topDistractions.splice(idx, 1);
        else S.topDistractions.push(id);
      }
      S.error = '';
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
    authResolved = true;
    if (e.detail?.authenticated) {
      checkAndShowMandatoryOnboarding();
    } else {
      confirmedDoneUserId = null;
      S.savedData = null;
      S.awardedToday = false;
      S.awardedDate = '';
      let seen = false;
      try { seen = localStorage.getItem(LEGACY_SEEN_KEY) === '1'; } catch (_) {}
      if (!seen && !S.open && document.body.classList.contains('auth-locked')) {
        setTimeout(() => {
          if (!isLoggedIn() && !S.open && document.body.classList.contains('auth-locked')) {
            open(1, 'logged-out');
          }
        }, 250);
      }
    }
  });

  // Wake-up check for Android APK & already-open browser tabs without full reload
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isLoggedIn()) {
      checkAndShowMandatoryOnboarding();
    }
  });

  // Safe boot check: NEVER launch logged-out popup before auth hydration resolves!
  setTimeout(() => {
    if (isLoggedIn()) {
      authResolved = true;
      checkAndShowMandatoryOnboarding();
    }
  }, 300);

  return {
    open,
    isMandatoryOpen,
    checkAndShowMandatoryOnboarding,
    renderDashboardCardHtml,
    openBaselineEditor,
    checkBeatScreenTimeXpIfEligible,
    computeImpact,
    getState: () => ({ savedData: S.savedData, awardedToday: S.awardedToday, awardedDate: S.awardedDate })
  };
})();
