// Real-time Socket.IO client wrapper (gracefully dormant when running offline without backend)
window.StudyRealtime = (function () {
  let socket = null;
  const listeners = new Map();

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    if (socket) socket.on(event, fn);
  }

  function off(event, fn) {
    const set = listeners.get(event);
    if (set) set.delete(fn);
    if (socket) socket.off(event, fn);
  }

  function emit(event, payload, ack) {
    if (!socket || !socket.connected) {
      if (ack) ack({ ok: false, offline: true });
      return false;
    }
    socket.emit(event, payload, ack);
    return true;
  }

  function connect() {
    if (socket) return socket;
    if (typeof window.io !== 'function') return null;
    try {
      socket = window.io({ withCredentials: true, transports: ['websocket', 'polling'] });
      for (const [ev, set] of listeners.entries()) {
        for (const fn of set) socket.on(ev, fn);
      }
      return socket;
    } catch (_) {
      return null;
    }
  }

  function disconnect() {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
  }

  return { connect, disconnect, on, off, emit, isConnected: () => Boolean(socket && socket.connected) };
})();
