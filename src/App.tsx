import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  BellRing,
  Building2,
  CheckCheck,
  ClipboardCheck,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Settings,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { AccountingView } from './components/AccountingView';
import { AuthGate } from './components/AuthGate';
import { BookingsManagerView } from './components/BookingsManagerView';
import { BookingSheet } from './components/BookingSheet';
import { BottomSheet } from './components/BottomSheet';
import { PlacesAndApartmentsView } from './components/PlacesAndApartmentsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { StaffAndLogsView } from './components/StaffAndLogsView';
import { WorkerDashboard } from './components/WorkerDashboard';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './firebase';
import { TRANSLATIONS } from './i18n/translations';
import {
  markNotificationsAsRead,
  notifyAdvanceBookingArrived,
  processExpiredApartment,
  reconcileExpiredBooking,
  updateUserPreferredLang,
} from './services/firestoreActions';
import {
  Apartment,
  AppNotification,
  Booking,
  BookingPlatform,
  Expense,
  GalleryPhoto,
  Language,
  OperationLog,
  Place,
  StaffUser,
  StatusFilterMode,
  TimeFormat,
} from './types/apartments';
import {
  checkServerPushStatus,
  getPushEnvironmentStatus,
  showLocalServiceWorkerNotification,
  subscribeDeviceToPush,
  syncAllActiveBookingsToServer,
  syncExistingPushSubscription,
  unsubscribePushOnSignOut,
} from './utils/pushNotifications';
import { formatRiyadhDateTime, getRiyadhTodayDateStr } from './utils/riyadhTime';

const BOOTSTRAP_ADMIN_EMAIL = 'dipale220@gmail.com';
const LANG_STORAGE_KEY = 'apartments_lang_pref';
const TIMEFMT_STORAGE_KEY = 'apartments_time_format';
const THEME_STORAGE_KEY = 'apartments_theme_pref';

type ManagerTab = 'home' | 'statuses' | 'bookings' | 'accounting' | 'admin' | 'settings';
type WorkerTab = 'tasks' | 'settings';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'en' ? 'en' : 'ar';
  });
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(() => {
    const saved = localStorage.getItem(TIMEFMT_STORAGE_KEY);
    return saved === '24h' ? '24h' : '12h';
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);

  const [managerTab, setManagerTab] = useState<ManagerTab>('home');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('reserved');
  const [workerTab, setWorkerTab] = useState<WorkerTab>('tasks');

  // Cloud Firestore Live Collections
  const [places, setPlaces] = useState<Place[]>([]);
  const [apartments, setApartments] = useState<Apartment[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [platforms, setPlatforms] = useState<BookingPlatform[]>([]);
  const [operationLogs, setOperationLogs] = useState<OperationLog[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Modals & Drawers
  const [notifOpen, setNotifOpen] = useState(false);
  const [bookingSheetOpen, setBookingSheetOpen] = useState(false);
  const [bookingTargetApt, setBookingTargetApt] = useState<Apartment | null>(null);
  const [bookingInitialMode, setBookingInitialMode] = useState<'immediate' | 'upcoming'>('immediate');
  const [bookingInitialPlaceId, setBookingInitialPlaceId] = useState<string | undefined>(undefined);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [aptsReady, setAptsReady] = useState(false);
  const [notifsReady, setNotifsReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushEnabling, setPushEnabling] = useState(false);
  const [pushBannerDismissed, setPushBannerDismissed] = useState(false);
  const [liveToast, setLiveToast] = useState<string | null>(null);

  const processingExpiryRef = useRef<Set<string>>(new Set());
  const reconcilingBookingRef = useRef<Set<string>>(new Set());
  const notifiedAdvanceRef = useRef<Set<string>>(new Set());
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifsInitializedRef = useRef(false);
  const lastBookingsSyncSigRef = useRef<string>('');

  const t = TRANSLATIONS[lang];

  // Sync HTML dir/lang/title on language switch
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = TRANSLATIONS[lang].appName;
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(TIMEFMT_STORAGE_KEY, timeFormat);
  }, [timeFormat]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const canToggleFullscreen =
    typeof document !== 'undefined' &&
    typeof document.documentElement?.requestFullscreen === 'function';

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore browser-blocked fullscreen requests
    }
  };

  const handleChangeLang = useCallback(
    async (nextLang: Language) => {
      setLang(nextLang);
      if (staffUser) {
        await updateUserPreferredLang(staffUser.uid, nextLang).catch(() => undefined);
      }
    },
    [staffUser]
  );

  // Boot connection probe + Auth state gate
  useEffect(() => {
    testConnection().catch(() => undefined);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setStaffUser(null);
        setAuthChecking(false);
        return;
      }

      setAuthChecking(true);
      try {
        const userRef = doc(db, 'users', fbUser.uid);
        let snap = await getDoc(userRef);

        const isBootAdmin =
          (fbUser.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
          fbUser.emailVerified;

        if (!snap.exists()) {
          if (isBootAdmin) {
            const adminName = (fbUser.displayName?.trim() || 'المدير الرئيسي').slice(0, 100);
            await setDoc(userRef, {
              uid: fbUser.uid,
              name: adminName,
              email: fbUser.email || BOOTSTRAP_ADMIN_EMAIL,
              role: 'manager',
              active: true,
              preferredLang: lang,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            snap = await getDoc(userRef);
          } else {
            await signOut(auth);
            setStaffUser(null);
            setAuthError(TRANSLATIONS[lang].authErrUnauthorized);
            setAuthChecking(false);
            return;
          }
        }

        const data = snap.data() as StaffUser;
        if (!data.active && !isBootAdmin) {
          await signOut(auth);
          setStaffUser(null);
          setAuthError(TRANSLATIONS[lang].authErrDisabled);
          setAuthChecking(false);
          return;
        }

        setAuthError(null);
        setStaffUser(data);
        if (data.preferredLang === 'ar' || data.preferredLang === 'en') {
          setLang(data.preferredLang);
        }
      } catch (err) {
        console.error('Auth verification error:', err);
        await signOut(auth).catch(() => undefined);
        setStaffUser(null);
        setAuthError(TRANSLATIONS[lang].authErrGeneric);
      } finally {
        setAuthChecking(false);
      }
    });

    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Watch own staff document in real time (immediate revocation if manager disables account)
  useEffect(() => {
    if (!staffUser) return;
    const isBootAdmin = staffUser.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
    const unsub = onSnapshot(
      doc(db, 'users', staffUser.uid),
      (snap) => {
        if (!snap.exists()) {
          if (!isBootAdmin) {
            signOut(auth).catch(() => undefined);
          }
          return;
        }
        const updated = snap.data() as StaffUser;
        if (!updated.active && !isBootAdmin) {
          setAuthError(TRANSLATIONS[lang].authErrDisabled);
          signOut(auth).catch(() => undefined);
          return;
        }
        setStaffUser(updated);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, `users/${staffUser.uid}`);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : String(err));
        }
      }
    );
    return () => unsub();
  }, [staffUser?.uid, lang]);

  const reportSnapshotError = useCallback(
    (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        setSyncError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    },
    []
  );

  // Helper to format notification text cleanly in active language
  const formatNotifText = useCallback(
    (n: AppNotification): string => {
      const tr = TRANSLATIONS[lang];
      const unitLabel = `${n.placeName} · ${n.apartmentName}`;
      switch (n.type) {
        case 'booking_ended':
          return `${tr.notifBookingEndedPrefix} ${unitLabel} — ${tr.notifBookingEndedSuffix}`;
        case 'early_checkout':
          return `${unitLabel} — ${tr.notifEarlyCheckoutSuffix}`;
        case 'cleaning_done':
          return `${tr.notifCleaningDonePrefix} ${unitLabel}${
            n.actorName ? ` (${n.actorName})` : ''
          } — ${tr.notifCleaningDoneSuffix}`;
        case 'advance_booking_today':
          return `${tr.advanceBookingNotifPrefix} ${unitLabel}${
            n.actorName ? ` (${n.actorName})` : ''
          } — ${tr.advanceBookingNotifSuffix}`;
        default:
          return unitLabel;
      }
    },
    [lang]
  );

  // Gated Real-time Firestore Subscriptions
  useEffect(() => {
    if (!staffUser) {
      setPlaces([]);
      setApartments([]);
      setGalleryPhotos([]);
      setBookings([]);
      setExpenses([]);
      setPlatforms([]);
      setOperationLogs([]);
      setStaffUsers([]);
      setNotifications([]);
      setSyncError(null);
      setAptsReady(false);
      setNotifsReady(false);
      notifsInitializedRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }

    const unsubs: (() => void)[] = [];
    setSyncError(null);

    // 1. Places (All active staff)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'places')),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Place);
          list.sort((a, b) => a.name.localeCompare(b.name));
          setPlaces(list);
        },
        (err) => reportSnapshotError(err, OperationType.LIST, 'places')
      )
    );

    // 2. Apartments (All active staff — zero customer PII)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'apartments')),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Apartment);
          list.sort((a, b) => a.name.localeCompare(b.name));
          setApartments(list);
          setAptsReady(true);
        },
        (err) => reportSnapshotError(err, OperationType.LIST, 'apartments')
      )
    );

    // 3. Notifications scoped by targetRole
    const roleTargets =
      staffUser.role === 'manager' ? ['manager', 'all'] : ['worker', 'all'];
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('targetRole', 'in', roleTargets)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as AppNotification)
            .sort((a, b) => {
              const aMs = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
              const bMs = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
              return bMs - aMs;
            });
          setNotifications(list);
          setNotifsReady(true);
        },
        (err) => reportSnapshotError(err, OperationType.LIST, 'notifications')
      )
    );

    // Manager-Only Subscriptions (strictly excluded for Workers)
    if (staffUser.role === 'manager') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'galleryPhotos')),
          (snap) => {
            setGalleryPhotos(
              snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GalleryPhoto)
            );
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'galleryPhotos')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'bookings')),
          (snap) => {
            setBookings(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Booking));
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'bookings')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'expenses')),
          (snap) => {
            setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Expense));
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'expenses')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'platforms')),
          (snap) => {
            setPlatforms(
              snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BookingPlatform)
            );
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'platforms')
        )
      );

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'operationLogs'),
            orderBy('createdAt', 'desc'),
            limit(250)
          ),
          (snap) => {
            setOperationLogs(
              snap.docs.map((d) => ({ id: d.id, ...d.data() }) as OperationLog)
            );
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'operationLogs')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'users')),
          (snap) => {
            setStaffUsers(snap.docs.map((d) => d.data() as StaffUser));
          },
          (err) => reportSnapshotError(err, OperationType.LIST, 'users')
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [staffUser?.uid, staffUser?.role, reportSnapshotError]);

  const visibleApartments = useMemo(() => {
    if (!staffUser) return [];
    if (staffUser.role === 'manager') return apartments;
    const scope = staffUser.accessScope || 'all';
    if (scope === 'all') return apartments;
    if (scope === 'places') {
      const allowed = new Set(staffUser.assignedPlaceIds || []);
      return apartments.filter((a) => allowed.has(a.placeId));
    }
    const allowedApts = new Set(staffUser.assignedApartmentIds || []);
    return apartments.filter((a) => allowedApts.has(a.id));
  }, [staffUser, apartments]);

  const visiblePlaces = useMemo(() => {
    if (!staffUser) return [];
    if (staffUser.role === 'manager') return places;
    const scope = staffUser.accessScope || 'all';
    if (scope === 'all') return places;
    if (scope === 'places') {
      const allowed = new Set(staffUser.assignedPlaceIds || []);
      return places.filter((p) => allowed.has(p.id));
    }
    const aptPlaceIds = new Set(visibleApartments.map((a) => a.placeId));
    return places.filter((p) => aptPlaceIds.has(p.id));
  }, [staffUser, places, visibleApartments]);

  const visibleNotifications = useMemo(() => {
    if (!staffUser) return [];
    if (staffUser.role === 'manager') return notifications;
    const scope = staffUser.accessScope || 'all';
    if (scope === 'all') return notifications;
    return notifications.filter((n) =>
      visibleApartments.some((a) => a.placeName === n.placeName && a.name === n.apartmentName)
    );
  }, [staffUser, notifications, visibleApartments]);

  // Keep Web Push subscription synced with active user's role, scope & language
  useEffect(() => {
    if (!staffUser) {
      setPushSubscribed(false);
      return;
    }
    let cancelled = false;

    const verifyAndSyncPush = async () => {
      try {
        const status = await checkServerPushStatus();
        if (!cancelled) setPushSubscribed(status.registered);
        if (!status.registered || Notification.permission === 'granted') {
          const res = await syncExistingPushSubscription(staffUser, lang);
          if (!cancelled) setPushSubscribed(res.subscribed);
        }
      } catch {
        // Non-fatal
      }
    };

    void verifyAndSyncPush();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void verifyAndSyncPush();
      }
    };
    const handleAppInstalled = () => {
      setPushBannerDismissed(false);
      void verifyAndSyncPush();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [
    staffUser?.uid,
    staffUser?.role,
    staffUser?.accessScope,
    JSON.stringify(staffUser?.assignedPlaceIds || []),
    JSON.stringify(staffUser?.assignedApartmentIds || []),
    lang,
  ]);

  // Keep server-side background expiry & advance check-in scheduler synced (Manager only)
  useEffect(() => {
    if (!staffUser || staffUser.role !== 'manager') return;
    const sig = bookings
      .filter((b) => b.status === 'active' || b.status === 'upcoming')
      .map((b) => `${b.status}:${b.id}:${b.apartmentId}:${b.startDate || ''}:${b.endAt}`)
      .sort()
      .join('|');
    if (sig === lastBookingsSyncSigRef.current) return;
    lastBookingsSyncSigRef.current = sig;
    void syncAllActiveBookingsToServer(bookings);
  }, [staffUser?.role, bookings]);

  // Handle Service Worker notification click routing & push subscription rotation inside open app
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !staffUser) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; data?: { type?: string } } | null;
      if (payload?.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        void syncExistingPushSubscription(staffUser, lang).then((res) => {
          setPushSubscribed(res.subscribed);
        });
        return;
      }
      if (payload?.type !== 'NOTIFICATION_CLICKED') return;
      const notifType = payload.data?.type;
      if (staffUser.role === 'worker') {
        setWorkerTab('tasks');
      } else if (notifType === 'advance_booking_today') {
        setStatusFilter('upcoming');
        setManagerTab('statuses');
      } else if (
        notifType === 'booking_ended' ||
        notifType === 'early_checkout' ||
        notifType === 'manual_cleaning'
      ) {
        setStatusFilter('cleaning');
        setManagerTab('statuses');
      } else {
        setNotifOpen(true);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [staffUser, lang]);

  // Fire live alerts & Service Worker notifications for alerts within the active user's visible scope
  useEffect(() => {
    if (!staffUser || !aptsReady || !notifsReady) return;
    if (!notifsInitializedRef.current) {
      visibleNotifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
      notifsInitializedRef.current = true;
      return;
    }
    for (const item of visibleNotifications) {
      if (!seenNotifIdsRef.current.has(item.id)) {
        seenNotifIdsRef.current.add(item.id);
        if (!item.readBy?.includes(staffUser.uid)) {
          const text = formatNotifText(item);
          setLiveToast(text);
          if (!pushSubscribed) {
            void showLocalServiceWorkerNotification(
              TRANSLATIONS[lang].appName,
              text,
              item.dedupeKey || item.id,
              lang
            );
          }
        }
      }
    }
  }, [visibleNotifications, staffUser, aptsReady, notifsReady, lang, formatNotifText, pushSubscribed]);

  useEffect(() => {
    if (!liveToast) return;
    const timer = window.setTimeout(() => setLiveToast(null), 7000);
    return () => window.clearTimeout(timer);
  }, [liveToast]);

  // Real-Time Booking Auto-Expiry Check (every 15s + window focus)
  const checkExpiredBookings = useCallback(async () => {
    if (!staffUser) return;
    const now = Date.now();
    for (const apt of visibleApartments) {
      if (apt.status === 'reserved' && apt.bookingEndAt) {
        const endMs = new Date(apt.bookingEndAt).getTime();
        if (!Number.isNaN(endMs) && endMs <= now && !processingExpiryRef.current.has(apt.id)) {
          processingExpiryRef.current.add(apt.id);
          try {
            await processExpiredApartment(staffUser, apt);
          } finally {
            processingExpiryRef.current.delete(apt.id);
          }
        }
      }
    }

    // Reconcile any active bookings whose apartments already transitioned & alert due advance bookings
    if (staffUser.role === 'manager' && aptsReady) {
      const aptMap = new Map(apartments.map((a) => [a.id, a]));
      const todayStr = getRiyadhTodayDateStr();
      for (const b of bookings) {
        if (b.status === 'upcoming') {
          if ((!b.startDate || b.startDate <= todayStr) && !notifiedAdvanceRef.current.has(b.id)) {
            notifiedAdvanceRef.current.add(b.id);
            void notifyAdvanceBookingArrived(b);
          }
          continue;
        }
        if (b.status !== 'active') continue;
        const endMs = new Date(b.endAt).getTime();
        if (Number.isNaN(endMs) || endMs > now - 5000) continue;
        const linkedApt = aptMap.get(b.apartmentId);
        const stillLinked =
          linkedApt && linkedApt.status === 'reserved' && linkedApt.currentBookingId === b.id;
        if (!stillLinked && !reconcilingBookingRef.current.has(b.id)) {
          reconcilingBookingRef.current.add(b.id);
          try {
            await reconcileExpiredBooking(staffUser, b);
          } finally {
            reconcilingBookingRef.current.delete(b.id);
          }
        }
      }
    }
  }, [staffUser, visibleApartments, aptsReady, apartments, bookings]);

  useEffect(() => {
    checkExpiredBookings();
    const interval = window.setInterval(checkExpiredBookings, 15000);
    window.addEventListener('focus', checkExpiredBookings);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', checkExpiredBookings);
    };
  }, [checkExpiredBookings]);

  const unreadCount = useMemo(() => {
    if (!staffUser) return 0;
    return visibleNotifications.filter((n) => !n.readBy?.includes(staffUser.uid)).length;
  }, [visibleNotifications, staffUser]);

  const handleOpenBookingForApt = (apt: Apartment) => {
    setEditingBooking(null);
    setBookingTargetApt(apt);
    setBookingInitialPlaceId(apt.placeId);
    setBookingInitialMode('immediate');
    setBookingSheetOpen(true);
  };

  const handleOpenAdvanceForApt = (apt: Apartment) => {
    setEditingBooking(null);
    setBookingTargetApt(apt);
    setBookingInitialPlaceId(apt.placeId);
    setBookingInitialMode('upcoming');
    setBookingSheetOpen(true);
  };

  const handleOpenNewBooking = () => {
    setEditingBooking(null);
    setBookingTargetApt(null);
    setBookingInitialPlaceId(undefined);
    setBookingInitialMode('immediate');
    setBookingSheetOpen(true);
  };

  const handleOpenNewAdvanceBooking = (placeId?: string) => {
    setEditingBooking(null);
    setBookingTargetApt(null);
    setBookingInitialPlaceId(placeId);
    setBookingInitialMode('upcoming');
    setBookingSheetOpen(true);
  };

  const handleOpenEditBooking = (booking: Booking) => {
    setBookingTargetApt(null);
    setBookingInitialPlaceId(booking.placeId);
    setEditingBooking(booking);
    setBookingSheetOpen(true);
  };

  const handleSignOut = async () => {
    await unsubscribePushOnSignOut();
    await signOut(auth);
    setStaffUser(null);
    setPushSubscribed(false);
    lastBookingsSyncSigRef.current = '';
  };

  const handleQuickEnablePush = async () => {
    if (!staffUser) return;
    setPushEnabling(true);
    try {
      const res = await subscribeDeviceToPush(staffUser, lang);
      setPushSubscribed(res.subscribed);
      if (res.subscribed) {
        setLiveToast(t.backgroundNotifsEnabled);
      } else if (res.permission === 'denied') {
        setLiveToast(t.backgroundNotifsBlocked);
      } else if (res.errorMessage) {
        setLiveToast(`${t.testNotifFailed} (${res.errorMessage})`);
      } else {
        setLiveToast(t.testNotifFailed);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setLiveToast(msg ? `${t.testNotifFailed} (${msg})` : t.testNotifFailed);
    } finally {
      setPushEnabling(false);
    }
  };

  if (authChecking) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="flex min-h-dvh items-center justify-center bg-[#F8FAFC] p-6 dark:bg-[#090D16]"
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F172A] text-[#86F2E4] dark:bg-[#0D9488] dark:text-white">
            <Building2 className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-[#475569] dark:text-[#94A3B8]">{t.signingIn}</p>
        </div>
      </div>
    );
  }

  if (!staffUser) {
    return (
      <AuthGate
        lang={lang}
        onChangeLang={handleChangeLang}
        authError={authError}
        onClearAuthError={() => setAuthError(null)}
      />
    );
  }

  const managerNavItems: {
    id: ManagerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'home', label: t.navHome, icon: Building2 },
    { id: 'statuses', label: t.navStatus, icon: Layers },
    { id: 'admin', label: t.navMore, icon: Shield },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  const workerNavItems: {
    id: WorkerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'tasks', label: t.navTasks, icon: ClipboardCheck },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-dvh w-full overflow-x-clip bg-[#F8FAFC] dark:bg-[#090D16]"
    >
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md pt-safe dark:border-[#1E293B] dark:bg-[#111827]/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-[#86F2E4] sm:h-10 sm:w-10 dark:bg-[#0D9488] dark:text-white">
              <Building2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold text-[#0F172A] sm:text-base dark:text-[#F1F5F9]">
                {t.appName}
              </h1>
              <p className="truncate text-[11px] font-semibold text-[#0D9488] dark:text-[#5EEAD4]">
                {staffUser.name} ·{' '}
                {staffUser.role === 'manager' ? t.managerRole : t.workerRole}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0D9488] sm:min-h-[44px] sm:min-w-[44px] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
              aria-label={t.themeLabel}
              title={t.themeLabel}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#FBBF24]" />
              ) : (
                <Moon className="h-4 w-4 text-[#0F172A]" />
              )}
            </button>
            {canToggleFullscreen && (
              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0D9488] sm:min-h-[44px] sm:min-w-[44px] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
                aria-label={lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}
                title={lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4 text-[#0D9488]" />
                ) : (
                  <Maximize2 className="h-4 w-4 text-[#0D9488]" />
                )}
              </button>
            )}
            <PWAInstallButton variant="header" lang={lang} />
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0D9488] sm:min-h-[44px] sm:min-w-[44px] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
              aria-label={t.notificationsTitle}
            >
              <Bell className="h-4 w-4 sm:h-5 sm:w-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Desktop Navigation Bar */}
        <nav className="hidden border-t border-[#F1F5F9] bg-white md:block dark:border-[#1E293B] dark:bg-[#111827]">
          <div className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 py-2">
            {staffUser.role === 'manager'
              ? managerNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = managerTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setManagerTab(item.id)}
                      className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
                          : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-[#86F2E4] dark:text-white' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })
              : workerNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = workerTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setWorkerTab(item.id)}
                      className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
                          : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-[#86F2E4] dark:text-white' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-2.5 py-3.5 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-4 sm:py-5 md:pb-8">
        {liveToast && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[#0D9488]/40 bg-[#F0FDFA] p-3.5 text-xs font-bold text-[#0F766E] shadow-sm dark:border-[#0D9488]/50 dark:bg-[#134E4A]/40 dark:text-[#5EEAD4]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <BellRing className="h-4 w-4 shrink-0 text-[#0D9488]" />
              <span className="leading-relaxed">{liveToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#0F766E] hover:bg-[#CCFBF1] dark:text-[#5EEAD4]"
              aria-label={t.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {(() => {
          const env = getPushEnvironmentStatus();
          if (pushSubscribed || pushBannerDismissed) return null;
          if (!env.needsIOSInstall && (!env.hasNotificationAPI || env.permission === 'denied')) {
            return null;
          }
          return (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#99F6E4] bg-white p-3.5 shadow-xs dark:border-[#134E4A] dark:bg-[#111827]">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488] dark:bg-[#134E4A]">
                  <BellRing className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    {staffUser.role === 'worker' ? t.workerPushPromptTitle : t.managerPushPromptTitle}
                  </p>
                  <p className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    {env.needsIOSInstall
                      ? t.backgroundNotifsIosGuide
                      : staffUser.role === 'worker'
                        ? t.workerPushPromptDesc
                        : t.managerPushPromptDesc}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!env.needsIOSInstall && (
                  <button
                    type="button"
                    disabled={pushEnabling}
                    onClick={handleQuickEnablePush}
                    className="min-h-[38px] rounded-xl bg-[#0D9488] px-3.5 text-xs font-bold text-white hover:bg-[#0F766E] disabled:opacity-50"
                  >
                    {pushEnabling ? t.saving : t.activateNowBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPushBannerDismissed(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                  aria-label={t.close}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })()}
        {syncError && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
          >
            <span className="break-all font-medium">
              {lang === 'ar'
                ? 'تعذرت المزامنة مع السحابة — تحقق من الاتصال أو صلاحيات Firebase:'
                : 'Cloud sync warning:'}{' '}
              {syncError}
            </span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#EF4444] px-3 py-1.5 font-bold text-white"
            >
              {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        )}
        {staffUser.role === 'manager' ? (
          <>
            {(managerTab === 'home' || managerTab === 'statuses') && (
              <PlacesAndApartmentsView
                mode={managerTab === 'statuses' ? 'statuses' : 'places'}
                statusFilter={statusFilter}
                onChangeStatusFilter={setStatusFilter}
                onOpenStatusesMode={(st) => {
                  setStatusFilter(st);
                  setManagerTab('statuses');
                }}
                lang={lang}
                timeFormat={timeFormat}
                actor={staffUser}
                places={places}
                apartments={apartments}
                galleryPhotos={galleryPhotos}
                bookings={bookings}
                expenses={expenses}
                notificationsCount={notifications.length}
                onBookApartment={handleOpenBookingForApt}
                onBookAdvanceForApartment={handleOpenAdvanceForApt}
                onNewAdvanceBooking={handleOpenNewAdvanceBooking}
                onEditBooking={handleOpenEditBooking}
              />
            )}

            {managerTab === 'bookings' && (
              <BookingsManagerView
                lang={lang}
                timeFormat={timeFormat}
                actor={staffUser}
                places={places}
                apartments={apartments}
                bookings={bookings}
                onNewBooking={handleOpenNewBooking}
                onEditBooking={handleOpenEditBooking}
              />
            )}

            {managerTab === 'accounting' && (
              <AccountingView
                lang={lang}
                actor={staffUser}
                places={places}
                apartments={apartments}
                bookings={bookings}
                expenses={expenses}
                onEditBooking={handleOpenEditBooking}
              />
            )}

            {managerTab === 'admin' && (
              <StaffAndLogsView
                lang={lang}
                timeFormat={timeFormat}
                actor={staffUser}
                staffUsers={staffUsers}
                operationLogs={operationLogs}
                places={places}
                apartments={apartments}
              />
            )}

            {managerTab === 'settings' && (
              <SettingsView
                lang={lang}
                onChangeLang={handleChangeLang}
                timeFormat={timeFormat}
                onChangeTimeFormat={setTimeFormat}
                theme={theme}
                onChangeTheme={setTheme}
                staffUser={staffUser}
                onSignOut={handleSignOut}
                pushSubscribed={pushSubscribed}
                onPushSubscribedChange={setPushSubscribed}
              />
            )}
          </>
        ) : (
          <>
            {workerTab === 'tasks' && (
              <WorkerDashboard
                lang={lang}
                timeFormat={timeFormat}
                actor={staffUser}
                places={visiblePlaces}
                apartments={visibleApartments}
              />
            )}
            {workerTab === 'settings' && (
              <SettingsView
                lang={lang}
                onChangeLang={handleChangeLang}
                timeFormat={timeFormat}
                onChangeTimeFormat={setTimeFormat}
                theme={theme}
                onChangeTheme={setTheme}
                staffUser={staffUser}
                onSignOut={handleSignOut}
                pushSubscribed={pushSubscribed}
                onPushSubscribedChange={setPushSubscribed}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white/95 backdrop-blur-md pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden dark:border-[#1E293B] dark:bg-[#111827]/95">
        <div
          className={`grid w-full ${
            staffUser.role === 'manager' ? 'grid-cols-4' : 'grid-cols-2'
          }`}
        >
          {staffUser.role === 'manager'
            ? managerNavItems.map((item) => {
                const Icon = item.icon;
                const active = managerTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setManagerTab(item.id)}
                    className={`flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold leading-tight ${
                      active
                        ? 'text-[#0D9488] dark:text-[#5EEAD4]'
                        : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    <Icon className="h-[19px] w-[19px] shrink-0" />
                    <span className="max-w-full truncate">{item.label}</span>
                  </button>
                );
              })
            : workerNavItems.map((item) => {
                const Icon = item.icon;
                const active = workerTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setWorkerTab(item.id)}
                    className={`flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-1 px-2 text-xs font-bold leading-tight ${
                      active
                        ? 'text-[#0D9488] dark:text-[#5EEAD4]'
                        : 'text-[#64748B] dark:text-[#94A3B8]'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
        </div>
      </nav>

      {/* Manager Booking Sheet */}
      {staffUser.role === 'manager' && (
        <BookingSheet
          isOpen={bookingSheetOpen}
          onClose={() => setBookingSheetOpen(false)}
          lang={lang}
          timeFormat={timeFormat}
          actor={staffUser}
          places={places}
          apartments={apartments}
          platforms={platforms}
          initialApartment={bookingTargetApt}
          initialPlaceId={bookingInitialPlaceId}
          initialBookingMode={bookingInitialMode}
          editingBooking={editingBooking}
        />
      )}

      {/* Notifications Sheet */}
      <BottomSheet
        isOpen={notifOpen}
        onClose={() => setNotifOpen(false)}
        title={t.notificationsTitle}
      >
        <div className="space-y-3">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markNotificationsAsRead(staffUser.uid, visibleNotifications)}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-bold text-[#0D9488] hover:bg-[#ECFDF5] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#5EEAD4]"
            >
              <CheckCheck className="h-4 w-4" />
              <span>{t.markAllRead}</span>
            </button>
          )}

          {visibleNotifications.length === 0 ? (
            <p className="py-6 text-center text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              {t.noNotifications}
            </p>
          ) : (
            <div className="space-y-2.5">
              {visibleNotifications.slice(0, 40).map((n) => {
                const isUnread = !n.readBy?.includes(staffUser.uid);
                return (
                  <div
                    key={n.id}
                    className={`rounded-2xl border p-3.5 text-xs space-y-1 ${
                      isUnread
                        ? 'border-[#0D9488]/40 bg-[#ECFDF5]/50 dark:border-[#0D9488]/50 dark:bg-[#064E3B]/35'
                        : 'border-[#E2E8F0] bg-white dark:border-[#334155] dark:bg-[#0F172A]'
                    }`}
                  >
                    <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {formatNotifText(n)}
                    </p>
                    <p className="text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                      {formatRiyadhDateTime(n.createdAt, lang, timeFormat)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </BottomSheet>

      <OfflineIndicator lang={lang} />
    </div>
  );
}
