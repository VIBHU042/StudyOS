// Timestamp-based Focus Timer Engine with Cross-Tab Lock, Lap Recovery & Sleep Detection
window.StudyTimerEngine = (function () {
  const TAB_ID_KEY = 'studyos_v3_tab_id';
  const SNAPSHOT_KEY = 'studyos_v3_timer_snapshot';
  const SLEEP_GAP_SEC = 3 * 3600;

  function getTabId() {
    let id = sessionStorage.getItem(TAB_ID_KEY);
    if (!id) {
      id = 'tab_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      sessionStorage.setItem(TAB_ID_KEY, id);
    }
    return id;
  }

  function saveSnapshot(snapshot) {
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...snapshot, savedAt: Date.now() })); } catch (_) {}
  }

  function loadSnapshot() {
    try {
      const raw = localStorage.getItem(SNAPSHOT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function clearSnapshot() {
    try { localStorage.removeItem(SNAPSHOT_KEY); } catch (_) {}
  }

  // Computes authoritative elapsed seconds strictly from timestamps (never drifts with setInterval throttling)
  function computeElapsed(timerState) {
    let total = Math.max(0, Number(timerState.accumulatedSec) || 0);
    if (timerState.running && timerState.lastResumedAtMs) {
      total += Math.max(0, Math.floor((Date.now() - timerState.lastResumedAtMs) / 1000));
    }
    return total;
  }

  function checkSleepGap(lastHeartbeatMs) {
    if (!lastHeartbeatMs) return { detected: false, gapSec: 0 };
    const gapSec = Math.floor((Date.now() - lastHeartbeatMs) / 1000);
    return { detected: gapSec >= SLEEP_GAP_SEC, gapSec };
  }

  return {
    getTabId,
    saveSnapshot,
    loadSnapshot,
    clearSnapshot,
    computeElapsed,
    checkSleepGap,
    SLEEP_GAP_SEC
  };
})();
