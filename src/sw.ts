import { BackgroundSyncPlugin } from 'workbox-background-sync';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly } from 'workbox-strategies';

interface SwExtendableEvent extends Event {
  waitUntil(f: Promise<unknown>): void;
}

interface SwSyncEvent extends SwExtendableEvent {
  readonly tag: string;
  readonly lastChance: boolean;
}

interface SwPeriodicSyncEvent extends SwExtendableEvent {
  readonly tag: string;
}

interface SwPushMessageData {
  text(): string;
  json<T = unknown>(): T;
}

interface SwPushEvent extends SwExtendableEvent {
  readonly data: SwPushMessageData | null;
}

interface SwNotificationAction {
  action: string;
  title: string;
  icon?: string;
}

interface SwNotificationOptions {
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, unknown>;
  vibrate?: number[];
  renotify?: boolean;
  actions?: SwNotificationAction[];
}

interface SwNotificationInstance {
  data?: Record<string, unknown>;
  close(): void;
}

interface SwNotificationEvent extends SwExtendableEvent {
  readonly notification: SwNotificationInstance;
  readonly action: string;
}

interface SwWindowClient {
  url: string;
  focused?: boolean;
  focus(): Promise<SwWindowClient>;
  navigate?(url: string): Promise<SwWindowClient | null>;
  postMessage(message: unknown): void;
}

interface SwClients {
  claim(): Promise<void>;
  matchAll(options?: { type?: 'window' | 'worker' | 'sharedworker' | 'all'; includeUncontrolled?: boolean }): Promise<SwWindowClient[]>;
  openWindow(url: string): Promise<SwWindowClient | null>;
}

interface SwRegistration {
  showNotification(title: string, options?: SwNotificationOptions): Promise<void>;
}

interface SwMessageEvent extends SwExtendableEvent {
  readonly data: { type?: string; payload?: unknown } | null;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  clients: SwClients;
  registration: SwRegistration;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'sync', listener: (event: SwSyncEvent) => void): void;
  addEventListener(type: 'periodicsync', listener: (event: SwPeriodicSyncEvent) => void): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<PrecacheEntry | string>;
  }
}

const sw = self as unknown as SwGlobalScope;

const CAMPUS_PERIODIC_SYNC_TAG = 'gpc-campus-refresh';
const CAMPUS_BACKGROUND_SYNC_TAG = 'gpc-background-sync';
const CAMPUS_CACHE_NAME = 'gpc-campus-dynamic-v2';

clientsClaim();
void sw.skipWaiting();
cleanupOutdatedCaches();

// Precache static build assets injected by vite-plugin-pwa
precacheAndRoute(self.__WB_MANIFEST || []);

// Keep SPA navigations fresh with offline fallback while bypassing API, WS, and admin routes
const navigationHandler = new NetworkFirst({
  cacheName: 'gpc-pages-cache',
  networkTimeoutSeconds: 4,
  plugins: [
    new CacheableResponsePlugin({
      statuses: [0, 200],
    }),
  ],
});

registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api\//, /^\/ws\//, /^\/bobo/, /^\/school-admin/],
  })
);

// Cache Google Fonts reliably
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

// Background Sync: retry failed offline campus chat messages & notification dispatches automatically
const offlineMutationsBgSync = new BackgroundSyncPlugin('gpc-offline-mutations', {
  maxRetentionTime: 24 * 60, // Retry for up to 24 hours
});

registerRoute(
  ({ url, request }) =>
    request.method === 'POST' &&
    (url.pathname === '/api/chat/messages' || url.pathname === '/api/orders/notify'),
  new NetworkOnly({
    plugins: [offlineMutationsBgSync],
  }),
  'POST'
);

async function broadcastToWindowClients(payload: Record<string, unknown>) {
  const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windowClients) {
    client.postMessage(payload);
  }
}

async function refreshCampusSnapshot(source: 'periodic' | 'background') {
  const cache = await caches.open(CAMPUS_CACHE_NAME);
  const endpoints = ['/api/health', '/manifest.json'];

  await Promise.all(
    endpoints.map(async (endpoint) => {
      try {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (res.ok) {
          await cache.put(endpoint, res.clone());
        }
      } catch {
        // Ignore transient offline errors during background sync attempts
      }
    })
  );

  await broadcastToWindowClients({
    type: source === 'periodic' ? 'GPC_PERIODIC_SYNC_COMPLETE' : 'GPC_BG_SYNC_COMPLETE',
    timestamp: new Date().toISOString(),
  });
}

// Explicit Background Sync event listener (detected by browsers & PWABuilder)
sw.addEventListener('sync', (event: SwSyncEvent) => {
  if (
    event.tag === CAMPUS_BACKGROUND_SYNC_TAG ||
    event.tag.startsWith('workbox-background-sync:')
  ) {
    event.waitUntil(refreshCampusSnapshot('background'));
  }
});

// Explicit Periodic Background Sync event listener (detected by browsers & PWABuilder)
sw.addEventListener('periodicsync', (event: SwPeriodicSyncEvent) => {
  if (event.tag === CAMPUS_PERIODIC_SYNC_TAG) {
    event.waitUntil(refreshCampusSnapshot('periodic'));
  }
});

// Explicit Push Notification event listener (detected by browsers & PWABuilder)
sw.addEventListener('push', (event: SwPushEvent) => {
  const showCampusNotification = async () => {
    let title = 'Spring Market';
    let body = 'You have a new Spring Market order, drop, or Wordspring church notice.';
    let targetUrl = '/';
    let tag = 'gpc-campus-alert';

    if (event.data) {
      try {
        const parsed = event.data.json<{
          title?: string;
          body?: string;
          message?: string;
          url?: string;
          tag?: string;
        }>();
        if (parsed?.title) title = String(parsed.title).slice(0, 120);
        if (parsed?.body || parsed?.message) {
          body = String(parsed.body || parsed.message).slice(0, 300);
        }
        if (typeof parsed?.url === 'string' && parsed.url.startsWith('/')) {
          targetUrl = parsed.url;
        }
        if (parsed?.tag) tag = String(parsed.tag).slice(0, 64);
      } catch {
        const rawText = event.data.text();
        if (rawText) body = rawText.slice(0, 300);
      }
    }

    await sw.registration.showNotification(title, {
      body,
      icon: '/gozie-icon-192.png',
      badge: '/gozie-icon-192.png',
      tag,
      renotify: true,
      vibrate: [120, 60, 120],
      data: { url: targetUrl },
    });
  };

  event.waitUntil(showCampusNotification());
});

// Notification click handler: focus an open Gozie Poly Connect tab or open a new window
sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  const targetPath = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/';
  const fullTargetUrl = new URL(targetPath, sw.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(sw.location.origin)) {
          await client.focus();
          if (client.navigate) {
            await client.navigate(fullTargetUrl).catch(() => null);
          }
          return;
        }
      }
      await sw.clients.openWindow(fullTargetUrl);
    })()
  );
});

sw.addEventListener('message', (event: SwMessageEvent) => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(sw.skipWaiting());
  }
});
