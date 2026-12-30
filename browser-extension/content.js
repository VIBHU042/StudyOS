// Bridges StudyOS web app Focus Blocker sync messages to the MV3 background service worker.
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.type !== 'STUDYOS_BLOCKER_SYNC' || !data.payload) return;
  try {
    chrome.runtime.sendMessage({
      type: 'STUDYOS_BLOCKER_SYNC',
      payload: data.payload
    });
  } catch (_) {}
});

// Tell the web app the extension is installed
try {
  window.postMessage({ type: 'STUDYOS_BLOCKER_EXTENSION_READY', version: '1.0.0' }, '*');
} catch (_) {}
