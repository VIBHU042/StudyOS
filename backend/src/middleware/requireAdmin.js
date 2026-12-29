const { forbidden } = require('../utils/errors');

function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(forbidden('Administrator access required.'));
  }
  next();
}

module.exports = { requireAdmin };
