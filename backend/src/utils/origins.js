// Origin normalization, comma-separated list parsing, and reverse-proxy same-origin verification

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.origin.toLowerCase();
  } catch (_) {
    return s.replace(/\/+$/, '').toLowerCase();
  }
}

function parseOriginList(...inputs) {
  const set = new Set();
  for (const input of inputs) {
    if (!input) continue;
    const parts = Array.isArray(input) ? input : String(input).split(',');
    for (const part of parts) {
      const norm = normalizeOrigin(part);
      if (norm) set.add(norm);
    }
  }
  return [...set];
}

function firstHeaderValue(val) {
  if (!val) return '';
  const str = Array.isArray(val) ? val[0] : String(val);
  return str.split(',')[0].trim();
}

function getRequestPublicOrigin(req) {
  if (!req) return '';
  const headers = req.headers || {};
  const fwdProto = firstHeaderValue(headers['x-forwarded-proto']);
  const proto = (fwdProto || req.protocol || 'http').toLowerCase().replace(/:$/, '');
  const fwdHost = firstHeaderValue(headers['x-forwarded-host']);
  const reqHost = typeof req.get === 'function' ? req.get('host') : '';
  const host = firstHeaderValue(fwdHost || reqHost || headers.host);
  if (!host) return '';
  return normalizeOrigin(`${proto}://${host}`);
}

function isOriginAllowed(origin, allowedOrigins = [], req = null) {
  if (!origin) return true;
  const norm = normalizeOrigin(origin);
  if (!norm) return false;
  if (Array.isArray(allowedOrigins) && allowedOrigins.includes(norm)) return true;
  if (req) {
    const sameOrigin = getRequestPublicOrigin(req);
    if (sameOrigin && norm === sameOrigin) return true;
  }
  return false;
}

module.exports = {
  normalizeOrigin,
  parseOriginList,
  getRequestPublicOrigin,
  isOriginAllowed
};
