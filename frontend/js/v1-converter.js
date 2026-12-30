// Client-Side StudyOS v1 (BACKUP.json) -> StudyOS v4 Native JSON Converter
// Runs 100% locally in the user's browser.
(function () {
  const SUBJECT_MAP = {
    maths: { name: 'Mathematics', color: '#2563eb' },
    physics: { name: 'Physics', color: '#7c3aed' },
    chem: { name: 'Chemistry', color: '#059669' },
    drawing: { name: 'Drawing & Design', color: '#d97706' },
    lr: { name: 'Logical Reasoning', color: '#0891b2' },
    english: { name: 'English', color: '#db2777' },
    gk: { name: 'General Knowledge', color: '#4f46e5' }
  };
  const ACT_MAP = { lec: 'Lecture', prac: 'Practice', asg: 'Assignment', dpp: 'DPP', mod: 'Module', notes: 'Notes' };
  const BOARD_LABELS = {
    board_physics: 'Board — Physics',
    board_chem: 'Board — Chemistry',
    english: 'Board — English',
    board_maths: 'Board — Mathematics'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, isErr = false) {
    window.StudySession?.toast?.(msg, isErr);
  }

  function convertV1ToV4(raw) {
    const isWrapped = raw && typeof raw === 'object' && raw.data && (raw.app === 'studyos' || Number(raw.v) === 1);
    const v1 = isWrapped ? raw.data : raw;
    if (!v1 || typeof v1 !== 'object') throw new Error('Invalid StudyOS v1 backup JSON.');

    const subSlugs = new Set();
    const sessions = (Array.isArray(v1.ses) ? v1.ses : []).filter(s => s && s.date).map((s, idx) => {
      const subKey = String(s.sub || s.subjectId || 'general').toLowerCase();
      if (SUBJECT_MAP[subKey]) subSlugs.add(subKey);
      return {
        id: s.id || `v1_s_${idx}`,
        date: String(s.date),
        subjectId: subKey,
        chapter: String(s.ch || s.chapterName || s.chapter || ''),
        activity: ACT_MAP[String(s.act || '').toLowerCase()] || s.act || 'Study',
        minutes: Math.max(0, Number(s.min ?? s.minutes) || 0),
        questions: Math.max(0, Number(s.questions ?? s.q ?? s.lectureQuestions) || 0),
        correct: Math.max(0, Number(s.correct ?? s.c) || 0),
        notes: String(s.note || s.notes || ''),
        source: 'v1_import'
      };
    });

    const chapters = [];
    if (v1.chapters && typeof v1.chapters === 'object' && !Array.isArray(v1.chapters)) {
      for (const [subKey, arr] of Object.entries(v1.chapters)) {
        if (!Array.isArray(arr)) continue;
        if (SUBJECT_MAP[subKey]) subSlugs.add(subKey);
        for (const ch of arr) {
          if (!ch || !ch.name) continue;
          chapters.push({
            id: ch.id || '',
            subjectId: ch.sub || subKey,
            name: String(ch.name).trim(),
            lectureTotalMin: Math.max(0, Math.round(Number(ch.length || 0))),
            url: String(ch.url || ''),
            lastVideoTimestampSec: (() => {
              if (ch.lastVideoTimestampSec != null) return Math.max(0, Math.round(Number(ch.lastVideoTimestampSec) || 0));
              const rawVpos = Number(ch.vpos) || 0;
              const totalMin = Number(ch.length || 0) || 0;
              if (rawVpos <= 0) return 0;
              return Math.round(totalMin > 0 && rawVpos > totalMin ? rawVpos : rawVpos * 60);
            })(),
            status: ch.done ? 'Mastered' : 'In Progress',
            notes: [ch.notes, (ch.questions || ch.correct) ? `Practice: ${ch.correct || 0}/${ch.questions || 0}` : '', ch.qtime ? `QTime: ${ch.qtime}s` : ''].filter(Boolean).join(' · ')
          });
        }
      }
    }

    const testReports = (Array.isArray(v1.testReports) ? v1.testReports : []).filter(t => t && t.date).map((t, idx) => {
      const noteParts = [];
      if (t.reportType) noteParts.push(`Type: ${t.reportType}`);
      if (t.drawingScores) noteParts.push(`Drawing: ${typeof t.drawingScores === 'string' ? t.drawingScores : JSON.stringify(t.drawingScores)}`);
      if (t.notes) noteParts.push(String(t.notes));
      return {
        id: t.id || `v1_t_${idx}`,
        date: String(t.date),
        name: t.name || 'Imported Test',
        subjectId: String(t.subject || 'all').toLowerCase(),
        totalQ: Number(t.total ?? t.questions) || 0,
        attempted: Number(t.attempted) || 0,
        correct: t.correct != null ? Number(t.correct) : Math.max(0, (Number(t.attempted) || 0) - (Number(t.incorrect) || 0)),
        incorrect: Number(t.incorrect) || 0,
        score: Number(t.score) || 0,
        minutes: t.durationSec != null ? Math.round(Number(t.durationSec) / 60) : (Number(t.minutes) || 0),
        notes: noteParts.join(' · ')
      };
    });

    const xpLedger = (Array.isArray(v1.led) ? v1.led : []).filter(e => e && (e.date || e.ts)).map((e, idx) => ({
      id: e.id || `v1_xp_${idx}`,
      date: e.date ? String(e.date) : new Date(e.ts).toISOString().slice(0, 10),
      xp: Number(e.xp) || 0,
      reason: e.why || e.key || 'Imported XP',
      type: (Number(e.xp) || 0) >= 0 ? 'earn' : 'spend'
    }));
    const netXp = xpLedger.reduce((s, e) => s + e.xp, 0);

    const milestones = [];
    if (v1.examDates && typeof v1.examDates === 'object') {
      for (const [k, date] of Object.entries(v1.examDates)) {
        if (!date) continue;
        milestones.push({ name: k === 'jee' ? 'JEE Main' : k === 'nata' ? 'NATA' : k, date: String(date), completed: false });
      }
    }
    if (v1.examPhase?.boards?.exams && typeof v1.examPhase.boards.exams === 'object') {
      for (const [k, ex] of Object.entries(v1.examPhase.boards.exams)) {
        const dt = ex && typeof ex === 'object' ? (ex.examDate || ex.date) : null;
        if (dt) milestones.push({ name: BOARD_LABELS[k] || k.replace(/_/g, ' '), date: String(dt), completed: Boolean(ex.completed) });
      }
    }

    const subjects = Object.entries(SUBJECT_MAP)
      .filter(([slug]) => subSlugs.has(slug))
      .map(([slug, meta]) => ({ id: slug, name: meta.name, color: meta.color, dailyMinutes: 60, dailyQuestions: 15, archived: false }));

    const pomo = v1.pomo && typeof v1.pomo === 'object' ? v1.pomo : {};
    const focusConfig = {
      focusMin: Math.max(1, Number(pomo.f) || 50),
      breakMin: Math.max(0, Number(pomo.s) || 10),
      rounds: Math.max(1, Math.min(12, Number(pomo.n) || 3)),
      autoStart: true,
      sound: true
    };

    return {
      version: 2,
      convertedFrom: 'studyos-v1',
      convertedAt: new Date().toISOString(),
      student: { name: 'Imported StudyOS v1', targetYear: '2027' },
      data: {
        version: 2,
        trackId: 'jee_barch',
        trackName: 'JEE Paper 2A & NATA',
        dailyGoalHours: 6,
        xpPerLevel: Math.max(50, Number(v1.cfg?.lvlXP) || 500),
        gamification: true,
        focusConfig,
        subjects,
        chapters,
        sessions,
        tests: testReports,
        mistakes: [],
        habits: [],
        milestones,
        xpLedger,
        completions: v1.rec || {},
        shop: {
          freezes: Array.isArray(v1.store?.log) ? v1.store.log.length : 0,
          holidays: v1.restDays && typeof v1.restDays === 'object'
            ? Object.entries(v1.restDays).filter(([, rd]) => rd && (rd === true || rd.enabled)).map(([d]) => d)
            : []
        },
        v1Meta: {
          goals: v1.goals || {},
          pomo: v1.pomo || null,
          msStreak: v1.msStreak,
          streakRestore: v1.streakRestore || null,
          storeLog: v1.store?.log || [],
          frenchSessions: v1.frenchSessions || [],
          boardChapters: v1.boardChapters || {},
          theme: v1.theme || 'dark'
        }
      },
      summary: {
        subjects: subjects.length,
        sessions: sessions.length,
        chapters: chapters.length,
        boardChapters: v1.boardChapters ? Object.values(v1.boardChapters).reduce((s, a) => s + (Array.isArray(a) ? a.length : 0), 0) : 0,
        testReports: testReports.length,
        milestones: milestones.length,
        frenchSessions: Array.isArray(v1.frenchSessions) ? v1.frenchSessions.length : 0,
        netXp
      }
    };
  }

  let lastRaw = null;
  let lastConverted = null;

  function closeModal() {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }

  function renderModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    const sum = lastConverted?.summary;
    root.innerHTML = `
      <div class="modal-backdrop" data-converter="backdrop">
        <div class="modal-dialog wide" role="dialog" aria-modal="true" aria-label="Convert StudyOS v1 Backup">
          <div class="modal-head">
            <h2>Convert Old v1 Backup → StudyOS v4 JSON</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-converter="close" aria-label="Close">×</button>
          </div>
          <div class="modal-body stack" style="gap:14px">
            <p style="margin:0;font-size:13px;color:var(--text-secondary)">Runs <strong>100% locally in your browser</strong>. Pick your old <code>BACKUP.json</code> to convert all subjects, sessions, chapters, test reports, milestones, XP, and board data into StudyOS v4 format.</p>
            <label class="btn" style="cursor:pointer;align-self:flex-start">
              Choose StudyOS v1 JSON
              <input id="v1-conv-file" type="file" accept="application/json,.json" style="display:none">
            </label>
            ${sum ? `
              <div class="card" style="padding:14px">
                <strong style="display:block;margin-bottom:8px">Preview Summary</strong>
                <div class="grid-3" style="gap:8px;font-size:13px">
                  <div><strong>${sum.subjects}</strong> subjects</div>
                  <div><strong>${sum.sessions}</strong> study sessions</div>
                  <div><strong>${sum.chapters}</strong> chapters</div>
                  <div><strong>${sum.testReports}</strong> test reports</div>
                  <div><strong>${sum.milestones}</strong> milestones</div>
                  <div><strong>${sum.netXp}</strong> net XP</div>
                </div>
                <div style="margin-top:8px;font-size:12px;color:var(--text-muted)">Also preserved: ${sum.boardChapters} board chapters · ${sum.frenchSessions} French session(s) · rest days, goals &amp; Pomodoro settings.</div>
              </div>` : ''}
          </div>
          <div class="modal-foot">
            <button type="button" class="btn" data-converter="close">Close</button>
            ${lastConverted ? `
              <button type="button" class="btn" data-converter="download">Download Converted v4 JSON</button>
              <button type="button" class="btn btn-primary" data-converter="import">Import Directly Into My Account</button>` : ''}
          </div>
        </div>
      </div>`;
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-converter]');
    if (!el) return;
    const act = el.dataset.converter;
    if (act === 'open') { lastRaw = null; lastConverted = null; renderModal(); return; }
    if (act === 'backdrop' && e.target !== el) return;
    if (act === 'close' || act === 'backdrop') { closeModal(); return; }
    if (act === 'download' && lastConverted) {
      const ymd = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(lastConverted, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studyos-v4-converted-${ymd}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Downloaded converted v4 JSON');
      return;
    }
    if (act === 'import' && lastRaw) {
      el.disabled = true;
      const origText = el.textContent;
      el.textContent = 'Importing…';
      try {
        const wid = window.StudySession?.getWorkspaceId?.();
        const res = await window.StudyAPI.importBackup({
          backup: lastRaw,
          ...(wid ? { workspaceId: wid } : {}),
          applySettings: true
        });
        if (window.StudyCloudSync?.refreshActive) {
          await window.StudyCloudSync.refreshActive();
        } else if (window.StudyCloudSync?.pullFromCloud) {
          await window.StudyCloudSync.pullFromCloud(true);
        }
        closeModal();
        const s = res?.summary || {};
        toast(`Imported ${s.sessionsImported || 0} sessions, ${s.chaptersImported || 0} chapters, ${s.testReportsImported || 0} tests, ${s.milestonesImported || 0} milestones`);
      } catch (err) {
        el.disabled = false;
        el.textContent = origText;
        toast(err?.message || 'Import failed. Sign in first.', true);
      }
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target?.id !== 'v1-conv-file') return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        lastRaw = parsed;
        lastConverted = convertV1ToV4(parsed);
        renderModal();
      } catch (err) {
        toast(err?.message || 'Could not parse JSON backup file.', true);
      }
    };
    reader.readAsText(file);
  });

  window.StudyV1Converter = { convertV1ToV4, open: () => { lastRaw = null; lastConverted = null; renderModal(); } };
})();
