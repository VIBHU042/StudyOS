// View renderers for StudyOS v2 — Clean, focused, zero clutter
window.StudyViews = (function () {
  const I = window.StudyIcons.svg;
  const S = window.StudyStore;
  const C = window.StudyCharts;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getSub(data, id) {
    if (id === 'all') return { id: 'all', name: 'Full Syllabus', color: '#475569' };
    return data.subjects.find(s => s.id === id) || { id, name: id || 'General', color: '#6b7280' };
  }

  function nextMilestone(data) {
    const upcoming = (data.milestones || [])
      .filter(m => !m.completed && m.date)
      .sort((a, b) => a.date.localeCompare(b.date));
    return upcoming[0] || null;
  }

  function milestoneStrip(data) {
    const ms = nextMilestone(data);
    if (!ms) {
      const hasAny = (data.milestones || []).length > 0;
      return `
        <div class="milestone-strip">
          <div class="milestone-info">
            <div class="milestone-days"><strong>—</strong><span>Set</span></div>
            <div>
              <div style="font-weight:600;font-size:14px">${hasAny ? 'All milestones completed' : 'No milestones set'}</div>
              <div style="font-size:12.5px;color:var(--text-muted)">${hasAny ? 'Add your next exam or target date in Settings.' : 'Add custom exam dates, boards, or mock series in Settings.'}</div>
            </div>
          </div>
          <button class="btn btn-sm ${hasAny ? '' : 'btn-primary'}" data-action="go" data-view="settings">${hasAny ? `${I('settings')} Manage Milestones` : `${I('plus')} Add Milestone`}</button>
        </div>`;
    }
    const dLeft = S.daysUntil(ms.date);
    const label = dLeft < 0 ? 'Past' : dLeft === 0 ? 'Today' : dLeft === 1 ? 'Day' : 'Days';
    const displayNum = dLeft < 0 ? `${Math.abs(dLeft)}` : `${dLeft}`;
    const others = (data.milestones || []).filter(m => m.id !== ms.id).slice(0, 2);

    return `
      <div class="milestone-strip">
        <div class="milestone-info">
          <div class="milestone-days">
            <strong>${displayNum}</strong>
            <span>${label}</span>
          </div>
          <div>
            <div style="font-weight:600;font-size:14px">${esc(ms.name)}</div>
            <div style="font-size:12.5px;color:var(--text-muted)">${S.formatDateShort(ms.date)} · ${esc(data.trackName)}</div>
          </div>
        </div>
        <div class="milestone-pills">
          ${others.map(o => {
            const od = S.daysUntil(o.date);
            return `<span class="badge ${o.completed ? 'badge-ok' : ''}">${esc(o.name)} · ${o.completed ? 'Done' : (od < 0 ? `${Math.abs(od)}d ago` : `${od}d`)}</span>`;
          }).join('')}
          <button class="btn btn-sm" data-action="toggle-milestone" data-id="${esc(ms.id)}">${I('check')} Mark Done</button>
        </div>
      </div>`;
  }

  // 1. Overview
  function overview(ctx) {
    const { student, data } = ctx;
    const today = S.todayYMD();
    const activeSubs = data.subjects.filter(s => !s.archived);
    const todayStats = S.computeStats(data, today, today);
    const weekStart = S.addDays(today, -6);
    const weekStats = S.computeStats(data, weekStart, today);
    const streak = S.computeStreak(data);
    const pct = S.completionPct(data, today);
    const goalMin = (data.dailyGoalHours || 6) * 60;
    const goalPct = Math.min(100, Math.round((todayStats.minutes / Math.max(1, goalMin)) * 100));
    const xp = S.xpBalance(data);

    const weekBars = [];
    for (let i = 6; i >= 0; i--) {
      const d = S.addDays(today, -i);
      const mins = (weekStats.byDate[d] && weekStats.byDate[d].minutes) || 0;
      const hrs = Number((mins / 60).toFixed(1));
      const dt = new Date(d + 'T00:00:00');
      weekBars.push({
        label: dt.toLocaleDateString('en-IN', { weekday: 'short' }),
        value: hrs,
        highlight: mins >= goalMin,
        title: `${S.formatDateShort(d)}: ${S.hm(mins)}`
      });
    }

    const doneMap = data.completions[today] || {};
    const loggedSet = new Set(todayStats.sessions.map(s => s.subjectId));
    const recent = [...data.sessions].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5);
    const firstName = student.name.split(/\s+/)[0] || 'there';
    const nextMs = nextMilestone(data);
    const hideQuickStart = (() => { try { return localStorage.getItem('studyos.hideQuickStart') === '1'; } catch (_) { return false; } })();

    return `
      <div class="stack ux-page-stack">
        <section class="ux-hero">
          <div class="ux-hero-top">
            <div>
              <h1 class="ux-hero-title">Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc(firstName)}</h1>
              <p class="ux-hero-sub">${S.formatDateLong(today)} · ${esc(data.trackName)}</p>
            </div>
            <div class="ux-hero-badges">
              <span class="ux-pill-stat">${I('flame')} ${streak.current}d streak</span>
              <button type="button" class="ux-pill-stat clickable" data-action="open-settings-tab" data-tab="milestones" title="Manage Exam Milestones">
                ${nextMs ? `${esc(nextMs.name)}: ${S.daysUntil(nextMs.date)}d` : '+ Set exam date'}
              </button>
            </div>
          </div>

          <div class="ux-goal-bar-wrap">
            <div class="between" style="font-size:12.5px;margin-bottom:6px">
              <span><strong>${S.hm(todayStats.minutes)}</strong> studied today</span>
              <span style="color:var(--text-muted)">${goalPct}% of ${data.dailyGoalHours}h goal</span>
            </div>
            <div class="progress ${goalPct >= 100 ? 'ok' : ''}" style="height:8px">
              <span style="width:${goalPct}%"></span>
            </div>
          </div>

          <div class="ux-hero-actions">
            <button class="btn btn-primary" data-action="go" data-view="focus">${I('timer')} Start Focus</button>
            <button class="btn" data-action="open-log-session">${I('plus')} Log Study</button>
          </div>
        </section>

        ${(() => {
          const fb = window.StudyFocusBlocker;
          if (!fb || !fb.getConfig) return '';
          const cfg = fb.getConfig();
          const activeNow = fb.isActive && fb.isActive();
          const label = activeNow ? 'Focus Shield: ACTIVE' : (cfg.enabled ? 'Focus Shield: ON' : 'Focus Shield: OFF');
          const subText = activeNow ? 'Distracting apps & sites are blocked' : (cfg.enabled ? 'Auto-blocks when Focus Timer starts' : 'Tap to set up app & site blocking');
          return `
            <button type="button" class="card regain-shield-strip" data-action="open-settings-tab" data-tab="blocker">
              <span class="row" style="gap:10px;min-width:0">
                <span class="regain-shield-dot ${activeNow ? 'active' : (cfg.enabled ? 'armed' : '')}"></span>
                <span style="text-align:left;min-width:0">
                  <strong style="display:block;font-size:13.5px">${label}</strong>
                  <small style="color:var(--text-muted);font-size:12px">${subText}</small>
                </span>
              </span>
              <span class="badge ${activeNow || cfg.enabled ? 'badge-ok' : ''}">${activeNow ? 'Shielded' : (cfg.enabled ? 'Armed' : 'Setup →')}</span>
            </button>`;
        })()}

        ${window.StudyFocusOnboarding?.renderDashboardCardHtml?.(todayStats.minutes) || ''}

        ${!hideQuickStart ? `
          <section class="ux-quickstart" aria-label="Quick start guide">
            <div class="between" style="gap:8px;margin-bottom:10px">
              <strong>Quick Start · 3 easy steps</strong>
              <button type="button" class="btn btn-ghost btn-sm" data-action="hide-quickstart">Hide guide</button>
            </div>
            <div class="ux-qs-grid">
              <button type="button" class="ux-qs-step" data-action="open-settings-tab" data-tab="milestones">
                <span class="ux-qs-num">1</span>
                <span><strong>Set your target exam date</strong><small>Track countdowns cleanly</small></span>
              </button>
              <button type="button" class="ux-qs-step" data-action="go" data-view="focus">
                <span class="ux-qs-num">2</span>
                <span><strong>Start Focus or log study</strong><small>Auto-updates today &amp; streak</small></span>
              </button>
              <button type="button" class="ux-qs-step" data-social="open" data-view="rooms">
                <span class="ux-qs-num">3</span>
                <span><strong>Join a Study Room</strong><small>Study live with friends</small></span>
              </button>
            </div>
          </section>` : ''}

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Today's Subjects</h2>
              <p class="card-subtitle">${activeSubs.filter(s => doneMap[s.id] || loggedSet.has(s.id)).length} of ${activeSubs.length} studied today</p>
            </div>
            <button class="btn btn-sm" data-action="go" data-view="planner">Full Planner →</button>
          </div>
          <div class="list">
            ${activeSubs.length === 0 ? `
              <div class="empty-state" style="padding:20px;text-align:center">
                <p style="margin:0 0 8px">No subjects added yet.</p>
                <button class="btn btn-sm btn-primary" data-action="go" data-view="subjects">Add Subjects</button>
              </div>` : activeSubs.map(sub => {
              const subMin = (todayStats.bySub[sub.id] && todayStats.bySub[sub.id].minutes) || 0;
              const subPct = Math.min(100, Math.round((subMin / Math.max(1, sub.dailyMinutes)) * 100));
              const done = !!doneMap[sub.id] || subPct >= 100;
              return `
                <div class="list-item">
                  <div class="list-item-main">
                    <button class="check-btn ${done ? 'done' : ''}" data-action="toggle-complete" data-date="${today}" data-subject="${esc(sub.id)}" aria-label="Mark ${esc(sub.name)} complete">
                      ${done ? I('check') : ''}
                    </button>
                    <span class="subject-dot" style="background:${esc(sub.color)}"></span>
                    <div style="min-width:0;flex:1;cursor:pointer" data-sh="open-hub" data-subid="${esc(sub.id)}" title="Open ${esc(sub.name)} Study Hub (chapters, video progress &amp; practice)">
                      <div class="row" style="gap:4px">
                        <span class="item-title ${done ? 'done' : ''}" style="text-decoration:none">${esc(sub.name)}</span>
                        <button type="button" class="btn btn-ghost btn-icon btn-sm" style="width:24px;height:24px;padding:2px" data-action="edit-subject" data-id="${esc(sub.id)}" title="Edit daily target" aria-label="Edit ${esc(sub.name)} target" onclick="event.stopPropagation()">${I('edit')}</button>
                      </div>
                      <div class="item-meta mono">${S.hm(subMin)} / ${S.hm(sub.dailyMinutes)} target · <span style="color:var(--accent)">Log details →</span></div>
                      <div class="progress ${subPct >= 100 ? 'ok' : ''}" style="margin-top:6px;max-width:260px">
                        <span style="width:${subPct}%"></span>
                      </div>
                    </div>
                  </div>
                  <div class="row" style="gap:6px">
                    <button class="btn btn-sm" data-action="start-focus-subject" data-subject="${esc(sub.id)}" title="Start Focus Timer">${I('play')} Start</button>
                    <button class="btn btn-sm" data-action="open-log-session" data-subject="${esc(sub.id)}">${I('plus')} Log</button>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>

        <details class="card ux-details">
          <summary class="ux-details-sum">
            <span><strong>Weekly Stats &amp; Recent Sessions</strong><small>${S.hm(weekStats.minutes)} last 7 days · ${weekStats.accuracy === null ? 'No questions yet' : `${weekStats.accuracy}% accuracy`}${data.gamification ? ` · ${xp.balance.toLocaleString('en-IN')} XP` : ''}</small></span>
            <span class="ux-details-chev">▾</span>
          </summary>
          <div class="stack" style="gap:16px;padding-top:14px">
            <div class="grid-2">
              <div class="card" style="padding:14px">
                <div class="between" style="margin-bottom:8px">
                  <strong style="font-size:13.5px">Last 7 Days</strong>
                  <button class="btn btn-ghost btn-sm" data-action="go" data-view="analytics">Full Analytics →</button>
                </div>
                ${C.barChart(weekBars, { unit: 'h', minMax: data.dailyGoalHours || 4, height: 150, width: 420 })}
              </div>
              <div class="card" style="padding:14px">
                <div class="between" style="margin-bottom:8px">
                  <strong style="font-size:13.5px">Daily Checklist</strong>
                  ${C.progressRing(pct, 76, 6)}
                </div>
                <div style="font-size:12.5px;color:var(--text-muted)">Best streak: <strong>${streak.best} days</strong>${data.shop.freezes > 0 ? ` · ${data.shop.freezes} freeze available` : ''}</div>
              </div>
            </div>

            <div>
              <div class="between" style="margin-bottom:8px">
                <strong style="font-size:13.5px">Recent Sessions</strong>
                <button class="btn btn-ghost btn-sm" data-action="go" data-view="history">View History →</button>
              </div>
              ${recent.length ? `
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr><th>Date</th><th>Subject</th><th>Activity</th><th class="num">Duration</th><th class="num">Questions</th></tr>
                    </thead>
                    <tbody>
                      ${recent.map(r => {
                        const sub = getSub(data, r.subjectId);
                        return `
                          <tr>
                            <td class="mono">${S.formatDateShort(r.date)}</td>
                            <td><span class="row" style="gap:7px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span></td>
                            <td><span class="badge">${esc(r.activity)}</span></td>
                            <td class="num">${S.hm(r.minutes)}</td>
                            <td class="num">${r.questions ? `${r.correct}/${r.questions}` : '—'}</td>
                          </tr>`;
                      }).join('')}
                    </tbody>
                  </table>
                </div>` : `
                <div class="empty-state" style="padding:18px;text-align:center">
                  <p style="margin:0 0 8px">No study sessions logged yet.</p>
                  <button class="btn btn-sm btn-primary" data-action="open-log-session">${I('plus')} Log Your First Session</button>
                </div>`}
            </div>
          </div>
        </details>
      </div>`;
  }

  // 2. Daily Planner
  function planner(ctx) {
    const { data, selectedDate } = ctx;
    const d = selectedDate || S.todayYMD();
    const activeSubs = data.subjects.filter(s => !s.archived);
    const dayStats = S.computeStats(data, d, d);
    const doneMap = data.completions[d] || {};
    const pct = S.completionPct(data, d);
    const daySessions = data.sessions.filter(s => s.date === d).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return `
      <div class="page-header">
        <div>
          <h1>Daily Planner</h1>
          <p>${S.formatDateLong(d)}</p>
        </div>
        <div class="row-wrap">
          <button class="btn btn-icon" data-action="shift-date" data-delta="-1" aria-label="Previous day">${I('chevronLeft')}</button>
          <input class="input" type="date" value="${esc(d)}" data-action="set-date" style="width:155px" aria-label="Select date">
          <button class="btn btn-icon" data-action="shift-date" data-delta="1" aria-label="Next day">${I('chevronRight')}</button>
          <button class="btn" data-action="set-date-today">Today</button>
          <button class="btn btn-primary" data-action="open-log-session" data-date="${esc(d)}">${I('plus')} Log Session</button>
        </div>
      </div>

      <div class="stack">
        ${milestoneStrip(data)}

        <div class="grid-3">
          <div class="kpi">
            <div class="kpi-label"><span>Time Logged</span>${I('timer')}</div>
            <div class="kpi-value">${S.hm(dayStats.minutes)}</div>
            <div class="kpi-meta">Goal: ${data.dailyGoalHours}h/day</div>
          </div>
          <div class="kpi">
            <div class="kpi-label"><span>Questions Solved</span>${I('fileCheck')}</div>
            <div class="kpi-value">${dayStats.questions}</div>
            <div class="kpi-meta">${dayStats.accuracy === null ? 'No questions logged' : `${dayStats.accuracy}% accuracy`}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label"><span>Completion</span>${I('target')}</div>
            <div class="kpi-value">${pct}%</div>
            <div class="kpi-meta">${activeSubs.filter(s => doneMap[s.id]).length} of ${activeSubs.length} checked off</div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Subject Targets</h2>
            <span class="badge">${esc(data.trackName)}</span>
          </div>
          <div class="list">
            ${activeSubs.map(sub => {
              const st = dayStats.bySub[sub.id] || { minutes: 0, questions: 0, correct: 0 };
              const subPct = Math.min(100, Math.round((st.minutes / Math.max(1, sub.dailyMinutes)) * 100));
              const done = !!doneMap[sub.id] || subPct >= 100;
              return `
                <div class="list-item">
                  <div class="list-item-main">
                    <button class="check-btn ${done ? 'done' : ''}" data-action="toggle-complete" data-date="${esc(d)}" data-subject="${esc(sub.id)}" aria-label="Toggle ${esc(sub.name)}">
                      ${done ? I('check') : ''}
                    </button>
                    <span class="subject-dot" style="background:${esc(sub.color)}"></span>
                    <div style="min-width:0;flex:1">
                      <div class="item-title ${done ? 'done' : ''}">${esc(sub.name)}</div>
                      <div class="item-meta mono">${S.hm(st.minutes)} / ${S.hm(sub.dailyMinutes)} · ${st.questions}/${sub.dailyQuestions || 0} Qs</div>
                      <div class="progress ${subPct >= 100 ? 'ok' : ''}" style="margin-top:6px;max-width:340px">
                        <span style="width:${subPct}%"></span>
                      </div>
                    </div>
                  </div>
                  <div class="row">
                    <button class="btn btn-sm" data-action="open-log-session" data-date="${esc(d)}" data-subject="${esc(sub.id)}">${I('plus')} Log</button>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Sessions on ${S.formatDateShort(d)}</h2>
            <span class="badge">${daySessions.length} logged</span>
          </div>
          ${daySessions.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Subject</th><th>Chapter / Topic</th><th>Activity</th><th class="num">Time</th><th class="num">Qs</th><th></th></tr></thead>
                <tbody>
                  ${daySessions.map(r => {
                    const sub = getSub(data, r.subjectId);
                    return `
                      <tr>
                        <td><span class="row" style="gap:7px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span></td>
                        <td>${r.chapter ? esc(r.chapter) : '<span style="color:var(--text-muted)">—</span>'}</td>
                        <td><span class="badge">${esc(r.activity)}</span></td>
                        <td class="num">${S.hm(r.minutes)}</td>
                        <td class="num">${r.questions ? `${r.correct}/${r.questions}` : '—'}</td>
                        <td style="text-align:right">
                          <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-session" data-id="${esc(r.id)}" aria-label="Delete session">${I('trash')}</button>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>` : `<div class="empty-state" style="padding:20px"><p style="margin:0">Nothing logged on ${S.formatDateShort(d)} yet.</p></div>`}
        </div>
      </div>`;
  }

  // 3. Subjects & Syllabus Tracker
  function subjects(ctx) {
    const { data, subjectFilter } = ctx;
    const active = data.subjects.filter(s => !s.archived);
    const archived = data.subjects.filter(s => s.archived);
    const allStats = S.computeStats(data, null, null);
    const filter = subjectFilter || 'all';
    const visibleChapters = filter === 'all' ? data.chapters : data.chapters.filter(c => c.subjectId === filter);

    return `
      <div class="page-header">
        <div>
          <h1>Subjects & Syllabus</h1>
          <p>Organize subjects, track chapter mastery, and keep notes in one place.</p>
        </div>
        <div class="row-wrap">
          <button class="btn" data-action="open-add-subject">${I('plus')} Add Subject</button>
          <button class="btn btn-primary" data-action="open-add-chapter">${I('plus')} Add Chapter</button>
        </div>
      </div>

      <div class="stack">
        <div class="grid-3">
          ${active.map(sub => {
            const chs = data.chapters.filter(c => c.subjectId === sub.id);
            const mastered = chs.filter(c => c.status === 'Mastered' || c.status === 'Revised').length;
            const chPct = chs.length ? Math.round((mastered / chs.length) * 100) : 0;
            const st = allStats.bySub[sub.id] || { minutes: 0, questions: 0, correct: 0 };
            const acc = st.questions > 0 ? Math.round((st.correct / st.questions) * 100) + '%' : '—';
            return `
              <div class="card">
                <div class="between" style="margin-bottom:10px">
                  <div class="row" style="gap:8px;min-width:0">
                    <span class="subject-dot" style="background:${esc(sub.color)}"></span>
                    <strong style="font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub.name)}</strong>
                  </div>
                  <div class="row" style="gap:4px">
                    <button class="btn btn-ghost btn-icon btn-sm" data-action="edit-subject" data-id="${esc(sub.id)}" title="Edit daily target" aria-label="Edit ${esc(sub.name)}">${I('edit')}</button>
                    <button class="btn btn-ghost btn-icon btn-sm" data-action="toggle-archive-subject" data-id="${esc(sub.id)}" title="Archive subject" aria-label="Archive ${esc(sub.name)}">${I('x')}</button>
                  </div>
                </div>
                <div class="grid-3" style="gap:8px;margin-bottom:12px">
                  <div>
                    <div style="font-size:11px;color:var(--text-muted)">Daily Target</div>
                    <div class="mono" style="font-size:15px;font-weight:650">${S.hm(sub.dailyMinutes || 60)}</div>
                  </div>
                  <div>
                    <div style="font-size:11px;color:var(--text-muted)">Total Time</div>
                    <div class="mono" style="font-size:15px;font-weight:650">${S.hm(st.minutes)}</div>
                  </div>
                  <div>
                    <div style="font-size:11px;color:var(--text-muted)">Accuracy</div>
                    <div class="mono" style="font-size:15px;font-weight:650">${acc}</div>
                  </div>
                </div>
                <div class="between" style="font-size:12px;color:var(--text-muted);margin-bottom:5px">
                  <span>Syllabus (${mastered}/${chs.length})</span>
                  <span class="mono">${chPct}%</span>
                </div>
                <div class="progress ${chPct >= 100 && chs.length ? 'ok' : ''}"><span style="width:${chPct}%"></span></div>
              </div>`;
          }).join('')}
        </div>

        <div class="card">
          <div class="card-header" style="flex-wrap:wrap">
            <div>
              <h2 class="card-title">Syllabus Chapters</h2>
              <p class="card-subtitle">${data.chapters.length} chapters tracked</p>
            </div>
            <div class="tabs">
              <button class="tab-btn ${filter === 'all' ? 'active' : ''}" data-action="filter-subject" data-id="all">All</button>
              ${active.map(s => `<button class="tab-btn ${filter === s.id ? 'active' : ''}" data-action="filter-subject" data-id="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
            </div>
          </div>
          ${visibleChapters.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Chapter</th><th>Subject</th><th>Status</th><th>Confidence</th><th>Notes</th><th></th></tr></thead>
                <tbody>
                  ${visibleChapters.map(ch => {
                    const sub = getSub(data, ch.subjectId);
                    const badgeCls = ch.status === 'Mastered' ? 'badge-ok' : ch.status === 'Revised' ? 'badge-accent' : ch.status === 'In Progress' ? 'badge-warn' : '';
                    return `
                      <tr>
                        <td style="font-weight:550">
                          ${esc(ch.name)}
                          ${ch.url ? `<a href="${esc(ch.url)}" target="_blank" rel="noopener noreferrer" style="margin-left:6px;vertical-align:middle" aria-label="Open resource">${I('external')}</a>` : ''}
                        </td>
                        <td><span class="row" style="gap:6px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span></td>
                        <td>
                          <select class="select" style="min-height:30px;padding:2px 8px;font-size:12px;width:130px" data-action="chapter-status" data-id="${esc(ch.id)}">
                            ${['Not Started', 'In Progress', 'Revised', 'Mastered'].map(st => `<option value="${st}" ${ch.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                          </select>
                        </td>
                        <td><span class="badge ${badgeCls} mono">${ch.confidence || 3}/5</span></td>
                        <td style="color:var(--text-secondary);max-width:260px">${esc(ch.notes || '—')}</td>
                        <td style="text-align:right">
                          <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-chapter" data-id="${esc(ch.id)}" aria-label="Delete chapter">${I('trash')}</button>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>` : `<div class="empty-state" style="padding:24px"><p style="margin:0">No chapters added yet for this filter.</p></div>`}
        </div>

        ${archived.length ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Archived / Inactive Subjects</h2>
                <p class="card-subtitle">Historical data preserved. Restore whenever you enter that exam phase.</p>
              </div>
            </div>
            <div class="row-wrap">
              ${archived.map(s => `
                <button class="btn btn-sm" data-action="toggle-archive-subject" data-id="${esc(s.id)}">
                  <span class="subject-dot" style="background:${esc(s.color)}"></span> ${esc(s.name)} · Restore
                </button>`).join('')}
            </div>
          </div>` : ''}
      </div>`;
  }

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

  // 4. Focus Center
  function focus(ctx) {
    const { data, timer } = ctx;
    const cfg = {
      focusMin: Math.max(1, Number(data.focusConfig && data.focusConfig.focusMin) || 50),
      breakMin: Math.max(0, Number(data.focusConfig && data.focusConfig.breakMin) || 10),
      rounds: Math.max(1, Math.min(12, Number(data.focusConfig && data.focusConfig.rounds) || 3)),
      autoStart: !(data.focusConfig && data.focusConfig.autoStart === false),
      sound: !(data.focusConfig && data.focusConfig.sound === false)
    };
    const fH = Math.floor(cfg.focusMin / 60);
    const fM = cfg.focusMin % 60;
    const bH = Math.floor(cfg.breakMin / 60);
    const bM = cfg.breakMin % 60;

    const activeSubs = data.subjects.filter(s => !s.archived);
    const curSub = activeSubs.find(s => s.id === timer.subjectId) || activeSubs[0] || { id: '', name: 'Study', color: '#1f4db8' };
    const today = S.todayYMD();
    const todayMin = S.computeStats(data, today, today).minutes;
    const goalMin = (data.dailyGoalHours || 6) * 60;
    const goalPct = Math.min(100, Math.round((todayMin / Math.max(1, goalMin)) * 100));

    const isPomo = timer.mode === 'pomodoro';
    const phase = isPomo ? timer.phase : 'focus';
    const displaySec = isPomo ? Math.max(0, timer.targetSec - timer.elapsedSec) : timer.elapsedSec;
    const isLong = displaySec >= 3600;
    const clockText = formatClock(displaySec);
    const progress = isPomo
      ? Math.min(1, timer.elapsedSec / Math.max(1, timer.targetSec))
      : Math.min(1, (timer.elapsedSec % 3600) / 3600);
    const r = 122, c = 2 * Math.PI * r;
    const dashOffset = c * (1 - progress);
    const ringColor = phase === 'break' ? 'var(--ok)' : (timer.running ? 'var(--accent)' : 'var(--border-strong)');

    const presets = [
      { f: 25, b: 5, r: 4, label: '25m' },
      { f: 45, b: 10, r: 3, label: '45m' },
      { f: 60, b: 10, r: 3, label: '60m' },
      { f: 90, b: 20, r: 2, label: '90m' },
      { f: 120, b: 20, r: 2, label: '120m' },
      { f: 180, b: 60, r: 2, label: '3h / 1h' }
    ];

    const subLabel = timer.goalNote
      ? esc(timer.goalNote)
      : (timer.running
          ? (phase === 'break' ? 'Step away & recharge' : esc(curSub.name))
          : (timer.elapsedSec > 0 ? 'Paused' : 'Ready to begin'));

    const roundDots = isPomo
      ? `<div class="round-dots" aria-label="Round ${timer.round} of ${cfg.rounds}">
          ${Array.from({ length: cfg.rounds }, (_, i) => {
            const idx = i + 1;
            const cls = idx < timer.round ? 'done' : idx === timer.round ? 'active' : '';
            return `<span class="round-dot ${cls}"></span>`;
          }).join('')}
        </div>`
      : '';

    return `
      <div class="page-header focus-hide-full">
        <div>
          <h1>Focus Center</h1>
          <p>Custom Pomodoro cycles (from 25m sprints up to 3h+ deep blocks) and distraction-free fullscreen mode.</p>
        </div>
        <div class="row-wrap" style="gap:8px">
          ${(window.StudyFocusBlocker && typeof window.StudyFocusBlocker.renderStatusPillHtml === 'function') ? window.StudyFocusBlocker.renderStatusPillHtml() : ''}
          <button class="btn" data-action="toggle-fullscreen">${I('maximize')} Fullscreen Studio</button>
        </div>
      </div>

      <div class="grid-main-side focus-studio-grid">
        <div class="card focus-panel" data-phase="${phase}">
          <div class="focus-fs-chrome">
            <div class="focus-fs-subject">
              <span class="subject-dot" style="background:${esc(curSub.color)}"></span>
              <span>${esc(curSub.name)}</span>
              ${isPomo ? `<span class="mono" style="color:var(--text-muted)">· Round ${timer.round}/${cfg.rounds}</span>` : ''}
            </div>
            <div class="row" style="gap:8px">
              <button class="btn btn-icon btn-sm" data-action="timer-toggle-sound" aria-label="${cfg.sound ? 'Mute chime' : 'Enable chime'}" title="${cfg.sound ? 'Sound on' : 'Muted'}">
                ${cfg.sound ? I('volume') : I('volumeX')}
              </button>
              <button class="btn btn-sm" data-action="toggle-fullscreen">${I('minimize')} Exit · Esc</button>
            </div>
          </div>

          <div class="focus-toolbar focus-hide-full">
            <div class="tabs">
              <button class="tab-btn ${isPomo ? 'active' : ''}" data-action="timer-mode" data-mode="pomodoro">Pomodoro</button>
              <button class="tab-btn ${!isPomo ? 'active' : ''}" data-action="timer-mode" data-mode="stopwatch">Stopwatch</button>
            </div>
            ${isPomo ? `
              <div class="tabs">
                ${presets.map(p => {
                  const active = cfg.focusMin === p.f && cfg.breakMin === p.b;
                  return `<button class="tab-btn focus-preset-btn ${active ? 'active' : ''}" data-action="timer-preset" data-focus="${p.f}" data-break="${p.b}" data-rounds="${p.r}">${p.label}</button>`;
                }).join('')}
              </div>` : ''}
          </div>

          <div class="focus-center-stage">
            <div class="focus-phase-pill" id="focus-phase-pill">
              <span class="focus-phase-dot"></span>
              <span>${isPomo ? `${phase === 'break' ? 'Break' : 'Focus'} · Round ${timer.round} of ${cfg.rounds}` : 'Stopwatch'}</span>
            </div>

            <div class="focus-ring-wrap">
              <svg viewBox="0 0 268 268" aria-label="Focus timer ring">
                <circle cx="134" cy="134" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="7" />
                <circle id="focus-ring-arc" cx="134" cy="134" r="${r}" fill="none" stroke="${ringColor}"
                  stroke-width="7" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"
                  style="transition:stroke-dashoffset 0.35s linear, stroke 0.25s ease" />
              </svg>
              <div class="focus-time-overlay">
                <div class="focus-time ${isLong ? 'long' : ''}" id="focus-clock">${clockText}</div>
                <div class="focus-phase-label" id="focus-sub-label">${subLabel}</div>
              </div>
            </div>

            ${roundDots}

            <div class="focus-meta-inputs focus-hide-full">
              <select class="select" data-action="timer-subject" aria-label="Select subject">
                ${activeSubs.map(s => `<option value="${esc(s.id)}" ${timer.subjectId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
              <input class="input" type="text" data-action="timer-goal-note" value="${esc(timer.goalNote || '')}" placeholder="Session focus note (optional)" aria-label="Session focus note">
            </div>

            <div class="focus-controls">
              <button class="btn btn-primary" data-action="timer-toggle">
                ${timer.running ? `${I('pause')} Pause` : `${I('play')} ${timer.elapsedSec > 0 ? 'Resume' : 'Start'}`}
              </button>
              ${isPomo ? `<button class="btn" data-action="timer-skip" title="Skip to next phase">${I('skip')} ${phase === 'break' ? 'Next Focus' : 'Break'}</button>` : ''}
              <button class="btn" data-action="timer-log" ${(phase === 'break' || timer.elapsedSec < 30) ? 'disabled' : ''}>${I('check')} Save</button>
              <button class="btn" data-action="timer-reset" ${timer.elapsedSec === 0 ? 'disabled' : ''}>${I('reset')} Reset</button>
            </div>
          </div>

          <div class="focus-fs-hint">
            <span><span class="kbd">Space</span>Start / Pause</span>
            <span><span class="kbd">F</span>Toggle Fullscreen</span>
            <span><span class="kbd">Esc</span>Exit</span>
          </div>
        </div>

        <div class="stack focus-hide-full">
          <div class="card">
            <div class="card-header" style="margin-bottom:10px">
              <div>
                <h2 class="card-title">Custom Pomodoro</h2>
                <p class="card-subtitle">Set any focus & break duration (hours + minutes)</p>
              </div>
            </div>
            <form id="pomo-config-form" class="stack" style="gap:12px">
              <div class="field">
                <label>Focus duration</label>
                <div class="focus-hm-row">
                  <div class="input-suffix"><input name="focusH" type="number" min="0" max="12" class="input mono" value="${fH}" aria-label="Focus hours"><span>hr</span></div>
                  <div class="input-suffix"><input name="focusM" type="number" min="0" max="59" class="input mono" value="${fM}" aria-label="Focus minutes"><span>min</span></div>
                </div>
              </div>
              <div class="field">
                <label>Break duration</label>
                <div class="focus-hm-row">
                  <div class="input-suffix"><input name="breakH" type="number" min="0" max="6" class="input mono" value="${bH}" aria-label="Break hours"><span>hr</span></div>
                  <div class="input-suffix"><input name="breakM" type="number" min="0" max="59" class="input mono" value="${bM}" aria-label="Break minutes"><span>min</span></div>
                </div>
              </div>
              <div class="field">
                <label for="pomo-rounds">Rounds per cycle</label>
                <input id="pomo-rounds" name="rounds" type="number" min="1" max="12" class="input mono" value="${cfg.rounds}">
              </div>
              <div>
                <label class="toggle-row">
                  <span>Auto-start breaks & next round</span>
                  <input type="checkbox" class="switch" name="autoStart" ${cfg.autoStart ? 'checked' : ''}>
                </label>
                <label class="toggle-row">
                  <span>Gentle chime on phase switch</span>
                  <input type="checkbox" class="switch" name="sound" ${cfg.sound ? 'checked' : ''}>
                </label>
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%">Apply Pomodoro Settings</button>
            </form>
          </div>

          <div class="card">
            <div class="card-header" style="margin-bottom:10px">
              <div>
                <h2 class="card-title">Cycle Plan</h2>
                <p class="card-subtitle">Total focus: <span class="mono">${S.hm(cfg.focusMin * cfg.rounds)}</span></p>
              </div>
              <span class="badge mono">${cfg.rounds}×</span>
            </div>
            <div class="cycle-preview">
              ${Array.from({ length: Math.min(cfg.rounds, 4) }, (_, i) => {
                const idx = i + 1;
                return `<div class="cycle-row ${isPomo && timer.round === idx ? 'active' : ''}">
                  <span>Round ${idx}</span>
                  <span class="mono">${S.hm(cfg.focusMin)} focus → ${cfg.breakMin > 0 ? S.hm(cfg.breakMin) + ' break' : 'no break'}</span>
                </div>`;
              }).join('')}
              ${cfg.rounds > 4 ? `<div style="font-size:11.5px;color:var(--text-muted);text-align:center">+ ${cfg.rounds - 4} more rounds</div>` : ''}
            </div>
          </div>

          <div class="card">
            <div class="between" style="margin-bottom:10px">
              <div>
                <h2 class="card-title">Today's Study Goal</h2>
                <p class="card-subtitle">${S.hm(todayMin)} completed of ${data.dailyGoalHours}h target</p>
              </div>
              <span class="badge ${goalPct >= 100 ? 'badge-ok' : 'badge-accent'} mono">${goalPct}%</span>
            </div>
            <div class="progress lg ${goalPct >= 100 ? 'ok' : ''}"><span style="width:${goalPct}%"></span></div>
          </div>
        </div>
      </div>`;
  }

  function parseDrawingScoreTiles(notes) {
    if (!notes) return [];
    const m = String(notes).match(/Drawing:\s*([^·]+)/i);
    if (!m) return [];
    return m[1]
      .split(/[,;]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 12);
  }

  function safeSub(data, subjectId) {
    if (!subjectId || subjectId === 'all' || subjectId === 'general') {
      return { id: 'all', name: 'General', color: '#64748b' };
    }
    const found = (data.subjects || []).find(s => s.id === subjectId);
    if (found) return found;
    return { id: subjectId, name: String(subjectId).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'General', color: '#64748b' };
  }

  // 5. Test Log & Mistake Notebook (All-Time by default with subject filters & drawing tiles)
  function tests(ctx) {
    const { data, testTab, mistakeFilter, testSubjectFilter, testSort } = ctx;
    const tab = testTab || 'tests';
    const mFilter = mistakeFilter || 'open';
    const subFilter = testSubjectFilter || 'all';
    const sortDir = testSort === 'oldest' ? 'oldest' : 'newest';

    const allTests = Array.isArray(data.tests) ? data.tests : [];
    const subCounts = new Map();
    for (const t of allTests) {
      const k = t.subjectId || 'general';
      subCounts.set(k, (subCounts.get(k) || 0) + 1);
    }

    const filteredTests = subFilter === 'all'
      ? [...allTests]
      : allTests.filter(t => (t.subjectId || 'general') === subFilter);

    const ascTests = [...filteredTests].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const displayTests = sortDir === 'oldest' ? ascTests : [...ascTests].reverse();

    const trendPts = ascTests.map((t, i) => {
      const pct = t.maxScore > 0 ? Math.round((t.score / t.maxScore) * 100) : 0;
      return { label: `T${i + 1}`, value: pct, title: `${t.name}: ${t.score}/${t.maxScore} (${pct}%)` };
    });

    const visibleMistakes = data.mistakes.filter(m => {
      if (mFilter === 'open') return !m.reviewed;
      if (mFilter === 'reviewed') return m.reviewed;
      return true;
    });
    const openCount = data.mistakes.filter(m => !m.reviewed).length;

    return `
      <div class="page-header">
        <div>
          <h1>Tests & Mistake Notebook</h1>
          <p>All-time library (${allTests.length} tests) · Marking: <span class="mono">+${data.marking.correct}/${data.marking.incorrect < 0 ? '−' + Math.abs(data.marking.incorrect) : data.marking.incorrect}</span></p>
        </div>
        <div class="row-wrap">
          <button class="btn" data-action="open-add-mistake">${I('plus')} Log Mistake</button>
          <button class="btn btn-primary" data-action="open-add-test">${I('plus')} Add Test Report</button>
        </div>
      </div>

      <div class="stack">
        <div class="tabs">
          <button class="tab-btn ${tab === 'tests' ? 'active' : ''}" data-action="set-test-tab" data-tab="tests">Mock & Test Reports (${allTests.length})</button>
          <button class="tab-btn ${tab === 'mistakes' ? 'active' : ''}" data-action="set-test-tab" data-tab="mistakes">Mistake Notebook (${openCount} open)</button>
        </div>

        ${tab === 'tests' ? `
          <div class="card">
            <div class="card-header" style="flex-wrap:wrap;gap:10px">
              <div class="row-wrap" style="gap:6px">
                <button class="btn btn-sm ${subFilter === 'all' ? 'btn-primary' : ''}" data-action="set-test-sub" data-sub="all">All subjects (${allTests.length})</button>
                ${Array.from(subCounts.entries()).map(([sid, cnt]) => {
                  const sub = safeSub(data, sid);
                  return `<button class="btn btn-sm ${subFilter === sid ? 'btn-primary' : ''}" data-action="set-test-sub" data-sub="${esc(sid)}">${esc(sub.name)} (${cnt})</button>`;
                }).join('')}
              </div>
              <div class="tabs">
                <button class="tab-btn ${sortDir === 'newest' ? 'active' : ''}" data-action="set-test-sort" data-sort="newest">Newest</button>
                <button class="tab-btn ${sortDir === 'oldest' ? 'active' : ''}" data-action="set-test-sort" data-sort="oldest">Oldest</button>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Score Trend (%)</h2>
                <p class="card-subtitle">Percentage score across ${filteredTests.length} test${filteredTests.length === 1 ? '' : 's'}</p>
              </div>
            </div>
            ${C.lineChart(trendPts, { height: 175 })}
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Recorded Tests (${displayTests.length})</h2>
            </div>
            ${displayTests.length ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Date</th><th>Test</th><th>Scope</th><th class="num">Score</th><th class="num">Accuracy</th><th class="num">Time</th><th></th></tr></thead>
                  <tbody>
                    ${displayTests.map(t => {
                      const sub = safeSub(data, t.subjectId);
                      const pct = t.maxScore > 0 ? Math.min(100, Math.round((Number(t.score) / Number(t.maxScore)) * 100)) : 0;
                      const acc = t.attempted > 0 ? Math.round((t.correct / t.attempted) * 100) + '%' : '—';
                      const tiles = parseDrawingScoreTiles(t.notes);
                      return `
                        <tr>
                          <td class="mono">${S.formatDateShort(t.date)}</td>
                          <td>
                            <div style="font-weight:550">${esc(t.name)}</div>
                            ${tiles.length ? `<div class="row-wrap" style="gap:4px;margin-top:5px">${tiles.map(tl => `<span class="badge" style="font-size:11px;font-family:var(--font-mono)">${esc(tl)}</span>`).join('')}</div>` : ''}
                            ${t.notes && !tiles.length ? `<div style="font-size:12px;color:var(--text-muted)">${esc(t.notes)}</div>` : ''}
                          </td>
                          <td><span class="badge">${esc(sub.name)}</span></td>
                          <td class="num" style="min-width:110px">
                            <div><strong>${t.score}</strong>/${t.maxScore} <span style="font-size:11px;color:var(--text-muted)">(${pct}%)</span></div>
                            <div class="progress ${pct >= 70 ? 'ok' : ''}" style="height:5px;margin-top:4px"><span style="width:${pct}%"></span></div>
                          </td>
                          <td class="num">${acc}</td>
                          <td class="num">${t.minutes ? S.hm(t.minutes) : '—'}</td>
                          <td style="text-align:right">
                            <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-test" data-id="${esc(t.id)}" aria-label="Delete test">${I('trash')}</button>
                          </td>
                        </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>` : `<div class="empty-state"><p>No test reports in this filter.</p><button class="btn btn-primary" data-action="open-add-test">${I('plus')} Add Test Report</button></div>`}
          </div>` : `
          <div class="card">
            <div class="card-header" style="flex-wrap:wrap">
              <div>
                <h2 class="card-title">Mistake Notebook</h2>
                <p class="card-subtitle">Classify errors as Conceptual, Silly Mistake, Time Pressure, or Unattempted.</p>
              </div>
              <div class="tabs">
                <button class="tab-btn ${mFilter === 'open' ? 'active' : ''}" data-action="filter-mistakes" data-filter="open">Open (${openCount})</button>
                <button class="tab-btn ${mFilter === 'reviewed' ? 'active' : ''}" data-action="filter-mistakes" data-filter="reviewed">Reviewed</button>
                <button class="tab-btn ${mFilter === 'all' ? 'active' : ''}" data-action="filter-mistakes" data-filter="all">All</button>
              </div>
            </div>
            ${visibleMistakes.length ? `
              <div class="list">
                ${visibleMistakes.map(m => {
                  const sub = getSub(data, m.subjectId);
                  const tagCls = m.tag === 'Conceptual' ? 'badge-bad' : m.tag === 'Time Pressure' ? 'badge-warn' : 'badge-accent';
                  return `
                    <div class="list-item">
                      <div class="list-item-main" style="align-items:flex-start">
                        <button class="check-btn ${m.reviewed ? 'done' : ''}" data-action="toggle-mistake" data-id="${esc(m.id)}" style="margin-top:2px" aria-label="Mark mistake reviewed">
                          ${m.reviewed ? I('check') : ''}
                        </button>
                        <div style="min-width:0;flex:1">
                          <div class="row-wrap" style="gap:6px;margin-bottom:4px">
                            <span class="badge ${tagCls}">${esc(m.tag)}</span>
                            <span class="badge">${esc(sub.name)}</span>
                            <span style="font-size:11.5px;color:var(--text-muted)" class="mono">${S.formatDateShort(m.date)}</span>
                          </div>
                          <div class="item-title ${m.reviewed ? 'done' : ''}" style="font-weight:500">${esc(m.prompt)}</div>
                        </div>
                      </div>
                      <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-mistake" data-id="${esc(m.id)}" aria-label="Delete mistake">${I('trash')}</button>
                    </div>`;
                }).join('')}
              </div>` : `<div class="empty-state" style="padding:24px"><p style="margin:0">No mistakes in this view. Keep reviewing cleanly.</p></div>`}
          </div>`}
      </div>`;
  }

  // 6. Analytics & Report (Fixed All Time mode + dynamic bounds + weekly auto-bucketing)
  function analytics(ctx) {
    const { data, student, range } = ctx;
    // IMPORTANT: 0 means "All Time" — never use `range || 14` because 0 is falsy!
    const days = typeof range === 'number' && !Number.isNaN(range) ? range : 0;
    const isAll = days === 0;
    const today = S.todayYMD();
    const bounds = isAll
      ? S.getAllTimeBounds(data, today)
      : { from: S.addDays(today, -(Math.max(1, days) - 1)), to: today };
    const st = S.computeStats(data, isAll ? null : bounds.from, today);
    const streak = S.computeStreak(data);
    const xp = S.xpBalance(data);
    const rangeTests = (data.tests || []).filter(t => (isAll || t.date >= bounds.from) && t.date <= today);

    const chart = S.bucketStudyBars(st, bounds.from, today, data.dailyGoalHours || 6);

    const activeSubs = (data.subjects || []).filter(s =>
      !s.archived
      || (st.bySub[s.id] && st.bySub[s.id].minutes > 0)
      || rangeTests.some(t => t.subjectId === s.id)
    );
    const maxSubMin = Math.max(1, ...activeSubs.map(s => (st.bySub[s.id] && st.bySub[s.id].minutes) || 0));

    const rangeLabel = isAll
      ? `All Time (${S.formatDateShort(bounds.from)} – ${S.formatDateShort(today)})`
      : (days === 1 ? 'Today' : `Last ${days} days`);

    return `
      <div class="page-header">
        <div>
          <h1>Analytics & Report</h1>
          <p><strong>${esc(rangeLabel)}</strong> · ${esc(student.name)} (${esc(data.trackName)})</p>
        </div>
        <div class="row-wrap no-print">
          <div class="tabs">
            ${[[1, 'Today'], [7, '7d'], [14, '14d'], [30, '30d'], [0, 'All Time']].map(([v, l]) => `<button class="tab-btn ${days === v ? 'active' : ''}" data-action="set-range" data-range="${v}">${l}</button>`).join('')}
          </div>
          <button class="btn" data-action="copy-report">${I('copy')} Copy Report</button>
          <button class="btn btn-primary" data-action="print-report">${I('printer')} Print</button>
        </div>
      </div>

      <div class="stack">
        <div class="grid-4">
          <div class="kpi"><div class="kpi-label"><span>Total Time</span>${I('timer')}</div><div class="kpi-value">${S.hm(st.minutes)}</div><div class="kpi-meta">${st.sessions.length} study blocks · ${Object.keys(st.byDate).length} active days</div></div>
          <div class="kpi"><div class="kpi-label"><span>Daily Average</span>${I('chart')}</div><div class="kpi-value">${S.hm(st.minutes / Math.max(1, Object.keys(st.byDate).length))}</div><div class="kpi-meta">Streak: ${streak.current}d (best ${streak.best}d)</div></div>
          <div class="kpi"><div class="kpi-label"><span>Questions Solved</span>${I('fileCheck')}</div><div class="kpi-value">${st.questions}</div><div class="kpi-meta">${st.correct} correct · ${st.accuracy === null ? '—' : st.accuracy + '%'} acc</div></div>
          <div class="kpi"><div class="kpi-label"><span>Tests & Lifetime XP</span>${I('target')}</div><div class="kpi-value">${rangeTests.length} tests</div><div class="kpi-meta">${xp.lifetime.toLocaleString()} lifetime XP</div></div>
        </div>

        <div class="grid-main-side">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Study Hours (${chart.mode === 'weekly' ? 'Weekly' : 'Daily'})</h2>
                <p class="card-subtitle">${chart.mode === 'weekly' ? `Auto-grouped by week across ${chart.spanDays} days` : `Daily breakdown (${chart.spanDays} day${chart.spanDays > 1 ? 's' : ''})`}</p>
              </div>
            </div>
            ${C.barChart(chart.items, { unit: 'h', minMax: data.dailyGoalHours || 4, height: 195 })}
          </div>
          <div class="card">
            <div class="card-header"><h2 class="card-title">Time by Subject</h2></div>
            <div class="list">
              ${activeSubs.map(sub => {
                const subMin = (st.bySub[sub.id] && st.bySub[sub.id].minutes) || 0;
                const w = Math.round((subMin / maxSubMin) * 100);
                return `
                  <div class="list-item" style="display:block;padding:10px 0">
                    <div class="between" style="margin-bottom:5px;font-size:13px">
                      <span class="row" style="gap:7px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span>
                      <span class="mono">${S.hm(subMin)}</span>
                    </div>
                    <div class="progress"><span style="width:${w}%;background:${esc(sub.color)}"></span></div>
                  </div>`;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">Subject Breakdown</h2></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Subject</th><th class="num">Sessions</th><th class="num">Time</th><th class="num">Questions</th><th class="num">Correct</th><th class="num">Accuracy</th><th class="num">Tests</th></tr></thead>
              <tbody>
                ${activeSubs.map(sub => {
                  const row = st.bySub[sub.id] || { sessions: 0, minutes: 0, questions: 0, correct: 0 };
                  const acc = row.questions > 0 ? Math.round((row.correct / row.questions) * 100) + '%' : '—';
                  const tCnt = rangeTests.filter(t => t.subjectId === sub.id).length;
                  return `
                    <tr>
                      <td><span class="row" style="gap:7px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span></td>
                      <td class="num">${row.sessions}</td>
                      <td class="num">${S.hm(row.minutes)}</td>
                      <td class="num">${row.questions}</td>
                      <td class="num">${row.correct}</td>
                      <td class="num">${acc}</td>
                      <td class="num">${tCnt}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  // 7. Habits & Rewards (generalized from French + XP Store)
  function habits(ctx) {
    const { data } = ctx;
    const today = S.todayYMD();
    const xp = S.xpBalance(data);
    const streak = S.computeStreak(data);

    return `
      <div class="page-header">
        <div>
          <h1>Habits & Consistency</h1>
          <p>Build repeatable daily habits alongside core subjects—editorials, language, flashcards, sketching, or exercise.</p>
        </div>
        <button class="btn btn-primary" data-action="open-add-habit">${I('plus')} Add Habit</button>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Daily Habits · ${S.formatDateShort(today)}</h2>
              <p class="card-subtitle">Track non-syllabus routines that compound over exam season.</p>
            </div>
          </div>
          ${data.habits.length ? `
            <div class="list">
              ${data.habits.map(h => {
                const doneVal = (h.logs && h.logs[today]) || 0;
                const done = doneVal >= h.target;
                const last7 = [6, 5, 4, 3, 2, 1, 0].map(i => {
                  const d = S.addDays(today, -i);
                  return (h.logs && h.logs[d] >= h.target);
                });
                return `
                  <div class="list-item">
                    <div class="list-item-main">
                      <button class="check-btn ${done ? 'done' : ''}" data-action="toggle-habit" data-id="${esc(h.id)}" aria-label="Toggle ${esc(h.name)}">
                        ${done ? I('check') : ''}
                      </button>
                      <div style="min-width:0;flex:1">
                        <div class="item-title ${done ? 'done' : ''}">${esc(h.name)}</div>
                        <div class="item-meta mono">Target: ${h.target} ${esc(h.unit)}/day · Last 7d: ${last7.filter(Boolean).length}/7</div>
                      </div>
                    </div>
                    <div class="row" style="gap:4px">
                      ${last7.map(ok => `<span style="width:9px;height:9px;border-radius:3px;background:${ok ? 'var(--ok)' : 'var(--chart-track)'}" title="${ok ? 'Done' : 'Missed'}"></span>`).join('')}
                      <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-habit" data-id="${esc(h.id)}" style="margin-left:8px" aria-label="Delete habit">${I('trash')}</button>
                    </div>
                  </div>`;
              }).join('')}
            </div>` : `<div class="empty-state" style="padding:24px"><p style="margin:0">No habits configured yet.</p></div>`}
        </div>

        ${data.gamification ? `
          <div class="grid-2">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">Streak Protection</h2>
                  <p class="card-subtitle">Current streak: <strong>${streak.current} days</strong> · Spendable: <strong class="mono">${xp.balance.toLocaleString('en-IN')} XP</strong></p>
                </div>
              </div>
              <div class="list">
                <div class="list-item">
                  <div>
                    <div class="item-title">Streak Freeze</div>
                    <div class="item-meta">Protects your streak if you miss one day. Owned: <span class="mono">${data.shop.freezes}</span></div>
                  </div>
                  <button class="btn btn-sm btn-primary" data-action="buy-freeze" ${xp.balance < 1000 ? 'disabled' : ''}>1,000 XP</button>
                </div>
                <div class="list-item">
                  <div>
                    <div class="item-title">Holiday Pass</div>
                    <div class="item-meta">Marks today as a planned rest day without breaking your streak.</div>
                  </div>
                  <button class="btn btn-sm" data-action="buy-holiday" ${xp.balance < 600 ? 'disabled' : ''}>600 XP</button>
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-header"><h2 class="card-title">Recent XP Ledger</h2></div>
              ${data.xpLedger.length ? `
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>Date</th><th>Reason</th><th class="num">XP</th></tr></thead>
                    <tbody>
                      ${[...data.xpLedger].reverse().slice(0, 6).map(e => `
                        <tr>
                          <td class="mono">${S.formatDateShort(e.date)}</td>
                          <td>${esc(e.reason)}</td>
                          <td class="num" style="color:${e.xp >= 0 ? 'var(--ok)' : 'var(--bad)'}">${e.xp >= 0 ? '+' : ''}${e.xp}</td>
                        </tr>`).join('')}
                    </tbody>
                  </table>
                </div>` : `<p style="color:var(--text-muted);font-size:13px">Log sessions to start earning XP.</p>`}
            </div>
          </div>` : `
          <div class="notice info">${I('info')}<span>XP & Streak Store are currently hidden (minimalist mode). Re-enable them anytime in Settings.</span></div>`}
      </div>`;
  }

  // 8. Study Circle (Multi-Student Profiles & Cohort)
  function circle(ctx) {
    const { index } = ctx;
    const today = S.todayYMD();
    const weekStart = S.addDays(today, -6);
    const rows = index.students.map(stu => {
      const d = S.loadStudentData(stu.id);
      const st = S.computeStats(d, weekStart, today);
      const streak = S.computeStreak(d);
      return { stu, d, weekMin: st.minutes, acc: st.accuracy, streak: streak.current, tests: d.tests.length };
    }).sort((a, b) => b.weekMin - a.weekMin);

    return `
      <div class="page-header">
        <div>
          <h1>Study Circle & Profiles</h1>
          <p>Switch between students or add a new aspirant—each profile has isolated subjects, targets, and history.</p>
        </div>
        <button class="btn btn-primary" data-action="open-add-student">${I('plus')} Add Student</button>
      </div>

      <div class="stack">
        <div class="notice info">
          ${I('shield')}
          <span>Profiles are currently stored separately inside this browser via a modular <strong>StorageAdapter</strong>. Connect Firebase Auth + Firestore later to let students sign in from any phone or laptop with real cloud sync.</span>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">All Student Workspaces (${rows.length})</h2>
              <p class="card-subtitle">7-day consistency overview across local profiles</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Student</th><th>Exam Track</th><th class="num">7d Time</th><th class="num">7d Accuracy</th><th class="num">Streak</th><th class="num">Tests</th><th style="text-align:right">Action</th></tr></thead>
              <tbody>
                ${rows.map(r => {
                  const isActive = r.stu.id === index.activeId;
                  return `
                    <tr>
                      <td>
                        <div class="row" style="gap:10px">
                          <span class="avatar">${esc(S.initials(r.stu.name))}</span>
                          <div>
                            <div style="font-weight:600">${esc(r.stu.name)} ${isActive ? '<span class="badge badge-accent" style="margin-left:4px">Active</span>' : ''}</div>
                            <div style="font-size:11.5px;color:var(--text-muted)">Target ${esc(r.stu.targetYear || '2027')}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="badge">${esc(r.d.trackName)}</span></td>
                      <td class="num">${S.hm(r.weekMin)}</td>
                      <td class="num">${r.acc === null ? '—' : r.acc + '%'}</td>
                      <td class="num">${r.streak}d</td>
                      <td class="num">${r.tests}</td>
                      <td style="text-align:right">
                        <div class="row" style="justify-content:flex-end;gap:6px">
                          ${isActive ? '' : `<button class="btn btn-sm btn-primary" data-action="switch-student" data-id="${esc(r.stu.id)}">Switch</button>`}
                          ${rows.length > 1 ? `<button class="btn btn-ghost btn-icon btn-sm" data-action="delete-student" data-id="${esc(r.stu.id)}" aria-label="Remove ${esc(r.stu.name)}">${I('trash')}</button>` : ''}
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  // 9. History
  function history(ctx) {
    const { data, historyQuery } = ctx;
    const q = (historyQuery || '').trim().toLowerCase();
    const list = [...data.sessions]
      .filter(s => {
        if (!q) return true;
        const sub = getSub(data, s.subjectId);
        return (sub.name + ' ' + s.activity + ' ' + (s.chapter || '') + ' ' + (s.notes || '') + ' ' + s.date).toLowerCase().includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));

    return `
      <div class="page-header">
        <div>
          <h1>Study History</h1>
          <p>${data.sessions.length} total recorded sessions</p>
        </div>
        <div class="row-wrap">
          <input class="input" type="search" value="${esc(historyQuery || '')}" placeholder="Filter by subject, topic, date…" data-action="history-search" style="width:250px">
          <button class="btn btn-primary" data-action="open-log-session">${I('plus')} Log Session</button>
        </div>
      </div>

      <div class="card">
        ${list.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Date</th><th>Subject</th><th>Activity</th><th>Topic / Notes</th><th class="num">Time</th><th class="num">Qs</th><th></th></tr></thead>
              <tbody>
                ${list.map(r => {
                  const sub = getSub(data, r.subjectId);
                  return `
                    <tr>
                      <td class="mono">${S.formatDateShort(r.date)}</td>
                      <td><span class="row" style="gap:7px"><span class="subject-dot" style="background:${esc(sub.color)}"></span>${esc(sub.name)}</span></td>
                      <td><span class="badge">${esc(r.activity)}</span></td>
                      <td style="color:var(--text-secondary)">${esc(r.chapter || r.notes || '—')}</td>
                      <td class="num">${S.hm(r.minutes)}</td>
                      <td class="num">${r.questions ? `${r.correct}/${r.questions}` : '—'}</td>
                      <td style="text-align:right">
                        <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-session" data-id="${esc(r.id)}" aria-label="Delete session">${I('trash')}</button>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>` : `<div class="empty-state" style="padding:28px"><p style="margin:0">No sessions match your filter.</p></div>`}
      </div>`;
  }

  // 10. Settings & Data
  function settings(ctx) {
    const { student, data, theme } = ctx;
    const activeTab = ctx.settingsTab || 'profile';
    const tabBtn = (id, label) => `<button type="button" class="ux-settings-tab ${activeTab === id ? 'active' : ''}" data-action="set-settings-tab" data-tab="${id}">${label}</button>`;

    const profilePane = `
      <div class="card">
        <h2 class="card-title" style="margin-bottom:14px">Profile &amp; Account</h2>
        <div class="form-grid">
          <div class="field">
            <label for="set-name">Display name</label>
            <input id="set-name" class="input" value="${esc(student.name)}" data-action="update-student-name">
          </div>
          <div class="field">
            <label for="set-year">Target exam year</label>
            <input id="set-year" class="input mono" value="${esc(student.targetYear || '2027')}" data-action="update-student-year">
          </div>
        </div>
        <div class="row-wrap" style="gap:8px;margin-top:16px">
          <button type="button" class="btn btn-sm" data-social="open" data-view="profile">Open Public Profile &amp; Privacy</button>
          <button type="button" class="btn btn-sm" data-action="go" data-view="circle">Manage Student Workspaces</button>
        </div>
      </div>`;

    const milestonesPane = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Exam Milestones</h2>
            <p class="card-subtitle">Add, edit, or delete any exam date, board, or mock series.</p>
          </div>
          <button class="btn btn-sm btn-primary" data-action="open-add-milestone">${I('plus')} Add Milestone</button>
        </div>
        <div class="list">
          ${(data.milestones || []).length === 0 ? `
            <div class="empty-state" style="padding:24px 12px;text-align:center">
              <div style="font-size:14px;font-weight:600;margin-bottom:4px">No exam dates set</div>
              <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px">Add your target exam dates so Today can show your countdown.</div>
              <button class="btn btn-sm btn-primary" data-action="open-add-milestone">${I('plus')} Add Your First Exam Date</button>
            </div>` : (data.milestones || []).map(m => `
            <div class="list-item">
              <div class="list-item-main">
                <button class="check-btn ${m.completed ? 'done' : ''}" data-action="toggle-milestone" data-id="${esc(m.id)}" aria-label="Toggle milestone">${m.completed ? I('check') : ''}</button>
                <div>
                  <div class="item-title ${m.completed ? 'done' : ''}">${esc(m.name)}</div>
                  <div class="item-meta mono">${S.formatDateShort(m.date)} · ${m.completed ? 'Completed' : (S.daysUntil(m.date) + ' days left')}</div>
                </div>
              </div>
              <div class="row" style="gap:4px">
                <button class="btn btn-ghost btn-icon btn-sm" data-action="edit-milestone" data-id="${esc(m.id)}" aria-label="Edit milestone" title="Edit">${I('edit')}</button>
                <button class="btn btn-ghost btn-icon btn-sm" data-action="delete-milestone" data-id="${esc(m.id)}" aria-label="Delete milestone" title="Delete">${I('trash')}</button>
              </div>
            </div>`).join('')}
        </div>
      </div>`;

    const goalsPane = `
      <div class="card">
        <h2 class="card-title" style="margin-bottom:14px">Study Goals &amp; Marking</h2>
        <div class="form-grid">
          <div class="field">
            <label for="set-goal">Daily study goal (hours)</label>
            <input id="set-goal" class="input mono" type="number" min="1" max="16" step="0.5" value="${data.dailyGoalHours}" data-action="update-daily-goal">
          </div>
          <div class="field">
            <label for="set-mark">Test marking scheme (Correct / Wrong)</label>
            <div class="row" style="gap:6px">
              <input id="set-mark" class="input mono" type="number" step="0.5" value="${data.marking.correct}" data-action="update-mark-correct" aria-label="Marks for correct">
              <span style="color:var(--text-muted)">/</span>
              <input class="input mono" type="number" step="0.25" value="${data.marking.incorrect}" data-action="update-mark-incorrect" aria-label="Marks for incorrect">
            </div>
          </div>
        </div>
        <div class="row-wrap" style="gap:8px;margin-top:16px">
          <button type="button" class="btn btn-sm" data-action="go" data-view="focus">Customize Focus Timer →</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Subject Daily Targets</h2>
            <p class="card-subtitle">Freely set daily target minutes (15m to 600m) for every subject — no locked 2-hour limit.</p>
          </div>
        </div>
        <div class="list">
          ${(data.subjects || []).filter(s => !s.archived).map(sub => `
            <div class="list-item">
              <div class="row" style="gap:8px;min-width:0">
                <span class="subject-dot" style="background:${esc(sub.color)}"></span>
                <span class="item-title">${esc(sub.name)}</span>
              </div>
              <div class="row" style="gap:6px">
                <input class="input mono" type="number" min="15" max="600" step="5" value="${Math.max(15, Number(sub.dailyMinutes) || 60)}" data-action="update-subject-target" data-id="${esc(sub.id)}" style="width:92px" aria-label="${esc(sub.name)} daily target minutes">
                <span style="font-size:12px;color:var(--text-muted)">min</span>
              </div>
            </div>`).join('')}
        </div>
      </div>`;

    const backupPane = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Backup &amp; Import</h2>
            <p class="card-subtitle">Export your data anytime, convert an old <strong>StudyOS v1</strong> backup (<code>BACKUP.json</code>) to v4 format locally in your browser, or import directly into PostgreSQL with duplicate protection.</p>
          </div>
        </div>
        <div class="row-wrap" style="gap:8px">
          <button class="btn btn-primary" data-bridge="open-migration">${I('upload')} Import StudyOS Backup (.json)</button>
          <button class="btn" data-converter="open">${I('refresh')} Convert Old v1 Backup → v4 JSON</button>
          <button class="btn" data-action="export-data">${I('download')} Export Student JSON</button>
          <label class="btn" style="cursor:pointer" title="Local offline import">
            ${I('upload')} Offline Import
            <input type="file" accept="application/json,.json" data-action="import-data" style="display:none">
          </label>
          <button class="btn btn-danger" data-action="reset-student-data">${I('trash')} Reset This Student</button>
        </div>
      </div>`;

    const appearancePane = `
      <div class="card">
        <h2 class="card-title" style="margin-bottom:14px">Appearance &amp; Privacy</h2>
        <div class="list">
          <div class="list-item">
            <div>
              <div class="item-title">Color Theme</div>
              <div class="item-meta">Switch between Light and Dark mode.</div>
            </div>
            <div class="tabs">
              <button class="tab-btn ${theme === 'light' ? 'active' : ''}" data-action="set-theme" data-theme="light">Light</button>
              <button class="tab-btn ${theme === 'dark' ? 'active' : ''}" data-action="set-theme" data-theme="dark">Dark</button>
            </div>
          </div>
          <div class="list-item">
            <div>
              <div class="item-title">Theme Studio</div>
              <div class="item-meta">Browse 18 presets or build your own custom theme.</div>
            </div>
            <button type="button" class="btn btn-sm" data-v4="open-themes">Open Theme Studio</button>
          </div>
          <div class="list-item">
            <div>
              <div class="item-title">XP &amp; Streak Store</div>
              <div class="item-meta">Hide gamification for a minimalist study dashboard.</div>
            </div>
            <button class="btn btn-sm ${data.gamification ? 'btn-primary' : ''}" data-action="toggle-gamification">
              ${data.gamification ? 'Enabled' : 'Hidden'}
            </button>
          </div>
          <div class="list-item">
            <div>
              <div class="item-title">Quick-Start Guide</div>
              <div class="item-meta">Show the 3-step onboarding card on Today again.</div>
            </div>
            <button type="button" class="btn btn-sm" data-action="show-quickstart">Show Guide</button>
          </div>
          <div class="list-item">
            <div>
              <div class="item-title">Interactive App Tour</div>
              <div class="item-meta">Replay the 6-step spotlight walkthrough anytime.</div>
            </div>
            <button type="button" class="btn btn-sm" data-action="replay-tutorial">Replay Tutorial</button>
          </div>
        </div>
      </div>`;

    const blockerPane = (window.StudyFocusBlocker && typeof window.StudyFocusBlocker.renderSettingsPaneHtml === 'function')
      ? window.StudyFocusBlocker.renderSettingsPaneHtml()
      : `<div class="card"><h2 class="card-title">Focus Blocker</h2><p class="card-subtitle">Loading Focus Blocker module…</p></div>`;

    const paneMap = {
      profile: profilePane,
      milestones: milestonesPane,
      goals: goalsPane,
      blocker: blockerPane,
      backup: backupPane,
      appearance: appearancePane
    };

    return `
      <div class="page-header">
        <div>
          <h1>Settings</h1>
          <p>Manage account, exam dates, goals, Focus Blocker, backups, and appearance for <strong>${esc(student.name)}</strong>.</p>
        </div>
      </div>

      <div class="ux-settings-tabs" role="tablist" aria-label="Settings sections">
        ${tabBtn('profile', 'Profile & Account')}
        ${tabBtn('milestones', 'Exam Milestones')}
        ${tabBtn('goals', 'Study Goals & Timer')}
        ${tabBtn('blocker', 'Focus Blocker')}
        ${tabBtn('backup', 'Backup & Import')}
        ${tabBtn('appearance', 'Appearance & Privacy')}
      </div>

      <div class="stack" style="margin-top:14px">
        ${paneMap[activeTab] || profilePane}
      </div>`;
  }

  return { esc, overview, planner, subjects, focus, tests, analytics, habits, circle, history, settings };
})();
