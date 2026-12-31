const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ZIP_PATH = path.resolve(__dirname, '../frontend/downloads/studyos-focus-blocker.zip');
const ROUTE_PATH = path.resolve(__dirname, '../backend/src/routes/focusBlocker.js');

describe('Browser Extension Zip Package & Download Route (4.10.4)', () => {
  it('ships a valid MV3 zip with manifest.json, background.js, icons at root, and no junk files', () => {
    assert.ok(fs.existsSync(ZIP_PATH), 'frontend/downloads/studyos-focus-blocker.zip must exist');
    assert.ok(fs.statSync(ZIP_PATH).size > 1000, 'zip must be non-empty');

    const py = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    bad = zf.testzip()
    names = zf.namelist()
    manifest = json.loads(zf.read('manifest.json').decode('utf-8'))
    print(json.dumps({'bad': bad, 'names': names, 'manifest': manifest}))
`;
    const out = JSON.parse(execFileSync('python3', ['-c', py, ZIP_PATH], { encoding: 'utf8' }));
    assert.equal(out.bad, null, 'zip CRC check must pass');

    for (const required of ['manifest.json', 'background.js', 'content.js', 'popup.html', 'blocked.html', 'icons/icon-16.png', 'icons/icon-48.png', 'icons/icon-128.png']) {
      assert.ok(out.names.includes(required), `zip missing required entry: ${required}`);
    }
    for (const entry of out.names) {
      assert.ok(!entry.includes('node_modules') && !entry.includes('.DS_Store') && !entry.includes('.git'), `zip must not contain junk: ${entry}`);
    }
    assert.equal(out.manifest.manifest_version, 3);
    assert.equal(out.manifest.name, 'StudyOS Focus Blocker');
    assert.ok(out.manifest.host_permissions.includes('https://studyos-1-t3e9.onrender.com/*'));
  });

  it('serves /api/focus/extension/download with application/zip and attachment headers', () => {
    const src = fs.readFileSync(ROUTE_PATH, 'utf8');
    assert.ok(src.includes("router.get('/focus/extension/download'"));
    assert.ok(src.includes("res.setHeader('Content-Type', 'application/zip')"));
    assert.ok(src.includes('attachment; filename="studyos-focus-blocker.zip"'));
    assert.ok(src.includes('../../../frontend/downloads/studyos-focus-blocker.zip'));
    assert.equal(path.resolve(path.dirname(ROUTE_PATH), '../../../frontend/downloads/studyos-focus-blocker.zip'), ZIP_PATH);

    let hasExpress = false;
    try { require.resolve('express'); hasExpress = true; } catch (_) {}
    if (hasExpress) {
      const router = require('../backend/src/routes/focusBlocker');
      const layer = router.stack.find(l => l.route && l.route.path === '/focus/extension/download');
      assert.ok(layer, 'Express layer for /focus/extension/download must exist');

      const headers = {};
      let sentFile = null;
      const mockRes = {
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        sendFile(p) { sentFile = p; },
        status() { return { json(x) { throw new Error('Unexpected error response: ' + JSON.stringify(x)); } }; }
      };
      layer.route.stack[0].handle({}, mockRes);
      assert.equal(headers['content-type'], 'application/zip');
      assert.equal(headers['content-disposition'], 'attachment; filename="studyos-focus-blocker.zip"');
      assert.equal(sentFile, ZIP_PATH);
    }
  });

  it('includes Download Extension card, Web Store placeholder, and 4-step copy guide in focus-blocker.js', () => {
    const fbSrc = fs.readFileSync(path.resolve(__dirname, '../frontend/js/focus-blocker.js'), 'utf8');
    assert.ok(fbSrc.includes("const CHROME_WEB_STORE_URL = ''"));
    assert.ok(fbSrc.includes('/api/focus/extension/download'));
    assert.ok(fbSrc.includes('chrome://extensions'));
    assert.ok(fbSrc.includes('brave://extensions'));
    assert.ok(fbSrc.includes('edge://extensions'));
    assert.ok(fbSrc.includes('fb-desktop-only'));
  });
});
