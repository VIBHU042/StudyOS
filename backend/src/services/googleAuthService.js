// Real Google OAuth 2.0 / OpenID Connect service (maps 1 Google account -> 1 StudyOS User)
const env = require('../config/env');
const { badRequest, unauthorized } = require('../utils/errors');
const { generateStudyOsId } = require('../utils/id');
const { createWorkspaceFromTrack } = require('./workspaceService');

function isGoogleConfigured() {
  return Boolean(env.googleClientId);
}

function getOAuthClient() {
  if (!env.googleClientId) {
    throw badRequest('Google Sign-In is not configured. Set GOOGLE_CLIENT_ID in your backend .env.');
  }
  const { OAuth2Client } = require('google-auth-library');
  return new OAuth2Client(env.googleClientId, env.googleClientSecret || undefined, env.googleCallbackUrl);
}

function getGoogleAuthUrl(state) {
  const client = getOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    state,
    prompt: 'select_account'
  });
}

async function verifyGoogleIdToken(idToken) {
  if (!idToken) throw badRequest('Google ID token is required.');
  const client = getOAuthClient();
  const ticket = await client.verifyIdToken({
    idToken,
    audience: env.googleClientId
  });
  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw unauthorized('Invalid Google identity token.');
  }
  return {
    providerAccountId: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    avatarUrl: payload.picture || ''
  };
}

async function exchangeGoogleCode(code) {
  const client = getOAuthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens || !tokens.id_token) {
    throw unauthorized('Google did not return an identity token.');
  }
  return verifyGoogleIdToken(tokens.id_token);
}

async function findOrCreateGoogleUser(prisma, profile) {
  const email = profile.email.trim().toLowerCase();
  const isAdmin = env.adminEmails.includes(email);

  // 1. Check existing OAuth link
  const existingLink = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider: 'google',
        providerAccountId: profile.providerAccountId
      }
    },
    include: { user: true }
  });
  if (existingLink && existingLink.user) {
    return { user: existingLink.user, isNew: false };
  }

  // 2. Link to existing email account or create fresh StudyOS account atomically
  return prisma.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { email } });
    let isNew = false;

    if (!user) {
      isNew = true;
      user = await tx.user.create({
        data: {
          email,
          name: profile.name || 'StudyOS User',
          role: isAdmin ? 'admin' : 'user',
          onboarded: false,
          studyOsId: generateStudyOsId(),
          timezone: 'Asia/Kolkata'
        }
      });

      await tx.userProfile.create({
        data: {
          userId: user.id,
          displayName: user.name,
          avatarUrl: profile.avatarUrl || '',
          examTrackIds: []
        }
      });

      await tx.privacySettings.create({
        data: {
          userId: user.id,
          profileVisibility: 'friends',
          showStudyHours: true,
          showDailyGoals: true,
          showSubjectBreakdown: false,
          showHabits: false,
          showActivityTimeline: false,
          showCurrentTimer: true,
          showExamTargets: true,
          showXpLevel: true
        }
      });

      await tx.userSettings.create({ data: { userId: user.id } });
      await tx.rankingPreference.create({ data: { userId: user.id } });
    } else if (isAdmin && user.role !== 'admin') {
      user = await tx.user.update({ where: { id: user.id }, data: { role: 'admin' } });
    }

    await tx.oAuthAccount.create({
      data: {
        userId: user.id,
        provider: 'google',
        providerAccountId: profile.providerAccountId,
        email
      }
    });

    return { user, isNew };
  });
}

// Multi-exam onboarding: creates/configures the user's primary workspace combining multiple tracks (e.g., JEE Paper 2 + NATA)
async function completeOnboarding(prisma, { userId, displayName, username, avatarUrl, examTrackIds, targetYear, timezone, dailyGoalHours, themeSlug }) {
  const { getTrack } = require('../utils/tracks');
  const tracks = Array.isArray(examTrackIds) && examTrackIds.length ? examTrackIds : ['jee_main_adv'];
  const primaryTrack = getTrack(tracks[0]);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: {
        name: displayName,
        username,
        timezone: timezone || 'Asia/Kolkata',
        onboarded: true
      }
    });

    await tx.userProfile.upsert({
      where: { userId },
      update: {
        displayName,
        avatarUrl: avatarUrl || '',
        examTrackIds: tracks,
        targetYear: String(targetYear || '2027')
      },
      create: {
        userId,
        displayName,
        avatarUrl: avatarUrl || '',
        examTrackIds: tracks,
        targetYear: String(targetYear || '2027')
      }
    });

    if (themeSlug) {
      const th = await tx.theme.findUnique({ where: { slug: themeSlug } });
      if (th) {
        await tx.userTheme.upsert({
          where: { userId },
          update: { themeId: th.id },
          create: { userId, themeId: th.id }
        });
      }
    }

    // Configure primary workspace & merge subjects from ALL selected exam tracks (works for both Google & Email signups!)
    const existingWs = await tx.studentWorkspace.findFirst({ where: { userId } });
    const trackLabel = tracks.map(id => getTrack(id).shortName).join(' + ');

    if (!existingWs) {
      const ws = await createWorkspaceFromTrack(tx, {
        userId,
        name: displayName,
        trackId: primaryTrack.id,
        targetYear,
        dailyGoalHours: dailyGoalHours || primaryTrack.defaultDailyHours,
        timezone
      });

      const seenSlugs = new Set(primaryTrack.subjects.map(s => s.slug));
      for (const extraId of tracks.slice(1)) {
        const extra = getTrack(extraId);
        for (const sub of extra.subjects) {
          if (seenSlugs.has(sub.slug)) continue;
          seenSlugs.add(sub.slug);
          await tx.subject.create({
            data: {
              workspaceId: ws.id,
              slug: sub.slug,
              name: sub.name,
              color: sub.color,
              dailyMinutes: sub.dailyMinutes,
              dailyQuestions: sub.dailyQuestions,
              archived: !!sub.archived
            }
          });
        }
      }

      await tx.studentWorkspace.update({
        where: { id: ws.id },
        data: { trackName: trackLabel, examTrackIdsJson: tracks }
      });
    } else {
      // Update workspace metadata & merge any missing subjects from newly chosen tracks without deleting user data
      const existingSubs = await tx.subject.findMany({ where: { workspaceId: existingWs.id } });
      const seenSlugs = new Set(existingSubs.map(s => s.slug));
      for (const tId of tracks) {
        const tr = getTrack(tId);
        for (const sub of tr.subjects) {
          if (seenSlugs.has(sub.slug)) continue;
          seenSlugs.add(sub.slug);
          await tx.subject.create({
            data: {
              workspaceId: existingWs.id,
              slug: sub.slug,
              name: sub.name,
              color: sub.color,
              dailyMinutes: sub.dailyMinutes,
              dailyQuestions: sub.dailyQuestions,
              archived: !!sub.archived
            }
          });
        }
      }

      await tx.studentWorkspace.update({
        where: { id: existingWs.id },
        data: {
          trackId: primaryTrack.id,
          trackName: trackLabel,
          examTrackIdsJson: tracks,
          targetYear: String(targetYear || existingWs.targetYear || '2027'),
          dailyGoalHours: dailyGoalHours || existingWs.dailyGoalHours || primaryTrack.defaultDailyHours
        }
      });
    }

    return user;
  });
}

module.exports = {
  isGoogleConfigured,
  getGoogleAuthUrl,
  verifyGoogleIdToken,
  exchangeGoogleCode,
  findOrCreateGoogleUser,
  completeOnboarding
};
