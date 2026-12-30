const { AppError } = require('../utils/errors');

function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route not found: ${req.method} ${req.path}` } });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details || undefined }
    });
  }
  if (err && err.name === 'ZodError') {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: err.errors.map(e => ({ path: e.path.join('.'), message: e.message }))
      }
    });
  }
  if (err && err.code === 'P2002') {
    return res.status(409).json({
      error: { code: 'CONFLICT', message: 'A record with this unique value already exists.' }
    });
  }
  if (err && err.code === 'P2003') {
    console.warn(`[API 400] ${req.method} ${req.originalUrl || req.path} P2003 ${err?.message || ''}`);
    return res.status(400).json({
      error: { code: 'INVALID_REFERENCE', message: 'A linked record (subject/chapter/user) does not exist.' }
    });
  }
  if (err && err.code === 'P2025') {
    return res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Requested record was not found.' }
    });
  }
  console.error(`[API 500] ${req.method} ${req.originalUrl || req.path} ${err?.code || err?.name || 'ERR'} ${err?.message || ''}`, {
    meta: err?.meta
  });
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' }
  });
}

module.exports = { notFoundHandler, errorHandler };
