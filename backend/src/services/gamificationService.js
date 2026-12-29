// Server-side authoritative XP, Levels, Streaks, and XP Store
const { addDaysYMD, isoWeekKey, toLocalYMD } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

const STORE_COSTS = {
  freeze: 1000,
  holiday: 600
};

// Server-side XP formula — never trusts frontend-supplied XP values
function calculateSessionXp({ minutes = 0, questions = 0, correct = 0, source = 'manual' }) {
  const safeMin = Math.max(0, Math.min(720, Math.round(Number(minutes) || 0)));
  const safeQ = Math.max(0, Math.min(500, Math.round(Number(questions) || 0)));
  const safeCor = Math.max(0, Math.min(safeQ, Math.round(Number(correct) || 0)));
  const timeRate = source === 'timer' ? 0.5 : 0.45;
  return Math.max(0, Math.round(safeMin * timeRate + safeQ * 1.5 + safeCor * 0.5));
}

function calculateLevel(lifetimeXp, xpPerLevel = 1000) {
  const step = Math.max(100, Number(xpPerLevel) || 1000);
  const safeXp = Math.max(0, Number(lifetimeXp) || 0);
  const level = Math.floor(safeXp / step) + 1;
  const intoLevel = safeXp % step;
  return {
    level,
    xpPerLevel: step,
    currentLevelXp: intoLevel,
    nextLevelXp: step,
    progressPct: Math.round((intoLevel / step) * 100)
  };
}

async function getXpSummary(prisma, workspaceId, xpPerLevel = 1000) {
  const entries = await prisma.xpLedger.findMany({
    where: { workspaceId },
    select: { xp: true }
  });
  let lifetime = 0;
  let balance = 0;
  for (const e of entries) {
    balance += e.xp;
    if (e.xp > 0) lifetime += e.xp;
  }
  return {
    lifetime,
    balance,
    ...calculateLevel(lifetime, xpPerLevel)
  };
}

async function computeStreak(prisma, workspaceId, timezone = 'Asia/Kolkata') {
  const today = toLocalYMD(new Date(), timezone);
  const [sessions, holidays] = await Promise.all([
    prisma.studySession.findMany({
      where: { workspaceId, minutes: { gt: 0 } },
      select: { localDate: true }
    }),
    prisma.streakFreeze.findMany({
      where: { workspaceId, status: 'used' },
      select: { targetDate: true }
    })
  ]);

  const activeDates = new Set(sessions.map(s => s.localDate));
  for (const h of holidays) {
    if (h.targetDate) activeDates.add(h.targetDate);
  }

  let current = 0;
  let cursor = today;
  if (!activeDates.has(cursor)) {
    cursor = addDaysYMD(cursor, -1);
  }
  while (activeDates.has(cursor)) {
    current++;
    cursor = addDaysYMD(cursor, -1);
    if (current > 3650) break;
  }

  const sorted = [...activeDates].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    if (prev && addDaysYMD(prev, 1) === d) run++;
    else run = 1;
    if (run > best) best = run;
    prev = d;
  }

  return { current, best, activeDays: activeDates.size };
}

async function purchaseStoreItem(prisma, { workspace, itemType, targetDate, idempotencyKey, timezone }) {
  if (!STORE_COSTS[itemType]) throw badRequest('Invalid store item type');
  const costXp = STORE_COSTS[itemType];
  const today = toLocalYMD(new Date(), timezone);
  const date = targetDate || today;
  const weekKey = isoWeekKey(date);

  return prisma.$transaction(async (tx) => {
    // Idempotency check
    const existing = await tx.xpStoreTransaction.findUnique({ where: { idempotencyKey } });
    if (existing) {
      return { transaction: existing, deduplicated: true };
    }

    // Check weekly freeze limit when buying holiday/freeze usage
    const settings = await tx.studentSettings.findUnique({ where: { workspaceId: workspace.id } });
    const weeklyLimit = settings ? settings.weeklyFreezeLimit : 2;
    if (itemType === 'holiday') {
      const usedThisWeek = await tx.streakFreeze.count({
        where: { workspaceId: workspace.id, weekKey, status: 'used' }
      });
      if (usedThisWeek >= weeklyLimit) {
        throw badRequest(`Weekly freeze/holiday limit reached (${weeklyLimit}/week).`);
      }
      const alreadyHoliday = await tx.streakFreeze.findFirst({
        where: { workspaceId: workspace.id, kind: 'holiday', targetDate: date }
      });
      if (alreadyHoliday) {
        throw badRequest(`Holiday pass already active for ${date}.`);
      }
    }

    // Authoritative balance check
    const ledgerRows = await tx.xpLedger.findMany({
      where: { workspaceId: workspace.id },
      select: { xp: true }
    });
    const balance = ledgerRows.reduce((sum, r) => sum + r.xp, 0);
    if (balance < costXp) {
      throw badRequest(`Insufficient XP. Need ${costXp} XP, have ${balance} XP.`);
    }

    const txRecord = await tx.xpStoreTransaction.create({
      data: {
        workspaceId: workspace.id,
        idempotencyKey,
        itemType,
        costXp,
        quantity: 1,
        targetDate: itemType === 'holiday' ? date : null
      }
    });

    await tx.xpLedger.create({
      data: {
        workspaceId: workspace.id,
        idempotencyKey: `store:${txRecord.id}`,
        localDate: today,
        xp: -costXp,
        type: 'spend',
        reason: itemType === 'freeze' ? 'Purchased Streak Freeze' : `Holiday Pass (${date})`,
        refType: 'store',
        refId: txRecord.id
      }
    });

    const freezeRecord = await tx.streakFreeze.create({
      data: {
        workspaceId: workspace.id,
        kind: itemType,
        status: itemType === 'holiday' ? 'used' : 'available',
        targetDate: itemType === 'holiday' ? date : null,
        weekKey: itemType === 'holiday' ? weekKey : null,
        usedAt: itemType === 'holiday' ? new Date() : null
      }
    });

    return { transaction: txRecord, freeze: freezeRecord, newBalance: balance - costXp, deduplicated: false };
  });
}

module.exports = {
  STORE_COSTS,
  calculateSessionXp,
  calculateLevel,
  getXpSummary,
  computeStreak,
  purchaseStoreItem
};
