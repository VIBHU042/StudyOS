// Screen Time Reality Check ("Guilt Trap") Onboarding Service & Daily Beat-Screen-Time Bonus XP
// Persisted inside existing UserSettings.notificationsJson.focusOnboarding (zero breaking Prisma migrations).
const { badRequest } = require('../utils/errors');
const { toLocalYMD } = require('../utils/dates');
const { normalizeDomain, normalizeBlockerConfig, DEFAULT_BLOCKER_CONFIG } = require('./focusBlockerService');

const BEAT_SCREEN_TIME_XP = 75;

const DISTRACTION_DOMAIN_MAP = Object.freeze({
  instagram: 'instagram.com',
  youtube: 'youtube.com',
  reddit: 'reddit.com',
  x: 'x.com',
  twitter: 'x.com',
  netflix: 'netflix.com',
  facebook: 'facebook.com',
  shorts: 'youtube.com',
  reels: 'instagram.com'
});

function parseNotifsJson(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? { ...parsed } : {};
    } catch (_) {
      return {};
    }
  }
  return typeof raw === 'object' ? { ...raw } : {};
}

function computeImpactMetrics(dailyScreenHours) {
  const hrs = Math.max(0.5, Math.min(18, Number(dailyScreenHours) || 4));
  const lostHoursPerYear = Math.round(hrs * 365);
  const lostDaysPerYear = Number((lostHoursPerYear / 24).toFixed(1));
  const yearsLostInLife = Number(((hrs / 24) * 55).toFixed(1));
  const reclaimHoursPerYear = Math.round((hrs * 0.5) * 365);
  return {
    dailyScreenHours: Number(hrs.toFixed(1)),
    lostHoursPerYear,
    lostDaysPerYear,
    yearsLostInLife,
    reclaimHoursPerYear
  };
}

function normalizeOnboardingData(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const metrics = computeImpactMetrics(src.dailyScreenHours ?? 4.5);
  const topDistractions = Array.isArray(src.topDistractions)
    ? [...new Set(src.topDistractions.map(x => String(x || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 12)
    : [];
  const distractionTrigger = String(src.distractionTrigger || '').trim().slice(0, 120);
  const targetExam = String(src.targetExam || '').trim().slice(0, 60);
  const dailyStudyGoalHours = Math.max(1, Math.min(18, Number(src.dailyStudyGoalHours) || 6));

  return {
    dailyScreenHours: metrics.dailyScreenHours,
    topDistractions,
    distractionTrigger,
    targetExam,
    dailyStudyGoalHours: Number(dailyStudyGoalHours.toFixed(1)),
    lostHoursPerYear: metrics.lostHoursPerYear,
    lostDaysPerYear: metrics.lostDaysPerYear,
    yearsLostInLife: metrics.yearsLostInLife
  };
}

function mapDistractionsToDomains(topDistractions = []) {
  const out = [];
  const seen = new Set();
  for (const item of topDistractions) {
    const key = String(item || '').trim().toLowerCase();
    const mapped = DISTRACTION_DOMAIN_MAP[key] || (key.includes('.') ? key : '');
    const clean = normalizeDomain(mapped);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function isValidCompletedRecord(stored) {
  if (!stored || !stored.completed || stored.skipped === true) return false;
  const d = stored.data && typeof stored.data === 'object' ? stored.data : stored;
  const hrs = Number(d.dailyScreenHours);
  const goal = Number(d.dailyStudyGoalHours);
  const hasExam = typeof d.targetExam === 'string' && d.targetExam.trim().length > 0;
  return (
    Number.isFinite(hrs) && hrs >= 0.5 && hrs <= 16 &&
    Number.isFinite(goal) && goal >= 1 && goal <= 18 &&
    hasExam
  );
}

function beatXpKey(workspaceId, localDate) {
  return `beat_screen_time:${workspaceId}:${localDate}`;
}

async function awardBeatScreenTimeBonusIfEligible(prisma, { userId, workspaceId, localDate, timezone = 'Asia/Kolkata' } = {}) {
  if (!userId || !workspaceId || !prisma) {
    return { awarded: false, alreadyAwarded: false, xp: 0, todayStudyMin: 0, screenTimeMin: 0 };
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(localDate || ''))
    ? String(localDate)
    : toLocalYMD(new Date(), timezone);

  const settings = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = parseNotifsJson(settings?.notificationsJson);
  const stored = rawNotifs.focusOnboarding;
  if (!isValidCompletedRecord(stored)) {
    return { awarded: false, alreadyAwarded: false, xp: 0, todayStudyMin: 0, screenTimeMin: 0 };
  }
  const data = normalizeOnboardingData(stored.data || stored);
  const screenTimeMin = Math.round(data.dailyScreenHours * 60);
  if (screenTimeMin < 30) {
    return { awarded: false, alreadyAwarded: false, xp: 0, todayStudyMin: 0, screenTimeMin };
  }

  let todayStudyMin = 0;
  if (prisma.studySession?.findMany) {
    const rows = await prisma.studySession.findMany({
      where: { workspaceId, localDate: day }
    });
    for (const r of rows) {
      todayStudyMin += Math.max(0, Math.round(Number(r.minutes) || 0));
    }
  }

  if (todayStudyMin <= screenTimeMin) {
    return { awarded: false, alreadyAwarded: false, xp: 0, todayStudyMin, screenTimeMin };
  }

  const idemKey = beatXpKey(workspaceId, day);
  if (prisma.xpLedger?.findUnique) {
    const existing = await prisma.xpLedger.findUnique({ where: { idempotencyKey: idemKey } });
    if (existing) {
      return { awarded: false, alreadyAwarded: true, xp: BEAT_SCREEN_TIME_XP, todayStudyMin, screenTimeMin };
    }
  }

  if (prisma.xpLedger?.create) {
    try {
      await prisma.xpLedger.create({
        data: {
          workspaceId,
          idempotencyKey: idemKey,
          localDate: day,
          xp: BEAT_SCREEN_TIME_XP,
          type: 'earn',
          reason: 'Bonus: Beat your daily screen time!',
          refType: 'beat_screen_time',
          refId: day
        }
      });
      return { awarded: true, alreadyAwarded: false, xp: BEAT_SCREEN_TIME_XP, todayStudyMin, screenTimeMin };
    } catch (err) {
      if (err && err.code === 'P2002') {
        return { awarded: false, alreadyAwarded: true, xp: BEAT_SCREEN_TIME_XP, todayStudyMin, screenTimeMin };
      }
      throw err;
    }
  }

  return { awarded: false, alreadyAwarded: false, xp: 0, todayStudyMin, screenTimeMin };
}

async function getFocusOnboarding(prisma, userId, opts = {}) {
  if (!userId) throw badRequest('User ID required.');
  const settings = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const rawNotifs = parseNotifsJson(settings?.notificationsJson);
  const stored = rawNotifs.focusOnboarding;
  if (!isValidCompletedRecord(stored)) {
    return {
      completed: false,
      mandatory: true,
      completedAt: null,
      data: null,
      beatScreenTimeAwardedToday: false
    };
  }

  let beatScreenTimeAwardedToday = false;
  if (opts.workspaceId && prisma.xpLedger?.findUnique) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.localDate || ''))
      ? String(opts.localDate)
      : toLocalYMD(new Date(), opts.timezone || 'Asia/Kolkata');
    const existing = await prisma.xpLedger.findUnique({
      where: { idempotencyKey: beatXpKey(opts.workspaceId, day) }
    }).catch(() => null);
    beatScreenTimeAwardedToday = Boolean(existing);
  }

  return {
    completed: true,
    mandatory: false,
    completedAt: stored.completedAt || null,
    data: normalizeOnboardingData(stored.data || stored),
    beatScreenTimeAwardedToday
  };
}

async function saveFocusOnboarding(prisma, userId, payload = {}) {
  if (!userId) throw badRequest('User ID required.');
  if (payload && payload.skipped === true) {
    throw badRequest('Please complete the Screen Time Reality Check to continue.');
  }
  const src = payload.data && typeof payload.data === 'object' ? payload.data : (payload || {});
  const rawHrs = Number(src.dailyScreenHours);
  if (!Number.isFinite(rawHrs) || rawHrs < 0.5 || rawHrs > 16) {
    throw badRequest('Select your daily screen time between 0.5 and 16 hours.');
  }
  const rawGoal = Number(src.dailyStudyGoalHours);
  if (!Number.isFinite(rawGoal) || rawGoal < 1 || rawGoal > 18) {
    throw badRequest('Set a daily focus goal between 1 and 18 hours.');
  }
  const rawDist = Array.isArray(src.topDistractions)
    ? src.topDistractions.map(x => String(x || '').trim()).filter(Boolean)
    : [];
  if (!rawDist.length) {
    throw badRequest('Select at least one distraction (or None) before continuing.');
  }
  const rawExam = String(src.targetExam || '').trim();
  if (!rawExam) {
    throw badRequest('Select your target exam before continuing.');
  }

  const settings = prisma.userSettings?.findUnique
    ? await prisma.userSettings.findUnique({ where: { userId } })
    : null;
  const parsed = parseNotifsJson(settings?.notificationsJson);
  const rawNotifs = Object.keys(parsed).length
    ? parsed
    : {
        friendRequests: true,
        roomInvites: true,
        messages: true,
        events: true,
        achievements: true
      };

  const completedAt = new Date().toISOString();
  const data = normalizeOnboardingData(src);
  rawNotifs.focusOnboarding = {
    completed: true,
    skipped: false,
    version: 2,
    completedAt,
    data
  };

  let blockerUpdated = false;
  if (payload.applyToBlocker) {
    const extraDomains = mapDistractionsToDomains(data.topDistractions);
    const currentBlocker = normalizeBlockerConfig(rawNotifs.focusBlocker || {}, DEFAULT_BLOCKER_CONFIG);
    if (extraDomains.length) {
      const merged = [...new Set([...currentBlocker.blockedWebsites, ...extraDomains])];
      rawNotifs.focusBlocker = normalizeBlockerConfig(
        { ...currentBlocker, blockedWebsites: merged, enabled: true, updatedAt: completedAt },
        currentBlocker
      );
      blockerUpdated = true;
    } else if (!currentBlocker.enabled) {
      rawNotifs.focusBlocker = normalizeBlockerConfig(
        { ...currentBlocker, enabled: true, updatedAt: completedAt },
        currentBlocker
      );
      blockerUpdated = true;
    }
  }

  if (prisma.userSettings?.upsert) {
    await prisma.userSettings.upsert({
      where: { userId },
      update: { notificationsJson: rawNotifs },
      create: { userId, notificationsJson: rawNotifs }
    });
  }

  return {
    completed: true,
    mandatory: false,
    completedAt,
    data,
    blockerUpdated
  };
}

module.exports = {
  BEAT_SCREEN_TIME_XP,
  DISTRACTION_DOMAIN_MAP,
  parseNotifsJson,
  computeImpactMetrics,
  normalizeOnboardingData,
  mapDistractionsToDomains,
  isValidCompletedRecord,
  awardBeatScreenTimeBonusIfEligible,
  getFocusOnboarding,
  saveFocusOnboarding
};
