import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPUS_BACKGROUND_SYNC_TAG,
  CAMPUS_PERIODIC_SYNC_TAG,
  getPwaCapabilitiesSupport,
  isIosDeviceUserAgent,
  isStandaloneDisplayMode,
  registerPeriodicCampusSync,
  shouldBypassServiceWorkerCache,
  shouldShowInstallPromptButton,
  triggerBackgroundSync,
  urlBase64ToUint8Array,
} from './pwa';

test('detects iOS devices cleanly and excludes Android/desktop', () => {
  assert.equal(
    isIosDeviceUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    true
  );
  assert.equal(
    isIosDeviceUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'),
    true
  );
  assert.equal(
    isIosDeviceUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/124.0'),
    false
  );
});

test('detects standalone installed mode from media query or iOS navigator flag', () => {
  assert.equal(isStandaloneDisplayMode({ matchMediaStandalone: true, navigatorStandalone: false }), true);
  assert.equal(isStandaloneDisplayMode({ matchMediaStandalone: false, navigatorStandalone: true }), true);
  assert.equal(isStandaloneDisplayMode({ matchMediaStandalone: false, navigatorStandalone: false }), false);
});

test('install prompt button stays hidden when already installed and shows for installable or iOS', () => {
  assert.equal(shouldShowInstallPromptButton({ isInstalled: true, isInstallable: true, isIOS: true }), false);
  assert.equal(shouldShowInstallPromptButton({ isInstalled: false, isInstallable: true, isIOS: false }), true);
  assert.equal(shouldShowInstallPromptButton({ isInstalled: false, isInstallable: false, isIOS: true }), true);
  assert.equal(shouldShowInstallPromptButton({ isInstalled: false, isInstallable: false, isIOS: false }), false);
});

test('never caches backend API, WebSocket, or admin routes in service worker navigation fallback', () => {
  assert.equal(shouldBypassServiceWorkerCache('/api/health'), true);
  assert.equal(shouldBypassServiceWorkerCache('/api/payments/squad/initiate'), true);
  assert.equal(shouldBypassServiceWorkerCache('/ws/chat'), true);
  assert.equal(shouldBypassServiceWorkerCache('/bobo'), true);
  assert.equal(shouldBypassServiceWorkerCache('/school-admin'), true);
  assert.equal(shouldBypassServiceWorkerCache('/'), false);
  assert.equal(shouldBypassServiceWorkerCache('/index.html'), false);
});

test('converts base64url VAPID key cleanly into Uint8Array', () => {
  const bytes = urlBase64ToUint8Array('SGVsbG8');
  assert.equal(bytes instanceof Uint8Array, true);
  assert.deepEqual(Array.from(bytes), [72, 101, 108, 108, 111]);
});

test('registers Periodic Sync and Background Sync tags when supported by service worker registration', async () => {
  const registeredPeriodic: Array<{ tag: string; minInterval?: number }> = [];
  const registeredBg: string[] = [];

  const mockRegistration = {
    periodicSync: {
      async register(tag: string, options?: { minInterval?: number }) {
        registeredPeriodic.push({ tag, minInterval: options?.minInterval });
      },
    },
    sync: {
      async register(tag: string) {
        registeredBg.push(tag);
      },
    },
  };

  const pRes = await registerPeriodicCampusSync(mockRegistration, 43_200_000);
  assert.equal(pRes.registered, true);
  assert.deepEqual(registeredPeriodic, [{ tag: CAMPUS_PERIODIC_SYNC_TAG, minInterval: 43_200_000 }]);

  const bRes = await triggerBackgroundSync(mockRegistration);
  assert.equal(bRes.registered, true);
  assert.deepEqual(registeredBg, [CAMPUS_BACKGROUND_SYNC_TAG]);

  const unsupported = await registerPeriodicCampusSync({});
  assert.equal(unsupported.registered, false);

  const support = getPwaCapabilitiesSupport();
  assert.equal(typeof support.periodicSync, 'boolean');
  assert.equal(typeof support.backgroundSync, 'boolean');
  assert.equal(typeof support.pushNotifications, 'boolean');
});
