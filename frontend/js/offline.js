// Offline sync queue with unique clientId idempotency & live sync status indicator
window.StudyOffline = (function () {
  const QUEUE_KEY = 'studyos_v3_offline_queue';
  let status = navigator.onLine ? 'Saved' : 'Offline'; // Saved | Saving | Offline | Pending sync | Sync failed
  const listeners = new Set();

  function loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveQueue(q) {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch (_) {}
  }

  function setStatus(next) {
    status = next;
    listeners.forEach(fn => { try { fn(status, loadQueue().length); } catch (_) {} });
  }

  function subscribe(fn) {
    listeners.add(fn);
    fn(status, loadQueue().length);
    return () => listeners.delete(fn);
  }

  function enqueue(item) {
    const q = loadQueue();
    // Deduplicate by clientId so repeated clicks never double-queue
    if (item.clientId && q.some(x => x.clientId === item.clientId)) {
      setStatus(navigator.onLine ? 'Pending sync' : 'Offline');
      return q;
    }
    q.push({ ...item, queuedAt: new Date().toISOString() });
    saveQueue(q);
    setStatus(navigator.onLine ? 'Pending sync' : 'Offline');
    return q;
  }

  async function flush(api) {
    const q = loadQueue();
    if (!q.length) {
      setStatus(navigator.onLine ? 'Saved' : 'Offline');
      return { synced: 0, failed: 0 };
    }
    if (!navigator.onLine) {
      setStatus('Offline');
      return { synced: 0, failed: q.length };
    }

    setStatus('Saving');
    const remaining = [];
    let synced = 0;

    for (const item of q) {
      try {
        if (item.type === 'session') {
          await api.createSession(item.workspaceId, { ...item.payload, clientId: item.clientId });
        } else if (item.type === 'lap_save') {
          await api.saveLap(item.workspaceId, item.lapId, item.payload);
        }
        synced++;
      } catch (err) {
        if (err && err.status >= 400 && err.status < 500 && err.status !== 429) {
          // Drop permanent client validation error to avoid blocking the queue forever
          console.warn('Dropped invalid queued item:', err.message);
        } else {
          remaining.push(item);
        }
      }
    }

    saveQueue(remaining);
    setStatus(remaining.length ? 'Sync failed' : 'Saved');
    return { synced, failed: remaining.length };
  }

  window.addEventListener('online', () => {
    setStatus(loadQueue().length ? 'Pending sync' : 'Saved');
    if (window.StudyAPI) flush(window.StudyAPI);
  });
  window.addEventListener('offline', () => setStatus('Offline'));

  return {
    getStatus: () => status,
    getPendingCount: () => loadQueue().length,
    setStatus,
    subscribe,
    enqueue,
    flush
  };
})();
