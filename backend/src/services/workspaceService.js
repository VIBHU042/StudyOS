const { getTrack } = require('../utils/tracks');
const { addDaysYMD, toLocalYMD } = require('../utils/dates');

async function createWorkspaceFromTrack(prisma, { userId, name, trackId, targetYear, dailyGoalHours, timezone = 'Asia/Kolkata' }) {
  const track = getTrack(trackId);
  const today = toLocalYMD(new Date(), timezone);

  return prisma.$transaction(async (tx) => {
    const workspace = await tx.studentWorkspace.create({
      data: {
        userId,
        name: String(name || 'My Workspace').trim(),
        trackId: track.id,
        trackName: track.name,
        targetYear: String(targetYear || '2027'),
        markCorrect: track.markCorrect,
        markIncorrect: track.markIncorrect,
        dailyGoalHours: Number(dailyGoalHours) || track.defaultDailyHours,
        gamificationEnabled: true,
        xpPerLevel: 1000
      }
    });

    await tx.studentSettings.create({
      data: {
        workspaceId: workspace.id,
        weekStartDay: 1,
        lectureDailyMin: 120,
        mathsDailyQuestions: 25,
        lrDailyChapters: 2,
        weeklyFreezeLimit: 2
      }
    });

    await tx.focusTimerSettings.create({
      data: {
        workspaceId: workspace.id,
        mode: 'pomodoro',
        focusMin: 50,
        breakMin: 10,
        rounds: 3,
        autoStart: true,
        sound: true
      }
    });

    for (let i = 0; i < track.subjects.length; i++) {
      const s = track.subjects[i];
      await tx.subject.create({
        data: {
          workspaceId: workspace.id,
          slug: s.slug,
          name: s.name,
          color: s.color,
          dailyMinutes: s.dailyMinutes,
          dailyQuestions: s.dailyQuestions,
          archived: !!s.archived,
          sortOrder: i
        }
      });
    }

    for (let i = 0; i < track.milestones.length; i++) {
      const ms = track.milestones[i];
      await tx.milestone.create({
        data: {
          workspaceId: workspace.id,
          name: ms.name,
          targetDate: addDaysYMD(today, ms.dateOffsetDays || 30),
          phaseOrder: i,
          completed: false
        }
      });
    }

    for (const h of track.habits) {
      await tx.habit.create({
        data: {
          workspaceId: workspace.id,
          name: h.name,
          target: h.target,
          unit: h.unit
        }
      });
    }

    return workspace;
  });
}

module.exports = { createWorkspaceFromTrack };
