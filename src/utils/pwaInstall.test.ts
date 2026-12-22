import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectInstallBrowser,
  detectInstallPlatform,
  getInstallGuideSections,
  getInstallStatusSummary,
} from './pwaInstall.ts';

test('detectInstallPlatform identifies iPhone, iPad, iPadOS desktop UA, Android, and desktop', () => {
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    ),
    'ios',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
      5,
    ),
    'ios',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
      0,
    ),
    'desktop',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36',
    ),
    'android',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
    ),
    'desktop',
  );
});

test('detectInstallBrowser distinguishes Edge, Chrome, Firefox, and Safari', () => {
  assert.equal(
    detectInstallBrowser('Mozilla/5.0 Windows Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0'),
    'edge',
  );
  assert.equal(
    detectInstallBrowser('Mozilla/5.0 Windows Chrome/128.0.0.0 Safari/537.36'),
    'chrome',
  );
  assert.equal(
    detectInstallBrowser('Mozilla/5.0 Macintosh Version/17.0 Safari/605.1.15'),
    'safari',
  );
  assert.equal(
    detectInstallBrowser('Mozilla/5.0 Windows Firefox/129.0'),
    'firefox',
  );
  assert.equal(
    detectInstallBrowser('Mozilla/5.0 Linux Android Chrome/128.0.0.0 Mobile Safari/537.36'),
    'chrome',
  );
});

test('getInstallGuideSections provides complete ordered guides for desktop, android, and ios', () => {
  const sections = getInstallGuideSections();
  assert.deepEqual(
    sections.map((section) => section.id),
    ['desktop', 'android', 'ios'],
  );
  for (const section of sections) {
    assert.ok(section.label.length > 0);
    assert.ok(section.browserHint.length > 0);
    assert.equal(section.steps.length, 3);
    assert.ok(section.offlineNote.length > 0);
    for (const step of section.steps) {
      assert.ok(step.title.length > 0);
      assert.ok(step.description.length > 0);
    }
  }
});

test('getInstallStatusSummary returns tailored messaging for installed, prompt-ready, and manual states', () => {
  assert.match(
    getInstallStatusSummary({ isInstalled: true, canInstall: false, platform: 'desktop' }),
    /Installed/i,
  );
  assert.match(
    getInstallStatusSummary({ isInstalled: false, canInstall: true, platform: 'desktop' }),
    /Ready to download and install/i,
  );
  assert.match(
    getInstallStatusSummary({ isInstalled: false, canInstall: false, platform: 'ios' }),
    /Safari/i,
  );
  assert.match(
    getInstallStatusSummary({ isInstalled: false, canInstall: false, platform: 'android' }),
    /Android/i,
  );
});
