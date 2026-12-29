class AppError extends Error {
  constructor(status, message, code = 'APP_ERROR', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (msg, details) => new AppError(400, msg, 'BAD_REQUEST', details);
const unauthorized = (msg = 'Authentication required') => new AppError(401, msg, 'UNAUTHORIZED');
const forbidden = (msg = 'Access denied') => new AppError(403, msg, 'FORBIDDEN');
const notFound = (msg = 'Resource not found') => new AppError(404, msg, 'NOT_FOUND');
const conflict = (msg, details) => new AppError(409, msg, 'CONFLICT', details);

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict };
