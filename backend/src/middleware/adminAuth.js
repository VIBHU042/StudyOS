// Separate HTTP-only session middleware exclusively for the Private Admin Portal
const { getPrisma } = require('../db/prisma');
const env = require('../config/env');
const { hashToken } = require('../utils/crypto');
const { unauthorized, forbidden } = require('../utils/errors');

function extractAdminToken(req) {
  if (req.cookies && req.cookies[env.adminCookieName]) {
    return req.cookies[env.adminCookieName];
  }
  const hdr = req.headers['x-admin-token'];
  if (hdr) return String(hdr).trim();
  return null;
}

async function requireAdminSession(req, res, next) {
  try {
    const rawToken = extractAdminToken(req);
    if (!rawToken) throw unauthorized('Admin authentication required.');

    const prisma = getPrisma();
    const session = await prisma.adminSession.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { admin: true }
    });

    if (!session || session.expiresAt < new Date() || !session.admin || !session.admin.isActive) {
      if (session) {
        await prisma.adminSession.delete({ where: { id: session.id } }).catch(() => {});
      }
      res.clearCookie(env.adminCookieName, { httpOnly: true, sameSite: 'lax', secure: env.isProd, path: '/' });
      throw unauthorized('Admin session expired. Please sign in again.');
    }

    req.admin = {
      id: session.admin.id,
      username: session.admin.username,
      mustChangePassword: session.admin.mustChangePassword,
      lastLoginAt: session.admin.lastLoginAt
    };
    req.adminSession = session;
    next();
  } catch (err) {
    next(err);
  }
}

function requirePasswordChanged(req, _res, next) {
  if (req.admin?.mustChangePassword) {
    return next(forbidden('You must change your initial admin password before accessing the admin dashboard.'));
  }
  next();
}

module.exports = { extractAdminToken, requireAdminSession, requirePasswordChanged };
