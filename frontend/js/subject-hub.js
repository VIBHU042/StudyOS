// StudyOS v1-style Subject Study Hub, Lecture Timeline Lap Logger (h:mm), & Rich Chapter Analytics
// Syncs 100% with PostgreSQL via StudyApp + StudyCloudSync (zero breaking migrations).
window.StudySubjectHub = (function () {
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const todayYMD = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  function parseHmm(input) {
    if (input == null) return null;
    const s = String(input).trim();
    if (!s) return null;
    if (/^\d{1,3}:[0-5]\d$/.test(s)) {
      const [h, m] = s.split(':').map(Number);
      return h * 60 + m;
    }
    if (/^\d{1,4}$/.test(s)) return Number(s);
    return null;
  }

  function formatHmm(totalMin) {
    const m = Math.max(0, Math.round(Number(totalMin) || 0));
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  }

  function fmtDur(totalMin) {
    const m = Math.max(0, Math.round(Number(totalMin) || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0 && rem > 0) return `${h}h ${rem}m`;
    if (h > 0) return `${h}h`;
    return `${rem}m`;
  }

  function isLecAct(act) {
    const k = String(act || '').trim().toLowerCase();
    return k === 'lec' || k === 'lecture' || k.includes('lecture');
  }

  function isPracAct(act) {
    const k = String(act || '').trim().toLowerCase();
    return k === 'prac' || k === 'practice' || k === 'dpp' || k === 'mod' || k === 'module' || k === 'asg' || k === 'assignment' || k.includes('practice');
  }

  function isChapterSubject(sub, data) {
    if (!sub) return false;
    const name = String(sub.name || '').toLowerCase();
    const id = String(sub.id || '').toLowerCase();
    if (['math', 'physic', 'chem'].some(k => name.includes(k) || id.includes(k))) return true;
    try {
      const enabled = JSON.parse(localStorage.getItem('studyos.chapterSubjects') || '[]');
      if (Array.isArray(enabled) && enabled.includes(sub.id)) return true;
    } catch (_) {}
    return (data?.chapters || []).some(c => c.subjectId === sub.id);
  }

  function subjectKind(sub) {
    const n = String(sub?.name || '').toLowerCase();
    if (n.includes('draw')) return 'drawing';
    if (n.includes('logical') || n === 'lr' || n.includes('reasoning')) return 'lr';
    if (n.includes('english')) return 'english';
    if (n === 'gk' || n.includes('general knowledge')) return 'gk';
    return 'custom';
  }

  function aggregateChapter(ch, sessions) {
    const chId = ch?.id || '';
    const chName = String(ch?.name || '').trim().toLowerCase();
    const matched = (sessions || []).filter((s) => {
      if (!s) return false;
      if (chId && s.chapterId && s.chapterId === chId) return true;
      const sn = String(s.chapter || s.chapterName || '').trim().toLowerCase();
      return Boolean(chName && sn && sn === chName);
    });

    let actualMin = 0, videoWatchedMin = 0, lectureQs = 0, practiceQs = 0, practiceCorrect = 0, practiceMin = 0;
    const byDayMap = new Map();

    for (const s of matched) {
      const mins = Math.max(0, Math.round(Number(s.minutes) || 0));
      const qs = Math.max(0, Math.round(Number(s.questions) || 0));
      const cor = Math.max(0, Math.min(qs, Math.round(Number(s.correct) || 0)));
      const lec = isLecAct(s.activity);
      const prac = !lec && isPracAct(s.activity);
      const vidMin = (s.lectureStartSec != null && s.lectureEndSec != null && Number(s.lectureEndSec) >= Number(s.lectureStartSec))
        ? Math.round((Number(s.lectureEndSec) - Number(s.lectureStartSec)) / 60)
        : 0;

      actualMin += mins;
      videoWatchedMin += vidMin;
      if (lec) lectureQs += qs;
      else if (prac || qs > 0) {
        practiceQs += qs;
        practiceCorrect += cor;
        practiceMin += mins;
      }

      const day = String(s.date || s.localDate || '').slice(0, 10) || 'Unknown';
      if (!byDayMap.has(day)) {
        byDayMap.set(day, { date: day, lectureMin: 0, videoMin: 0, practiceMin: 0, practiceQs: 0, practiceCorrect: 0, lectureQs: 0, sessions: [] });
      }
      const b = byDayMap.get(day);
      if (lec) { b.lectureMin += mins; b.videoMin += vidMin; b.lectureQs += qs; }
      else { b.practiceMin += mins; b.practiceQs += qs; b.practiceCorrect += cor; }
      b.sessions.push(s);
    }

    const vposMin = Math.round((Number(ch?.lastVideoTimestampSec) || 0) / 60);
    if (videoWatchedMin === 0 && vposMin > 0) videoWatchedMin = vposMin;

    const videoTotalMin = Math.max(0, Math.round(Number(ch?.lectureTotalMin) || 0));
    const videoPct = videoTotalMin > 0 ? Math.min(100, Math.round((videoWatchedMin / videoTotalMin) * 100)) : 0;
    const totalQs = lectureQs + practiceQs;
    const practiceAccuracy = practiceQs > 0 ? Math.round((practiceCorrect / practiceQs) * 100) : null;
    const byDay = Array.from(byDayMap.values()).sort((a, b) => (a.date < b.date ? 1 : -1));

    return { actualMin, videoWatchedMin, videoTotalMin, videoPct, lectureQs, practiceQs, totalQs, practiceCorrect, practiceAccuracy, practiceMin, activeDays: byDay.length, byDay, sessionCount: matched.length };
  }

  function injectStyles() {
    if (document.getElementById('study-hub-styles')) return;
    const st = document.createElement('style');
    st.id = 'study-hub-styles';
    st.textContent = `
      .sh-backdrop{position:fixed;inset:0;z-index:9400;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px)}
      .sh-modal{width:min(680px,100%);max-height:92vh;overflow-y:auto;background:var(--surface,#161b22);border:1px solid var(--border,rgba(255,255,255,.12));border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.45);display:flex;flex-direction:column}
      .sh-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px;border-bottom:1px solid var(--border,rgba(255,255,255,.1));position:sticky;top:0;background:var(--surface,#161b22);z-index:2}
      .sh-title{margin:0;font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px}
      .sh-dot{width:10px;height:10px;border-radius:50%;flex-shrink:0}
      .sh-body{padding:18px 20px;display:flex;flex-direction:column;gap:16px}
      .sh-card{background:var(--surface-2,rgba(255,255,255,.04));border:1px solid var(--border,rgba(255,255,255,.09));border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:12px}
      .sh-bar{height:8px;border-radius:99px;background:rgba(128,128,128,.22);overflow:hidden}
      .sh-bar-fill{height:100%;border-radius:99px;background:var(--accent,#3b82f6);transition:width .25s ease}
      .sh-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px}
      .sh-metric{background:var(--surface,rgba(0,0,0,.18));border:1px solid var(--border,rgba(255,255,255,.07));border-radius:10px;padding:9px 11px}
      .sh-metric-k{font-size:11px;color:var(--muted,#94a3b8);margin-bottom:2px}
      .sh-metric-v{font-size:14px;font-weight:700;font-family:var(--font-mono,monospace)}
      .sh-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
      .sh-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .sh-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
      .sh-ses-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:10px;background:var(--surface,rgba(0,0,0,.16));border:1px solid var(--border,rgba(255,255,255,.07));font-size:13px}
      .sh-ch-card{background:var(--surface,#161b22);border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px}
      .sh-ch-details summary{cursor:pointer;font-size:12.5px;color:var(--accent,#3b82f6);font-weight:600;padding:4px 0}
      .sh-day-row{padding:8px 10px;border-top:1px solid var(--border,rgba(255,255,255,.07));font-size:12px;display:flex;flex-direction:column;gap:4px}
      .sh-live-hint{font-size:12px;font-weight:600;color:var(--accent,#3b82f6)}
      .sh-err{font-size:12px;color:var(--bad,#ef4444);font-weight:500}
      .sh-btn-del{color:var(--bad,#ef4444);border-color:rgba(239,68,68,.35)}
      .sh-btn-del:hover{background:rgba(239,68,68,.12)}
      .sh-toast-wrap{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:10060;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;width:min(92vw,440px)}
      .sh-toast{pointer-events:auto;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 15px;border-radius:12px;background:#111827;color:#f9fafb;border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 32px rgba(0,0,0,.45);font-size:13px;font-weight:600;width:100%}
      .sh-toast-undo{background:var(--accent,#3b82f6);color:#fff;border:none;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer;flex-shrink:0}
      @media(max-width:768px){.sh-backdrop{backdrop-filter:none;-webkit-backdrop-filter:none;background:rgba(0,0,0,.72)}}
      @media(max-width:640px){.sh-grid2,.sh-grid3{grid-template-columns:1fr}.sh-modal{max-height:94vh;border-radius:14px}.sh-toast-wrap{bottom:78px}}
    `;
    document.head.appendChild(st);
  }

  let modalRoot = null;
  let activeSubId = null;
  let activeChapterIdBySub = {};
  let subMode = 'hub'; // hub | lec | prac | newch | editses | act:<key>
  let editingSessionId = null;
  let lapRows = [];
  let isSubmitting = false;
  let lastSubmitFp = '';
  let lastSubmitAt = 0;
  let lastAnalyticsSig = '';
  let selfMutating = false;
  let mountRaf = 0;

  function showActionToast(msg, onUndo) {
    let wrap = document.getElementById('sh-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'sh-toast-wrap';
      wrap.className = 'sh-toast-wrap';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = 'sh-toast';
    const text = document.createElement('span');
    text.textContent = msg;
    el.appendChild(text);
    let timer = null;
    if (typeof onUndo === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sh-toast-undo';
      btn.textContent = 'Undo';
      btn.addEventListener('click', () => {
        if (timer) clearTimeout(timer);
        el.remove();
        onUndo();
      });
      el.appendChild(btn);
    }
    wrap.appendChild(el);
    timer = setTimeout(() => el.remove(), typeof onUndo === 'function' ? 8000 : 3500);
  }

  function isDuplicateSubmit(fp) {
    const now = Date.now();
    if (fp && fp === lastSubmitFp && now - lastSubmitAt < 3000) return true;
    lastSubmitFp = fp;
    lastSubmitAt = now;
    return false;
  }

  function recalcChapterVposLocal(data, chapterId) {
    if (!data || !chapterId) return;
    const ch = (data.chapters || []).find(c => c.id === chapterId);
    if (!ch) return;
    const chName = String(ch.name || '').trim().toLowerCase();
    let maxEnd = 0;
    let sumWatched = 0;
    for (const s of (data.sessions || [])) {
      const match = (s.chapterId && s.chapterId === ch.id)
        || (chName && String(s.chapter || s.chapterName || '').trim().toLowerCase() === chName);
      if (!match) continue;
      if (s.lectureEndSec != null && Number(s.lectureEndSec) > maxEnd) maxEnd = Number(s.lectureEndSec);
      if (s.lectureStartSec != null && s.lectureEndSec != null && Number(s.lectureEndSec) >= Number(s.lectureStartSec)) {
        sumWatched += (Number(s.lectureEndSec) - Number(s.lectureStartSec));
      }
    }
    ch.lastVideoTimestampSec = Math.max(0, Math.round(maxEnd || sumWatched));
  }

  function deleteSessionById(sid, silent = false) {
    const data = getData();
    if (!data || !sid) return false;
    const idx = (data.sessions || []).findIndex(s => s.id === sid);
    if (idx === -1) return false;
    const removed = data.sessions[idx];
    data.sessions.splice(idx, 1);
    if (removed.chapterId) recalcChapterVposLocal(data, removed.chapterId);
    else if (removed.chapter) {
      const ch = (data.chapters || []).find(c => String(c.name || '').trim().toLowerCase() === String(removed.chapter).trim().toLowerCase());
      if (ch) recalcChapterVposLocal(data, ch.id);
    }
    lastAnalyticsSig = '';
    persist('');
    if (!silent) showActionToast('✓ Session deleted');
    return true;
  }

  try { activeChapterIdBySub = JSON.parse(localStorage.getItem('studyos.activeChapters') || '{}'); } catch (_) {}

  function saveActiveChapter(subId, chId) {
    activeChapterIdBySub[subId] = chId;
    try { localStorage.setItem('studyos.activeChapters', JSON.stringify(activeChapterIdBySub)); } catch (_) {}
  }

  function getApp() { return window.StudyApp; }
  function getData() { return getApp()?.getData?.(); }

  function ensureModalRoot() {
    if (!modalRoot) {
      modalRoot = document.createElement('div');
      modalRoot.id = 'study-hub-root';
      document.body.appendChild(modalRoot);
    }
    return modalRoot;
  }

  function closeModal() {
    if (modalRoot) modalRoot.innerHTML = '';
    subMode = 'hub';
    editingSessionId = null;
  }

  function toast(msg, type = 'ok') {
    if (getApp()?.toast) getApp().toast(msg, type);
  }

  function persist(msg) {
    const app = getApp();
    if (!app) return;
    app.save();
    app.render();
    if (msg) toast(msg, 'ok');
    setTimeout(mountChapterAnalytics, 60);
  }

  function getSubjectChapters(data, subId) {
    return (data?.chapters || []).filter(c => c.subjectId === subId)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function getActiveChapter(data, subId) {
    const list = getSubjectChapters(data, subId);
    if (!list.length) return null;
    const savedId = activeChapterIdBySub[subId];
    return list.find(c => c.id === savedId) || list[0];
  }

  function makeId(prefix = 'sh') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function open(subId) {
    injectStyles();
    const data = getData();
    if (!data) return;
    const sub = (data.subjects || []).find(s => s.id === subId) || (data.subjects || []).find(s => !s.archived);
    if (!sub) return;
    activeSubId = sub.id;
    subMode = 'hub';
    editingSessionId = null;
    renderHub();
  }

  function renderHub() {
    const data = getData();
    if (!data) return;
    const sub = (data.subjects || []).find(s => s.id === activeSubId);
    if (!sub) { closeModal(); return; }
    const root = ensureModalRoot();
    const chapterTracked = isChapterSubject(sub, data);
    const today = todayYMD();
    const todaySessions = (data.sessions || []).filter(s => s.subjectId === sub.id && s.date === today);

    let bodyHtml = '';

    if (subMode === 'editses' && editingSessionId) {
      const ses = (data.sessions || []).find(s => s.id === editingSessionId);
      if (!ses) { subMode = 'hub'; return renderHub(); }
      const h = Math.floor((ses.minutes || 0) / 60);
      const m = (ses.minutes || 0) % 60;
      const vidMin = (ses.lectureStartSec != null && ses.lectureEndSec != null && ses.lectureEndSec >= ses.lectureStartSec)
        ? Math.round((ses.lectureEndSec - ses.lectureStartSec) / 60) : 0;
      bodyHtml = `
        <form id="sh-edit-ses-form" class="sh-card">
          <div style="font-weight:700;font-size:15px">Edit Session (${esc(ses.activity)})</div>
          <div class="sh-grid2">
            <div class="field"><label>Activity</label>
              <select name="activity" class="select">
                ${['Lecture', 'Practice', 'Assignment', 'DPP', 'Module', 'Notes', 'Revision'].map(a => `<option ${ses.activity === a ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Chapter / Topic</label><input name="chapter" class="input" value="${esc(ses.chapter || '')}"></div>
          </div>
          <div class="sh-grid2">
            <div class="field"><label>Actual Hours</label><input name="actH" type="number" min="0" max="12" class="input mono" value="${h}"></div>
            <div class="field"><label>Actual Minutes</label><input name="actM" type="number" min="0" max="59" class="input mono" value="${m}"></div>
          </div>
          <div class="sh-grid3">
            <div class="field"><label>Video min (optional)</label><input name="vidMin" type="number" min="0" max="720" class="input mono" value="${vidMin}"></div>
            <div class="field"><label>Questions</label><input name="questions" type="number" min="0" class="input mono" value="${Number(ses.questions) || 0}"></div>
            <div class="field"><label>Correct</label><input name="correct" type="number" min="0" class="input mono" value="${Number(ses.correct) || 0}"></div>
          </div>
          <div class="field"><label>Notes</label><input name="notes" class="input" value="${esc(ses.notes || '')}"></div>
          <div id="sh-form-err" class="sh-err"></div>
          <div class="sh-row" style="justify-content:flex-end">
            <button type="button" class="btn" data-sh="back">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Changes</button>
          </div>
        </form>`;
    } else if (chapterTracked) {
      const chapters = getSubjectChapters(data, sub.id);
      const activeCh = getActiveChapter(data, sub.id);
      const activeAgg = activeCh ? aggregateChapter(activeCh, data.sessions || []) : null;

      if (subMode === 'newch') {
        bodyHtml = `
          <form id="sh-newch-form" class="sh-card">
            <div style="font-weight:700;font-size:15px">New Chapter · ${esc(sub.name)}</div>
            <div class="field"><label>Chapter Name</label><input name="name" class="input" placeholder="e.g. Definite Integration" required></div>
            <div class="sh-grid2">
              <div class="field"><label>One-shot Length (Hours)</label><input name="lenH" type="number" min="0" max="30" class="input mono" value="4"></div>
              <div class="field"><label>Minutes</label><input name="lenM" type="number" min="0" max="59" class="input mono" value="0"></div>
            </div>
            <div class="field"><label>YouTube / PW Lecture URL (optional)</label><input name="url" type="url" class="input" placeholder="https://youtube.com/..."></div>
            <div id="sh-form-err" class="sh-err"></div>
            <div class="sh-row" style="justify-content:flex-end">
              <button type="button" class="btn" data-sh="back">Cancel</button>
              <button type="submit" class="btn btn-primary">Create Chapter</button>
            </div>
          </form>`;
      } else if (subMode === 'lec' && activeCh) {
        const isMaths = String(sub.name || '').toLowerCase().includes('math');
        const remain = activeAgg.videoTotalMin > 0 ? Math.max(0, activeAgg.videoTotalMin - activeAgg.videoWatchedMin) : null;
        bodyHtml = `
          <form id="sh-lec-form" class="sh-card">
            <div style="font-weight:700;font-size:15px">Add Lecture Progress · ${esc(activeCh.name)}</div>
            <div style="font-size:12px;color:var(--muted)">
              Video covered so far: <b>${fmtDur(activeAgg.videoWatchedMin)}</b>${activeAgg.videoTotalMin ? ` / ${fmtDur(activeAgg.videoTotalMin)} (${fmtDur(remain)} left)` : ''}
            </div>
            <div class="sh-grid2">
              <div class="field"><label>Video Watched — Hours</label><input name="vidH" type="number" min="0" max="24" class="input mono" value="0"></div>
              <div class="field"><label>Video Watched — Minutes</label><input name="vidM" type="number" min="0" max="59" class="input mono" value="45"></div>
            </div>
            <div class="sh-grid2">
              <div class="field"><label>Actual Time Spent — Hours</label><input name="actH" type="number" min="0" max="24" class="input mono" value="1"></div>
              <div class="field"><label>Actual Time Spent — Minutes</label><input name="actM" type="number" min="0" max="59" class="input mono" value="0"></div>
            </div>
            <div class="field"><label>Questions attempted during lecture${isMaths ? ' (Maths)' : ' (optional)'}</label>
              <input name="lectureQs" type="number" min="0" max="500" class="input mono" value="0">
            </div>
            <div class="field"><label>Notes / Topics covered</label><input name="notes" class="input" placeholder="e.g. Properties of definite integrals"></div>
            <div id="sh-form-err" class="sh-err"></div>
            <div class="sh-row" style="justify-content:flex-end">
              <button type="button" class="btn" data-sh="back">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Lecture Progress</button>
            </div>
          </form>`;
      } else if (subMode === 'prac' && activeCh) {
        bodyHtml = `
          <form id="sh-prac-form" class="sh-card">
            <div style="font-weight:700;font-size:15px">Add Question Practice · ${esc(activeCh.name)}</div>
            <div class="sh-grid2">
              <div class="field"><label>Questions Attempted</label><input id="sh-pq-q" name="attempted" type="number" min="1" max="500" class="input mono" value="20" required></div>
              <div class="field"><label>Correct Answers</label><input id="sh-pq-c" name="correct" type="number" min="0" max="500" class="input mono" value="16" required></div>
            </div>
            <div id="sh-prac-acc" class="sh-live-hint">Live accuracy: 80%</div>
            <div class="sh-grid2">
              <div class="field"><label>Actual Time — Hours</label><input name="actH" type="number" min="0" max="24" class="input mono" value="0"></div>
              <div class="field"><label>Actual Time — Minutes</label><input name="actM" type="number" min="0" max="59" class="input mono" value="45"></div>
            </div>
            <div class="field"><label>Mistakes / Weak areas</label><input name="notes" class="input" placeholder="e.g. Silly sign error in integration by parts"></div>
            <div id="sh-form-err" class="sh-err"></div>
            <div class="sh-row" style="justify-content:flex-end">
              <button type="button" class="btn" data-sh="back">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Practice</button>
            </div>
          </form>`;
      } else {
        // Main Active Chapter Card
        if (activeCh && activeAgg) {
          const safeUrl = activeCh.url && /^https?:\/\//i.test(activeCh.url) ? activeCh.url : '';
          bodyHtml += `
            <div class="sh-card">
              <div class="sh-row" style="justify-content:space-between">
                <div>
                  <div style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:700">Active Chapter</div>
                  <div style="font-size:18px;font-weight:700;margin-top:2px">${esc(activeCh.name)}</div>
                </div>
                <div class="sh-row">
                  ${safeUrl ? `<a class="btn btn-sm" href="${esc(safeUrl)}" target="_blank" rel="noopener">Open lecture ↗</a>` : ''}
                  <button type="button" class="btn btn-sm" data-sh="newch">+ New Chapter</button>
                </div>
              </div>
              ${chapters.length > 1 ? `
                <div class="sh-row">
                  <label style="font-size:12px;color:var(--muted)">Switch chapter:</label>
                  <select class="select" id="sh-ch-switch" style="max-width:260px;padding:6px 10px;font-size:12.5px">
                    ${chapters.map(c => `<option value="${esc(c.id)}" ${c.id === activeCh.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                  </select>
                </div>` : ''}
              <div>
                <div class="sh-row" style="justify-content:space-between;font-size:12px;margin-bottom:5px">
                  <span>Video progress: <b>${fmtDur(activeAgg.videoWatchedMin)}${activeAgg.videoTotalMin ? ` / ${fmtDur(activeAgg.videoTotalMin)}` : ''}</b></span>
                  <span class="mono" style="font-weight:700;color:var(--accent)">${activeAgg.videoPct}% video</span>
                </div>
                <div class="sh-bar"><div class="sh-bar-fill" style="width:${activeAgg.videoPct}%"></div></div>
              </div>
              <div class="sh-metrics">
                <div class="sh-metric"><div class="sh-metric-k">One-shot length</div><div class="sh-metric-v">${activeAgg.videoTotalMin ? fmtDur(activeAgg.videoTotalMin) : '—'}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Actual study time</div><div class="sh-metric-v">${fmtDur(activeAgg.actualMin)}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Questions</div><div class="sh-metric-v">${activeAgg.totalQs} / 25</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Correct</div><div class="sh-metric-v">${activeAgg.practiceCorrect}${activeAgg.practiceAccuracy != null ? ` (${activeAgg.practiceAccuracy}%)` : ''}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Practice time</div><div class="sh-metric-v">${fmtDur(activeAgg.practiceMin)}</div></div>
              </div>
              <div class="sh-row">
                <button type="button" class="btn btn-primary" data-sh="lec">+ Add lecture progress</button>
                <button type="button" class="btn" data-sh="prac">+ Add question practice</button>
              </div>
            </div>`;

          if (chapters.length > 1) {
            bodyHtml += `
              <details class="sh-card sh-ch-details">
                <summary>Chapter History (${chapters.length - 1} earlier)</summary>
                <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
                  ${chapters.filter(c => c.id !== activeCh.id).map(c => {
                    const a = aggregateChapter(c, data.sessions || []);
                    return `<div class="sh-ses-item">
                      <div><b>${esc(c.name)}</b><div style="font-size:11.5px;color:var(--muted)">${a.videoPct}% video · ${a.totalQs} Qs · ${fmtDur(a.actualMin)} actual · ${esc(c.status)}</div></div>
                      <button type="button" class="btn btn-sm" data-sh="switch-ch" data-cid="${esc(c.id)}">Set active</button>
                    </div>`;
                  }).join('')}
                </div>
              </details>`;
          }
        } else {
          bodyHtml += `
            <div class="sh-card" style="text-align:center;padding:26px">
              <div style="font-weight:700;font-size:15px">No chapters yet for ${esc(sub.name)}</div>
              <div style="font-size:13px;color:var(--muted)">Create your first chapter with its one-shot length and lecture URL to track video % and questions accurately.</div>
              <div style="margin-top:8px"><button type="button" class="btn btn-primary" data-sh="newch">+ New Chapter</button></div>
            </div>`;
        }
      }
    } else {
      // Non-chapter subjects: Drawing, LR, English, GK, Custom
      const kind = subjectKind(sub);
      if (subMode.startsWith('act:')) {
        const actKey = subMode.slice(4);
        const isLR = actKey === 'lr_prac';
        const hasVid = actKey === 'Lecture';
        const hasQ = ['lr_prac', 'Practice', 'DPP', 'Module'].includes(actKey);
        bodyHtml = `
          <form id="sh-act-form" class="sh-card" data-act="${esc(actKey)}">
            <div style="font-weight:700;font-size:15px">${esc(sub.name)} · ${esc(actKey === 'lr_prac' ? 'Chapter Study & Question Practice' : actKey)}</div>
            <div class="field"><label>${isLR ? 'Chapters covered (comma-separated)' : 'Topic / Title'}</label>
              <input name="chapter" class="input" placeholder="${isLR ? 'e.g. Coding-Decoding, Syllogism' : 'e.g. Topic covered'}">
            </div>
            <div class="sh-grid2">
              <div class="field"><label>Actual Time — Hours</label><input name="actH" type="number" min="0" max="12" class="input mono" value="0"></div>
              <div class="field"><label>Actual Time — Minutes</label><input name="actM" type="number" min="0" max="59" class="input mono" value="45"></div>
            </div>
            ${hasVid ? `
              <div class="sh-grid2">
                <div class="field"><label>Original Video Length — Hours (opt)</label><input name="vidH" type="number" min="0" max="12" class="input mono" value="0"></div>
                <div class="field"><label>Minutes (opt)</label><input name="vidM" type="number" min="0" max="59" class="input mono" value="0"></div>
              </div>` : ''}
            ${hasQ ? `
              <div class="sh-grid3">
                <div class="field"><label>Attempted</label><input name="attempted" type="number" min="0" class="input mono" value="0"></div>
                <div class="field"><label>Correct</label><input name="correct" type="number" min="0" class="input mono" value="0"></div>
                <div class="field"><label>Unanswered</label><input name="unanswered" type="number" min="0" class="input mono" value="0"></div>
              </div>` : ''}
            <div class="field"><label>${actKey === 'Weekly Assignment' ? 'Score / Feedback / Notes' : 'Notes'}</label>
              <input name="notes" class="input" placeholder="Optional notes">
            </div>
            <div id="sh-form-err" class="sh-err"></div>
            <div class="sh-row" style="justify-content:flex-end">
              <button type="button" class="btn" data-sh="back">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Session</button>
            </div>
          </form>`;
      } else {
        const cards = kind === 'drawing'
          ? [{ k: 'Lecture', d: 'Actual time + optional original video duration & topic.' }, { k: 'Weekly Assignment', d: 'Track time, submission status & score/feedback.' }]
          : kind === 'lr'
          ? [{ k: 'lr_prac', label: 'Chapter study & question practice', d: 'Log chapters, attempted/correct/unanswered & focused time.' }]
          : kind === 'english'
          ? [{ k: 'Lecture', d: 'Focused lecture study.' }, { k: 'DPP', d: 'Daily practice paper with accuracy.' }, { k: 'Module', d: 'Module exercises & counts.' }]
          : kind === 'gk'
          ? [{ k: 'Notes', label: 'Notes study', d: 'Topic revision & time.' }, { k: 'DPP', label: 'DPP practice', d: 'Practice questions & accuracy.' }]
          : [{ k: 'Lecture', d: 'Actual time + optional original video duration.' }, { k: 'Practice', d: 'Questions, correct answers & accuracy.' }];
        bodyHtml += `<div class="sh-card"><div style="font-weight:700;font-size:14px">Log an activity for ${esc(sub.name)}</div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${cards.map(c => `<div class="sh-ses-item">
              <div><b>${esc(c.label || c.k)}</b><div style="font-size:11.5px;color:var(--muted)">${esc(c.d)}</div></div>
              <button type="button" class="btn btn-primary btn-sm" data-sh="open-act" data-act="${esc(c.k)}">+ Log</button>
            </div>`).join('')}
          </div>
          <div style="padding-top:6px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12px;color:var(--muted)">Want full chapter &amp; video % tracking?</span>
            <button type="button" class="btn btn-sm" data-sh="enable-chapters">Enable Chapters</button>
          </div>
        </div>`;
      }
    }

    // Today's sessions list (always visible at bottom of hub)
    if (subMode === 'hub') {
      bodyHtml += `
        <div class="sh-card">
          <div class="sh-row" style="justify-content:space-between">
            <div style="font-weight:700;font-size:13.5px">Today's Sessions (${todaySessions.length})</div>
            <span style="font-size:12px;color:var(--muted)">${fmtDur(todaySessions.reduce((a, b) => a + (Number(b.minutes) || 0), 0))} total</span>
          </div>
          ${todaySessions.length ? todaySessions.map(s => {
            const vidMin = (s.lectureStartSec != null && s.lectureEndSec != null && s.lectureEndSec >= s.lectureStartSec)
              ? Math.round((s.lectureEndSec - s.lectureStartSec) / 60) : 0;
            const parts = [s.activity || 'Study', `${fmtDur(s.minutes)} actual`];
            if (vidMin > 0) parts.push(`video ${fmtDur(vidMin)}`);
            if (s.questions > 0) parts.push(isLecAct(s.activity) ? `${s.questions} lecture Qs` : `${s.questions} Qs / ${s.correct} correct`);
            return `<div class="sh-ses-item">
              <div><b>${esc(s.chapter || sub.name)}</b><div style="font-size:11.5px;color:var(--muted)">${esc(parts.join(' · '))}</div></div>
              <div class="sh-row">
                <button type="button" class="btn btn-ghost btn-sm" data-sh="edit-ses" data-sid="${esc(s.id)}">Edit</button>
                <button type="button" class="btn btn-sm sh-btn-del" data-sh="del-ses" data-sid="${esc(s.id)}">Delete</button>
              </div>
            </div>`;
          }).join('') : `<div style="font-size:12.5px;color:var(--muted)">No sessions logged today for ${esc(sub.name)} yet.</div>`}
        </div>`;
    }

    root.innerHTML = `
      <div class="sh-backdrop" data-sh="backdrop">
        <div class="sh-modal" role="dialog" aria-modal="true" aria-label="${esc(sub.name)} Study Hub">
          <div class="sh-head">
            <h3 class="sh-title"><span class="sh-dot" style="background:${esc(sub.color || '#2563eb')}"></span>${esc(sub.name)} Study Hub</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-sh="close">✕</button>
          </div>
          <div class="sh-body">${bodyHtml}</div>
        </div>
      </div>`;

    // Bind live accuracy preview on practice form
    const qEl = document.getElementById('sh-pq-q');
    const cEl = document.getElementById('sh-pq-c');
    const accEl = document.getElementById('sh-prac-acc');
    const updateAcc = () => {
      const q = Math.max(0, Number(qEl?.value) || 0);
      const c = Math.max(0, Number(cEl?.value) || 0);
      if (!accEl) return;
      if (c > q) { accEl.textContent = 'Correct cannot exceed attempted!'; accEl.style.color = 'var(--bad,#ef4444)'; }
      else { accEl.textContent = q > 0 ? `Live accuracy: ${Math.round((c / q) * 100)}%` : 'Enter questions attempted'; accEl.style.color = 'var(--accent,#3b82f6)'; }
    };
    qEl?.addEventListener('input', updateAcc);
    cEl?.addEventListener('input', updateAcc);

    document.getElementById('sh-ch-switch')?.addEventListener('change', (e) => {
      saveActiveChapter(sub.id, e.target.value);
      renderHub();
    });

    bindHubForms(sub, data);
  }

  function bindHubForms(sub, data) {
    const errBox = () => document.getElementById('sh-form-err');
    const lockBtn = (form) => {
      const btn = form?.querySelector('button[type="submit"]');
      if (!btn) return () => {};
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Saving…';
      return () => { btn.disabled = false; btn.textContent = orig; };
    };

    document.getElementById('sh-newch-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      const lenMin = Math.max(0, (Number(fd.get('lenH')) || 0) * 60 + (Number(fd.get('lenM')) || 0));
      if (!name) { errBox().textContent = 'Enter a chapter name.'; return; }
      const fp = `newch:${sub.id}:${name.toLowerCase()}:${lenMin}`;
      if (isDuplicateSubmit(fp)) return;
      isSubmitting = true;
      const unlock = lockBtn(e.target);
      try {
        const ch = {
          id: makeId('ch'),
          subjectId: sub.id,
          name,
          status: 'In Progress',
          confidence: 3,
          lectureTotalMin: lenMin,
          lastVideoTimestampSec: 0,
          practiceTarget: 25,
          notes: '',
          url: String(fd.get('url') || '').trim(),
          createdAt: Date.now()
        };
        data.chapters = data.chapters || [];
        data.chapters.push(ch);
        saveActiveChapter(sub.id, ch.id);
        subMode = 'hub';
        lastAnalyticsSig = '';
        renderHub();
        persist('');
        showActionToast(`✓ Chapter created · ${name}`);
      } catch (err) {
        unlock();
        if (errBox()) errBox().textContent = err?.message || 'Could not create chapter.';
      } finally {
        isSubmitting = false;
      }
    });

    document.getElementById('sh-lec-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const fd = new FormData(e.target);
      const activeCh = getActiveChapter(data, sub.id);
      if (!activeCh) return;
      const agg = aggregateChapter(activeCh, data.sessions || []);
      const vidMin = Math.max(0, (Number(fd.get('vidH')) || 0) * 60 + (Number(fd.get('vidM')) || 0));
      const actMin = Math.max(0, (Number(fd.get('actH')) || 0) * 60 + (Number(fd.get('actM')) || 0));
      const lecQs = Math.max(0, Math.round(Number(fd.get('lectureQs')) || 0));
      if (actMin < 1 && vidMin < 1) { errBox().textContent = 'Enter actual time or video watched.'; return; }
      if (agg.videoTotalMin > 0 && agg.videoWatchedMin + vidMin > agg.videoTotalMin + 1) {
        errBox().textContent = `Video watched (${fmtDur(agg.videoWatchedMin)} + ${fmtDur(vidMin)} = ${fmtDur(agg.videoWatchedMin + vidMin)}) would exceed chapter length (${fmtDur(agg.videoTotalMin)}).`;
        return;
      }
      const fp = `lec:${sub.id}:${activeCh.id}:${vidMin}:${actMin}:${lecQs}`;
      if (isDuplicateSubmit(fp)) return;
      isSubmitting = true;
      const unlock = lockBtn(e.target);
      try {
        const startSec = Math.max(0, Number(activeCh.lastVideoTimestampSec) || 0);
        const endSec = startSec + vidMin * 60;
        activeCh.lastVideoTimestampSec = endSec;
        const sesId = makeId('ses');
        data.sessions = data.sessions || [];
        data.sessions.unshift({
          id: sesId,
          date: todayYMD(),
          subjectId: sub.id,
          chapterId: activeCh.id,
          chapter: activeCh.name,
          activity: 'Lecture',
          minutes: Math.max(1, actMin || vidMin),
          questions: lecQs,
          correct: 0,
          lectureStartSec: vidMin > 0 ? startSec : null,
          lectureEndSec: vidMin > 0 ? endSec : null,
          notes: String(fd.get('notes') || '').trim(),
          source: 'manual',
          createdAt: Date.now()
        });
        subMode = 'hub';
        lastAnalyticsSig = '';
        renderHub();
        persist('');
        showActionToast(
          `✓ Lecture saved · ${fmtDur(vidMin || actMin)} (${activeCh.name})`,
          () => { deleteSessionById(sesId, true); renderHub(); showActionToast('↩ Undone'); }
        );
      } catch (err) {
        unlock();
        if (errBox()) errBox().textContent = err?.message || 'Could not save lecture.';
      } finally {
        isSubmitting = false;
      }
    });

    document.getElementById('sh-prac-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const fd = new FormData(e.target);
      const activeCh = getActiveChapter(data, sub.id);
      if (!activeCh) return;
      const q = Math.max(0, Math.round(Number(fd.get('attempted')) || 0));
      const c = Math.max(0, Math.round(Number(fd.get('correct')) || 0));
      const actMin = Math.max(0, (Number(fd.get('actH')) || 0) * 60 + (Number(fd.get('actM')) || 0));
      if (q < 1) { errBox().textContent = 'Enter at least 1 question attempted.'; return; }
      if (c > q) { errBox().textContent = 'Correct answers cannot exceed attempted.'; return; }
      if (actMin < 1) { errBox().textContent = 'Enter actual practice time (>= 1m).'; return; }
      const fp = `prac:${sub.id}:${activeCh.id}:${q}:${c}:${actMin}`;
      if (isDuplicateSubmit(fp)) return;
      isSubmitting = true;
      const unlock = lockBtn(e.target);
      try {
        const sesId = makeId('ses');
        data.sessions = data.sessions || [];
        data.sessions.unshift({
          id: sesId,
          date: todayYMD(),
          subjectId: sub.id,
          chapterId: activeCh.id,
          chapter: activeCh.name,
          activity: 'Practice',
          minutes: actMin,
          questions: q,
          correct: c,
          incorrect: Math.max(0, q - c),
          notes: String(fd.get('notes') || '').trim(),
          source: 'manual',
          createdAt: Date.now()
        });
        subMode = 'hub';
        lastAnalyticsSig = '';
        renderHub();
        persist('');
        showActionToast(
          `✓ Practice saved · ${q} Qs (${c} correct)`,
          () => { deleteSessionById(sesId, true); renderHub(); showActionToast('↩ Undone'); }
        );
      } catch (err) {
        unlock();
        if (errBox()) errBox().textContent = err?.message || 'Could not save practice.';
      } finally {
        isSubmitting = false;
      }
    });

    document.getElementById('sh-act-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const form = e.target;
      const actKey = form.dataset.act || 'Study';
      const fd = new FormData(form);
      const actMin = Math.max(0, (Number(fd.get('actH')) || 0) * 60 + (Number(fd.get('actM')) || 0));
      if (actMin < 1) { errBox().textContent = 'Enter at least 1 minute.'; return; }
      const vidMin = Math.max(0, (Number(fd.get('vidH')) || 0) * 60 + (Number(fd.get('vidM')) || 0));
      const q = Math.max(0, Math.round(Number(fd.get('attempted')) || 0));
      const c = Math.max(0, Math.round(Number(fd.get('correct')) || 0));
      const u = Math.max(0, Math.round(Number(fd.get('unanswered')) || 0));
      if (c > q) { errBox().textContent = 'Correct answers cannot exceed attempted.'; return; }
      const fp = `act:${sub.id}:${actKey}:${actMin}:${q}:${c}`;
      if (isDuplicateSubmit(fp)) return;
      isSubmitting = true;
      const unlock = lockBtn(form);
      try {
        const sesId = makeId('ses');
        const label = actKey === 'lr_prac' ? 'Practice' : actKey;
        data.sessions = data.sessions || [];
        data.sessions.unshift({
          id: sesId,
          date: todayYMD(),
          subjectId: sub.id,
          chapter: String(fd.get('chapter') || '').trim(),
          activity: label,
          minutes: actMin,
          questions: q,
          correct: c,
          incorrect: Math.max(0, q - c),
          unanswered: u,
          lectureStartSec: vidMin > 0 ? 0 : null,
          lectureEndSec: vidMin > 0 ? vidMin * 60 : null,
          notes: String(fd.get('notes') || '').trim(),
          source: 'manual',
          createdAt: Date.now()
        });
        subMode = 'hub';
        lastAnalyticsSig = '';
        renderHub();
        persist('');
        showActionToast(
          `✓ ${label} saved · ${fmtDur(actMin)}`,
          () => { deleteSessionById(sesId, true); renderHub(); showActionToast('↩ Undone'); }
        );
      } catch (err) {
        unlock();
        if (errBox()) errBox().textContent = err?.message || 'Could not save session.';
      } finally {
        isSubmitting = false;
      }
    });

    document.getElementById('sh-edit-ses-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const ses = (data.sessions || []).find(s => s.id === editingSessionId);
      if (!ses) return;
      const fd = new FormData(e.target);
      const actMin = Math.max(1, (Number(fd.get('actH')) || 0) * 60 + (Number(fd.get('actM')) || 0));
      const vidMin = Math.max(0, Math.round(Number(fd.get('vidMin')) || 0));
      const q = Math.max(0, Math.round(Number(fd.get('questions')) || 0));
      const c = Math.max(0, Math.round(Number(fd.get('correct')) || 0));
      if (c > q) { errBox().textContent = 'Correct answers cannot exceed attempted.'; return; }
      isSubmitting = true;
      const unlock = lockBtn(e.target);
      try {
        ses.activity = String(fd.get('activity') || ses.activity);
        ses.chapter = String(fd.get('chapter') || '').trim();
        ses.minutes = actMin;
        ses.questions = q;
        ses.correct = c;
        ses.incorrect = Math.max(0, q - c);
        if (vidMin > 0) {
          const base = ses.lectureStartSec != null ? Number(ses.lectureStartSec) : 0;
          ses.lectureStartSec = base;
          ses.lectureEndSec = base + vidMin * 60;
        }
        ses.notes = String(fd.get('notes') || '').trim();
        if (ses.chapterId) recalcChapterVposLocal(data, ses.chapterId);
        editingSessionId = null;
        subMode = 'hub';
        lastAnalyticsSig = '';
        renderHub();
        persist('');
        showActionToast('✓ Session updated');
      } catch (err) {
        unlock();
        if (errBox()) errBox().textContent = err?.message || 'Could not update session.';
      } finally {
        isSubmitting = false;
      }
    });
  }

  // Focus Center Multi-Lap Modal with h:mm Video Timeline
  let lapModalElapsedMs = 0;
  let lapModalAlreadyLoggedMin = 0;

  function openLapModal(defaultMin = 0) {
    injectStyles();
    const data = getData();
    if (!data) return;
    const activeSubs = (data.subjects || []).filter(s => !s.archived);
    if (!activeSubs.length) return;
    let lastSub = '';
    try { lastSub = localStorage.getItem('studyos.lastSubjectId') || ''; } catch (_) {}
    const sub = activeSubs.find(s => s.id === lastSub) || activeSubs[0];
    const ch = getActiveChapter(data, sub.id);
    const startMin = ch ? Math.round((Number(ch.lastVideoTimestampSec) || 0) / 60) : 0;
    const timer = getApp()?.getTimer?.();
    const curElapsedMs = Math.max(0, (Number(timer?.elapsedSec) || 0) * 1000);
    const lastLapMs = Math.max(0, Number(timer?.lastLapElapsedMs) || 0);
    const deltaMs = Math.max(0, curElapsedMs - lastLapMs);
    lapModalElapsedMs = curElapsedMs;
    lapModalAlreadyLoggedMin = Math.max(0, Math.round(Number(timer?.loggedLapMin) || 0));

    const elapsedMin = defaultMin > 0
      ? defaultMin
      : (timer && (timer.running || timer.elapsedSec > 0)
        ? Math.max(1, Math.round(deltaMs / 60000))
        : 30);

    lapRows = [{
      id: makeId('lap'),
      subjectId: sub.id,
      activity: 'Lecture',
      chapterId: ch?.id || '',
      minutes: elapsedMin,
      from: formatHmm(startMin),
      to: formatHmm(startMin + Math.min(elapsedMin, 60)),
      questions: 0,
      correct: 0,
      notes: ''
    }];
    renderLapModal();
  }

  function renderLapModal() {
    const data = getData();
    if (!data) return;
    const root = ensureModalRoot();
    const activeSubs = (data.subjects || []).filter(s => !s.archived);

    const rowsHtml = lapRows.map((row, idx) => {
      const sub = activeSubs.find(s => s.id === row.subjectId) || activeSubs[0];
      const chList = getSubjectChapters(data, sub.id);
      const isLec = isLecAct(row.activity);
      const isPrac = isPracAct(row.activity);
      const fMin = parseHmm(row.from);
      const tMin = parseHmm(row.to);
      const ch = chList.find(c => c.id === row.chapterId) || null;
      const vidDelta = (fMin != null && tMin != null && tMin >= fMin) ? (tMin - fMin) : null;
      const overCap = ch && ch.lectureTotalMin > 0 && tMin != null && tMin > ch.lectureTotalMin;

      return `
        <div class="sh-card" data-lap-idx="${idx}">
          <div class="sh-row" style="justify-content:space-between">
            <b>Lap ${idx + 1}</b>
            <div class="sh-row">
              ${lapRows.length === 1 ? `<button type="button" class="btn btn-sm" data-sh="split-lap" data-idx="${idx}">Split</button>` : ''}
              ${lapRows.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--bad)" data-sh="rm-lap" data-idx="${idx}">Remove</button>` : ''}
            </div>
          </div>
          <div class="sh-grid3">
            <div class="field"><label>Subject</label>
              <select class="select" data-lap-field="subjectId" data-idx="${idx}">
                ${activeSubs.map(s => `<option value="${esc(s.id)}" ${s.id === row.subjectId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Activity</label>
              <select class="select" data-lap-field="activity" data-idx="${idx}">
                ${['Lecture', 'Practice', 'Revision', 'DPP', 'Module', 'Notes', 'Assignment'].map(a => `<option ${row.activity === a ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Actual Min</label>
              <input type="number" min="1" max="720" class="input mono" data-lap-field="minutes" data-idx="${idx}" value="${row.minutes}">
            </div>
          </div>
          ${chList.length ? `
            <div class="field"><label>Chapter</label>
              <select class="select" data-lap-field="chapterId" data-idx="${idx}">
                <option value="">(None / General)</option>
                ${chList.map(c => `<option value="${esc(c.id)}" ${c.id === row.chapterId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              </select>
            </div>` : ''}
          ${isLec ? `
            <div class="sh-grid2">
              <div class="field"><label>Video started at (h:mm)</label><input class="input mono" data-lap-field="from" data-idx="${idx}" value="${esc(row.from)}" placeholder="0:00"></div>
              <div class="field"><label>Video now at (h:mm)</label><input class="input mono" data-lap-field="to" data-idx="${idx}" value="${esc(row.to)}" placeholder="0:45"></div>
            </div>
            <div class="${overCap ? 'sh-err' : 'sh-live-hint'}" data-lap-hint="${idx}">
              ${overCap ? `Exceeds chapter length (${formatHmm(ch.lectureTotalMin)})` : (vidDelta != null ? `Video watched: ${fmtDur(vidDelta)}${ch?.lectureTotalMin ? ` / ${formatHmm(ch.lectureTotalMin)}` : ''}` : 'Enter valid h:mm timestamps')}
            </div>` : ''}
          <div class="sh-grid2">
            <div class="field"><label>${isLec ? 'Lecture Qs (opt)' : 'Questions attempted'}</label><input type="number" min="0" class="input mono" data-lap-field="questions" data-idx="${idx}" value="${row.questions}"></div>
            ${isPrac ? `<div class="field"><label>Correct answers</label><input type="number" min="0" class="input mono" data-lap-field="correct" data-idx="${idx}" value="${row.correct}"></div>` : `<div class="field"><label>Notes</label><input class="input" data-lap-field="notes" data-idx="${idx}" value="${esc(row.notes)}" placeholder="Optional"></div>`}
          </div>
          ${isPrac ? `<div class="field"><label>Notes</label><input class="input" data-lap-field="notes" data-idx="${idx}" value="${esc(row.notes)}" placeholder="Optional"></div>` : ''}
        </div>`;
    }).join('');

    const deltaMinHint = lapModalAlreadyLoggedMin > 0
      ? `<div class="sh-live-hint" style="padding:8px 12px;border-radius:10px;background:rgba(59,130,246,.1)">Already logged this timer run: <b>${fmtDur(lapModalAlreadyLoggedMin)}</b> · Remaining unlogged delta pre-filled so nothing is double-counted.</div>`
      : '';

    root.innerHTML = `
      <div class="sh-backdrop" data-sh="backdrop">
        <div class="sh-modal" role="dialog" aria-modal="true" aria-label="What did you study?">
          <div class="sh-head">
            <h3 class="sh-title">What did you study?</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-sh="close">✕</button>
          </div>
          <div class="sh-body">
            ${deltaMinHint}
            ${rowsHtml}
            <div id="sh-lap-err" class="sh-err"></div>
            <div class="sh-row" style="justify-content:space-between">
              <button type="button" class="btn btn-sm" data-sh="add-lap">+ Add lap</button>
              <div class="sh-row">
                <button type="button" class="btn" data-sh="close">Cancel</button>
                <button type="button" class="btn btn-primary" data-sh="save-laps">Save ${lapRows.length} Lap${lapRows.length > 1 ? 's' : ''}</button>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    root.querySelectorAll('[data-lap-field]').forEach((el) => {
      const ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const idx = Number(el.dataset.idx);
        const field = el.dataset.lapField;
        const row = lapRows[idx];
        if (!row) return;
        row[field] = ['minutes', 'questions', 'correct'].includes(field) ? Number(el.value) || 0 : el.value;
        if (field === 'subjectId') {
          const ch = getActiveChapter(data, row.subjectId);
          row.chapterId = ch?.id || '';
          const sm = ch ? Math.round((Number(ch.lastVideoTimestampSec) || 0) / 60) : 0;
          row.from = formatHmm(sm);
          row.to = formatHmm(sm + Math.min(row.minutes || 30, 60));
          renderLapModal();
        } else if (field === 'activity' || field === 'chapterId') {
          if (field === 'chapterId') {
            const ch = (data.chapters || []).find(c => c.id === row.chapterId);
            if (ch) {
              const sm = Math.round((Number(ch.lastVideoTimestampSec) || 0) / 60);
              row.from = formatHmm(sm);
              row.to = formatHmm(sm + Math.min(row.minutes || 30, 60));
            }
          }
          renderLapModal();
        } else if (field === 'from' || field === 'to') {
          const hint = root.querySelector(`[data-lap-hint="${idx}"]`);
          const fMin = parseHmm(row.from);
          const tMin = parseHmm(row.to);
          const ch = (data.chapters || []).find(c => c.id === row.chapterId);
          if (hint) {
            if (fMin == null || tMin == null) { hint.className = 'sh-err'; hint.textContent = 'Use h:mm format (e.g. 1:30).'; }
            else if (tMin < fMin) { hint.className = 'sh-err'; hint.textContent = 'End time must be >= start time.'; }
            else if (ch && ch.lectureTotalMin > 0 && tMin > ch.lectureTotalMin) { hint.className = 'sh-err'; hint.textContent = `Exceeds chapter length (${formatHmm(ch.lectureTotalMin)}).`; }
            else { hint.className = 'sh-live-hint'; hint.textContent = `Video watched: ${fmtDur(tMin - fMin)}${ch?.lectureTotalMin ? ` / ${formatHmm(ch.lectureTotalMin)}` : ''}`; }
          }
        }
      });
    });
  }

  function saveAllLaps() {
    if (isSubmitting) return;
    const data = getData();
    if (!data) return;
    const errEl = document.getElementById('sh-lap-err');
    const toInsert = [];

    for (let i = 0; i < lapRows.length; i++) {
      const r = lapRows[i];
      const mins = Math.max(1, Math.round(Number(r.minutes) || 0));
      const qs = Math.max(0, Math.round(Number(r.questions) || 0));
      const cor = Math.max(0, Math.round(Number(r.correct) || 0));
      if (isPracAct(r.activity) && cor > qSafe(qs)) {
        if (errEl) errEl.textContent = `Lap ${i + 1}: Correct answers cannot exceed attempted.`;
        return;
      }
      const ch = (data.chapters || []).find(c => c.id === r.chapterId) || null;
      let startSec = null, endSec = null;
      if (isLecAct(r.activity) && (r.from || r.to)) {
        const fMin = parseHmm(r.from);
        const tMin = parseHmm(r.to);
        if (fMin == null || tMin == null) { if (errEl) errEl.textContent = `Lap ${i + 1}: Invalid h:mm timestamp.`; return; }
        if (tMin < fMin) { if (errEl) errEl.textContent = `Lap ${i + 1}: Video end time must be >= start time.`; return; }
        if (ch && ch.lectureTotalMin > 0 && tMin > ch.lectureTotalMin) {
          if (errEl) errEl.textContent = `Lap ${i + 1}: Video time exceeds chapter length (${formatHmm(ch.lectureTotalMin)}).`;
          return;
        }
        startSec = fMin * 60;
        endSec = tMin * 60;
      }
      toInsert.push({ r, ch, mins, qs, cor: Math.min(qs, cor), startSec, endSec });
    }

    const fp = `laps:${toInsert.map(x => `${x.r.subjectId}:${x.r.activity}:${x.mins}:${x.endSec}`).join('|')}`;
    if (isDuplicateSubmit(fp)) return;
    isSubmitting = true;
    const saveBtn = document.querySelector('[data-sh="save-laps"]');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; }

    try {
      const app = getApp();
      const timer = app?.getTimer?.();
      const timerActive = Boolean(timer && (timer.running || timer.elapsedSec > 0));
      const baseLapCount = Number(timer?.lapCount) || 0;
      const timerKey = timer?.sessionKey || null;
      const insertedIds = [];
      const createdSessions = [];
      let totalLapMins = 0;

      data.sessions = data.sessions || [];
      for (let i = 0; i < toInsert.length; i++) {
        const item = toInsert[i];
        totalLapMins += item.mins;
        if (item.ch && item.endSec != null && item.endSec > (item.ch.lastVideoTimestampSec || 0)) {
          item.ch.lastVideoTimestampSec = item.endSec;
        }
        const idemKey = (timerActive && timerKey)
          ? `timer:${timerKey}:lap:${baseLapCount + i + 1}`
          : `lap:${item.r.id}`;
        const sesObj = {
          id: item.r.id,
          clientId: idemKey,
          idempotencyKey: idemKey,
          date: todayYMD(),
          subjectId: item.r.subjectId,
          chapterId: item.ch?.id || null,
          chapter: item.ch?.name || '',
          activity: item.r.activity || 'Lecture',
          minutes: item.mins,
          questions: item.qs,
          correct: item.cor,
          incorrect: Math.max(0, item.qs - item.cor),
          lectureStartSec: item.startSec,
          lectureEndSec: item.endSec,
          notes: String(item.r.notes || '').trim(),
          source: 'focus',
          createdAt: Date.now()
        };
        insertedIds.push(item.r.id);
        createdSessions.push(sesObj);
        data.sessions.unshift(sesObj);
        try { localStorage.setItem('studyos.lastSubjectId', item.r.subjectId); } catch (_) {}
      }

      if (timerActive && app?.recordTimerLap) {
        const curElapsedMs = Math.max(lapModalElapsedMs, (Number(timer?.elapsedSec) || 0) * 1000);
        app.recordTimerLap(totalLapMins, curElapsedMs);
      }

      lastAnalyticsSig = '';
      closeModal();
      persist('');

      // Directly persist every lap to PostgreSQL (with studyos.syncOutbox.v1 fallback if offline)
      if (window.StudyCloudSync?.isActive?.() && window.StudyCloudSync?.syncSessionNow) {
        for (const sesObj of createdSessions) {
          window.StudyCloudSync.syncSessionNow(sesObj);
        }
      }

      showActionToast(
        `✓ Saved ${toInsert.length} study lap${toInsert.length > 1 ? 's' : ''} (${fmtDur(totalLapMins)})`,
        () => {
          insertedIds.forEach(id => deleteSessionById(id, true));
          showActionToast('↩ Undone');
        }
      );
    } catch (err) {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = `Save ${lapRows.length} Lap${lapRows.length > 1 ? 's' : ''}`; }
      if (errEl) errEl.textContent = err?.message || 'Could not save laps.';
    } finally {
      isSubmitting = false;
    }
  }
  const qSafe = (n) => Math.max(0, n);

  // Rich Chapter Analytics Panel (mounted inside Subjects & Chapters view)
  function computeAnalyticsSig(data) {
    const chs = data?.chapters || [];
    const ses = data?.sessions || [];
    const lastSes = ses[0]?.id || '';
    const vposSum = chs.reduce((a, c) => a + (Number(c.lastVideoTimestampSec) || 0) + (Number(c.lectureTotalMin) || 0), 0);
    return `${chs.length}:${ses.length}:${lastSes}:${vposSum}`;
  }

  function mountChapterAnalytics() {
    if (selfMutating) return;
    const view = getApp()?.getView?.();
    if (view !== 'subjects') return;
    const container = document.querySelector('#view-root') || document.querySelector('.view-body') || document.querySelector('main');
    if (!container) return;
    let host = document.getElementById('sh-chapter-analytics');
    const data = getData();
    if (!data || !(data.chapters || []).length) {
      if (host) {
        selfMutating = true;
        try { host.remove(); } finally { selfMutating = false; }
      }
      lastAnalyticsSig = '';
      return;
    }
    const sig = computeAnalyticsSig(data);
    if (host && host.parentElement === container && sig === lastAnalyticsSig) return;
    lastAnalyticsSig = sig;

    injectStyles();
    selfMutating = true;
    try {
      if (!host) {
        host = document.createElement('section');
        host.id = 'sh-chapter-analytics';
        host.style.cssText = 'margin-top:20px;display:flex;flex-direction:column;gap:14px';
        container.appendChild(host);
      }

      const subsMap = new Map((data.subjects || []).map(s => [s.id, s]));
      const chapters = [...(data.chapters || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      host.innerHTML = `
        <div class="sh-row" style="justify-content:space-between;padding:0 2px">
          <h3 style="margin:0;font-size:16px;font-weight:700">Chapter Analytics Breakdown (${chapters.length})</h3>
          <span style="font-size:12px;color:var(--muted)">Actual study time &amp; video progress tracked separately</span>
        </div>
        ${chapters.map((ch) => {
          const sub = subsMap.get(ch.subjectId);
          const agg = aggregateChapter(ch, data.sessions || []);
          const done = ['Mastered', 'Revised', 'Completed'].includes(ch.status);
          const created = ch.createdAt ? new Date(ch.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
          return `
            <div class="sh-ch-card">
              <div class="sh-row" style="justify-content:space-between">
                <div>
                  <div style="font-size:15.5px;font-weight:700">${esc(ch.name)}</div>
                  <div style="font-size:12px;color:var(--muted)">${esc(sub?.name || 'Subject')}${created ? ` · Added ${esc(created)}` : ''}</div>
                </div>
                <div class="sh-row">
                  <span class="badge ${done ? 'badge-ok' : 'badge-accent'}">${done ? 'Completed' : 'In progress'}</span>
                  <button type="button" class="btn btn-sm" data-sh="open-hub" data-subid="${esc(ch.subjectId)}">Log Progress</button>
                </div>
              </div>
              <div>
                <div class="sh-row" style="justify-content:space-between;font-size:12px;margin-bottom:4px">
                  <span>Video progress</span>
                  <span class="mono" style="font-weight:700;color:var(--accent)">${agg.videoPct}% video</span>
                </div>
                <div class="sh-bar"><div class="sh-bar-fill" style="width:${agg.videoPct}%"></div></div>
              </div>
              <div class="sh-metrics">
                <div class="sh-metric"><div class="sh-metric-k">Video watched</div><div class="sh-metric-v">${fmtDur(agg.videoWatchedMin)}${agg.videoTotalMin ? ` / ${fmtDur(agg.videoTotalMin)}` : ''}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Actual study time</div><div class="sh-metric-v">${fmtDur(agg.actualMin)}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Lecture questions</div><div class="sh-metric-v">${agg.lectureQs}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Practice questions</div><div class="sh-metric-v">${agg.practiceQs}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Total questions</div><div class="sh-metric-v">${agg.totalQs}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Practice accuracy</div><div class="sh-metric-v">${agg.practiceAccuracy != null ? `${agg.practiceAccuracy}%` : '—'}</div></div>
                <div class="sh-metric"><div class="sh-metric-k">Practice time</div><div class="sh-metric-v">${fmtDur(agg.practiceMin)}</div></div>
              </div>
              ${agg.activeDays > 0 ? `
                <details class="sh-ch-details">
                  <summary>View daily study history · ${agg.activeDays} active day${agg.activeDays > 1 ? 's' : ''}</summary>
                  <div style="margin-top:6px">
                    ${agg.byDay.map(d => `
                      <div class="sh-day-row">
                        <div class="sh-row" style="justify-content:space-between">
                          <b>${esc(d.date)}</b>
                          <span style="color:var(--muted)">
                            ${d.lectureMin ? `Lecture: ${fmtDur(d.lectureMin)}` : ''}
                            ${d.videoMin ? ` · Video: ${fmtDur(d.videoMin)}` : ''}
                            ${d.practiceMin ? ` · Practice: ${fmtDur(d.practiceMin)}` : ''}
                            ${d.practiceQs ? ` · ${d.practiceQs} Qs (${d.practiceCorrect} ✓)` : ''}
                            ${d.lectureQs ? ` · ${d.lectureQs} lec Qs` : ''}
                          </span>
                        </div>
                        <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px">
                          ${d.sessions.map(s => {
                            const vm = (s.lectureStartSec != null && s.lectureEndSec != null && s.lectureEndSec >= s.lectureStartSec)
                              ? Math.round((s.lectureEndSec - s.lectureStartSec) / 60) : 0;
                            const lbl = [s.activity || 'Study', fmtDur(s.minutes)];
                            if (vm > 0) lbl.push(`video ${fmtDur(vm)}`);
                            if (s.questions > 0) lbl.push(isLecAct(s.activity) ? `${s.questions} lec Qs` : `${s.questions} Qs/${s.correct}✓`);
                            return `<div class="sh-row" style="justify-content:space-between;padding:4px 8px;border-radius:8px;background:rgba(128,128,128,.08)">
                              <span style="font-size:11.5px;color:var(--muted)">${esc(lbl.join(' · '))}${s.notes ? ` — ${esc(s.notes)}` : ''}</span>
                              ${s.id ? `<button type="button" class="btn btn-ghost btn-sm sh-btn-del" style="padding:2px 8px;font-size:11px" data-sh="del-ses-hist" data-sid="${esc(s.id)}">Delete</button>` : ''}
                            </div>`;
                          }).join('')}
                        </div>
                      </div>`).join('')}
                  </div>
                </details>` : ''}
            </div>`;
        }).join('')}`;
    } finally {
      selfMutating = false;
    }
  }

  // Inject compact "Lap (h:mm)" trigger into Focus Center when running
  function mountFocusLapButton() {
    if (selfMutating) return;
    if (getApp()?.getView?.() !== 'focus') return;
    if (document.getElementById('sh-focus-lap-btn')) return;
    const ctrlBar = document.querySelector('.timer-controls, .fc-controls, [data-action="timer-reset"]')?.parentElement;
    if (!ctrlBar) return;
    selfMutating = true;
    try {
      const btn = document.createElement('button');
      btn.id = 'sh-focus-lap-btn';
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = 'Lap (h:mm)';
      btn.title = 'Log a study lap with video timeline (h:mm)';
      btn.addEventListener('click', () => openLapModal());
      ctrlBar.appendChild(btn);
    } finally {
      selfMutating = false;
    }
  }

  // Global delegated click listener
  document.addEventListener('click', (e) => {
    const shEl = e.target.closest('[data-sh]');
    if (shEl) {
      const act = shEl.dataset.sh;
      if (act === 'close') { closeModal(); return; }
      if (act === 'backdrop' && e.target === shEl) { closeModal(); return; }
      if (act === 'back') { subMode = 'hub'; editingSessionId = null; renderHub(); return; }
      if (act === 'newch' || act === 'lec' || act === 'prac') { subMode = act; renderHub(); return; }
      if (act === 'open-act') { subMode = 'act:' + (shEl.dataset.act || 'Lecture'); renderHub(); return; }
      if (act === 'open-hub') { open(shEl.dataset.subid); return; }
      if (act === 'switch-ch') { saveActiveChapter(activeSubId, shEl.dataset.cid); renderHub(); return; }
      if (act === 'enable-chapters') {
        try {
          const arr = JSON.parse(localStorage.getItem('studyos.chapterSubjects') || '[]');
          if (!arr.includes(activeSubId)) arr.push(activeSubId);
          localStorage.setItem('studyos.chapterSubjects', JSON.stringify(arr));
        } catch (_) {}
        showActionToast('✓ Chapter tracking enabled');
        renderHub();
        return;
      }
      if (act === 'edit-ses') { editingSessionId = shEl.dataset.sid; subMode = 'editses'; renderHub(); return; }
      if (act === 'del-ses') {
        if (deleteSessionById(shEl.dataset.sid)) renderHub();
        return;
      }
      if (act === 'del-ses-hist') {
        deleteSessionById(shEl.dataset.sid);
        return;
      }
      if (act === 'add-lap') {
        const prev = lapRows[lapRows.length - 1];
        const nextFrom = prev?.to || '0:00';
        const nm = parseHmm(nextFrom) || 0;
        lapRows.push({
          id: makeId('lap'),
          subjectId: prev?.subjectId || getData()?.subjects?.[0]?.id || '',
          activity: prev?.activity || 'Lecture',
          chapterId: prev?.chapterId || '',
          minutes: 30,
          from: formatHmm(nm),
          to: formatHmm(nm + 30),
          questions: 0,
          correct: 0,
          notes: ''
        });
        renderLapModal();
        return;
      }
      if (act === 'split-lap') {
        const idx = Number(shEl.dataset.idx);
        const row = lapRows[idx];
        if (!row) return;
        const half1 = Math.max(1, Math.floor((row.minutes || 30) / 2));
        const half2 = Math.max(1, (row.minutes || 30) - half1);
        const sm = parseHmm(row.from) || 0;
        row.minutes = half1;
        row.to = formatHmm(sm + half1);
        lapRows.splice(idx + 1, 0, {
          id: makeId('lap'),
          subjectId: row.subjectId,
          activity: row.activity,
          chapterId: row.chapterId,
          minutes: half2,
          from: row.to,
          to: formatHmm(sm + half1 + half2),
          questions: 0,
          correct: 0,
          notes: ''
        });
        renderLapModal();
        return;
      }
      if (act === 'rm-lap') {
        const idx = Number(shEl.dataset.idx);
        if (lapRows.length > 1) { lapRows.splice(idx, 1); renderLapModal(); }
        return;
      }
      if (act === 'save-laps') { saveAllLaps(); return; }
    }

    // Intercept clicking a subject row on Today / Overview to open Subject Study Hub
    const subCard = e.target.closest('.subject-row[data-subject-id], [data-action="open-subject-hub"], .regain-subject-row[data-subject-id]');
    if (subCard && !e.target.closest('button[data-action="toggle-complete"], input, a')) {
      const sid = subCard.dataset.subjectId || subCard.dataset.id;
      if (sid) { e.preventDefault(); open(sid); }
    }
  });

  // Debounced, self-mutation-safe observer (prevents the 100% CPU infinite lag loop!)
  function scheduleMount() {
    if (selfMutating || mountRaf) return;
    mountRaf = requestAnimationFrame(() => {
      mountRaf = 0;
      mountChapterAnalytics();
      mountFocusLapButton();
    });
  }
  const observer = new MutationObserver(() => {
    if (selfMutating) return;
    scheduleMount();
  });
  function boot() {
    injectStyles();
    const root = document.getElementById('app') || document.body;
    observer.observe(root, { childList: true, subtree: true });
    setTimeout(scheduleMount, 350);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  return {
    open,
    openLapModal,
    closeModal,
    parseHmm,
    formatHmm,
    aggregateChapter,
    mountChapterAnalytics
  };
})();
