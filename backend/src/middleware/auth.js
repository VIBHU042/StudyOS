const { getPrisma } = require('../db/prisma');
const env = require('../config/env');
const { hashToken } = require('../utils/crypto');
const { unauthorized, forbidden } = require('../utils/errors');

function extractToken(req) {
  if (req.cookies && req.cookies[env.sessionCookieName]) {
    return req.cookies[env.sessionCookieName];
  }
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

async function requireAuth(req, res, next) {
  try {
    const rawToken = extractToken(req);
    if (!rawToken) throw unauthorized();

    const prisma = getPrisma();
    const tokenHash = hashToken(rawToken);
    const session = await prisma.authSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, email: true, name: true, username: true, studyOsId: true, role: true, onboarded: true, timezone: true, createdAt: true }
        }
      }
    });

    if (!session || session.expiresAt < new Date()) {
      if (session) {
        await prisma.authSession.delete({ where: { id: session.id } }).catch(() => {});
      }
      res.clearCookie(env.sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: env.isProd, path: '/' });
      throw unauthorized('Session expired. Please sign in again.');
    }

    req.user = session.user;
    req.authSession = session;
    next();
  } catch (err) {
    next(err);
  }
}

async function requireWorkspace(req, res, next) {
  try {
    const workspaceId = req.params.workspaceId || req.body?.workspaceId || req.query?.workspaceId;
    if (!workspaceId) throw forbidden('Workspace ID is required');

    const prisma = getPrisma();
    const workspace = await prisma.studentWorkspace.findUnique({
      where: { id: String(workspaceId) }
    });
    if (!workspace || workspace.userId !== req.user.id) {
      throw forbidden('Workspace not found or access denied');
    }
    req.workspace = workspace;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAuth, requireWorkspace, extractToken };
