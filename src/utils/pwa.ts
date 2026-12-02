export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const CAMPUS_PERIODIC_SYNC_TAG = 'gpc-campus-refresh';
export const CAMPUS_BACKGROUND_SYNC_TAG = 'gpc-background-sync';

export interface SyncManagerLike {
  register(tag: string): Promise<void>;
}

export interface PeriodicSyncManagerLike {
  register(tag: string, options?: { minInterval?: number }): Promise<void>;
}

export interface ServiceWorkerRegistrationWithSync {
  sync?: SyncManagerLike;
  periodicSync?: PeriodicSyncManagerLike;
  pushManager?: PushManager;
}

export function isIosDeviceUserAgent(userAgent: string): boolean {
  const normalized = (userAgent || '').toLowerCase();
  return /iphone|ipad|ipod/.test(normalized);
}

export function isStandaloneDisplayMode(params: {
  matchMediaStandalone?: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return Boolean(params.matchMediaStandalone || params.navigatorStandalone === true);
}

export function shouldShowInstallPromptButton(params: {
  isInstalled: boolean;
  isInstallable: boolean;
  isIOS: boolean;
}): boolean {
  if (params.isInstalled) return false;
  return params.isInstallable || params.isIOS;
}

export function shouldBypassServiceWorkerCache(pathname: string): boolean {
  const clean = (pathname || '').trim();
  return (
    clean.startsWith('/api/') ||
    clean === '/api' ||
    clean.startsWith('/ws/') ||
    clean === '/ws' ||
    clean.startsWith('/bobo') ||
    clean.startsWith('/school-admin')
  );
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getPwaCapabilitiesSupport(): {
  serviceWorker: boolean;
  backgroundSync: boolean;
  periodicSync: boolean;
  pushNotifications: boolean;
} {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const serviceWorker = hasNav && 'serviceWorker' in navigator;
  const swRegProto =
    hasWindow && 'ServiceWorkerRegistration' in window
      ? window.ServiceWorkerRegistration.prototype
      : null;

  return {
    serviceWorker,
    backgroundSync: Boolean(hasWindow && 'SyncManager' in window && swRegProto && 'sync' in swRegProto),
    periodicSync: Boolean(
      hasWindow && 'PeriodicSyncManager' in window && swRegProto && 'periodicSync' in swRegProto
    ),
    pushNotifications: Boolean(hasWindow && 'PushManager' in window && 'Notification' in window),
  };
}

export async function registerPeriodicCampusSync(
  registration: ServiceWorkerRegistrationWithSync | null | undefined,
  minIntervalMs = 12 * 60 * 60 * 1000
): Promise<{ registered: boolean; reason?: string }> {
  if (!registration?.periodicSync || typeof registration.periodicSync.register !== 'function') {
    return { registered: false, reason: 'Periodic Background Sync not supported' };
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const status = await navigator.permissions
        .query({ name: 'periodic-background-sync' as PermissionName })
        .catch(() => null);
      if (status && status.state === 'denied') {
        return { registered: false, reason: 'Periodic Background Sync permission denied' };
      }
    }
    await registration.periodicSync.register(CAMPUS_PERIODIC_SYNC_TAG, {
      minInterval: minIntervalMs,
    });
    return { registered: true };
  } catch (err: any) {
    return { registered: false, reason: err?.message || 'Periodic sync registration skipped' };
  }
}

export async function triggerBackgroundSync(
  registration: ServiceWorkerRegistrationWithSync | null | undefined,
  tag = CAMPUS_BACKGROUND_SYNC_TAG
): Promise<{ registered: boolean; reason?: string }> {
  if (!registration?.sync || typeof registration.sync.register !== 'function') {
    return { registered: false, reason: 'Background Sync not supported' };
  }
  try {
    await registration.sync.register(tag);
    return { registered: true };
  } catch (err: any) {
    return { registered: false, reason: err?.message || 'Background sync registration skipped' };
  }
}

export async function subscribeToCampusPushNotifications(options?: {
  accessToken?: string | null;
}): Promise<{
  subscribed: boolean;
  permission: NotificationPermission | 'unsupported';
  endpoint?: string;
  error?: string;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('PushManager' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return {
      subscribed: false,
      permission: 'unsupported',
      error: 'Push notifications are not supported in this browser.',
    };
  }

  const permission =
    Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;

  if (permission !== 'granted') {
    return {
      subscribed: false,
      permission,
      error:
        permission === 'denied'
          ? 'Notifications are blocked in your browser settings.'
          : 'Notification permission was dismissed.',
    };
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      const keyRes = await fetch('/api/pwa/vapid-public-key');
      const keyData = (await keyRes.json().catch(() => null)) as { publicKey?: string } | null;
      if (!keyRes.ok || !keyData?.publicKey) {
        return {
          subscribed: false,
          permission,
          error: 'Could not retrieve push server key.',
        };
      }
      const applicationServerKey = urlBase64ToUint8Array(keyData.publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
      });
    }

    const subscriptionJson = subscription.toJSON();
    if (options?.accessToken) {
      await fetch('/api/pwa/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.accessToken}`,
        },
        body: JSON.stringify({ subscription: subscriptionJson }),
      }).catch(() => null);
    }

    return {
      subscribed: true,
      permission,
      endpoint: subscription.endpoint,
    };
  } catch (err: any) {
    return {
      subscribed: false,
      permission,
      error: err?.message || 'Unable to enable push notifications on this device.',
    };
  }
}
