// Unit tests for origin normalization, RENDER_EXTERNAL_URL trust, same-origin proxy CSRF checks & cross-origin blocking
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrigin, parseOriginList, getRequestPublicOrigin, isOriginAllowed } = require('../backend/src/utils/origins');

describe('Origin Normalization & Reverse-Proxy CSRF/CORS Protection', () => {
  it('normalizes trailing slashes, whitespace, and uppercase hosts', () => {
    assert.equal(normalizeOrigin('  https://StudyOS-XYZ.onrender.com///  '), 'https://studyos-xyz.onrender.com');
    assert.equal(normalizeOrigin('http://localhost:3000/'), 'http://localhost:3000');
    assert.equal(normalizeOrigin(''), '');
  });

  it('parses comma-separated origin lists and includes RENDER_EXTERNAL_URL', () => {
    const allowed = parseOriginList(
      ' https://studyos.example.com/ , https://app.example.com/// ',
      'https://studyos-xyz.onrender.com/'
    );
    assert.deepEqual(allowed, [
      'https://studyos.example.com',
      'https://app.example.com',
      'https://studyos-xyz.onrender.com'
    ]);
  });

  it('allows same-origin Render HTTPS requests behind reverse proxy even with stale or trailing-slash APP_ORIGIN', () => {
    const req = {
      protocol: 'http',
      headers: {
        'x-forwarded-proto': 'https, http',
        'x-forwarded-host': 'studyos-xyz.onrender.com, internal.proxy',
        host: '10.0.0.1:3000',
        origin: 'https://studyos-xyz.onrender.com'
      },
      get(name) {
        return this.headers[String(name).toLowerCase()];
      }
    };
    assert.equal(getRequestPublicOrigin(req), 'https://studyos-xyz.onrender.com');
    assert.equal(isOriginAllowed(req.headers.origin, ['http://localhost:3000'], req), true);
    assert.equal(isOriginAllowed(req.headers.origin, ['https://studyos-xyz.onrender.com/'].map(normalizeOrigin), req), true);
  });

  it('allows RENDER_EXTERNAL_URL via env config automatically', () => {
    const prevRender = process.env.RENDER_EXTERNAL_URL;
    const prevApp = process.env.APP_ORIGIN;
    const prevSock = process.env.SOCKET_CORS_ORIGIN;
    const envPath = require.resolve('../backend/src/config/env');
    try {
      process.env.RENDER_EXTERNAL_URL = 'https://studyos-live.onrender.com/';
      process.env.APP_ORIGIN = 'https://custom.example.com/ , https://second.example.com';
      delete process.env.SOCKET_CORS_ORIGIN;
      delete require.cache[envPath];
      const freshEnv = require('../backend/src/config/env');
      assert.ok(freshEnv.allowedOrigins.includes('https://studyos-live.onrender.com'));
      assert.ok(freshEnv.allowedOrigins.includes('https://custom.example.com'));
      assert.ok(freshEnv.socketAllowedOrigins.includes('https://studyos-live.onrender.com'));
    } finally {
      if (prevRender === undefined) delete process.env.RENDER_EXTERNAL_URL; else process.env.RENDER_EXTERNAL_URL = prevRender;
      if (prevApp === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = prevApp;
      if (prevSock === undefined) delete process.env.SOCKET_CORS_ORIGIN; else process.env.SOCKET_CORS_ORIGIN = prevSock;
      delete require.cache[envPath];
    }
  });

  it('blocks genuinely malicious cross-origin requests', () => {
    const req = {
      protocol: 'http',
      headers: {
        'x-forwarded-proto': 'https',
        host: 'studyos-xyz.onrender.com',
        origin: 'https://evil.example'
      },
      get(name) {
        return this.headers[String(name).toLowerCase()];
      }
    };
    const allowed = parseOriginList('https://studyos-xyz.onrender.com/');
    assert.equal(isOriginAllowed('https://evil.example', allowed, req), false);
    assert.equal(isOriginAllowed('https://studyos-xyz.onrender.com.evil.example', allowed, req), false);
    assert.equal(isOriginAllowed(undefined, allowed, req), true);
  });
});
