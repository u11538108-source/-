import { auth } from '../firebase';
import { Booking, Language, StaffRole, StaffUser, WorkerAccessScope } from '../types/apartments';

export interface PushEnvironmentStatus {
  hasNotificationAPI: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsIOSInstall: boolean;
  permission: NotificationPermission | 'unsupported';
}

export function getPushEnvironmentStatus(): PushEnvironmentStatus {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const ua = hasNav ? navigator.userAgent.toLowerCase() : '';
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (hasNav && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = hasWindow
    ? window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    : false;
  const hasNotificationAPI = typeof Notification !== 'undefined';
  const hasServiceWorker = hasNav && 'serviceWorker' in navigator;
  const hasPushManager = hasWindow && 'PushManager' in window;
  const permission: NotificationPermission | 'unsupported' = hasNotificationAPI
    ? Notification.permission
    : 'unsupported';

  return {
    hasNotificationAPI,
    hasServiceWorker,
    hasPushManager,
    isIOS,
    isStandalone,
    needsIOSInstall: isIOS && !isStandalone,
    permission,
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBuffersEqual(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const viewA = new Uint8Array(a);
  for (let i = 0; i < viewA.length; i++) {
    if (viewA[i] !== b[i]) return false;
  }
  return true;
}

async function getIdTokenOrNull(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

async function fetchVapidPublicKey(): Promise<string> {
  const resp = await fetch('/api/push/vapid-public-key');
  if (!resp.ok) {
    throw new Error(`VAPID key HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { publicKey?: string };
  if (!data.publicKey) {
    throw new Error('Missing VAPID public key');
  }
  return data.publicKey;
}

function waitForWorkerActive(reg: ServiceWorkerRegistration, timeoutMs = 12000): Promise<ServiceWorkerRegistration> {
  if (reg.active) return Promise.resolve(reg);

  const pending = reg.installing || reg.waiting;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, reason?: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (ok && reg.active) {
        resolve(reg);
      } else {
        reject(new Error(reason || 'Service Worker activation timeout'));
      }
    };

    const timer = window.setTimeout(() => {
      finish(Boolean(reg.active), 'Service Worker did not activate in time');
    }, timeoutMs);

    if (pending) {
      pending.addEventListener('statechange', () => {
        if (pending.state === 'activated' || reg.active) {
          finish(true);
        } else if (pending.state === 'redundant') {
          finish(false, 'Service Worker became redundant');
        }
      });
    }

    navigator.serviceWorker.ready
      .then((readyReg) => {
        if (readyReg.active) {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(readyReg);
          }
        }
      })
      .catch(() => undefined);
  });
}

export async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('ServiceWorker not supported');
  }

  let reg =
    (await navigator.serviceWorker.getRegistration('/')) ||
    (await navigator.serviceWorker.getRegistration());

  if (!reg) {
    const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
    const swType = import.meta.env.DEV ? 'module' : 'classic';
    reg = await navigator.serviceWorker.register(swUrl, {
      scope: '/',
      type: swType,
    });
  }

  if (reg.waiting && !reg.active) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  return waitForWorkerActive(reg, 12000);
}

export interface SubscribePushResult {
  subscribed: boolean;
  permission: NotificationPermission | 'unsupported';
  reason?: string;
  deviceCount?: number;
  errorMessage?: string;
}

export async function subscribeDeviceToPush(
  staffUser: StaffUser,
  lang: Language
): Promise<SubscribePushResult> {
  const env = getPushEnvironmentStatus();
  if (!env.hasNotificationAPI) {
    return {
      subscribed: false,
      permission: 'unsupported',
      reason: env.needsIOSInstall ? 'ios_install_required' : 'unsupported',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { subscribed: false, permission, reason: 'permission_denied' };
  }

  if (!env.hasServiceWorker || !env.hasPushManager) {
    return { subscribed: false, permission, reason: 'push_unsupported' };
  }

  const idToken = await getIdTokenOrNull();
  if (!idToken) {
    return { subscribed: false, permission, reason: 'unauthenticated' };
  }

  try {
    const reg = await ensureServiceWorkerRegistration();
    const publicKey = await fetchVapidPublicKey();
    const appServerKey = urlBase64ToUint8Array(publicKey);

    let subscription = await reg.pushManager.getSubscription();
    if (subscription) {
      const currentKey = subscription.options?.applicationServerKey || null;
      if (currentKey && !arrayBuffersEqual(currentKey, appServerKey)) {
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    const resp = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        preferredLang: lang || staffUser.preferredLang || 'ar',
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        subscribed: false,
        permission,
        reason: 'server_rejected',
        errorMessage: `HTTP ${resp.status} ${errText}`.trim(),
      };
    }

    const data = (await resp.json()) as { ok?: boolean; deviceCount?: number };
    return {
      subscribed: Boolean(data.ok),
      permission,
      deviceCount: data.deviceCount,
    };
  } catch (err) {
    return {
      subscribed: false,
      permission,
      reason: 'subscribe_error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function syncExistingPushSubscription(
  staffUser: StaffUser,
  lang: Language
): Promise<SubscribePushResult> {
  const env = getPushEnvironmentStatus();
  if (
    !env.hasNotificationAPI ||
    env.permission !== 'granted' ||
    !env.hasServiceWorker ||
    !env.hasPushManager
  ) {
    return { subscribed: false, permission: env.permission };
  }
  return subscribeDeviceToPush(staffUser, lang);
}

export async function checkServerPushStatus(): Promise<{
  registered: boolean;
  deviceCount: number;
}> {
  try {
    const env = getPushEnvironmentStatus();
    if (!env.hasServiceWorker || !env.hasPushManager || env.permission !== 'granted') {
      return { registered: false, deviceCount: 0 };
    }
    const idToken = await getIdTokenOrNull();
    if (!idToken) return { registered: false, deviceCount: 0 };
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub?.endpoint) return { registered: false, deviceCount: 0 };

    const resp = await fetch('/api/push/status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    if (!resp.ok) return { registered: false, deviceCount: 0 };
    const data = (await resp.json()) as { registered?: boolean; deviceCount?: number };
    return {
      registered: Boolean(data.registered),
      deviceCount: Number(data.deviceCount || 0),
    };
  } catch {
    return { registered: false, deviceCount: 0 };
  }
}

export async function unsubscribePushOnSignOut(): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    let endpoint: string | undefined;
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      const sub = await reg?.pushManager?.getSubscription();
      endpoint = sub?.endpoint;
    }
    if (!idToken) return;
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ endpoint, removeAllForUser: true }),
    });
  } catch {
    // Non-fatal on sign-out
  }
}

export async function sendTestPushNotification(lang: Language): Promise<boolean> {
  const idToken = await getIdTokenOrNull();
  if (!idToken) return false;
  let endpoint: string | undefined;
  if ('serviceWorker' in navigator) {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    const sub = await reg?.pushManager?.getSubscription();
    endpoint = sub?.endpoint;
  }
  const resp = await fetch('/api/push/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ endpoint, lang }),
  });
  if (!resp.ok) return false;
  const data = (await resp.json()) as { ok?: boolean; sent?: number };
  return Boolean(data.ok && (data.sent ?? 0) > 0);
}

export async function triggerServerPushNotify(params: {
  type:
    | 'booking_ended'
    | 'early_checkout'
    | 'manual_cleaning'
    | 'cleaning_done'
    | 'advance_booking_today';
  targetRole: 'manager' | 'worker' | 'all';
  placeId?: string;
  placeName: string;
  apartmentId?: string;
  apartmentName: string;
  actorName?: string;
  dedupeKey?: string;
}): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    if (!idToken) return;
    await fetch('/api/push/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal if network is briefly offline
  }
}

export async function syncServerBookingSchedule(params: {
  action: 'upsert' | 'remove';
  bookingId: string;
  placeId?: string;
  placeName?: string;
  apartmentId?: string;
  apartmentName?: string;
  endAt?: string;
}): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    if (!idToken) return;
    await fetch('/api/push/schedule-booking', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal
  }
}

export async function syncAllActiveBookingsToServer(bookings: Booking[]): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    if (!idToken) return;
    const activeBookings = bookings
      .filter((b) => b.status === 'active' && Boolean(b.endAt))
      .map((b) => ({
        bookingId: b.id,
        placeId: b.placeId,
        placeName: b.placeName,
        apartmentId: b.apartmentId,
        apartmentName: b.apartmentName,
        endAt: b.endAt,
      }));
    const upcomingBookings = bookings
      .filter((b) => b.status === 'upcoming' && Boolean(b.startDate))
      .map((b) => ({
        bookingId: b.id,
        placeId: b.placeId,
        placeName: b.placeName,
        apartmentId: b.apartmentId,
        apartmentName: b.apartmentName,
        guestName: b.guestName,
        startDate: b.startDate!,
      }));
    await fetch('/api/push/sync-bookings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ activeBookings, upcomingBookings }),
    });
  } catch {
    // Non-fatal
  }
}

export async function syncStaffPolicyToServer(params: {
  uid: string;
  deleted?: boolean;
  active?: boolean;
  role?: StaffRole;
  accessScope?: WorkerAccessScope;
  assignedPlaceIds?: string[];
  assignedApartmentIds?: string[];
}): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    if (!idToken) return;
    await fetch('/api/push/sync-staff-policy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal
  }
}

export async function showLocalServiceWorkerNotification(
  title: string,
  body: string,
  tag: string,
  lang: Language
): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      if (reg && typeof reg.showNotification === 'function') {
        const opts: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          vibrate: [200, 100, 200],
          dir: lang === 'ar' ? 'rtl' : 'ltr',
          lang,
          data: { url: '/' },
        };
        await reg.showNotification(title, opts);
        return;
      }
    }
    new Notification(title, { body, tag });
  } catch {
    // Ignore restricted contexts
  }
}
