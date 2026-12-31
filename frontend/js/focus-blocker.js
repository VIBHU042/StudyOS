// Unified StudyOS Focus Blocker Frontend Controller (Web + Capacitor Android APK + MV3 Extension + Backend Sync)
(function () {
  const LOCAL_KEY = 'studyos.focusBlocker.v1';
  // Paste your published Chrome Web Store URL here later to auto-switch the CTA to "Add to Chrome"
  const CHROME_WEB_STORE_URL = '';
  const EXTENSION_DOWNLOAD_URL = '/api/focus/extension/download';

  const DEFAULT_CFG = {
    enabled: false,
    strictMode: false,
    blockedWebsites: ['instagram.com', 'youtube.com', 'reddit.com', 'x.com'],
    blockedAndroidApps: ['com.instagram.android', 'com.google.android.youtube', 'com.reddit.frontpage'],
    blockedDesktopApps: ['Discord.exe', 'VALORANT.exe'],
    activeFocusUntil: null,
    updatedAt: null
  };

  const WEBSITE_PRESETS = [
    { label: 'YouTube', domain: 'youtube.com' },
    { label: 'Instagram', domain: 'instagram.com' },
    { label: 'Reddit', domain: 'reddit.com' },
    { label: 'X / Twitter', domain: 'x.com' },
    { label: 'Facebook', domain: 'facebook.com' },
    { label: 'Netflix', domain: 'netflix.com' }
  ];

  const S = {
    cfg: loadLocal(),
    active: false,
    loadedFromServer: false,
    nativeStatus: null,
    installedApps: [],
    appsLoading: false,
    appSearch: '',
    extDetected: false,
    saving: false
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) return { ...DEFAULT_CFG, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...DEFAULT_CFG };
  }

  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(S.cfg)); } catch (_) {}
  }

  function normalizeDomain(raw) {
    let d = String(raw || '').trim().toLowerCase();
    if (!d) return '';
    d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.+$/, '');
    if (d === 'studyos-1-t3e9.onrender.com' || d.endsWith('.studyos-1-t3e9.onrender.com')) return '';
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d) ? d : '';
  }

  function isNativeApk() {
    try {
      return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    } catch (_) {
      return false;
    }
  }

  function nativePlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FocusBlocker) || null;
  }

  function toast(msg, isErr = false) {
    if (window.StudySession?.toast) window.StudySession.toast(msg, isErr);
  }

  function broadcastToClients(activeOverride = null, endsAtOverride = undefined) {
    const endsAt = endsAtOverride !== undefined ? endsAtOverride : S.cfg.activeFocusUntil;
    const isActive = activeOverride !== null
      ? Boolean(activeOverride)
      : Boolean(S.cfg.enabled && endsAt && new Date(endsAt).getTime() > Date.now());
    S.active = isActive;

    const payload = {
      active: isActive,
      endsAt: isActive ? endsAt : null,
      strictMode: Boolean(S.cfg.strictMode),
      blockedApps: Array.isArray(S.cfg.blockedAndroidApps) ? S.cfg.blockedAndroidApps : [],
      blockedWebsites: Array.isArray(S.cfg.blockedWebsites) ? S.cfg.blockedWebsites : []
    };

    // 1) PC Chrome / Edge Manifest V3 Extension bridge
    try {
      window.postMessage({ type: 'STUDYOS_BLOCKER_SYNC', payload }, '*');
    } catch (_) {}

    // 2) Native Android Capacitor plugin
    const plugin = nativePlugin();
    if (plugin && typeof plugin.syncConfig === 'function') {
      plugin.syncConfig(payload).catch(() => {});
    }
  }

  async function loadFromServer() {
    const api = window.StudyAPI;
    if (!api || !api.getFocusBlocker || !window.StudySession?.getUser?.()) return S.cfg;
    try {
      const res = await api.getFocusBlocker();
      if (res && res.blocker) {
        S.cfg = { ...DEFAULT_CFG, ...res.blocker };
        S.active = Boolean(res.active);
        S.loadedFromServer = true;
        saveLocal();
        broadcastToClients(S.active, S.cfg.activeFocusUntil);
      }
    } catch (_) {}
    return S.cfg;
  }

  async function persistPatch(patch = {}, opts = {}) {
    S.cfg = { ...S.cfg, ...patch };
    saveLocal();
    broadcastToClients(opts.activeOverride ?? null, patch.activeFocusUntil !== undefined ? patch.activeFocusUntil : S.cfg.activeFocusUntil);

    const api = window.StudyAPI;
    if (api && api.updateFocusBlocker && window.StudySession?.getUser?.()) {
      S.saving = true;
      try {
        const res = await api.updateFocusBlocker({ ...patch, sessionCompleted: Boolean(opts.sessionCompleted) });
        if (res && res.blocker) {
          S.cfg = { ...DEFAULT_CFG, ...res.blocker };
          S.active = Boolean(res.active);
          saveLocal();
          broadcastToClients(S.active, S.cfg.activeFocusUntil);
        }
      } catch (err) {
        if (!opts.silent) toast(err?.message || 'Could not save Focus Blocker settings.', true);
      } finally {
        S.saving = false;
      }
    }
  }

  async function refreshNativeState() {
    const plugin = nativePlugin();
    if (!plugin) return;
    try {
      S.nativeStatus = await plugin.getStatus();
    } catch (_) {}
    if (!S.installedApps.length && !S.appsLoading && typeof plugin.getInstalledApps === 'function') {
      S.appsLoading = true;
      try {
        const res = await plugin.getInstalledApps();
        S.installedApps = Array.isArray(res?.apps) ? res.apps : [];
      } catch (_) {
        S.installedApps = [];
      } finally {
        S.appsLoading = false;
      }
    }
  }

  // Called automatically from app.js whenever Focus Timer starts, pauses, resumes, finishes, or resets
  function syncWithTimer(timer) {
    if (!timer) return;
    const isRunningFocus = Boolean(timer.running && timer.phase !== 'break');
    if (isRunningFocus) {
      let endsAt = null;
      if (timer.mode === 'pomodoro' && timer.targetSec > 0) {
        const remSec = Math.max(0, timer.targetSec - (timer.elapsedSec || 0));
        endsAt = new Date(Date.now() + remSec * 1000).toISOString();
      } else {
        // Stopwatch / open-ended focus: 4h safety cap
        endsAt = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
      }
      persistPatch({ activeFocusUntil: endsAt }, { activeOverride: S.cfg.enabled, silent: true });
    } else {
      persistPatch({ activeFocusUntil: null }, { activeOverride: false, sessionCompleted: true, silent: true });
    }
  }

  function renderStatusPillHtml() {
    const on = Boolean(S.cfg.enabled);
    const active = Boolean(on && S.active);
    const label = active ? 'Blocker ACTIVE' : (on ? 'Blocker ON' : 'Blocker Setup');
    const cls = active ? 'btn-primary' : '';
    const extPill = (!isNativeApk() && !S.extDetected)
      ? ` <a class="btn btn-sm fb-desktop-only" href="${esc(CHROME_WEB_STORE_URL || EXTENSION_DOWNLOAD_URL)}" ${CHROME_WEB_STORE_URL ? 'target="_blank" rel="noopener"' : 'download="studyos-focus-blocker.zip"'} title="Download StudyOS Focus Blocker Extension">${CHROME_WEB_STORE_URL ? 'Add Extension' : '⬇ Extension'}</a>`
      : '';
    return `<button type="button" class="btn btn-sm ${cls}" data-action="open-settings-tab" data-tab="blocker" title="Configure Focus Blocker">${esc(label)}</button>${extPill}`;
  }

  function renderSettingsPaneHtml() {
    const native = isNativeApk();
    const accEnabled = Boolean(S.nativeStatus?.accessibilityEnabled);
    const sites = Array.isArray(S.cfg.blockedWebsites) ? S.cfg.blockedWebsites : [];
    const apps = new Set(Array.isArray(S.cfg.blockedAndroidApps) ? S.cfg.blockedAndroidApps : []);
    const desktopApps = Array.isArray(S.cfg.blockedDesktopApps) ? S.cfg.blockedDesktopApps : [];
    const searchQ = String(S.appSearch || '').trim().toLowerCase();
    const filteredApps = searchQ
      ? S.installedApps.filter(a => a.name.toLowerCase().includes(searchQ) || a.packageName.toLowerCase().includes(searchQ))
      : S.installedApps;

    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Focus Blocker</h2>
            <p class="card-subtitle">Automatically block distracting websites and apps whenever your Focus Timer is running.</p>
          </div>
          <span class="badge ${S.active ? 'badge-ok' : ''}">${S.active ? 'ACTIVE NOW' : (S.cfg.enabled ? 'ARMED' : 'OFF')}</span>
        </div>
        <div class="list">
          <div class="list-item">
            <div>
              <div class="item-title">Auto-Block during Focus Timer</div>
              <div class="item-meta">Syncs automatically across StudyOS Web, PC Extension, Android APK, and future Windows app.</div>
            </div>
            <button type="button" class="btn btn-sm ${S.cfg.enabled ? 'btn-primary' : ''}" data-blocker="toggle-enabled">
              ${S.cfg.enabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <div class="list-item">
            <div>
              <div class="item-title">Strict Mode</div>
              <div class="item-meta">Prevents disabling the blocker until your active Focus session finishes.</div>
            </div>
            <button type="button" class="btn btn-sm ${S.cfg.strictMode ? 'btn-primary' : ''}" data-blocker="toggle-strict">
              ${S.cfg.strictMode ? 'Strict ON' : 'Standard'}
            </button>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:6px">Blocked Websites</h3>
        <p class="card-subtitle" style="margin-bottom:12px">Blocked on PC (Chrome/Edge extension) and Android mobile browsers during Focus sessions.</p>
        <div class="ux-preset-row" style="margin-bottom:12px">
          ${WEBSITE_PRESETS.map(p => {
            const on = sites.includes(p.domain);
            return `<button type="button" class="ux-preset-btn ${on ? 'active' : ''}" data-blocker="toggle-site-preset" data-domain="${esc(p.domain)}">${on ? '✓ ' : '+ '}${esc(p.label)}</button>`;
          }).join('')}
        </div>
        <form id="blocker-add-site-form" class="row" style="gap:8px;margin-bottom:12px">
          <input id="blocker-site-input" class="input" type="text" placeholder="e.g. twitch.tv, hotstar.com" style="flex:1">
          <button type="submit" class="btn btn-primary btn-sm">Add Site</button>
        </form>
        <div class="row-wrap" style="gap:6px">
          ${sites.length ? sites.map(d => `
            <span class="ux-pill-stat" style="gap:6px">
              <span>${esc(d)}</span>
              <button type="button" data-blocker="remove-site" data-domain="${esc(d)}" aria-label="Remove ${esc(d)}" style="border:none;background:none;color:var(--text-muted);cursor:pointer;padding:0;font-size:14px;line-height:1">×</button>
            </span>`).join('') : `<span class="item-meta">No websites blocked yet.</span>`}
        </div>
      </div>

      ${native ? `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Android App Blocker</h3>
              <p class="card-subtitle">Choose which installed apps are blocked during Focus sessions.</p>
            </div>
            <span class="badge ${accEnabled ? 'badge-ok' : ''}">${accEnabled ? 'Permission ON' : 'Setup Needed'}</span>
          </div>
          ${!accEnabled ? `
            <div class="notice warn" style="margin-bottom:12px">
              <span>Enable StudyOS Accessibility Service so the blocker can detect and shield distracting apps.</span>
              <button type="button" class="btn btn-primary btn-sm" data-blocker="open-acc-settings">Enable App Blocker Permission</button>
            </div>` : `
            <div class="row-wrap" style="gap:8px;margin-bottom:12px">
              <button type="button" class="btn btn-sm" data-blocker="refresh-native">Refresh Apps &amp; Status</button>
              <button type="button" class="btn btn-sm" data-blocker="open-acc-settings">Accessibility Settings</button>
            </div>`}
          <input id="blocker-app-search" class="input" type="search" placeholder="Search installed apps…" value="${esc(S.appSearch)}" style="margin-bottom:10px">
          <div class="list" style="max-height:320px;overflow-y:auto">
            ${S.appsLoading ? `<div class="item-meta" style="padding:12px">Loading installed apps…</div>` :
              filteredApps.length ? filteredApps.map(a => {
                const checked = apps.has(a.packageName);
                return `<div class="list-item">
                  <div style="min-width:0">
                    <div class="item-title">${esc(a.name)}</div>
                    <div class="item-meta mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis">${esc(a.packageName)}</div>
                  </div>
                  <button type="button" class="btn btn-sm ${checked ? 'btn-primary' : ''}" data-blocker="toggle-app" data-pkg="${esc(a.packageName)}">${checked ? 'Blocked' : 'Allow'}</button>
                </div>`;
              }).join('') : `<div class="item-meta" style="padding:12px">No matching apps found.</div>`}
          </div>
        </div>` : `
        <div class="card fb-desktop-only">
          <div class="card-header" style="flex-wrap:wrap;gap:10px">
            <div>
              <h3 class="card-title">Desktop Website Blocker Extension</h3>
              <p class="card-subtitle">Works on Chrome, Brave, Edge &amp; Arc — blocks distracting websites automatically while your Focus Timer runs.</p>
            </div>
            <span class="badge ${S.extDetected ? 'badge-ok' : 'badge-warn'}">${S.extDetected ? '✓ Extension Connected' : 'Not installed yet'}</span>
          </div>
          <div class="row-wrap" style="gap:10px;margin:10px 0 14px">
            ${CHROME_WEB_STORE_URL
              ? `<a class="btn btn-primary" href="${esc(CHROME_WEB_STORE_URL)}" target="_blank" rel="noopener">Add to Chrome</a>
                 <a class="btn btn-sm" href="${esc(EXTENSION_DOWNLOAD_URL)}" download="studyos-focus-blocker.zip">Download .zip</a>`
              : `<a class="btn btn-primary" href="${esc(EXTENSION_DOWNLOAD_URL)}" download="studyos-focus-blocker.zip">⬇ Download Extension (.zip)</a>`}
            <span style="font-size:12px;color:var(--text-muted)">Manifest V3 · ~16 KB · Never blocks StudyOS</span>
          </div>
          <details ${S.extDetected ? '' : 'open'} style="background:var(--surface-2,rgba(128,128,128,.07));border:1px solid var(--border);border-radius:10px;padding:10px 14px">
            <summary style="cursor:pointer;font-weight:600;font-size:13px">${S.extDetected ? 'Show 4-Step Install Guide' : '4-Step Install Guide (takes ~30 seconds)'}</summary>
            <ol style="margin:10px 0 4px;padding-left:20px;font-size:13px;line-height:1.65;color:var(--text)">
              <li><strong>Extract</strong> the downloaded <code>studyos-focus-blocker.zip</code> file.</li>
              <li>
                Open your browser's Extensions page (copy &amp; paste into address bar):
                <div class="row-wrap" style="gap:6px;margin-top:6px">
                  <button type="button" class="btn btn-sm" data-blocker="copy-ext-url" data-url="chrome://extensions">Copy <code>chrome://extensions</code></button>
                  <button type="button" class="btn btn-sm" data-blocker="copy-ext-url" data-url="brave://extensions">Copy <code>brave://extensions</code></button>
                  <button type="button" class="btn btn-sm" data-blocker="copy-ext-url" data-url="edge://extensions">Copy <code>edge://extensions</code></button>
                </div>
              </li>
              <li>Turn ON <strong>Developer mode</strong> (toggle in the top-right corner).</li>
              <li>Click <strong>Load unpacked</strong>, select the extracted <code>studyos-focus-blocker</code> folder, then refresh StudyOS.</li>
            </ol>
          </details>
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:6px">Android App Blocker</h3>
          <p class="card-subtitle" style="margin-bottom:10px">
            App blocking activates automatically inside <code>StudyOS-Android.apk</code> (the Accessibility Service &amp; installed-app picker appear right here when opened inside the Android app).
          </p>
          <h4 style="margin:14px 0 6px;font-size:13px">Future Windows Desktop Apps (Synced List)</h4>
          <form id="blocker-add-desktop-form" class="row" style="gap:8px;margin-bottom:10px">
            <input id="blocker-desktop-input" class="input" type="text" placeholder="e.g. Discord.exe, VALORANT.exe" style="flex:1">
            <button type="submit" class="btn btn-sm">Add App</button>
          </form>
          <div class="row-wrap" style="gap:6px">
            ${desktopApps.map(a => `
              <span class="ux-pill-stat" style="gap:6px">
                <span>${esc(a)}</span>
                <button type="button" data-blocker="remove-desktop" data-app="${esc(a)}" aria-label="Remove ${esc(a)}" style="border:none;background:none;color:var(--text-muted);cursor:pointer;padding:0;font-size:14px;line-height:1">×</button>
              </span>`).join('')}
          </div>
        </div>`}
    `;
  }

  function rerenderIfOpen() {
    if (window.StudyApp?.render) window.StudyApp.render();
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-blocker]');
    if (!el) return;
    const act = el.dataset.blocker;

    if (act === 'toggle-enabled') {
      await persistPatch({ enabled: !S.cfg.enabled });
      return rerenderIfOpen();
    }
    if (act === 'toggle-strict') {
      await persistPatch({ strictMode: !S.cfg.strictMode });
      return rerenderIfOpen();
    }
    if (act === 'toggle-site-preset') {
      const dom = normalizeDomain(el.dataset.domain);
      if (!dom) return;
      const cur = new Set(S.cfg.blockedWebsites || []);
      if (cur.has(dom)) cur.delete(dom); else cur.add(dom);
      await persistPatch({ blockedWebsites: [...cur] });
      return rerenderIfOpen();
    }
    if (act === 'remove-site') {
      const dom = normalizeDomain(el.dataset.domain);
      await persistPatch({ blockedWebsites: (S.cfg.blockedWebsites || []).filter(s => s !== dom) });
      return rerenderIfOpen();
    }
    if (act === 'remove-desktop') {
      const name = String(el.dataset.app || '');
      await persistPatch({ blockedDesktopApps: (S.cfg.blockedDesktopApps || []).filter(a => a !== name) });
      return rerenderIfOpen();
    }
    if (act === 'toggle-app') {
      const pkg = String(el.dataset.pkg || '').trim();
      if (!pkg) return;
      const cur = new Set(S.cfg.blockedAndroidApps || []);
      if (cur.has(pkg)) cur.delete(pkg); else cur.add(pkg);
      await persistPatch({ blockedAndroidApps: [...cur] });
      return rerenderIfOpen();
    }
    if (act === 'open-acc-settings') {
      const plugin = nativePlugin();
      if (plugin?.openAccessibilitySettings) {
        plugin.openAccessibilitySettings().catch(() => toast('Could not open Accessibility Settings.', true));
      }
      return;
    }
    if (act === 'refresh-native') {
      await refreshNativeState();
      return rerenderIfOpen();
    }
    if (act === 'copy-ext-url') {
      const url = String(el.dataset.url || 'chrome://extensions');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url)
          .then(() => toast(`Copied ${url} — paste it in your address bar`))
          .catch(() => toast(`Paste ${url} in your browser address bar`));
      } else {
        toast(`Paste ${url} in your browser address bar`);
      }
      return;
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target?.id === 'blocker-add-site-form') {
      e.preventDefault();
      const input = document.getElementById('blocker-site-input');
      const dom = normalizeDomain(input?.value || '');
      if (!dom) { toast('Enter a valid domain like instagram.com', true); return; }
      const cur = new Set(S.cfg.blockedWebsites || []);
      cur.add(dom);
      await persistPatch({ blockedWebsites: [...cur] });
      if (input) input.value = '';
      rerenderIfOpen();
    }
    if (e.target?.id === 'blocker-add-desktop-form') {
      e.preventDefault();
      const input = document.getElementById('blocker-desktop-input');
      const name = String(input?.value || '').trim();
      if (!name) return;
      const cur = new Set(S.cfg.blockedDesktopApps || []);
      cur.add(name);
      await persistPatch({ blockedDesktopApps: [...cur] });
      if (input) input.value = '';
      rerenderIfOpen();
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target?.id === 'blocker-app-search') {
      S.appSearch = e.target.value;
      const pos = e.target.selectionStart;
      rerenderIfOpen();
      const next = document.getElementById('blocker-app-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    }
  });

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'STUDYOS_BLOCKER_EXTENSION_READY') {
      S.extDetected = true;
      broadcastToClients();
    }
  });

  window.addEventListener('studyos:auth', () => {
    loadFromServer().then(() => {
      if (isNativeApk()) refreshNativeState();
      if (window.StudyRealtime?.on) {
        window.StudyRealtime.on('blocker:updated', (p) => {
          if (p?.blocker) {
            S.cfg = { ...DEFAULT_CFG, ...p.blocker };
            S.active = Boolean(p.active);
            saveLocal();
            broadcastToClients(S.active, S.cfg.activeFocusUntil);
          }
        });
      }
    });
  });

  // Refresh native status when returning from Android Accessibility Settings
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isNativeApk()) {
      refreshNativeState().then(() => rerenderIfOpen());
    }
  });

  if (isNativeApk()) {
    refreshNativeState();
  }

  window.StudyFocusBlocker = {
    getConfig: () => ({ ...S.cfg }),
    isActive: () => Boolean(S.active),
    loadFromServer,
    syncWithTimer,
    renderSettingsPaneHtml,
    renderStatusPillHtml,
    normalizeDomain
  };
})();
