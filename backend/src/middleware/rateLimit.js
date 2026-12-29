function createRateLimiter(options) {
  try {
    const rateLimit = require('express-rate-limit');
    return rateLimit({
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: options.message || 'Too many requests, please try again later.' } },
      ...options
    });
  } catch (_) {
    return (_req, _res, next) => next();
  }
}

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please try again in 15 minutes.'
});

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 240,
  message: 'Request limit reached. Please slow down.'
});

const aiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'AI request limit reached. Please wait a minute.'
});

module.exports = { authLimiter, apiLimiter, aiLimiter };
