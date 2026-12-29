// Idempotent StudyOS v4 Seed: Exam Tracks, 18 Themes, Original Stickers, Badges, Store Items & Sample Event
const path = require('path');
const { PrismaClient } = (() => {
  try { return require(path.join(__dirname, '../backend/node_modules/@prisma/client')); }
  catch (_) { return require('@prisma/client'); }
})();
const { EXAM_TRACKS } = require('../backend/src/utils/tracks');
const { THEME_PRESETS } = require('../backend/src/utils/themes');
const { STICKER_PACKS } = require('../backend/src/utils/stickers');

const prisma = new PrismaClient();

const BADGES = [
  { slug: 'first-session', name: 'First Step', description: 'Logged your first study session.', icon: 'award', color: '#1f4db8' },
  { slug: 'streak-7', name: '7-Day Rhythm', description: 'Studied consistently for 7 consecutive days.', icon: 'flame', color: '#b45309' },
  { slug: 'eight-hour-challenge', name: '8-Hour Focus', description: 'Completed the healthy 8-Hour Study Challenge event.', icon: 'target', color: '#157a44' },
  { slug: 'room-pioneer', name: 'Study Buddy', description: 'Completed a session inside a multiplayer Study Room.', icon: 'users', color: '#0f766e' }
];

const STORE_ITEMS = [
  { slug: 'streak-freeze', name: 'Streak Freeze', description: 'Protects your streak if you miss one day.', category: 'freeze', costXp: 1000 },
  { slug: 'holiday-pass', name: 'Holiday Pass', description: 'Counts a planned rest day toward your streak.', category: 'holiday', costXp: 600 },
  { slug: 'frame-cobalt', name: 'Cobalt Ring Frame', description: 'Clean glowing cobalt border on your profile avatar.', category: 'avatar_frame', costXp: 1200, metaJson: { frame: 'cobalt-ring' } },
  { slug: 'frame-gold', name: 'Solar Gold Frame', description: 'Warm gold avatar frame for consistent achievers.', category: 'avatar_frame', costXp: 2000, metaJson: { frame: 'gold-ring' } },
  { slug: 'theme-arc-forge', name: 'Arc Forge Theme', description: 'Unlock the premium Arc Forge theme preset.', category: 'theme', costXp: 1500, metaJson: { themeSlug: 'arc-reactor' } }
];

async function main() {
  // 1. Exam tracks
  for (const t of EXAM_TRACKS) {
    await prisma.examTrack.upsert({
      where: { id: t.id },
      update: {
        name: t.name, shortName: t.shortName, description: t.description,
        markCorrect: t.markCorrect, markIncorrect: t.markIncorrect,
        defaultDailyHours: t.defaultDailyHours,
        subjectsJson: t.subjects, milestonesJson: t.milestones, habitsJson: t.habits
      },
      create: {
        id: t.id, name: t.name, shortName: t.shortName, description: t.description,
        markCorrect: t.markCorrect, markIncorrect: t.markIncorrect,
        defaultDailyHours: t.defaultDailyHours,
        subjectsJson: t.subjects, milestonesJson: t.milestones, habitsJson: t.habits,
        isSystem: true
      }
    });
  }

  // 2. 18 Theme Presets
  for (const th of THEME_PRESETS) {
    await prisma.theme.upsert({
      where: { slug: th.slug },
      update: {
        name: th.name, category: th.category, appearance: th.appearance,
        primaryColor: th.primaryColor, secondaryColor: th.secondaryColor,
        bgColor: th.bgColor, surfaceColor: th.surfaceColor, sidebarColor: th.sidebarColor,
        gradientCss: th.gradientCss, cardOpacity: th.cardOpacity, glassBlurPx: th.glassBlurPx,
        borderRadiusPx: th.borderRadiusPx, accentGlow: th.accentGlow,
        animationIntensity: th.animationIntensity, isSystem: true
      },
      create: {
        slug: th.slug, name: th.name, category: th.category, appearance: th.appearance,
        primaryColor: th.primaryColor, secondaryColor: th.secondaryColor,
        bgColor: th.bgColor, surfaceColor: th.surfaceColor, sidebarColor: th.sidebarColor,
        gradientCss: th.gradientCss, cardOpacity: th.cardOpacity, glassBlurPx: th.glassBlurPx,
        borderRadiusPx: th.borderRadiusPx, accentGlow: th.accentGlow,
        animationIntensity: th.animationIntensity, isSystem: true
      }
    });
  }

  // 3. Original SVG Sticker Packs
  for (const pack of STICKER_PACKS) {
    const dbPack = await prisma.stickerPack.upsert({
      where: { slug: pack.slug },
      update: { name: pack.name, description: pack.description, isAnimated: pack.isAnimated },
      create: { slug: pack.slug, name: pack.name, description: pack.description, isAnimated: pack.isAnimated }
    });
    for (const s of pack.stickers) {
      await prisma.sticker.upsert({
        where: { slug: s.slug },
        update: { packId: dbPack.id, label: s.label, tags: s.tags, svgContent: s.svg, isAnimated: !!s.isAnimated },
        create: { packId: dbPack.id, slug: s.slug, label: s.label, tags: s.tags, svgContent: s.svg, isAnimated: !!s.isAnimated }
      });
    }
  }

  // 4. Badges & XP Store Items
  let challengeBadge = null;
  for (const b of BADGES) {
    const dbB = await prisma.badge.upsert({
      where: { slug: b.slug },
      update: b,
      create: b
    });
    if (b.slug === 'eight-hour-challenge') challengeBadge = dbB;
  }

  for (const item of STORE_ITEMS) {
    await prisma.xpStoreItem.upsert({
      where: { slug: item.slug },
      update: item,
      create: item
    });
  }

  // 5. Starter Events
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 86400000);
  await prisma.event.upsert({
    where: { slug: '8-hour-study-challenge' },
    update: {},
    create: {
      slug: '8-hour-study-challenge',
      name: '8-Hour Study Challenge',
      description: 'Accumulate 8 healthy, focused study hours with proper breaks to earn bonus XP and an exclusive badge.',
      bannerColor: '#1f4db8',
      startAt: now,
      endAt: nextMonth,
      metric: 'study_minutes',
      targetValue: 480,
      rewardXp: 500,
      badgeId: challengeBadge ? challengeBadge.id : null,
      active: true
    }
  });

  await prisma.event.upsert({
    where: { slug: 'seven-day-consistency' },
    update: {},
    create: {
      slug: 'seven-day-consistency',
      name: '7-Day Consistency Sprint',
      description: 'Maintain a 7-day study streak with at least one verified session each day.',
      bannerColor: '#0f766e',
      startAt: now,
      endAt: nextMonth,
      metric: 'streak_days',
      targetValue: 7,
      rewardXp: 350,
      active: true
    }
  });

  console.log(`Seeded ${EXAM_TRACKS.length} tracks, ${THEME_PRESETS.length} themes, ${STICKER_PACKS.length} sticker packs, ${BADGES.length} badges, ${STORE_ITEMS.length} store items, and 2 events.`);
}

main()
  .catch((err) => { console.error('Seed error:', err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
