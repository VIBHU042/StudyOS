const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeDomain,
  normalizePackageName,
  normalizeBlockerConfig,
  getBlockerConfig,
  updateBlockerConfig
} = require('../backend/src/services/focusBlockerService');

function makeMockPrisma() {
  const store = new Map();
  return {
    userSettings: {
      async findUnique({ where }) {
        return store.get(where.userId) || null;
      },
      async upsert({ where, update, create }) {
        const cur = store.get(where.userId);
        if (cur) {
          const next = { ...cur, ...update };
          store.set(where.userId, next);
          return next;
        }
        const created = { id: 'us_1', userId: where.userId, ...create };
        store.set(where.userId, created);
        return created;
      }
    }
  };
}

describe('StudyOS Focus Blocker Service', () => {
  it('normalizes domains and strips protocols, paths, ports, and www prefix', () => {
    assert.equal(normalizeDomain('https://www.Instagram.com/reels/abc?x=1'), 'instagram.com');
    assert.equal(normalizeDomain('http://YouTube.COM:443/watch?v=123'), 'youtube.com');
    assert.equal(normalizeDomain('reddit.com.'), 'reddit.com');
    assert.equal(normalizeDomain('not a domain'), '');
    assert.equal(normalizeDomain('localhost'), '');
  });

  it('excludes protected Android packages and invalid package identifiers', () => {
    assert.equal(normalizePackageName('com.instagram.android'), 'com.instagram.android');
    assert.equal(normalizePackageName('com.studyos.app'), '');
    assert.equal(normalizePackageName('com.android.systemui'), '');
    assert.equal(normalizePackageName('bad pkg name!'), '');
  });

  it('preserves existing notification flags inside UserSettings.notificationsJson', async () => {
    const prisma = makeMockPrisma();
    await prisma.userSettings.upsert({
      where: { userId: 'u1' },
      update: {},
      create: { notificationsJson: { friendRequests: false, messages: true } }
    });

    await updateBlockerConfig(prisma, 'u1', {
      enabled: true,
      blockedWebsites: ['https://www.instagram.com', 'instagram.com', 'twitch.tv'],
      blockedAndroidApps: ['com.instagram.android', 'com.studyos.app']
    });

    const row = await prisma.userSettings.findUnique({ where: { userId: 'u1' } });
    assert.equal(row.notificationsJson.friendRequests, false);
    assert.equal(row.notificationsJson.messages, true);

    const cfg = await getBlockerConfig(prisma, 'u1');
    assert.equal(cfg.enabled, true);
    assert.deepEqual(cfg.blockedWebsites, ['instagram.com', 'twitch.tv']);
    assert.deepEqual(cfg.blockedAndroidApps, ['com.instagram.android']);
  });

  it('enforces Strict Mode during an active Focus session until sessionCompleted clears it', async () => {
    const prisma = makeMockPrisma();
    const now = Date.now();
    const future = new Date(now + 30 * 60 * 1000).toISOString();

    await updateBlockerConfig(prisma, 'u1', {
      enabled: true,
      strictMode: true,
      activeFocusUntil: future
    }, { nowMs: now });

    await assert.rejects(
      () => updateBlockerConfig(prisma, 'u1', { enabled: false }, { nowMs: now }),
      /Strict Mode is active/i
    );

    await assert.rejects(
      () => updateBlockerConfig(prisma, 'u1', { strictMode: false }, { nowMs: now }),
      /Cannot disable Strict Mode/i
    );

    const cleared = await updateBlockerConfig(prisma, 'u1', {
      activeFocusUntil: null,
      enabled: false
    }, { nowMs: now, allowClearStrict: true });
    assert.equal(cleared.enabled, false);
    assert.equal(cleared.activeFocusUntil, null);
  });

  it('deduplicates arrays and sanitizes invalid activeFocusUntil values', () => {
    const cfg = normalizeBlockerConfig({
      blockedWebsites: ['YOUTUBE.COM', 'www.youtube.com', 'bad'],
      activeFocusUntil: 'not-a-date'
    });
    assert.deepEqual(cfg.blockedWebsites, ['youtube.com']);
    assert.equal(cfg.activeFocusUntil, null);
  });
});

describe('Android Native Focus Blocker Injector (apply-blocker-native.mjs)', () => {
  it('patches AndroidManifest.xml, MainActivity.java, and strings.xml idempotently', async () => {
    const mod = await import('../android-app/scripts/apply-blocker-native.mjs');

    const baseManifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:label="StudyOS">\n    </application>\n</manifest>`;
    const onceManifest = mod.patchAndroidManifest(baseManifest);
    const twiceManifest = mod.patchAndroidManifest(onceManifest);
    assert.ok(onceManifest.includes('android.permission.QUERY_ALL_PACKAGES'));
    assert.ok(onceManifest.includes('FocusBlockerAccessibilityService'));
    assert.ok(onceManifest.includes('FocusBlockActivity'));
    assert.equal(onceManifest, twiceManifest);

    const baseJava = `package com.studyos.app;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n`;
    const onceJava = mod.patchMainActivityJava(baseJava);
    const twiceJava = mod.patchMainActivityJava(onceJava);
    assert.ok(onceJava.includes('import com.studyos.app.blocker.FocusBlockerPlugin;'));
    assert.ok(onceJava.includes('registerPlugin(FocusBlockerPlugin.class);'));
    assert.equal(onceJava, twiceJava);

    const baseStrings = `<resources>\n    <string name="app_name">StudyOS</string>\n</resources>`;
    const onceStrings = mod.patchStringsXml(baseStrings);
    const twiceStrings = mod.patchStringsXml(onceStrings);
    assert.ok(onceStrings.includes('focus_blocker_service_description'));
    assert.equal(onceStrings, twiceStrings);
  });
});
