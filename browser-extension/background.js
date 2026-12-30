// StudyOS Focus Blocker — Manifest V3 Service Worker
const STORAGE_KEY = 'studyos_blocker_state';
const ALARM_NAME = 'studyos_blocker_expire';

const DEFAULT_STATE = {
  active: false,
  endsAt: null,
  strictMode: false,
  blockedWebsites: ['instagram.com', 'youtube.com', 'reddit.com', 'x.com'],
  lastSyncedAt: null
};

function normalizeDomain(raw) {
  let d = String(raw || '').trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  d = d.split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.+$/, '');
  if (d === 'studyos-1-t3e9.onrender.com' || d.endsWith('.studyos-1-t3e9.onrender.com')) return '';
  return d.includes('.') ? d : '';
}

async function getState() {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  return { ...DEFAULT_STATE, ...(res[STORAGE_KEY] || {}) };
}

async function saveAndApply(nextState) {
  const nowMs = Date.now();
  const endsMs = nextState.endsAt ? new Date(nextState.endsAt).getTime() : 0;
  const expired = endsMs > 0 && endsMs <= nowMs;
  const cleanState = {
    active: Boolean(nextState.active && !expired),
    endsAt: expired ? null : (nextState.endsAt || null),
    strictMode: Boolean(nextState.strictMode),
    blockedWebsites: [...new Set((nextState.blockedWebsites || []).map(normalizeDomain).filter(Boolean))],
    lastSyncedAt: new Date(nowMs).toISOString()
  };

  await chrome.storage.local.set({ [STORAGE_KEY]: cleanState });
  await applyDynamicRules(cleanState);

  await chrome.alarms.clear(ALARM_NAME);
  if (cleanState.active && endsMs > nowMs) {
    chrome.alarms.create(ALARM_NAME, { when: endsMs + 500 });
  }
  return cleanState;
}

async function applyDynamicRules(state) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);

  const addRules = [];
  if (state.active && state.blockedWebsites.length > 0) {
    const blockedUrl = chrome.runtime.getURL('blocked.html');
    state.blockedWebsites.forEach((domain, idx) => {
      addRules.push({
        id: idx + 1,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: {
            url: `${blockedUrl}?site=${encodeURIComponent(domain)}&endsAt=${encodeURIComponent(state.endsAt || '')}`
          }
        },
        condition: {
          urlFilter: `||${domain}^`,
          resourceTypes: ['main_frame']
        }
      });
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  if (msg.type === 'STUDYOS_BLOCKER_SYNC') {
    saveAndApply({ ...(msg.payload || {}) })
      .then((state) => sendResponse({ ok: true, state }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'sync_failed' }));
    return true;
  }
  if (msg.type === 'GET_BLOCKER_STATE') {
    getState()
      .then((state) => sendResponse({ ok: true, state }))
      .catch((err) => sendResponse({ ok: false, error: err?.message }));
    return true;
  }
  if (msg.type === 'MANUAL_TOGGLE') {
    getState()
      .then((cur) => {
        if (cur.active && cur.strictMode && cur.endsAt && new Date(cur.endsAt).getTime() > Date.now()) {
          throw new Error('Strict Mode is enabled until your timer ends.');
        }
        return saveAndApply({ ...cur, active: Boolean(msg.active), endsAt: msg.active ? (cur.endsAt || null) : null });
      })
      .then((state) => sendResponse({ ok: true, state }))
      .catch((err) => sendResponse({ ok: false, error: err?.message }));
    return true;
  }
  return false;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    const cur = await getState();
    await saveAndApply({ ...cur, active: false, endsAt: null });
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await getState();
  await applyDynamicRules(cur);
});
