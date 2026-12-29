// Idempotent seed script for StudyOS v3 exam tracks
const { PrismaClient } = require('@prisma/client');
const { EXAM_TRACKS } = require('../backend/src/utils/tracks');

const prisma = new PrismaClient();

async function main() {
  for (const t of EXAM_TRACKS) {
    await prisma.examTrack.upsert({
      where: { id: t.id },
      update: {
        name: t.name,
        shortName: t.shortName,
        description: t.description,
        markCorrect: t.markCorrect,
        markIncorrect: t.markIncorrect,
        defaultDailyHours: t.defaultDailyHours,
        subjectsJson: t.subjects,
        milestonesJson: t.milestones,
        habitsJson: t.habits
      },
      create: {
        id: t.id,
        name: t.name,
        shortName: t.shortName,
        description: t.description,
        markCorrect: t.markCorrect,
        markIncorrect: t.markIncorrect,
        defaultDailyHours: t.defaultDailyHours,
        subjectsJson: t.subjects,
        milestonesJson: t.milestones,
        habitsJson: t.habits,
        isSystem: true
      }
    });
  }
  console.log(`Seeded ${EXAM_TRACKS.length} exam tracks.`);
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
