// StudyOS v2 Application Controller
(function () {
  const S = window.StudyStore;
  const I = window.StudyIcons.svg;
  const V = window.StudyViews;
  const T = window.StudyTracks;

  const NAV = [
    { group: 'Study', items: [
      { id: 'overview', label: 'Today', icon: 'home' },
      { id: 'focus', label: 'Focus Timer', icon: 'timer' },
      { id: 'subjects', label: 'Subjects & Chapters', icon: 'book' },
      { id: 'planner', label: 'Daily Planner', icon: 'calendar' }
    ]},
    { group: 'Progress', items: [
      { id: 'analytics', label: 'Tests & Analytics', icon: 'chart' },
      { id: 'tests', label: 'Tests & Mistakes', icon: 'fileCheck' },
      { id: 'habits', label: 'Habits & Streaks', icon: 'target' },
      { id: 'history', label: 'History', icon: 'history' }
    ]},
    { group: 'More', items: [
      { id: 'circle', label: 'Study Circle', icon: 'users' },
      { id: 'settings', label: 'Settings', icon: 'settings' }
    ]}
  ];

  const VALID_VIEWS = new Set(['overview', 'planner', 'subjects', 'focus', 'tests', 'analytics', 'habits', 'history', 'circle', 'settings']);
  function loadSavedRoute() {
    try {
      const hash = String(window.location.hash || '').replace(/^#\/?/, '').trim();
      if (hash) {
        const parts = hash.split('/');
        if (VALID_VIEWS.has(parts[0])) {
          return { view: parts[0], settingsTab: parts[1] || 'profile' };
        }
      }
      const raw = localStorage.getItem('studyos.lastRoute.v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && VALID_VIEWS.has(parsed.view)) {
          return { view: parsed.view, settingsTab: parsed.settingsTab || 'profile' };
        }
      }
    } catch (_) {}
    return { view: 'overview', settingsTab: 'profile' };
  }
  function saveRoute() {
    try {
      localStorage.setItem('studyos.lastRoute.v1', JSON.stringify({ view: state.view, settingsTab: state.settingsTab }));
      const nextHash = state.view === 'settings' && state.settingsTab && state.settingsTab !== 'profile'
        ? `#/settings/${state.settingsTab}`
        : `#/${state.view}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    } catch (_) {}
  }

  const savedRoute = loadSavedRoute();
  const state = {
    index: S.loadIndex(),
    data: null,
    view: savedRoute.view,
    theme: S.loadTheme(),
    selectedDate: S.todayYMD(),
    subjectFilter: 'all',
    testTab: 'tests',
    mistakeFilter: 'open',
    settingsTab: savedRoute.settingsTab,
    range: 0,
    testSubjectFilter: 'all',
    testSort: 'newest',
    historyQuery: '',
    modal: null,
    timer: {
      mode: 'pomodoro',
      phase: 'focus', // 'focus' | 'break'
      round: 1,
      targetSec: 50 * 60,
      elapsedSec: 0,
      running: false,
      subjectId: null,
      goalNote: '',
      sessionKey: null,
      loggedLapMin: 0,
      lastLapElapsedMs: 0,
      lapCount: 0,
      intervalId: null
    }
  };

  function getFocusCfg() {
    const raw = (state.data && state.data.focusConfig) || {};
    return {
      focusMin: Math.max(1, Number(raw.focusMin) || 50),
      breakMin: Math.max(0, Number(raw.breakMin) || 10),
      rounds: Math.max(1, Math.min(12, Number(raw.rounds) || 3)),
      autoStart: raw.autoStart !== false,
      sound: raw.sound !== false
    };
  }

  function activeStudent() {
    return state.index.students.find(s => s.id === state.index.activeId) || state.index.students[0];
  }

  function loadCurrent() {
    const stu = activeStudent();
    const cs = window.StudyCloudSync;
    if (!cs || !cs.isActive()) {
      state.data = S.loadStudentData(stu.id);
    }
    const activeSubs = state.data.subjects.filter(s => !s.archived);
    if (!state.timer.subjectId || !activeSubs.some(s => s.id === state.timer.subjectId)) {
      state.timer.subjectId = activeSubs[0] ? activeSubs[0].id : null;
    }
    const cfg = getFocusCfg();
    state.timer.phase = 'focus';
    state.timer.round = 1;
    state.timer.elapsedSec = 0;
    state.timer.targetSec = cfg.focusMin * 60;
  }

  function persist() {
    const cs = window.StudyCloudSync;
    if (cs && cs.isActive()) {
      cs.saveWorkspaceData(activeStudent().id, state.data);
      return;
    }
    S.saveStudentData(activeStudent().id, state.data);
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    S.saveTheme(state.theme);
  }

  function toast(message) {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${I('check')}<span>${V.esc(message)}</span>`;
    stack.appendChild(el);
    setTimeout(() => { el.remove(); }, 2800);
  }

  function renderNav() {
    const stu = activeStudent();
    const openMistakes = state.data.mistakes.filter(m => !m.reviewed).length;
    const navEl = document.getElementById('sidebar-nav');
    navEl.innerHTML = NAV.map(g => `
      <div class="nav-section-label">${g.group}</div>
      <div class="nav-list">
        ${g.items.map(item => `
          <button class="nav-btn ${state.view === item.id ? 'active' : ''}" data-action="go" data-view="${item.id}">
            ${I(item.icon)}
            <span>${item.label}</span>
            ${item.id === 'tests' && openMistakes > 0 ? `<span class="nav-badge">${openMistakes}</span>` : ''}
            ${item.id === 'circle' ? `<span class="nav-badge">${state.index.students.length}</span>` : ''}
          </button>`).join('')}
      </div>`).join('');

    const foot = document.getElementById('sidebar-profile');
    foot.innerHTML = `
      <button class="profile-chip" data-action="go" data-view="circle" title="Switch or manage students">
        <span class="avatar">${V.esc(S.initials(stu.name))}</span>
        <span class="profile-meta">
          <strong>${V.esc(stu.name)}</strong>
          <span>${V.esc(state.data.trackName)}</span>
        </span>
        ${I('swap')}
      </button>`;
  }

  function renderTopbar() {
    const stu = activeStudent();
    const allItems = NAV.flatMap(g => g.items);
    const cur = allItems.find(i => i.id === state.view) || allItems[0];
    document.getElementById('topbar-title').textContent = cur.label;
    document.getElementById('topbar-sub').textContent = `${stu.name} · ${state.data.trackName}`;
    const themeBtn = document.getElementById('theme-toggle-btn');
    if (themeBtn) {
      themeBtn.textContent = state.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    }
  }

  function closeProfileMenu() {
    const menu = document.getElementById('ux-profile-menu');
    const btn = document.getElementById('ux-profile-menu-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function renderMain() {
    const main = document.getElementById('main-content');
    const ctx = {
      index: state.index,
      student: activeStudent(),
      data: state.data,
      theme: state.theme,
      selectedDate: state.selectedDate,
      subjectFilter: state.subjectFilter,
      testTab: state.testTab,
      mistakeFilter: state.mistakeFilter,
      settingsTab: state.settingsTab,
      range: state.range,
      testSubjectFilter: state.testSubjectFilter || 'all',
      testSort: state.testSort || 'newest',
      historyQuery: state.historyQuery,
      timer: state.timer
    };
    const fn = V[state.view] || V.overview;
    main.innerHTML = fn(ctx);
  }

  function render() {
    applyTheme();
    renderNav();
    renderTopbar();
    renderMain();
  }

  // Modal system
  function openModal(title, bodyHtml, footHtml, opts = {}) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal-dialog ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${V.esc(title)}">
          <div class="modal-head">
            <h2>${V.esc(title)}</h2>
            <button class="btn btn-ghost btn-icon btn-sm" data-action="close-modal" aria-label="Close modal">${I('x')}</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
        </div>
      </div>`;
  }

  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  function openLogSessionModal(presetDate, presetSub) {
    const d = presetDate || state.selectedDate || S.todayYMD();
    const activeSubs = state.data.subjects.filter(s => !s.archived);
    let lastSubId = '';
    try { lastSubId = localStorage.getItem('studyos.lastSubjectId') || ''; } catch (_) {}
    const validLast = activeSubs.some(s => s.id === lastSubId) ? lastSubId : '';
    const subId = presetSub || validLast || (activeSubs[0] && activeSubs[0].id) || '';
    openModal(
      'Log Study',
      `<form id="log-session-form" class="stack" style="gap:14px">
        <div class="field">
          <label for="ls-sub">Subject</label>
          <select id="ls-sub" name="subjectId" class="select" required>
            ${activeSubs.map(s => `<option value="${V.esc(s.id)}" ${s.id === subId ? 'selected' : ''}>${V.esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ls-min">Duration (mins)</label>
          <input id="ls-min" name="minutes" type="number" min="1" max="720" class="input mono" value="50" required>
          <div class="ux-preset-row">
            ${[25, 45, 60, 90, 120].map(m => `<button type="button" class="ux-preset-btn" data-action="preset-log-min" data-min="${m}">${m}m</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="ls-notes">Short Note (optional)</label>
          <input id="ls-notes" name="notes" class="input" placeholder="e.g. Revised formulas or solved PYQs">
        </div>
        <details class="ux-modal-details">
          <summary>+ Add chapter, questions &amp; details (optional)</summary>
          <div class="form-grid" style="margin-top:12px">
            <div class="field">
              <label for="ls-date">Study Date</label>
              <input id="ls-date" name="date" type="date" class="input" value="${V.esc(d)}" required>
            </div>
            <div class="field">
              <label for="ls-act">Study Type</label>
              <select id="ls-act" name="activity" class="select">
                ${['Lecture', 'Practice', 'Revision', 'Mock Review', 'Reading', 'Drawing'].map(a => `<option>${a}</option>`).join('')}
              </select>
            </div>
            <div class="field full">
              <label for="ls-ch">Chapter / Topic</label>
              <input id="ls-ch" name="chapter" class="input" placeholder="e.g. Definite Integration, Electrostatics">
            </div>
            <div class="field">
              <label for="ls-q">Questions Solved</label>
              <input id="ls-q" name="questions" type="number" min="0" class="input mono" value="0">
            </div>
            <div class="field">
              <label for="ls-c">Correct Answers</label>
              <input id="ls-c" name="correct" type="number" min="0" class="input mono" value="0">
            </div>
          </div>
        </details>
        <div style="text-align:right">
          <button type="button" class="btn btn-ghost btn-sm" id="ls-open-hub-btn" style="color:var(--accent);font-size:12px">Need chapter / lecture video details? Open Subject Hub →</button>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="log-session-form">Save Study</button>`
    );
    document.getElementById('ls-open-hub-btn')?.addEventListener('click', () => {
      const selSub = document.getElementById('ls-sub')?.value || subId;
      closeModal();
      window.StudySubjectHub?.open?.(selSub);
    });
    document.getElementById('log-session-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const min = Math.max(1, Number(fd.get('minutes')) || 0);
      const q = Math.max(0, Number(fd.get('questions')) || 0);
      const c = Math.max(0, Math.min(q, Number(fd.get('correct')) || 0));
      const date = fd.get('date') || S.todayYMD();
      const subjectId = fd.get('subjectId');
      try { if (subjectId) localStorage.setItem('studyos.lastSubjectId', String(subjectId)); } catch (_) {}
      state.data.sessions.push({
        id: S.uid(),
        date,
        subjectId,
        chapter: String(fd.get('chapter') || '').trim(),
        activity: String(fd.get('activity') || 'Study'),
        minutes: min,
        questions: q,
        correct: c,
        notes: String(fd.get('notes') || '').trim(),
        createdAt: Date.now()
      });
      const xpGain = Math.round(min * 0.45 + q * 2);
      state.data.xpLedger.push({ id: S.uid(), date, xp: xpGain, reason: `Session: ${min}m`, type: 'earn' });
      persist();
      closeModal();
      render();
      toast(`Saved ${S.hm(min)} session (+${xpGain} XP)`);
    });
  }

  function openAddSubjectModal() {
    openModal(
      'Add Subject',
      `<form id="add-sub-form" class="form-grid">
        <div class="field full">
          <label for="as-name">Subject name</label>
          <input id="as-name" name="name" class="input" placeholder="e.g. Organic Chemistry, Polity, Economics" required>
        </div>
        <div class="field">
          <label for="as-min">Daily target (min)</label>
          <input id="as-min" name="dailyMinutes" type="number" min="10" class="input mono" value="60">
        </div>
        <div class="field">
          <label for="as-q">Daily questions</label>
          <input id="as-q" name="dailyQuestions" type="number" min="0" class="input mono" value="15">
        </div>
        <div class="field full">
          <label for="as-color">Indicator color</label>
          <select id="as-color" name="color" class="select">
            ${T.SUBJECT_COLORS.map((hex, i) => `<option value="${hex}">Color ${i + 1} (${hex})</option>`).join('')}
          </select>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-sub-form">Add Subject</button>`
    );
    document.getElementById('add-sub-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.data.subjects.push({
        id: 'sub_' + S.uid(),
        name: String(fd.get('name')).trim(),
        color: fd.get('color') || '#1f4db8',
        dailyMinutes: Math.max(10, Number(fd.get('dailyMinutes')) || 60),
        dailyQuestions: Math.max(0, Number(fd.get('dailyQuestions')) || 0),
        archived: false
      });
      persist();
      closeModal();
      render();
      toast('Subject added');
    });
  }

  function openEditSubjectModal(subId) {
    const sub = state.data.subjects.find(s => s.id === subId);
    if (!sub) return;
    openModal(
      `Edit Subject — ${sub.name}`,
      `<form id="edit-sub-form" class="form-grid">
        <div class="field full">
          <label for="es-name">Subject Name</label>
          <input id="es-name" name="name" class="input" value="${V.esc(sub.name)}" required>
        </div>
        <div class="field">
          <label for="es-min">Daily Target (mins)</label>
          <input id="es-min" name="dailyMinutes" type="number" min="15" max="600" class="input mono" value="${Math.max(15, Number(sub.dailyMinutes) || 60)}" required>
          <div class="ux-preset-row">
            ${[30, 45, 60, 90, 120, 180].map(m => `<button type="button" class="ux-preset-btn" data-action="preset-sub-min" data-min="${m}">${m}m</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="es-q">Daily Questions</label>
          <input id="es-q" name="dailyQuestions" type="number" min="0" max="500" class="input mono" value="${Math.max(0, Number(sub.dailyQuestions) || 0)}">
        </div>
        <div class="field full">
          <label for="es-color">Indicator Color</label>
          <select id="es-color" name="color" class="select">
            ${T.SUBJECT_COLORS.map((hex, i) => `<option value="${hex}" ${sub.color === hex ? 'selected' : ''}>Color ${i + 1} (${hex})</option>`).join('')}
          </select>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="edit-sub-form">Save Target</button>`
    );
    document.getElementById('edit-sub-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const nextName = String(fd.get('name') || sub.name).trim();
      const nextMin = Math.max(5, Math.min(720, Math.round(Number(fd.get('dailyMinutes')) || 60)));
      const nextQ = Math.max(0, Math.min(500, Math.round(Number(fd.get('dailyQuestions')) || 0)));
      sub.name = nextName || sub.name;
      sub.dailyMinutes = nextMin;
      sub.dailyQuestions = nextQ;
      sub.color = fd.get('color') || sub.color;
      persist();
      closeModal();
      render();
      toast(`Updated ${sub.name} target to ${S.hm(nextMin)}`);
    });
  }

  function openAddChapterModal() {
    const activeSubs = state.data.subjects.filter(s => !s.archived);
    openModal(
      'Add Syllabus Chapter',
      `<form id="add-ch-form" class="form-grid">
        <div class="field full">
          <label for="ac-name">Chapter name</label>
          <input id="ac-name" name="name" class="input" placeholder="e.g. Rotational Motion" required>
        </div>
        <div class="field">
          <label for="ac-sub">Subject</label>
          <select id="ac-sub" name="subjectId" class="select">
            ${activeSubs.map(s => `<option value="${V.esc(s.id)}">${V.esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ac-status">Status</label>
          <select id="ac-status" name="status" class="select">
            <option>Not Started</option>
            <option selected>In Progress</option>
            <option>Revised</option>
            <option>Mastered</option>
          </select>
        </div>
        <div class="field">
          <label for="ac-conf">Confidence (1–5)</label>
          <input id="ac-conf" name="confidence" type="number" min="1" max="5" class="input mono" value="3">
        </div>
        <div class="field">
          <label for="ac-url">Resource link (optional)</label>
          <input id="ac-url" name="url" type="url" class="input" placeholder="https://…">
        </div>
        <div class="field full">
          <label for="ac-notes">Notes</label>
          <textarea id="ac-notes" name="notes" class="textarea" placeholder="Key formulas, PYQ observations, weak concepts"></textarea>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-ch-form">Add Chapter</button>`
    );
    document.getElementById('add-ch-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.data.chapters.push({
        id: S.uid(),
        subjectId: fd.get('subjectId'),
        name: String(fd.get('name')).trim(),
        status: fd.get('status') || 'In Progress',
        confidence: Math.min(5, Math.max(1, Number(fd.get('confidence')) || 3)),
        url: String(fd.get('url') || '').trim(),
        notes: String(fd.get('notes') || '').trim()
      });
      persist();
      closeModal();
      render();
      toast('Chapter added');
    });
  }

  function openAddTestModal() {
    const activeSubs = state.data.subjects.filter(s => !s.archived);
    openModal(
      'Add Test Report',
      `<form id="add-test-form" class="form-grid">
        <div class="field full">
          <label for="at-name">Test name</label>
          <input id="at-name" name="name" class="input" placeholder="e.g. Full Syllabus Mock 05" required>
        </div>
        <div class="field">
          <label for="at-date">Date</label>
          <input id="at-date" name="date" type="date" class="input" value="${S.todayYMD()}" required>
        </div>
        <div class="field">
          <label for="at-sub">Scope</label>
          <select id="at-sub" name="subjectId" class="select">
            <option value="all">Full Syllabus</option>
            ${activeSubs.map(s => `<option value="${V.esc(s.id)}">${V.esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="at-total">Total questions</label>
          <input id="at-total" name="totalQ" type="number" min="1" class="input mono" value="75" required>
        </div>
        <div class="field">
          <label for="at-min">Time taken (min)</label>
          <input id="at-min" name="minutes" type="number" min="1" class="input mono" value="150">
        </div>
        <div class="field">
          <label for="at-cor">Correct</label>
          <input id="at-cor" name="correct" type="number" min="0" class="input mono" value="0" required>
        </div>
        <div class="field">
          <label for="at-inc">Incorrect</label>
          <input id="at-inc" name="incorrect" type="number" min="0" class="input mono" value="0" required>
        </div>
        <div class="field full">
          <label for="at-notes">Takeaways / weak areas</label>
          <textarea id="at-notes" name="notes" class="textarea" placeholder="What cost marks in this test?"></textarea>
        </div>
      </form>
      <p style="font-size:12px;color:var(--text-muted);margin:10px 0 0">Score is auto-computed using your marking scheme (<span class="mono">+${state.data.marking.correct} / ${state.data.marking.incorrect}</span>).</p>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-test-form">Save Report</button>`
    );
    document.getElementById('add-test-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const totalQ = Math.max(1, Number(fd.get('totalQ')) || 1);
      const cor = Math.max(0, Number(fd.get('correct')) || 0);
      const inc = Math.max(0, Number(fd.get('incorrect')) || 0);
      const score = Number((cor * state.data.marking.correct + inc * state.data.marking.incorrect).toFixed(2));
      const maxScore = Number((totalQ * state.data.marking.correct).toFixed(2));
      state.data.tests.push({
        id: S.uid(),
        date: fd.get('date') || S.todayYMD(),
        name: String(fd.get('name')).trim(),
        subjectId: fd.get('subjectId') || 'all',
        totalQ,
        attempted: Math.min(totalQ, cor + inc),
        correct: cor,
        incorrect: inc,
        minutes: Number(fd.get('minutes')) || 0,
        score,
        maxScore,
        notes: String(fd.get('notes') || '').trim()
      });
      state.testTab = 'tests';
      persist();
      closeModal();
      render();
      toast(`Saved test (${score}/${maxScore})`);
    });
  }

  function openAddMistakeModal() {
    const activeSubs = state.data.subjects.filter(s => !s.archived);
    openModal(
      'Log Mistake',
      `<form id="add-mistake-form" class="form-grid">
        <div class="field">
          <label for="am-sub">Subject</label>
          <select id="am-sub" name="subjectId" class="select">
            ${activeSubs.map(s => `<option value="${V.esc(s.id)}">${V.esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="am-tag">Error type</label>
          <select id="am-tag" name="tag" class="select">
            <option>Conceptual</option>
            <option>Silly Mistake</option>
            <option>Time Pressure</option>
            <option>Unattempted</option>
          </select>
        </div>
        <div class="field full">
          <label for="am-prompt">What went wrong & what to remember</label>
          <textarea id="am-prompt" name="prompt" class="textarea" placeholder="Summarize the exact trap or missed concept so you never repeat it." required></textarea>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-mistake-form">Save to Notebook</button>`
    );
    document.getElementById('add-mistake-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.data.mistakes.unshift({
        id: S.uid(),
        date: S.todayYMD(),
        subjectId: fd.get('subjectId'),
        tag: fd.get('tag') || 'Conceptual',
        prompt: String(fd.get('prompt')).trim(),
        reviewed: false
      });
      state.testTab = 'mistakes';
      persist();
      closeModal();
      render();
      toast('Added to Mistake Notebook');
    });
  }

  function openAddHabitModal() {
    openModal(
      'Add Daily Habit',
      `<form id="add-habit-form" class="form-grid">
        <div class="field full">
          <label for="ah-name">Habit name</label>
          <input id="ah-name" name="name" class="input" placeholder="e.g. Editorial Reading, Anki Cards, French, Exercise" required>
        </div>
        <div class="field">
          <label for="ah-target">Daily target</label>
          <input id="ah-target" name="target" type="number" min="1" class="input mono" value="1" required>
        </div>
        <div class="field">
          <label for="ah-unit">Unit</label>
          <input id="ah-unit" name="unit" class="input" value="session" required>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-habit-form">Add Habit</button>`
    );
    document.getElementById('add-habit-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.data.habits.push({
        id: 'hab_' + S.uid(),
        name: String(fd.get('name')).trim(),
        target: Math.max(1, Number(fd.get('target')) || 1),
        unit: String(fd.get('unit')).trim() || 'session',
        logs: {}
      });
      persist();
      closeModal();
      render();
      toast('Habit added');
    });
  }

  function openAddMilestoneModal() {
    openModal(
      'Add Exam Milestone',
      `<form id="add-ms-form" class="form-grid">
        <div class="field full">
          <label for="ams-name">Milestone / Exam name</label>
          <input id="ams-name" name="name" class="input" placeholder="e.g. JEE Main Session 2, Prelims, Mock Series" required>
        </div>
        <div class="field full">
          <label for="ams-date">Exam date</label>
          <input id="ams-date" name="date" type="date" class="input" value="${S.addDays(S.todayYMD(), 30)}" required>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-ms-form">Add Milestone</button>`
    );
    document.getElementById('add-ms-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.data.milestones.push({
        id: S.uid(),
        name: String(fd.get('name')).trim(),
        date: fd.get('date'),
        completed: false
      });
      persist();
      closeModal();
      render();
      toast('Milestone added');
    });
  }

  function openEditMilestoneModal(id) {
    const ms = (state.data.milestones || []).find(m => m.id === id);
    if (!ms) return;
    openModal(
      'Edit Exam Milestone',
      `<form id="edit-ms-form" class="form-grid">
        <div class="field full">
          <label for="ems-name">Milestone / Exam name</label>
          <input id="ems-name" name="name" class="input" value="${esc(ms.name)}" required>
        </div>
        <div class="field full">
          <label for="ems-date">Exam date</label>
          <input id="ems-date" name="date" type="date" class="input" value="${esc(ms.date)}" required>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="edit-ms-form">Save Changes</button>`
    );
    document.getElementById('edit-ms-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      const date = String(fd.get('date') || '').trim();
      if (!name || !date) return;
      ms.name = name;
      ms.date = date;
      persist();
      closeModal();
      render();
      toast('Milestone updated');
    });
  }

  function openAddStudentModal() {
    let selectedTrack = 'jee_main_adv';
    const tracks = T.list();
    openModal(
      'Add New Student',
      `<form id="add-student-form" class="stack" style="gap:14px">
        <div class="form-grid">
          <div class="field">
            <label for="ns-name">Student name</label>
            <input id="ns-name" name="name" class="input" placeholder="e.g. Rohan Verma" required>
          </div>
          <div class="field">
            <label for="ns-year">Target year</label>
            <input id="ns-year" name="targetYear" class="input mono" value="2027">
          </div>
        </div>
        <div class="field">
          <label>Select exam track</label>
          <div class="track-grid" id="track-picker">
            ${tracks.map(tr => `
              <button type="button" class="track-option ${tr.id === selectedTrack ? 'selected' : ''}" data-track="${tr.id}">
                <strong>${V.esc(tr.name)}</strong>
                <span>${V.esc(tr.description)}</span>
              </button>`).join('')}
          </div>
        </div>
      </form>`,
      `<button class="btn" data-action="close-modal">Cancel</button>
       <button class="btn btn-primary" type="submit" form="add-student-form">Create Workspace</button>`,
      { wide: true }
    );
    document.querySelectorAll('#track-picker .track-option').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedTrack = btn.dataset.track;
        document.querySelectorAll('#track-picker .track-option').forEach(b => b.classList.toggle('selected', b === btn));
      });
    });
    document.getElementById('add-student-form').addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const cs = window.StudyCloudSync;
      const res = cs && cs.isActive()
        ? await cs.createWorkspace({ name: fd.get('name'), trackId: selectedTrack, targetYear: fd.get('targetYear') || '2027' })
        : S.addStudent({ name: fd.get('name'), trackId: selectedTrack, targetYear: fd.get('targetYear') || '2027' });
      state.index = res.idx;
      state.data = res.data;
      state.view = 'overview';
      closeModal();
      render();
      toast(`Created workspace for ${res.stu.name}`);
    });
  }

  // Timer helpers
  function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function playChime() {
    if (!getFocusCfg().sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.18;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.7);
      });
    } catch (_) {}
  }

  function toggleFocusFullscreen(forceOff = false) {
    const next = forceOff ? false : !document.body.classList.contains('focus-fullscreen');
    document.body.classList.toggle('focus-fullscreen', next);
    if (!next) {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          const p = document.exitFullscreen();
          if (p && p.catch) p.catch(() => {});
        }
      } catch (_) {}
    }
  }

  function updateClockDOM() {
    const el = document.getElementById('focus-clock');
    const arc = document.getElementById('focus-ring-arc');
    if (!el) return;
    const isPomo = state.timer.mode === 'pomodoro';
    const displaySec = isPomo
      ? Math.max(0, state.timer.targetSec - state.timer.elapsedSec)
      : state.timer.elapsedSec;
    el.textContent = formatClock(displaySec);
    el.classList.toggle('long', displaySec >= 3600);
    if (arc) {
      const r = 122, c = 2 * Math.PI * r;
      const progress = isPomo
        ? Math.min(1, state.timer.elapsedSec / Math.max(1, state.timer.targetSec))
        : Math.min(1, (state.timer.elapsedSec % 3600) / 3600);
      arc.setAttribute('stroke-dashoffset', (c * (1 - progress)).toFixed(2));
    }
  }

  function emitTimerSync(status) {
    const sub = state.data?.subjects?.find(s => s.id === state.timer.subjectId);
    window.dispatchEvent(new CustomEvent('studyos:timer-changed', {
      detail: {
        status,
        phase: state.timer.phase,
        subjectName: sub?.name || '',
        activity: state.timer.phase === 'break' ? 'Break' : 'Focus Block',
        accumulatedSec: Math.max(0, Number(state.timer.accumulatedSec) || 0),
        timerStartedAt: status === 'studying' || status === 'break' ? new Date(state.timer.lastResumedAtMs || Date.now()).toISOString() : null
      }
    }));
  }

  function syncElapsedFromClock() {
    if (state.timer.running && state.timer.lastResumedAtMs) {
      state.timer.elapsedSec = (Number(state.timer.accumulatedSec) || 0) +
        Math.max(0, Math.floor((Date.now() - state.timer.lastResumedAtMs) / 1000));
    }
  }

  let isApplyingRemoteTimer = false;
  let timerSyncSocketBound = false;
  let lastRemoteTimerPullMs = 0;

  function myDeviceId() {
    return window.StudyCloudSync?.getDeviceId?.() || 'local';
  }

  function pushActiveTimerToCloud() {
    if (isApplyingRemoteTimer) return;
    if (!window.StudyAPI?.updateActiveFocusTimer || !window.StudySession?.getUser?.()) return;
    const sub = state.data?.subjects?.find(s => s.id === state.timer.subjectId);
    const isRunning = Boolean(state.timer.running);
    const status = isRunning ? 'running' : (state.timer.elapsedSec > 0 ? 'paused' : 'idle');
    const startedAt = isRunning ? new Date(state.timer.lastResumedAtMs || Date.now()).toISOString() : null;
    const endsAt = (isRunning && state.timer.mode === 'pomodoro' && state.timer.targetSec > 0)
      ? new Date((state.timer.lastResumedAtMs || Date.now()) + Math.max(0, state.timer.targetSec - (Number(state.timer.accumulatedSec) || 0)) * 1000).toISOString()
      : null;

    if (status === 'running' && !state.timer.sessionKey) {
      state.timer.sessionKey = `ft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    } else if (status === 'idle') {
      state.timer.sessionKey = null;
    }

    window.StudyAPI.updateActiveFocusTimer({
      status,
      mode: state.timer.mode || 'pomodoro',
      phase: state.timer.phase || 'focus',
      round: Number(state.timer.round) || 1,
      subjectId: state.timer.subjectId || null,
      subjectName: sub?.name || '',
      activity: state.timer.phase === 'break' ? 'Break' : 'Focus Block',
      goalNote: String(state.timer.goalNote || '').trim(),
      targetSec: Math.max(60, Number(state.timer.targetSec) || 3000),
      elapsedSec: Math.max(0, Math.round(Number(isRunning ? state.timer.accumulatedSec : state.timer.elapsedSec) || 0)),
      startedAt,
      endsAt,
      sessionKey: state.timer.sessionKey || null,
      loggedLapMin: Math.max(0, Math.round(Number(state.timer.loggedLapMin) || 0)),
      lastLapElapsedMs: Math.max(0, Math.round(Number(state.timer.lastLapElapsedMs) || 0)),
      lapCount: Math.max(0, Math.round(Number(state.timer.lapCount) || 0)),
      deviceId: myDeviceId()
    }).catch(() => {});
  }

  function computeRemainingTimerMin(timerObj = state.timer, dataObj = state.data) {
    const totalElapsedMs = Math.max(0, (Number(timerObj?.elapsedSec) || 0) * 1000);
    const totalElapsedMin = Math.round(totalElapsedMs / 60000);
    const sk = timerObj?.sessionKey || '';
    let savedForKey = 0;
    if (sk && Array.isArray(dataObj?.sessions)) {
      const prefix = `timer:${sk}:`;
      for (const s of dataObj.sessions) {
        const cid = String(s.clientId || s.idempotencyKey || s.id || '');
        if (cid.startsWith(prefix)) {
          savedForKey += Math.max(0, Math.round(Number(s.minutes) || 0));
        }
      }
    }
    const alreadyLoggedMin = Math.max(Math.round(Number(timerObj?.loggedLapMin) || 0), savedForKey);
    const remainingMin = Math.max(0, totalElapsedMin - alreadyLoggedMin);
    return { totalElapsedMin, alreadyLoggedMin, remainingMin };
  }

  function recordTimerLap(mins, elapsedMsOverride = null) {
    const added = Math.max(0, Math.round(Number(mins) || 0));
    syncElapsedFromClock();
    const curElapsedMs = elapsedMsOverride != null
      ? Math.max(0, Math.round(Number(elapsedMsOverride) || 0))
      : Math.max(0, (Number(state.timer.elapsedSec) || 0) * 1000);
    if (!state.timer.sessionKey && (state.timer.running || state.timer.elapsedSec > 0)) {
      state.timer.sessionKey = `ft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }
    state.timer.loggedLapMin = Math.max(0, (Number(state.timer.loggedLapMin) || 0) + added);
    state.timer.lastLapElapsedMs = Math.max(Number(state.timer.lastLapElapsedMs) || 0, curElapsedMs);
    state.timer.lapCount = (Number(state.timer.lapCount) || 0) + 1;
    pushActiveTimerToCloud();
    return {
      sessionKey: state.timer.sessionKey,
      loggedLapMin: state.timer.loggedLapMin,
      lastLapElapsedMs: state.timer.lastLapElapsedMs,
      lapCount: state.timer.lapCount
    };
  }

  function applyRemoteFocusTimer(remote) {
    if (!remote || typeof remote !== 'object') return;
    if (remote.deviceId && remote.deviceId === myDeviceId()) return; // ignore our own echo

    isApplyingRemoteTimer = true;
    try {
      if (state.timer.intervalId) {
        clearInterval(state.timer.intervalId);
        state.timer.intervalId = null;
      }

      if (remote.mode) state.timer.mode = remote.mode;
      if (remote.phase) state.timer.phase = remote.phase;
      if (remote.round) state.timer.round = Math.max(1, Number(remote.round) || 1);
      if (remote.subjectId && state.data?.subjects?.some(s => s.id === remote.subjectId)) {
        state.timer.subjectId = remote.subjectId;
      }
      if (typeof remote.goalNote === 'string') state.timer.goalNote = remote.goalNote;
      if (remote.targetSec) state.timer.targetSec = Math.max(60, Number(remote.targetSec) || 3000);
      state.timer.sessionKey = remote.sessionKey || null;
      state.timer.loggedLapMin = Math.max(0, Math.round(Number(remote.loggedLapMin) || 0));
      state.timer.lastLapElapsedMs = Math.max(0, Math.round(Number(remote.lastLapElapsedMs) || 0));
      state.timer.lapCount = Math.max(0, Math.round(Number(remote.lapCount) || 0));

      if (remote.status === 'running' && remote.startedAt) {
        const startedMs = new Date(remote.startedAt).getTime();
        const baseAcc = Math.max(0, Number(remote.elapsedSec) || 0);
        state.timer.accumulatedSec = baseAcc;
        state.timer.lastResumedAtMs = Number.isNaN(startedMs) ? Date.now() : startedMs;
        state.timer.elapsedSec = baseAcc + Math.max(0, Math.floor((Date.now() - state.timer.lastResumedAtMs) / 1000));
        state.timer.running = true;
        if (window.StudyFocusBlocker?.syncWithTimer) window.StudyFocusBlocker.syncWithTimer(state.timer);
        state.timer.intervalId = setInterval(() => {
          syncElapsedFromClock();
          updateClockDOM();
          if (state.timer.mode === 'pomodoro' && state.timer.elapsedSec >= state.timer.targetSec) {
            completeCurrentPhase();
          }
        }, 1000);
      } else if (remote.status === 'paused') {
        state.timer.running = false;
        state.timer.lastResumedAtMs = null;
        state.timer.accumulatedSec = Math.max(0, Number(remote.elapsedSec) || 0);
        state.timer.elapsedSec = state.timer.accumulatedSec;
        if (window.StudyFocusBlocker?.syncWithTimer) window.StudyFocusBlocker.syncWithTimer(state.timer);
      } else {
        state.timer.running = false;
        state.timer.lastResumedAtMs = null;
        state.timer.accumulatedSec = 0;
        state.timer.elapsedSec = 0;
        state.timer.loggedLapMin = 0;
        state.timer.lastLapElapsedMs = 0;
        state.timer.lapCount = 0;
        if (window.StudyFocusBlocker?.syncWithTimer) window.StudyFocusBlocker.syncWithTimer(state.timer);
      }

      if (state.view === 'focus') renderMain();
      else updateClockDOM();
    } finally {
      isApplyingRemoteTimer = false;
    }
  }

  async function pullActiveFocusTimer(force = false) {
    if (!window.StudyAPI?.getActiveFocusTimer || !window.StudySession?.getUser?.()) return;
    const now = Date.now();
    if (!force && now - lastRemoteTimerPullMs < 2500) return;
    lastRemoteTimerPullMs = now;
    try {
      const res = await window.StudyAPI.getActiveFocusTimer();
      if (res?.timer) applyRemoteFocusTimer(res.timer);
    } catch (_) {}
  }

  function bindTimerCrossDeviceSync() {
    if (timerSyncSocketBound) return;
    timerSyncSocketBound = true;
    const rt = window.StudyRealtime;
    if (rt && typeof rt.on === 'function') {
      rt.on('focus:timer_sync', (p) => {
        if (p?.sourceDeviceId && p.sourceDeviceId === myDeviceId()) return;
        if (p?.timer) applyRemoteFocusTimer(p.timer);
      });
      rt.on('reconnect', () => pullActiveFocusTimer(true));
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pullActiveFocusTimer(false);
    });
    window.addEventListener('focus', () => pullActiveFocusTimer(false));
    window.addEventListener('online', () => pullActiveFocusTimer(true));
  }

  window.addEventListener('studyos:auth', (e) => {
    const d = e.detail || {};
    if (d.backendOnline && d.user) {
      bindTimerCrossDeviceSync();
      pullActiveFocusTimer(true);
    }
  });

  function stopTimer(silent = false) {
    if (state.timer.running) {
      syncElapsedFromClock();
      state.timer.accumulatedSec = state.timer.elapsedSec;
    }
    state.timer.running = false;
    state.timer.lastResumedAtMs = null;
    if (state.timer.intervalId) {
      clearInterval(state.timer.intervalId);
      state.timer.intervalId = null;
    }
    if (!silent) {
      emitTimerSync(state.timer.elapsedSec > 0 ? 'paused' : 'idle');
      if (window.StudyFocusBlocker?.syncWithTimer) window.StudyFocusBlocker.syncWithTimer(state.timer);
      pushActiveTimerToCloud();
    }
  }

  let isFinishingTimer = false;

  function resetTimerLapTracking() {
    state.timer.loggedLapMin = 0;
    state.timer.lastLapElapsedMs = 0;
    state.timer.lapCount = 0;
  }

  function startTimerInterval() {
    if (state.timer.intervalId) clearInterval(state.timer.intervalId);
    if ((Number(state.timer.elapsedSec) || 0) === 0) {
      resetTimerLapTracking();
    }
    state.timer.accumulatedSec = Math.max(0, Number(state.timer.elapsedSec) || 0);
    state.timer.lastResumedAtMs = Date.now();
    state.timer.running = true;
    emitTimerSync(state.timer.phase === 'break' ? 'break' : 'studying');
    if (window.StudyFocusBlocker?.syncWithTimer) window.StudyFocusBlocker.syncWithTimer(state.timer);
    pushActiveTimerToCloud();
    state.timer.intervalId = setInterval(() => {
      syncElapsedFromClock();
      updateClockDOM();
      if (state.timer.mode === 'pomodoro' && state.timer.elapsedSec >= state.timer.targetSec) {
        completeCurrentPhase();
      }
    }, 1000);
  }

  function logMinutes(mins, labelNote) {
    if (mins < 1) return 0;
    const date = S.todayYMD();
    // Deterministic id prevents double-logging the same completed timer block across two open devices
    const stableId = state.timer.sessionKey ? `timer:${state.timer.sessionKey}:final_r${state.timer.round}` : S.uid();
    if (state.data.sessions.some(s => s.id === stableId || s.clientId === stableId)) return 0;
    const newSession = {
      id: stableId,
      clientId: stableId,
      idempotencyKey: stableId,
      date,
      subjectId: state.timer.subjectId || (state.data.subjects[0] && state.data.subjects[0].id),
      chapter: (state.timer.goalNote || '').trim(),
      activity: 'Focus Block',
      minutes: mins,
      questions: 0,
      correct: 0,
      notes: labelNote || 'Logged from Focus Center',
      source: 'timer',
      createdAt: Date.now()
    };
    state.data.sessions.push(newSession);
    const xpGain = Math.round(mins * 0.5);
    state.data.xpLedger.push({ id: S.uid(), date, xp: xpGain, reason: `Focus block (${S.hm(mins)})`, type: 'earn' });
    state.timer.sessionKey = null;
    resetTimerLapTracking();
    persist();
    if (window.StudyCloudSync?.isActive?.() && window.StudyCloudSync?.syncSessionNow) {
      window.StudyCloudSync.syncSessionNow(newSession);
    }
    return xpGain;
  }

  function completeCurrentPhase(skipped = false) {
    if (isFinishingTimer) return;
    isFinishingTimer = true;
    try {
      const cfg = getFocusCfg();
      const wasFocus = state.timer.phase === 'focus';
      syncElapsedFromClock();
      const { totalElapsedMin, alreadyLoggedMin, remainingMin } = computeRemainingTimerMin(state.timer, state.data);
      stopTimer();
      if (!skipped) playChime();

      if (wasFocus) {
        if (!skipped) {
          if (remainingMin >= 1) {
            const note = alreadyLoggedMin > 0
              ? `Pomodoro Round ${state.timer.round} (remaining ${S.hm(remainingMin)} of ${S.hm(totalElapsedMin)})`
              : `Pomodoro Round ${state.timer.round}`;
            const xpGain = logMinutes(remainingMin, note);
            toast(alreadyLoggedMin > 0
              ? `✓ Timer finished · logged remaining ${S.hm(remainingMin)} (+${xpGain} XP) · ${S.hm(alreadyLoggedMin)} already via laps`
              : `Round ${state.timer.round} complete · logged ${S.hm(remainingMin)} (+${xpGain} XP)`);
          } else if (totalElapsedMin >= 1 && alreadyLoggedMin > 0) {
            state.timer.sessionKey = null;
            resetTimerLapTracking();
            toast(`✓ Timer finished · all ${S.hm(totalElapsedMin)} already logged via laps`);
          }
        }
        resetTimerLapTracking();
        if (cfg.breakMin > 0) {
          state.timer.phase = 'break';
          state.timer.targetSec = cfg.breakMin * 60;
          state.timer.elapsedSec = 0;
          if (skipped) toast(`Switched to ${S.hm(cfg.breakMin)} break`);
        } else {
          state.timer.round = state.timer.round < cfg.rounds ? state.timer.round + 1 : 1;
          state.timer.phase = 'focus';
          state.timer.targetSec = cfg.focusMin * 60;
          state.timer.elapsedSec = 0;
        }
      } else {
        const doneCycle = state.timer.round >= cfg.rounds;
        state.timer.round = doneCycle ? 1 : state.timer.round + 1;
        state.timer.phase = 'focus';
        state.timer.targetSec = cfg.focusMin * 60;
        state.timer.elapsedSec = 0;
        resetTimerLapTracking();
        toast(doneCycle ? 'Cycle complete! Ready for a fresh round.' : `Break over · starting Round ${state.timer.round}`);
      }

      if (!skipped && cfg.autoStart && !(wasFocus && cfg.breakMin === 0 && state.timer.round === 1)) {
        startTimerInterval();
      } else {
        pushActiveTimerToCloud();
      }
      render();
    } finally {
      isFinishingTimer = false;
    }
  }

  function saveTimerSession() {
    if (isFinishingTimer) return;
    if (state.timer.phase === 'break' && state.timer.mode === 'pomodoro') return;
    isFinishingTimer = true;
    try {
      syncElapsedFromClock();
      const { totalElapsedMin, alreadyLoggedMin, remainingMin } = computeRemainingTimerMin(state.timer, state.data);
      stopTimer();
      let xpGain = 0;
      if (remainingMin >= 1) {
        const note = alreadyLoggedMin > 0
          ? `Saved from Focus Center (remaining ${S.hm(remainingMin)} of ${S.hm(totalElapsedMin)})`
          : 'Saved from Focus Center';
        xpGain = logMinutes(remainingMin, note);
        toast(alreadyLoggedMin > 0
          ? `✓ Timer finished · logged remaining ${S.hm(remainingMin)} (+${xpGain} XP) · ${S.hm(alreadyLoggedMin)} already via laps`
          : `Logged ${S.hm(remainingMin)} focus block (+${xpGain} XP)`);
      } else if (totalElapsedMin >= 1 && alreadyLoggedMin > 0) {
        state.timer.sessionKey = null;
        resetTimerLapTracking();
        toast(`✓ Timer finished · all ${S.hm(totalElapsedMin)} already logged via laps`);
      } else {
        resetTimerLapTracking();
        toast('Timer stopped — under 1 min elapsed');
      }
      state.timer.elapsedSec = 0;
      state.timer.accumulatedSec = 0;
      state.timer.sessionKey = null;
      resetTimerLapTracking();
      pushActiveTimerToCloud();
      toggleFocusFullscreen(true);
      render();
    } finally {
      isFinishingTimer = false;
    }
  }

  // Report builder
  function buildReportText() {
    const stu = activeStudent();
    const today = S.todayYMD();
    const isAll = state.range === 0;
    const bounds = isAll ? S.getAllTimeBounds(state.data, today) : { from: S.addDays(today, -(Math.max(1, state.range) - 1)), to: today };
    const from = isAll ? null : bounds.from;
    const st = S.computeStats(state.data, from, today);
    const streak = S.computeStreak(state.data);
    const xp = S.xpBalance(state.data);
    const rangeTests = (state.data.tests || []).filter(t => (!from || t.date >= from) && t.date <= today);
    const lines = [
      `StudyOS Progress Report — ${stu.name}`,
      `Track: ${state.data.trackName} | Generated: ${S.formatDateLong(today)}`,
      `Range: ${isAll ? `All Time (${S.formatDateShort(bounds.from)} – ${S.formatDateShort(today)})` : (state.range === 1 ? 'Today' : `Last ${state.range} days`)}`,
      `Total Study Time: ${S.hm(st.minutes)} (${st.sessions.length} sessions, ${Object.keys(st.byDate).length} active days)`,
      `Questions: ${st.correct}/${st.questions} (${st.accuracy === null ? '—' : st.accuracy + '%'} accuracy)`,
      `Tests Recorded: ${rangeTests.length}`,
      `Lifetime XP: ${xp.lifetime} XP (Balance: ${xp.balance} XP)`,
      `Streak: ${streak.current}d (best ${streak.best}d)`,
      '',
      'By Subject:'
    ];
    state.data.subjects.forEach(sub => {
      const r = st.bySub[sub.id];
      const tCount = rangeTests.filter(t => t.subjectId === sub.id).length;
      if (!r && !tCount) return;
      const mins = r ? r.minutes : 0;
      const cor = r ? r.correct : 0;
      const qs = r ? r.questions : 0;
      lines.push(`- ${sub.name}: ${S.hm(mins)}, ${cor}/${qs} Qs${tCount ? `, ${tCount} test${tCount > 1 ? 's' : ''}` : ''}`);
    });
    if (rangeTests.length) {
      lines.push('', 'Test Reports:');
      [...rangeTests].sort((a, b) => (b.date || '').localeCompare(a.date || '')).forEach(t => {
        const sub = state.data.subjects.find(s => s.id === t.subjectId);
        const pct = t.maxScore > 0 ? Math.round((t.score / t.maxScore) * 100) + '%' : '—';
        lines.push(`- ${t.date} · ${t.name} (${sub ? sub.name : 'General'}): ${t.score}/${t.maxScore} (${pct})`);
      });
    }
    return lines.join('\n');
  }

  // Global event delegation
  document.addEventListener('click', e => {
    const insideProfileWrap = e.target.closest('.ux-profile-wrap');
    if (!insideProfileWrap) {
      closeProfileMenu();
    } else if (e.target.closest('.ux-menu-item') && !e.target.closest('[data-action="toggle-profile-menu"]')) {
      closeProfileMenu();
    }

    const target = e.target.closest('[data-action]');
    if (!target) return;
    const act = target.dataset.action;

    if (act === 'toggle-profile-menu') {
      const menu = document.getElementById('ux-profile-menu');
      const btn = document.getElementById('ux-profile-menu-btn');
      if (!menu) return;
      const opening = menu.hidden;
      menu.hidden = !opening;
      if (btn) btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      return;
    }
    if (act === 'set-settings-tab') {
      state.settingsTab = target.dataset.tab || 'profile';
      saveRoute();
      renderMain();
      return;
    }
    if (act === 'open-settings-tab') {
      state.settingsTab = target.dataset.tab || 'profile';
      state.view = 'settings';
      saveRoute();
      document.body.classList.remove('nav-open');
      if (state.view !== 'focus') document.body.classList.remove('focus-fullscreen');
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (act === 'replay-tutorial') {
      closeProfileMenu();
      window.StudyTutorial?.start?.(true);
      return;
    }
    if (act === 'hide-quickstart') {
      try { localStorage.setItem('studyos.hideQuickStart', '1'); } catch (_) {}
      renderMain();
      return;
    }
    if (act === 'show-quickstart') {
      try { localStorage.removeItem('studyos.hideQuickStart'); } catch (_) {}
      renderMain();
      return;
    }
    if (act === 'preset-log-min') {
      const input = document.getElementById('ls-min');
      if (input) input.value = String(Number(target.dataset.min) || 50);
      target.parentElement?.querySelectorAll('.ux-preset-btn').forEach(b => b.classList.toggle('active', b === target));
      return;
    }

    if (act === 'modal-backdrop') {
      if (e.target === target) closeModal();
      return;
    }
    if (act === 'close-modal') return closeModal();
    if (act === 'toggle-nav') { document.body.classList.toggle('nav-open'); return; }
    if (act === 'close-nav') { document.body.classList.remove('nav-open'); return; }

    if (act === 'go') {
      state.view = target.dataset.view;
      saveRoute();
      document.body.classList.remove('nav-open');
      closeProfileMenu();
      if (state.view !== 'focus') document.body.classList.remove('focus-fullscreen');
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (act === 'toggle-theme') {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      render();
      return;
    }
    if (act === 'set-theme') {
      state.theme = target.dataset.theme;
      render();
      return;
    }
    if (act === 'open-log-session') return openLogSessionModal(target.dataset.date, target.dataset.subject);
    if (act === 'open-add-subject') return openAddSubjectModal();
    if (act === 'edit-subject') return openEditSubjectModal(target.dataset.id);
    if (act === 'preset-sub-min') {
      const inp = document.getElementById('es-min');
      if (inp) inp.value = String(Number(target.dataset.min) || 60);
      target.parentElement?.querySelectorAll('.ux-preset-btn').forEach(b => b.classList.toggle('active', b === target));
      return;
    }
    if (act === 'start-focus-subject') {
      const sid = target.dataset.subject;
      if (sid) state.timer.subjectId = sid;
      state.view = 'focus';
      document.body.classList.remove('nav-open');
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (act === 'open-add-chapter') return openAddChapterModal();
    if (act === 'open-add-test') return openAddTestModal();
    if (act === 'open-add-mistake') return openAddMistakeModal();
    if (act === 'open-add-habit') return openAddHabitModal();
    if (act === 'open-add-milestone') return openAddMilestoneModal();
    if (act === 'open-add-student') return openAddStudentModal();

    if (act === 'toggle-complete') {
      const date = target.dataset.date;
      const subId = target.dataset.subject;
      if (!state.data.completions[date]) state.data.completions[date] = {};
      state.data.completions[date][subId] = !state.data.completions[date][subId];
      persist();
      render();
      return;
    }
    if (act === 'shift-date') {
      state.selectedDate = S.addDays(state.selectedDate, Number(target.dataset.delta) || 0);
      render();
      return;
    }
    if (act === 'set-date-today') { state.selectedDate = S.todayYMD(); render(); return; }
    if (act === 'delete-session') {
      state.data.sessions = state.data.sessions.filter(s => s.id !== target.dataset.id);
      persist(); render(); toast('Session removed'); return;
    }
    if (act === 'filter-subject') { state.subjectFilter = target.dataset.id; render(); return; }
    if (act === 'toggle-archive-subject') {
      const sub = state.data.subjects.find(s => s.id === target.dataset.id);
      if (sub) { sub.archived = !sub.archived; persist(); render(); toast(sub.archived ? 'Subject archived' : 'Subject restored'); }
      return;
    }
    if (act === 'delete-chapter') {
      state.data.chapters = state.data.chapters.filter(c => c.id !== target.dataset.id);
      persist(); render(); toast('Chapter removed'); return;
    }
    if (act === 'set-test-tab') { state.testTab = target.dataset.tab; render(); return; }
    if (act === 'filter-mistakes') { state.mistakeFilter = target.dataset.filter; render(); return; }
    if (act === 'delete-test') {
      state.data.tests = state.data.tests.filter(t => t.id !== target.dataset.id);
      persist(); render(); toast('Test report removed'); return;
    }
    if (act === 'toggle-mistake') {
      const m = state.data.mistakes.find(x => x.id === target.dataset.id);
      if (m) { m.reviewed = !m.reviewed; persist(); render(); }
      return;
    }
    if (act === 'delete-mistake') {
      state.data.mistakes = state.data.mistakes.filter(x => x.id !== target.dataset.id);
      persist(); render(); toast('Mistake removed'); return;
    }
    if (act === 'set-range') { state.range = Number(target.dataset.range); render(); return; }
    if (act === 'set-test-sub') { state.testSubjectFilter = target.dataset.sub || 'all'; render(); return; }
    if (act === 'set-test-sort') { state.testSort = target.dataset.sort || 'newest'; render(); return; }
    if (act === 'copy-report') {
      const txt = buildReportText();
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => toast('Progress report copied'));
      return;
    }
    if (act === 'print-report') { window.print(); return; }
    if (act === 'toggle-habit') {
      const h = state.data.habits.find(x => x.id === target.dataset.id);
      const t = S.todayYMD();
      if (h) {
        h.logs = h.logs || {};
        h.logs[t] = (h.logs[t] || 0) >= h.target ? 0 : h.target;
        persist(); render();
      }
      return;
    }
    if (act === 'delete-habit') {
      const h = state.data.habits.find(x => x.id === target.dataset.id);
      if (!h) return;
      if (!confirm(`Delete habit "${h.name}"? Your study history and XP will NOT be deleted.`)) return;
      state.data.habits = state.data.habits.filter(x => x.id !== target.dataset.id);
      persist(); render(); toast(`Habit "${h.name}" removed`); return;
    }
    if (act === 'buy-freeze') {
      const bal = S.xpBalance(state.data).balance;
      if (bal < 1000) return toast('Not enough XP');
      state.data.shop.freezes += 1;
      state.data.xpLedger.push({ id: S.uid(), date: S.todayYMD(), xp: -1000, reason: 'Purchased Streak Freeze', type: 'spend' });
      persist(); render(); toast('Streak Freeze added'); return;
    }
    if (act === 'buy-holiday') {
      const bal = S.xpBalance(state.data).balance;
      if (bal < 600) return toast('Not enough XP');
      const t = S.todayYMD();
      if (!state.data.shop.holidays.includes(t)) state.data.shop.holidays.push(t);
      state.data.xpLedger.push({ id: S.uid(), date: t, xp: -600, reason: 'Holiday Pass (today)', type: 'spend' });
      persist(); render(); toast('Holiday Pass activated for today'); return;
    }
    if (act === 'switch-student') {
      stopTimer();
      const cs = window.StudyCloudSync;
      if (cs && cs.isActive()) {
        cs.loadWorkspace(target.dataset.id).then(d => {
          state.index = cs.getIndex();
          if (d) state.data = d;
          loadCurrent();
          state.view = 'overview';
          render();
          toast(`Switched to ${activeStudent().name}`);
        });
        return;
      }
      state.index = S.setActiveStudent(target.dataset.id);
      loadCurrent();
      state.view = 'overview';
      render();
      toast(`Switched to ${activeStudent().name}`);
      return;
    }
    if (act === 'delete-student') {
      const cs = window.StudyCloudSync;
      if (cs && cs.isActive()) {
        cs.deleteWorkspace(target.dataset.id).then(res => {
          state.index = res;
          return cs.loadWorkspace(res.activeId);
        }).then(d => {
          if (d) state.data = d;
          loadCurrent();
          render();
          toast('Student workspace removed');
        }).catch(err => toast(err.message));
        return;
      }
      const res = S.deleteStudent(target.dataset.id);
      if (!res) return toast('Keep at least one student workspace');
      state.index = res;
      loadCurrent();
      render();
      toast('Student workspace removed');
      return;
    }
    if (act === 'edit-milestone') return openEditMilestoneModal(target.dataset.id);
    if (act === 'toggle-milestone') {
      const ms = state.data.milestones.find(m => m.id === target.dataset.id);
      if (ms) { ms.completed = !ms.completed; persist(); render(); toast(ms.completed ? 'Milestone marked complete' : 'Milestone reopened'); }
      return;
    }
    if (act === 'delete-milestone') {
      state.data.milestones = state.data.milestones.filter(m => m.id !== target.dataset.id);
      persist(); render(); toast('Milestone deleted'); return;
    }
    if (act === 'toggle-gamification') {
      state.data.gamification = !state.data.gamification;
      persist(); render(); return;
    }
    if (act === 'export-data') {
      const stu = activeStudent();
      const blob = new Blob([JSON.stringify({ version: 2, student: stu, data: state.data }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `studyos-${stu.name.toLowerCase().replace(/\s+/g, '-')}-${S.todayYMD()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Exported student JSON');
      return;
    }
    if (act === 'reset-student-data') {
      if (!confirm('Reset all sessions, tests, and chapters for this student?')) return;
      state.data = S.createEmptyStudentData(state.data.trackId, { dailyGoalHours: state.data.dailyGoalHours });
      persist(); render(); toast('Student data reset'); return;
    }
    // Timer controls
    if (act === 'toggle-fullscreen') {
      toggleFocusFullscreen();
      return;
    }
    if (act === 'timer-toggle-sound') {
      const cfg = getFocusCfg();
      state.data.focusConfig = { ...cfg, sound: !cfg.sound };
      persist();
      render();
      toast(state.data.focusConfig.sound ? 'Timer chime enabled' : 'Timer chime muted');
      return;
    }
    if (act === 'timer-mode') {
      stopTimer();
      state.timer.mode = target.dataset.mode;
      state.timer.phase = 'focus';
      state.timer.round = 1;
      state.timer.elapsedSec = 0;
      state.timer.targetSec = getFocusCfg().focusMin * 60;
      render();
      return;
    }
    if (act === 'timer-preset') {
      stopTimer();
      const focusMin = Math.max(1, Number(target.dataset.focus) || 50);
      const breakMin = Math.max(0, Number(target.dataset.break) || 10);
      const rounds = Math.max(1, Math.min(12, Number(target.dataset.rounds) || 3));
      const cfg = getFocusCfg();
      state.data.focusConfig = { ...cfg, focusMin, breakMin, rounds };
      state.timer.mode = 'pomodoro';
      state.timer.phase = 'focus';
      state.timer.round = 1;
      state.timer.targetSec = focusMin * 60;
      state.timer.elapsedSec = 0;
      persist();
      render();
      toast(`Preset applied: ${S.hm(focusMin)} focus / ${S.hm(breakMin)} break`);
      return;
    }
    if (act === 'timer-skip') {
      completeCurrentPhase(true);
      return;
    }
    if (act === 'timer-toggle') {
      if (state.timer.running) {
        stopTimer();
      } else {
        startTimerInterval();
      }
      render();
      return;
    }
    if (act === 'timer-log') return saveTimerSession();
    if (act === 'timer-reset') {
      stopTimer();
      const cfg = getFocusCfg();
      state.timer.elapsedSec = 0;
      if (state.timer.mode === 'pomodoro') {
        state.timer.targetSec = (state.timer.phase === 'break' ? cfg.breakMin : cfg.focusMin) * 60;
      }
      render();
      return;
    }
  });

  document.addEventListener('submit', e => {
    if (e.target && e.target.id === 'pomo-config-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fH = Math.max(0, Math.min(12, Number(fd.get('focusH')) || 0));
      const fM = Math.max(0, Math.min(59, Number(fd.get('focusM')) || 0));
      const bH = Math.max(0, Math.min(6, Number(fd.get('breakH')) || 0));
      const bM = Math.max(0, Math.min(59, Number(fd.get('breakM')) || 0));
      const focusMin = Math.max(1, fH * 60 + fM);
      const breakMin = Math.max(0, bH * 60 + bM);
      const rounds = Math.max(1, Math.min(12, Number(fd.get('rounds')) || 1));
      const autoStart = !!fd.get('autoStart');
      const sound = !!fd.get('sound');

      stopTimer();
      state.data.focusConfig = { focusMin, breakMin, rounds, autoStart, sound };
      state.timer.mode = 'pomodoro';
      state.timer.phase = 'focus';
      state.timer.round = 1;
      state.timer.elapsedSec = 0;
      state.timer.targetSec = focusMin * 60;
      persist();
      render();
      toast(`Saved custom timer: ${S.hm(focusMin)} focus · ${breakMin ? S.hm(breakMin) + ' break' : 'no break'}`);
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    const act = t.dataset && t.dataset.action;
    if (!act) return;
    if (act === 'set-date') { state.selectedDate = t.value || S.todayYMD(); render(); }
    if (act === 'chapter-status') {
      const ch = state.data.chapters.find(c => c.id === t.dataset.id);
      if (ch) { ch.status = t.value; persist(); toast('Status updated'); render(); }
    }
    if (act === 'timer-subject') { state.timer.subjectId = t.value; render(); }
    if (act === 'update-student-name') {
      const cs = window.StudyCloudSync;
      if (cs && cs.isActive()) {
        cs.renameWorkspace(activeStudent().id, t.value, null).then(idx => { state.index = idx; renderNav(); renderTopbar(); toast('Name updated'); });
      } else {
        state.index = S.renameStudent(activeStudent().id, t.value, null);
        renderNav(); renderTopbar(); toast('Name updated');
      }
    }
    if (act === 'update-student-year') {
      const cs = window.StudyCloudSync;
      if (cs && cs.isActive()) {
        cs.renameWorkspace(activeStudent().id, null, t.value).then(idx => { state.index = idx; toast('Target year updated'); });
      } else {
        state.index = S.renameStudent(activeStudent().id, null, t.value);
        toast('Target year updated');
      }
    }
    if (act === 'update-daily-goal') {
      state.data.dailyGoalHours = Math.max(0.5, Math.min(18, Number(t.value) || 6));
      persist(); toast('Daily goal updated');
    }
    if (act === 'update-subject-target') {
      const sub = state.data.subjects.find(s => s.id === t.dataset.id);
      if (sub) {
        sub.dailyMinutes = Math.max(15, Math.min(600, Math.round(Number(t.value) || 60)));
        persist();
        toast(`${sub.name} target set to ${S.hm(sub.dailyMinutes)}`);
      }
    }
    if (act === 'update-mark-correct') { state.data.marking.correct = Number(t.value) || 1; persist(); }
    if (act === 'update-mark-incorrect') { state.data.marking.incorrect = Number(t.value) || 0; persist(); }
    if (act === 'import-data') {
      const file = t.files && t.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (parsed && parsed.version === 2 && parsed.data) {
            state.data = S.normalizeData(parsed.data);
            persist(); render(); toast('Imported StudyOS v2 backup');
          } else {
            const res = S.importLegacyV1(parsed, state.data);
            state.data = res.data;
            persist(); render(); toast(`Imported v1 backup (${res.importedSessions} sessions, ${res.importedTests} tests)`);
          }
        } catch (err) {
          toast('Invalid JSON backup file');
        }
      };
      reader.readAsText(file);
    }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.action === 'history-search') {
      state.historyQuery = t.value;
      const pos = t.selectionStart;
      renderMain();
      const el = document.querySelector('[data-action="history-search"]');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    }
    if (t.dataset && t.dataset.action === 'timer-goal-note') {
      state.timer.goalNote = t.value;
      const lbl = document.getElementById('focus-sub-label');
      if (lbl) lbl.textContent = t.value.trim() || (state.timer.running ? 'Focusing' : state.timer.elapsedSec > 0 ? 'Paused' : 'Ready to begin');
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeModal();
      closeProfileMenu();
      toggleFocusFullscreen(true);
      document.body.classList.remove('nav-open');
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target && e.target.isContentEditable);
    if (state.view === 'focus' && !typing && !document.getElementById('modal-root').innerHTML) {
      if (e.code === 'Space') {
        e.preventDefault();
        if (state.timer.running) stopTimer();
        else startTimerInterval();
        render();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFocusFullscreen();
      }
    }
  });

  window.StudyApp = {
    setCloudMode: (enabled, cloudIndex, cloudData) => {
      if (enabled && cloudIndex && cloudData) {
        state.index = cloudIndex;
        state.data = cloudData;
        loadCurrent();
        render();
      } else {
        state.index = S.loadIndex();
        loadCurrent();
        render();
      }
    },
    applyCloudState: (cloudIndex, cloudData) => {
      if (cloudIndex) state.index = cloudIndex;
      if (cloudData) state.data = cloudData;
      render();
    },
    getData: () => state.data,
    getIndex: () => state.index,
    getView: () => state.view,
    getTimer: () => state.timer,
    recordTimerLap: (mins, elapsedMs) => recordTimerLap(mins, elapsedMs),
    computeRemainingTimerMin: (timerObj, dataObj) => computeRemainingTimerMin(timerObj, dataObj),
    pushActiveTimerToCloud: () => pushActiveTimerToCloud(),
    save: () => save(),
    toast: (msg, type) => toast(msg, type),
    render: () => render()
  };

  // Boot
  loadCurrent();
  render();
})();
