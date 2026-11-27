import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import {
  generateAndroidProjectZip,
  generatePlaywrightSpecCode,
  isBlockedIpOrHost,
  resolveUserAgentProfile,
  sanitizeUserAgent,
  validatePublicTargetUrl,
} from './browserAgent.ts';

test('validatePublicTargetUrl and isBlockedIpOrHost enforce SSRF boundaries', () => {
  assert.equal(isBlockedIpOrHost('localhost'), true);
  assert.equal(isBlockedIpOrHost('127.0.0.1'), true);
  assert.equal(isBlockedIpOrHost('169.254.169.254'), true);
  assert.equal(isBlockedIpOrHost('10.0.0.5'), true);
  assert.equal(isBlockedIpOrHost('192.168.1.20'), true);
  assert.equal(isBlockedIpOrHost('172.20.0.2'), true);
  assert.equal(isBlockedIpOrHost('::1'), true);
  assert.equal(isBlockedIpOrHost('metadata.google.internal'), true);
  assert.equal(isBlockedIpOrHost('example.com'), false);

  assert.throws(() => validatePublicTargetUrl('file:///etc/passwd'));
  assert.throws(() => validatePublicTargetUrl('javascript:alert(1)'));
  assert.throws(() => validatePublicTargetUrl('http://127.0.0.1:3000'));
  assert.throws(() => validatePublicTargetUrl('http://169.254.169.254/latest/meta-data'));

  const okUrl = validatePublicTargetUrl('https://example.com/docs?lang=he');
  assert.equal(okUrl.hostname, 'example.com');
});

test('sanitizeUserAgent strips control characters and generates Playwright + Android artifacts', () => {
  const cleanUa = sanitizeUserAgent('Mozilla/5.0 (Linux; Android 15)\r\nX-Injected: bad');
  assert.equal(cleanUa.includes('\r'), false);
  assert.equal(cleanUa.includes('\n'), false);
  assert.ok(cleanUa.includes('Android 15'));

  const profile = resolveUserAgentProfile({
    presetId: 'custom',
    userAgent: cleanUa,
    viewportWidth: 412,
    viewportHeight: 915,
    isMobile: true,
    hasTouch: true,
  });
  assert.equal(profile.platform, 'Android');

  const spec = generatePlaywrightSpecCode('https://example.com', profile);
  assert.ok(spec.includes('navigator.userAgent'));
  assert.ok(spec.includes('width: 412'));

  const zipBuf = generateAndroidProjectZip({
    appName: 'WANNA Mobile',
    packageName: 'com.wanna.mobile',
    targetUrl: 'https://example.com',
    userAgent: cleanUa,
  });
  const unzipped = unzipSync(new Uint8Array(zipBuf));
  assert.ok(unzipped['app/src/main/AndroidManifest.xml']);
  const kt = strFromU8(unzipped['app/src/main/java/com/wanna/mobile/MainActivity.kt']);
  assert.ok(kt.includes('userAgentString ='));
  assert.ok(kt.includes('Android 15'));
});
