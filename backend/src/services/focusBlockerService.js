// Unified Focus Blocker Service — zero breaking migrations (stored in UserSettings.notificationsJson.focusBlocker)
const { badRequest, forbidden } = require('../utils/errors');

const DEFAULT_BLOCKER_CONFIG = Object.freeze({
  enabled: false,
  strictMode: false,
  blockedWebsites: ['instagram.com', 'youtube.com', 'reddit.com', 'x.com'],
  blockedAndroidApps: ['com.instagram.android', 'com.google.android.youtube', 'com.reddit.frontpage'],
  blockedDesktopApps: ['Discord.exe', 'VALORANT.exe'],
  activeFocusUntil: null,
  updatedAt: null
});

const PROTECTED_ANDROID_PACKAGES = new Set([
  'com.studyos.app',
  'com.android.systemui',
  'com.android.settings',
  'com.google.android.packageinstaller'
]);

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const DESKTOP_RE = /^[a-zA-Z0-9._ -]{1,80}$/;

function normalizeDomain(raw) {
  if (typeof raw !== 'string') return '';
  let d = raw.trim().toLowerCase();
  if (!d) return '';
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  d = d.split(/[/?#]/)[0];
  d = d.replace(/:\d+$/, '');
  d = d.replace(/^www\./, '');
  d = d.replace(/\.+$/, '');
  if (!DOMAIN_RE.test(d)) return '';
  if (d === 'studyos-1-t3e9.onrender.com' || d.endsWith('.studyos-1-t3e9.onrender.com')) return '';
  return d;
}

function normalizePackageName(raw) {
  if (typeof raw !== 'string') return '';
  const pkg = raw.trim();
  if (!pkg || PROTECTED_ANDROID_PACKAGES.has(pkg)) return '';
  if (!PACKAGE_RE.test(pkg) || pkg.length > 160) return '';
  return pkg;
}

function normalizeDesktopApp(raw) {
  if (typeof raw !== 'string') return '';
  const name = raw.trim();
  if (!name || !DESKTOP_RE.test(name)) return '';
  return name;
}

function dedupeStrings(arr, normalizer, maxCount = 200) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = normalizer(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

function normalizeIsoOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function normalizeBlockerConfig(input = {}, base = DEFAULT_BLOCKER_CONFIG) {
  const safeBase = base && typeof base === 'object' ? base : DEFAULT_BLOCKER_CONFIG;
  const src = input && typeof input === 'object' ? input : {};
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : Boolean(safeBase.enabled),
    strictMode: typeof src.strictMode === 'boolean' ? src.strictMode : Boolean(safeBase.strictMode),
    blockedWebsites: src.blockedWebsites !== undefined
      ? dedupeStrings(src.blockedWebsites, normalizeDomain, 250)
      : dedupeStrings(safeBase.blockedWebsites, normalizeDomain, 250),
    blockedAndroidApps: src.blockedAndroidApps !== undefined
      ? dedupeStrings(src.blockedAndroidApps, normalizePackageName, 250)
      : dedupeStrings(safeBase.blockedAndroidApps, normalizePackageName, 250),
    blockedDesktopApps: src.blockedDesktopApps !== undefined
      ? dedupeStrings(src.blockedDesktopApps, normalizeDesktopApp, 200)
      : dedupeStrings(safeBase.blockedDesktopApps, normalizeDesktopApp, 200),
    activeFocusUntil: src.activeFocusUntil !== undefined
      ? normalizeIsoOrNull(src.activeFocusUntil)
      : normalizeIsoOrNull(safeBase.activeFocusUntil),
    updatedAt: src.updatedAt || safeBase.updatedAt || null
  };
}

function isStrictLockActive(config, nowMs = Date.now()) {
  if (!config || !config.strictMode || !config.enabled || !config.activeFocusUntil) return false;
  const untilMs = new Date(config.activeFocusUntil).getTime();
  return !Number.isNaN(untilMs) && untilMs > nowMs;
}

async function getBlockerConfig(prisma, userId) {
  if (!userId) throw badRequest('User ID required.');
  const settings = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = settings?.notificationsJson && typeof settings.notificationsJson === 'object'
    ? settings.notificationsJson
    : {};
  const stored = rawNotifs.focusBlocker || null;
  return normalizeBlockerConfig(stored || {}, DEFAULT_BLOCKER_CONFIG);
}

async function updateBlockerConfig(prisma, userId, patch = {}, options = {}) {
  if (!userId) throw badRequest('User ID required.');
  const settings = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = settings?.notificationsJson && typeof settings.notificationsJson === 'object'
    ? { ...settings.notificationsJson }
    : {
        friendRequests: true,
        roomInvites: true,
        messages: true,
        events: true,
        achievements: true
      };

  const current = normalizeBlockerConfig(rawNotifs.focusBlocker || {}, DEFAULT_BLOCKER_CONFIG);
  const nowMs = options.nowMs || Date.now();
  const timerEnded = Boolean(options.allowClearStrict);

  // Strict Mode enforcement: prevent disabling blocker or turning off strictMode mid-session
  if (isStrictLockActive(current, nowMs) && !timerEnded) {
    if (patch.enabled === false) {
      throw forbidden('Strict Mode is active until your Focus session ends.');
    }
    if (patch.strictMode === false) {
      throw forbidden('Cannot disable Strict Mode during an active Focus session.');
    }
  }

  const next = normalizeBlockerConfig(
    {
      ...patch,
      updatedAt: new Date(nowMs).toISOString()
    },
    current
  );

  // Automatically clear expired activeFocusUntil when fetching/updating
  if (next.activeFocusUntil && new Date(next.activeFocusUntil).getTime() <= nowMs) {
    next.activeFocusUntil = null;
  }

  rawNotifs.focusBlocker = next;

  if (prisma.userSettings?.upsert) {
    await prisma.userSettings.upsert({
      where: { userId },
      update: { notificationsJson: rawNotifs },
      create: { userId, notificationsJson: rawNotifs }
    });
  }

  return next;
}

module.exports = {
  DEFAULT_BLOCKER_CONFIG,
  PROTECTED_ANDROID_PACKAGES,
  normalizeDomain,
  normalizePackageName,
  normalizeDesktopApp,
  normalizeBlockerConfig,
  isStrictLockActive,
  getBlockerConfig,
  updateBlockerConfig
};
