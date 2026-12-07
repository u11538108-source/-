import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

interface PrecacheManifestItem {
  url: string;
  revision: string | null;
}

interface SWClient {
  url: string;
  focused?: boolean;
  focus?: () => Promise<SWClient>;
  postMessage?: (message: unknown) => void;
}

interface SWWindowClients {
  matchAll: (options?: {
    type?: 'window' | 'worker' | 'sharedworker' | 'all';
    includeUncontrolled?: boolean;
  }) => Promise<SWClient[]>;
  openWindow: (url: string) => Promise<SWClient | null>;
}

interface SWPushEvent extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWNotificationEvent extends Event {
  notification: Notification & { data?: Record<string, unknown> };
  action?: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWScope {
  skipWaiting: () => Promise<void>;
  clients: SWWindowClients;
  location: Location;
  registration: ServiceWorkerRegistration;
  addEventListener: {
    (type: 'install', listener: (event: SWExtendableEvent) => void): void;
    (type: 'activate', listener: (event: SWExtendableEvent) => void): void;
    (type: 'push', listener: (event: SWPushEvent) => void): void;
    (type: 'notificationclick', listener: (event: SWNotificationEvent) => void): void;
    (type: 'pushsubscriptionchange', listener: (event: SWExtendableEvent) => void): void;
    (type: 'message', listener: (event: MessageEvent) => void): void;
  };
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<PrecacheManifestItem | string>;
  }
}

const sw = self as unknown as SWScope;

sw.addEventListener('install', (event: SWExtendableEvent) => {
  event.waitUntil(sw.skipWaiting());
});

clientsClaim();

const rawManifest = self.__WB_MANIFEST;
const manifestEntries = Array.isArray(rawManifest) ? rawManifest : [];
cleanupOutdatedCaches();
if (manifestEntries.length > 0) {
  precacheAndRoute(manifestEntries);
  try {
    const navHandler = createHandlerBoundToURL('/index.html');
    registerRoute(
      new NavigationRoute(navHandler, {
        denylist: [/^\/api\//],
      })
    );
  } catch {
    // Fallback when index.html is not in precache manifest (e.g. dev mode)
  }
}

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

interface PushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  lang?: 'ar' | 'en';
  type?: string;
  placeId?: string;
  apartmentId?: string;
}

sw.addEventListener('push', (event: SWPushEvent) => {
  let payload: PushPayload = {};
  if (event.data) {
    try {
      payload = (event.data.json() as PushPayload) || {};
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const lang = payload.lang === 'en' ? 'en' : 'ar';
  const title =
    payload.title ||
    (lang === 'ar' ? 'إدارة الشقق — تنبيه جديد' : 'Apartments Management — Alert');
  const body =
    payload.body ||
    (lang === 'ar'
      ? 'يوجد تحديث جديد في حالة الشقق أو مهام التنظيف.'
      : 'There is a new update on apartment status or cleaning tasks.');

  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || `apt_alert_${Date.now()}`,
    renotify: true,
    requireInteraction: false,
    vibrate: [220, 100, 220, 100, 220],
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    lang,
    data: {
      url: payload.url || '/',
      type: payload.type || 'alert',
      placeId: payload.placeId,
      apartmentId: payload.apartmentId,
    },
  };

  event.waitUntil(sw.registration.showNotification(title, options));
});

sw.addEventListener('notificationclick', (event: SWNotificationEvent) => {
  event.notification.close();
  const targetUrl = String(event.notification.data?.url || '/');

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(sw.location.origin) && typeof client.focus === 'function') {
          await client.focus();
          client.postMessage?.({
            type: 'NOTIFICATION_CLICKED',
            data: event.notification.data || {},
          });
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    })()
  );
});

sw.addEventListener('pushsubscriptionchange', (event: SWExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        client.postMessage?.({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      }
    })()
  );
});

sw.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as { type?: string } | null;
  if (data?.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});
