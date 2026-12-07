import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { auth } from '../firebase';
import {
  Apartment,
  Booking,
  Language,
  StaffRole,
  StaffUser,
  WorkerAccessScope,
} from '../types/apartments';

const SERVER_URL_STORAGE_KEY = 'apartments_expo_server_url_v1';
const DEFAULT_SERVER_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ||
  'https://ais-pre-y4p45mmoufy6x2oiotmsjp-510088160507.europe-west2.run.app';

let cachedServerUrl: string | null = null;
let handlerConfigured = false;

export function configureForegroundNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedServerUrl) return cachedServerUrl;
  try {
    const saved = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved && saved.trim().startsWith('http')) {
      cachedServerUrl = saved.trim().replace(/\/+$/, '');
      return cachedServerUrl;
    }
  } catch {
    // Fallback to default
  }
  const fallback = DEFAULT_SERVER_URL.replace(/\/+$/, '');
  cachedServerUrl = fallback;
  return fallback;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean.startsWith('http')) {
    throw new Error('Invalid server URL');
  }
  cachedServerUrl = clean;
  await AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, clean);
  return clean;
}

export function isAndroidExpoGo(): boolean {
  return (
    Platform.OS === 'android' &&
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  );
}

export function getPushEnvironmentInfo(): {
  isExpoGo: boolean;
  isStandalone: boolean;
  projectId: string | null;
  appVersion: string;
} {
  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  const projectId =
    (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
    Constants.easConfig?.projectId ??
    null;
  return {
    isExpoGo,
    isStandalone: !isExpoGo,
    projectId,
    appVersion: Constants.expoConfig?.version || '1.0.0',
  };
}

export interface MobilePushStatus {
  permissionGranted: boolean;
  canAskAgain: boolean;
  isPhysicalDevice: boolean;
  androidExpoGoLocalOnly: boolean;
  expoPushToken: string | null;
  serverRegistered: boolean;
  deviceCount: number;
  errorMessage?: string;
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

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('apartments-alerts', {
      name: 'تنبيهات الشقق والتنظيف',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 200, 250],
      lightColor: '#0D9488',
      sound: 'default',
    });
  } catch {
    // Ignore channel errors on unsupported environments
  }
}

export async function getMobilePushStatus(): Promise<MobilePushStatus> {
  const androidExpoGoLocalOnly = isAndroidExpoGo();
  try {
    const perm = await Notifications.getPermissionsAsync();
    const granted =
      perm.granted ||
      perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    return {
      permissionGranted: granted,
      canAskAgain: perm.canAskAgain,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: null,
      serverRegistered: false,
      deviceCount: 0,
    };
  } catch (err) {
    return {
      permissionGranted: false,
      canAskAgain: false,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: null,
      serverRegistered: false,
      deviceCount: 0,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function registerExpoDeviceForPush(
  staffUser: StaffUser,
  lang: Language,
  promptIfNeeded = true
): Promise<MobilePushStatus> {
  configureForegroundNotificationHandler();
  await ensureAndroidNotificationChannel();

  const androidExpoGoLocalOnly = isAndroidExpoGo();
  let perm = await Notifications.getPermissionsAsync();
  let granted =
    perm.granted ||
    perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;

  if (!granted && promptIfNeeded) {
    perm = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    granted =
      perm.granted ||
      perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  }

  if (!granted) {
    return {
      permissionGranted: false,
      canAskAgain: perm.canAskAgain,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: null,
      serverRegistered: false,
      deviceCount: 0,
    };
  }

  // Android Expo Go SDK 53+ removed remote FCM push inside Expo Go; local alerts still work cleanly.
  if (!Device.isDevice || androidExpoGoLocalOnly) {
    return {
      permissionGranted: true,
      canAskAgain: perm.canAskAgain,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: null,
      serverRegistered: false,
      deviceCount: 0,
    };
  }

  try {
    const projectId =
      (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
      Constants.easConfig?.projectId;
    const tokenResp = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    const token = tokenResp.data;

    const idToken = await getIdTokenOrNull();
    if (!idToken || !token) {
      return {
        permissionGranted: true,
        canAskAgain: perm.canAskAgain,
        isPhysicalDevice: Device.isDevice,
        androidExpoGoLocalOnly,
        expoPushToken: token || null,
        serverRegistered: false,
        deviceCount: 0,
      };
    }

    const baseUrl = await getApiBaseUrl();
    const resp = await fetch(`${baseUrl}/api/expo-push/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        token,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown',
        preferredLang: lang || staffUser.preferredLang || 'ar',
      }),
    });

    if (!resp.ok) {
      return {
        permissionGranted: true,
        canAskAgain: perm.canAskAgain,
        isPhysicalDevice: Device.isDevice,
        androidExpoGoLocalOnly,
        expoPushToken: token,
        serverRegistered: false,
        deviceCount: 0,
        errorMessage: `HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as { ok?: boolean; deviceCount?: number };
    return {
      permissionGranted: true,
      canAskAgain: perm.canAskAgain,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: token,
      serverRegistered: Boolean(data.ok),
      deviceCount: Number(data.deviceCount || 0),
    };
  } catch (err) {
    return {
      permissionGranted: true,
      canAskAgain: perm.canAskAgain,
      isPhysicalDevice: Device.isDevice,
      androidExpoGoLocalOnly,
      expoPushToken: null,
      serverRegistered: false,
      deviceCount: 0,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function showImmediateLocalNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<boolean> {
  try {
    configureForegroundNotificationHandler();
    await ensureAndroidNotificationChannel();
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
      return false;
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: data || {},
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendMobileTestNotification(
  expoPushToken: string | null,
  lang: Language,
  role: StaffRole
): Promise<boolean> {
  if (expoPushToken) {
    try {
      const idToken = await getIdTokenOrNull();
      if (idToken) {
        const baseUrl = await getApiBaseUrl();
        const resp = await fetch(`${baseUrl}/api/expo-push/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ token: expoPushToken, lang }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { ok?: boolean; sent?: number };
          if (data.ok && (data.sent ?? 0) > 0) return true;
        }
      }
    } catch {
      // Fall back to local alert test below
    }
  }

  const title =
    lang === 'ar'
      ? 'إدارة الشقق — اختبار الإشعارات'
      : 'Apartments Management — Test Alert';
  const body =
    lang === 'ar'
      ? role === 'worker'
        ? 'تنبيهات مهام التنظيف مفعّلة بنجاح على هذا الجوال.'
        : 'تنبيهات الإدارة مفعّلة بنجاح على هذا الجوال.'
      : 'Mobile alerts are enabled and working on this device.';

  return showImmediateLocalNotification(title, body, { type: 'test' });
}

export async function syncLocalBookingEndReminders(
  apartments: Apartment[],
  lang: Language
): Promise<void> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
      return;
    }
    await ensureAndroidNotificationChannel();

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const req of scheduled) {
      if (req.identifier.startsWith('apt_end_')) {
        await Notifications.cancelScheduledNotificationAsync(req.identifier).catch(() => undefined);
      }
    }

    const now = Date.now();
    for (const apt of apartments) {
      if (apt.status !== 'reserved' || !apt.bookingEndAt) continue;
      const endMs = new Date(apt.bookingEndAt).getTime();
      if (Number.isNaN(endMs) || endMs <= now + 3000) continue;
      // Only schedule within the next 14 days to stay well under iOS 64-notification limit
      if (endMs - now > 14 * 24 * 60 * 60 * 1000) continue;

      const unit = `${apt.placeName} · ${apt.name}`;
      await Notifications.scheduleNotificationAsync({
        identifier: `apt_end_${apt.id}`.slice(0, 64),
        content: {
          title:
            lang === 'ar'
              ? 'انتهى الحجز — شقة تحتاج تنظيف'
              : 'Booking Ended — Needs Cleaning',
          body:
            lang === 'ar'
              ? `انتهى حجز ${unit} والشقة تحتاج إلى تنظيف الآن.`
              : `Booking ended for ${unit}. Ready for cleaning now.`,
          sound: 'default',
          data: { apartmentId: apt.id, placeId: apt.placeId, type: 'booking_ended' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(endMs),
          channelId: 'apartments-alerts',
        },
      }).catch(() => undefined);
    }
  } catch {
    // Non-fatal
  }
}

export async function syncLocalAdvanceBookingReminders(
  bookings: Booking[],
  lang: Language
): Promise<void> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
      return;
    }
    await ensureAndroidNotificationChannel();

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const req of scheduled) {
      if (req.identifier.startsWith('adv_start_')) {
        await Notifications.cancelScheduledNotificationAsync(req.identifier).catch(() => undefined);
      }
    }

    const now = Date.now();
    for (const b of bookings) {
      if (b.status !== 'upcoming' || !b.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(b.startDate)) {
        continue;
      }
      // Schedule local check-in reminder at 09:00 AM Asia/Riyadh on startDate
      const targetMs = new Date(`${b.startDate}T09:00:00+03:00`).getTime();
      if (Number.isNaN(targetMs) || targetMs <= now + 3000) continue;
      if (targetMs - now > 30 * 24 * 60 * 60 * 1000) continue;

      const unit = `${b.placeName} · ${b.apartmentName}`;
      await Notifications.scheduleNotificationAsync({
        identifier: `adv_start_${b.id}`.slice(0, 64),
        content: {
          title:
            lang === 'ar'
              ? 'تنبيه حجز مسبق — موعد الدخول اليوم'
              : 'Advance Booking Check-In Today',
          body:
            lang === 'ar'
              ? `حان اليوم موعد الحجز المسبق لشقة ${unit}${b.guestName ? ` (${b.guestName})` : ''}.`
              : `Advance booking for ${unit}${b.guestName ? ` (${b.guestName})` : ''} arrives today.`,
          sound: 'default',
          data: {
            bookingId: b.id,
            apartmentId: b.apartmentId,
            placeId: b.placeId,
            type: 'advance_booking_today',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(targetMs),
          channelId: 'apartments-alerts',
        },
      }).catch(() => undefined);
    }
  } catch {
    // Non-fatal
  }
}

export async function unsubscribeExpoPushOnSignOut(
  expoPushToken: string | null
): Promise<void> {
  try {
    const idToken = await getIdTokenOrNull();
    if (!idToken) return;
    const baseUrl = await getApiBaseUrl();
    await fetch(`${baseUrl}/api/expo-push/unsubscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ token: expoPushToken || undefined, removeAllForUser: true }),
    });
  } catch {
    // Non-fatal
  }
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
    const baseUrl = await getApiBaseUrl();
    await fetch(`${baseUrl}/api/push/notify`, {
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
    const baseUrl = await getApiBaseUrl();
    await fetch(`${baseUrl}/api/push/schedule-booking`, {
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
    const baseUrl = await getApiBaseUrl();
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
    await fetch(`${baseUrl}/api/push/sync-bookings`, {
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
    const baseUrl = await getApiBaseUrl();
    await fetch(`${baseUrl}/api/push/sync-staff-policy`, {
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
