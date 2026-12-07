import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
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
  ClipboardCheck,
  Layers,
  Moon,
  Settings,
  Shield,
  Sun,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  I18nManager,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookingModal } from './src/components/BookingModal';
import { NotificationsSheet } from './src/components/NotificationsSheet';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
  usernameToAuthEmail,
} from './src/firebase';
import { TRANSLATIONS } from './src/i18n/translations';
import { AdminScreen } from './src/screens/AdminScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { PlacesScreen } from './src/screens/PlacesScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { WorkerScreen } from './src/screens/WorkerScreen';
import {
  markNotificationsAsRead,
  notifyAdvanceBookingArrived,
  processExpiredApartment,
  reconcileExpiredBooking,
  updateUserPreferredLang,
} from './src/services/firestoreActions';
import {
  DARK_COLORS,
  LIGHT_COLORS,
  TABULAR_NUMS,
  ThemeColors,
  ThemeContext,
  ThemeMode,
} from './src/theme';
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
} from './src/types/apartments';
import {
  configureForegroundNotificationHandler,
  getMobilePushStatus,
  MobilePushStatus,
  registerExpoDeviceForPush,
  showImmediateLocalNotification,
  syncAllActiveBookingsToServer,
  syncLocalAdvanceBookingReminders,
  syncLocalBookingEndReminders,
  unsubscribeExpoPushOnSignOut,
} from './src/utils/pushNotifications';
import { getRiyadhTodayDateStr } from './src/utils/riyadhTime';

if (I18nManager.isRTL) {
  I18nManager.allowRTL(false);
}

configureForegroundNotificationHandler();

const BOOTSTRAP_ADMIN_EMAIL = 'dipale220@gmail.com';
const LANG_STORAGE_KEY = 'apartments_expo_lang_pref';
const TIMEFMT_STORAGE_KEY = 'apartments_expo_time_format';
const THEME_STORAGE_KEY = 'apartments_theme_pref';

type ManagerTab = 'home' | 'statuses' | 'admin' | 'settings';
type WorkerTab = 'tasks' | 'settings';

function AppShell() {
  const insets = useSafeAreaInsets();

  const [lang, setLang] = useState<Language>('ar');
  const [timeFormat, setTimeFormat] = useState<TimeFormat>('12h');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [authChecking, setAuthChecking] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);

  const [managerTab, setManagerTab] = useState<ManagerTab>('home');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('available');
  const [workerTab, setWorkerTab] = useState<WorkerTab>('tasks');

  // Firestore Collections
  const [places, setPlaces] = useState<Place[]>([]);
  const [apartments, setApartments] = useState<Apartment[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [platforms, setPlatforms] = useState<BookingPlatform[]>([]);
  const [operationLogs, setOperationLogs] = useState<OperationLog[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Modals & Status
  const [notifOpen, setNotifOpen] = useState(false);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bookingTargetApt, setBookingTargetApt] = useState<Apartment | null>(null);
  const [bookingInitialMode, setBookingInitialMode] = useState<'immediate' | 'upcoming'>('immediate');
  const [bookingInitialPlaceId, setBookingInitialPlaceId] = useState<string | undefined>(undefined);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [aptsReady, setAptsReady] = useState(false);
  const [notifsReady, setNotifsReady] = useState(false);
  const [pushStatus, setPushStatus] = useState<MobilePushStatus | null>(null);
  const [pushBannerDismissed, setPushBannerDismissed] = useState(false);
  const [liveToast, setLiveToast] = useState<string | null>(null);

  const processingExpiryRef = useRef<Set<string>>(new Set());
  const reconcilingBookingRef = useRef<Set<string>>(new Set());
  const notifiedAdvanceRef = useRef<Set<string>>(new Set());
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifsInitializedRef = useRef(false);
  const lastBookingsSyncSigRef = useRef<string>('');
  const langRef = useRef<Language>(lang);
  langRef.current = lang;

  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';

  const colors = theme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Load persisted language, time format, and theme
  useEffect(() => {
    let mounted = true;
    void Promise.all([
      AsyncStorage.getItem(LANG_STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(TIMEFMT_STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(THEME_STORAGE_KEY).catch(() => null),
    ]).then(([savedLang, savedFmt, savedTheme]) => {
      if (!mounted) return;
      if (savedLang === 'en' || savedLang === 'ar') {
        setLang(savedLang);
      }
      if (savedFmt === '24h' || savedFmt === '12h') {
        setTimeFormat(savedFmt);
      }
      if (savedTheme === 'dark' || savedTheme === 'light') {
        setTheme(savedTheme);
      }
      setPrefsLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleChangeLang = useCallback(
    async (nextLang: Language) => {
      setLang(nextLang);
      await AsyncStorage.setItem(LANG_STORAGE_KEY, nextLang).catch(() => undefined);
      if (staffUser) {
        await updateUserPreferredLang(staffUser.uid, nextLang).catch(() => undefined);
      }
    },
    [staffUser]
  );

  const handleChangeTimeFormat = useCallback(async (nextFmt: TimeFormat) => {
    setTimeFormat(nextFmt);
    await AsyncStorage.setItem(TIMEFMT_STORAGE_KEY, nextFmt).catch(() => undefined);
  }, []);

  const handleChangeTheme = useCallback(async (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    await AsyncStorage.setItem(THEME_STORAGE_KEY, nextTheme).catch(() => undefined);
  }, []);

  const themeContextValue = useMemo(
    () => ({
      mode: theme,
      colors,
      setMode: (next: ThemeMode) => {
        void handleChangeTheme(next);
      },
      toggleMode: () => {
        void handleChangeTheme(theme === 'dark' ? 'light' : 'dark');
      },
    }),
    [theme, colors, handleChangeTheme]
  );

  // Boot connection probe + Firebase Auth gate
  useEffect(() => {
    testConnection().catch(() => undefined);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setStaffUser(null);
        setAuthChecking(false);
        return;
      }

      setAuthChecking(true);
      const activeLang = langRef.current;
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
              preferredLang: activeLang,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            snap = await getDoc(userRef);
          } else {
            await signOut(auth);
            setStaffUser(null);
            setAuthError(TRANSLATIONS[activeLang].authErrUnauthorized);
            setAuthChecking(false);
            return;
          }
        }

        const data = snap.data() as StaffUser;
        if (!data.active && !isBootAdmin) {
          await signOut(auth);
          setStaffUser(null);
          setAuthError(TRANSLATIONS[activeLang].authErrDisabled);
          setAuthChecking(false);
          return;
        }

        setAuthError(null);
        setStaffUser(data);
        if (data.preferredLang === 'ar' || data.preferredLang === 'en') {
          setLang(data.preferredLang);
          void AsyncStorage.setItem(LANG_STORAGE_KEY, data.preferredLang).catch(() => undefined);
        }
      } catch (err) {
        console.error('Auth verification error:', err);
        await signOut(auth).catch(() => undefined);
        setStaffUser(null);
        setAuthError(TRANSLATIONS[activeLang].authErrGeneric);
      } finally {
        setAuthChecking(false);
      }
    });

    return () => unsub();
  }, []);

  const handleSignIn = useCallback(
    async (emailOrUsername: string, password: string) => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const resolvedEmail = usernameToAuthEmail(emailOrUsername);
        await signInWithEmailAndPassword(auth, resolvedEmail, password);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        const tr = TRANSLATIONS[langRef.current];
        if (
          code === 'auth/invalid-credential' ||
          code === 'auth/wrong-password' ||
          code === 'auth/user-not-found' ||
          code === 'auth/invalid-email'
        ) {
          setAuthError(tr.authErrInvalid);
        } else if (code === 'auth/operation-not-allowed') {
          setAuthError(tr.authErrNotAllowed);
        } else {
          setAuthError(tr.authErrGeneric);
        }
      } finally {
        setSigningIn(false);
      }
    },
    []
  );

  const handleResetPassword = useCallback(async (emailInput: string): Promise<boolean> => {
    try {
      await sendPasswordResetEmail(auth, emailInput.trim().toLowerCase());
      return true;
    } catch {
      return false;
    }
  }, []);

  // Watch own staff document in real time
  useEffect(() => {
    if (!staffUser) return;
    const isBootAdmin = staffUser.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
    const unsub = onSnapshot(
      doc(db, 'users', staffUser.uid),
      (snap) => {
        if (!snap.exists()) {
          if (!isBootAdmin) {
            void signOut(auth).catch(() => undefined);
          }
          return;
        }
        const updated = snap.data() as StaffUser;
        if (!updated.active && !isBootAdmin) {
          setAuthError(TRANSLATIONS[langRef.current].authErrDisabled);
          void signOut(auth).catch(() => undefined);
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
  }, [staffUser?.uid]);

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

  // Real-time Firestore Subscriptions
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

    const roleTargets =
      staffUser.role === 'manager' ? ['manager', 'all'] : ['worker', 'all'];
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('targetRole', 'in', roleTargets)),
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

  const assignedPlaceIdsKey = (staffUser?.assignedPlaceIds || []).join(',');
  const assignedAptIdsKey = (staffUser?.assignedApartmentIds || []).join(',');

  // Sync mobile push registration & permissions
  useEffect(() => {
    if (!staffUser) {
      setPushStatus(null);
      return;
    }
    let cancelled = false;

    const syncPush = async () => {
      try {
        const current = await getMobilePushStatus();
        if (!cancelled) setPushStatus(current);
        const reg = await registerExpoDeviceForPush(staffUser, lang, true);
        if (!cancelled) setPushStatus(reg);
      } catch {
        // Non-fatal
      }
    };

    void syncPush();

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        void registerExpoDeviceForPush(staffUser, lang, false)
          .then((res) => {
            if (!cancelled) setPushStatus(res);
          })
          .catch(() => undefined);
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [
    staffUser?.uid,
    staffUser?.role,
    staffUser?.accessScope,
    assignedPlaceIdsKey,
    assignedAptIdsKey,
    lang,
  ]);

  useEffect(() => {
    if (!staffUser || !aptsReady) return;
    void syncLocalBookingEndReminders(visibleApartments, lang);
  }, [staffUser?.uid, aptsReady, visibleApartments, lang]);

  useEffect(() => {
    if (!staffUser || staffUser.role !== 'manager') return;
    void syncLocalAdvanceBookingReminders(bookings, lang);
    const sig = bookings
      .filter((b) => b.status === 'active' || b.status === 'upcoming')
      .map((b) => `${b.status}:${b.id}:${b.apartmentId}:${b.startDate || ''}:${b.endAt}`)
      .sort()
      .join('|');
    if (sig === lastBookingsSyncSigRef.current) return;
    lastBookingsSyncSigRef.current = sig;
    void syncAllActiveBookingsToServer(bookings);
  }, [staffUser?.role, bookings, lang]);

  useEffect(() => {
    if (!staffUser) return;
    const routeNotificationResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const data = response.notification.request.content.data as
        | { type?: string }
        | undefined;
      const notifType = data?.type;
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

    void Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) routeNotificationResponse(last);
      })
      .catch(() => undefined);

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      routeNotificationResponse(response);
    });
    return () => sub.remove();
  }, [staffUser]);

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
          if (!pushStatus?.serverRegistered) {
            void showImmediateLocalNotification(TRANSLATIONS[lang].appName, text, {
              type: item.type,
              apartmentName: item.apartmentName,
              placeName: item.placeName,
            });
          }
        }
      }
    }
  }, [
    visibleNotifications,
    staffUser,
    aptsReady,
    notifsReady,
    lang,
    formatNotifText,
    pushStatus?.serverRegistered,
  ]);

  useEffect(() => {
    if (!liveToast) return;
    const timer = setTimeout(() => setLiveToast(null), 7000);
    return () => clearTimeout(timer);
  }, [liveToast]);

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
    void checkExpiredBookings();
    const interval = setInterval(() => {
      void checkExpiredBookings();
    }, 15000);
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void checkExpiredBookings();
      }
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [checkExpiredBookings]);

  const unreadCount = useMemo(() => {
    if (!staffUser) return 0;
    return visibleNotifications.filter((n) => !n.readBy?.includes(staffUser.uid)).length;
  }, [visibleNotifications, staffUser]);

  const handleActivatePush = useCallback(async () => {
    if (!staffUser) return;
    const res = await registerExpoDeviceForPush(staffUser, lang, true);
    setPushStatus(res);
    if (res.permissionGranted) {
      await syncLocalBookingEndReminders(visibleApartments, lang);
      setLiveToast(
        res.serverRegistered ? t.backgroundNotifsRemoteActive : t.backgroundNotifsEnabled
      );
    } else {
      throw new Error('Permission denied');
    }
  }, [staffUser, lang, visibleApartments, t]);

  const handleSignOut = useCallback(async () => {
    await unsubscribeExpoPushOnSignOut(pushStatus?.expoPushToken || null);
    await signOut(auth);
    setStaffUser(null);
    setPushStatus(null);
    lastBookingsSyncSigRef.current = '';
  }, [pushStatus?.expoPushToken]);

  const handleBookApartment = (apt: Apartment) => {
    setEditingBooking(null);
    setBookingTargetApt(apt);
    setBookingInitialPlaceId(apt.placeId);
    setBookingInitialMode('immediate');
    setBookingModalOpen(true);
  };

  const handleBookAdvanceForApartment = (apt: Apartment) => {
    setEditingBooking(null);
    setBookingTargetApt(apt);
    setBookingInitialPlaceId(apt.placeId);
    setBookingInitialMode('upcoming');
    setBookingModalOpen(true);
  };

  const handleNewAdvanceBooking = (placeId?: string) => {
    setEditingBooking(null);
    setBookingTargetApt(null);
    setBookingInitialPlaceId(placeId);
    setBookingInitialMode('upcoming');
    setBookingModalOpen(true);
  };

  const handleEditBooking = (booking: Booking) => {
    setBookingTargetApt(null);
    setBookingInitialPlaceId(booking.placeId);
    setEditingBooking(booking);
    setBookingModalOpen(true);
  };

  const managerNavItems: {
    id: ManagerTab;
    label: string;
    icon: React.ComponentType<{ size?: number; color?: string }>;
  }[] = [
    { id: 'home', label: t.navHome, icon: Building2 },
    { id: 'statuses', label: t.navStatus, icon: Layers },
    { id: 'admin', label: t.navMore, icon: Shield },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  const workerNavItems: {
    id: WorkerTab;
    label: string;
    icon: React.ComponentType<{ size?: number; color?: string }>;
  }[] = [
    { id: 'tasks', label: t.navTasks, icon: ClipboardCheck },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  const barStyle = theme === 'dark' ? 'light' : 'dark';

  return (
    <ThemeContext.Provider value={themeContextValue}>
      {!prefsLoaded || authChecking ? (
        <View style={styles.loadingScreen}>
          <StatusBar style={barStyle} />
          <View style={styles.loadingLogo}>
            <Building2 size={28} color={colors.accentBright} />
          </View>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.loadingText}>{t.signingIn}</Text>
        </View>
      ) : !staffUser ? (
        <>
          <StatusBar style={barStyle} />
          <AuthScreen
            lang={lang}
            onChangeLang={(next) => void handleChangeLang(next)}
            onSignIn={handleSignIn}
            onResetPassword={handleResetPassword}
            externalError={authError}
            loading={signingIn}
          />
        </>
      ) : (
        <View style={styles.container}>
          <StatusBar style={barStyle} />

          {/* Top Header */}
          <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) + 6 }]}>
            <View style={[styles.headerInner, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={[styles.brandRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.brandIcon}>
                  <Building2 size={20} color={colors.accentBright} />
                </View>
                <View style={styles.brandTextWrap}>
                  <Text
                    numberOfLines={1}
                    style={[styles.brandTitle, { textAlign: isRtl ? 'right' : 'left' }]}
                  >
                    {t.appName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.brandSubtitle, { textAlign: isRtl ? 'right' : 'left' }]}
                  >
                    {staffUser.name} ·{' '}
                    {staffUser.role === 'manager' ? t.managerRole : t.workerRole}
                  </Text>
                </View>
              </View>

              <View style={[styles.headerActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <TouchableOpacity
                  onPress={() => void handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                  style={styles.bellBtn}
                  accessibilityLabel={t.themeLabel}
                >
                  {theme === 'dark' ? (
                    <Sun size={19} color={colors.amber} />
                  ) : (
                    <Moon size={19} color={colors.ink} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setNotifOpen(true)}
                  style={styles.bellBtn}
                  accessibilityLabel={t.notificationsTitle}
                >
                  <Bell size={20} color={colors.ink} />
                  {unreadCount > 0 ? (
                    <View style={styles.badge}>
                      <Text style={[styles.badgeText, TABULAR_NUMS]}>
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Scrollable Screen Workspace */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {liveToast ? (
              <View style={[styles.toastCard, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <BellRing size={16} color={colors.accent} />
                <Text style={[styles.toastText, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {liveToast}
                </Text>
                <TouchableOpacity onPress={() => setLiveToast(null)} style={styles.toastClose}>
                  <X size={16} color={colors.accentText} />
                </TouchableOpacity>
              </View>
            ) : null}

            {syncError ? (
              <View style={styles.syncErrorCard}>
                <Text style={[styles.syncErrorText, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {syncError}
                </Text>
              </View>
            ) : null}

            {staffUser.role === 'manager' &&
            pushStatus &&
            !pushStatus.permissionGranted &&
            !pushBannerDismissed ? (
              <View style={styles.pushPromptBanner}>
                <View style={[styles.rowGap, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Bell size={18} color={colors.accentBright} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.pushPromptTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                      {t.enableBackgroundNotifs}
                    </Text>
                    <Text style={[styles.pushPromptDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                      {t.backgroundNotifsDesc}
                    </Text>
                  </View>
                </View>
                <View
                  style={[styles.pushPromptActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                >
                  <TouchableOpacity
                    onPress={() => void handleActivatePush().catch(() => undefined)}
                    style={styles.pushEnableBtn}
                  >
                    <Text style={styles.pushEnableBtnText}>{t.activateNowBtn}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPushBannerDismissed(true)}
                    style={styles.pushDismissBtn}
                  >
                    <Text style={styles.pushDismissBtnText}>{t.close}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {staffUser.role === 'manager' ? (
              <>
                {managerTab === 'home' || managerTab === 'statuses' ? (
                  <PlacesScreen
                    mode={managerTab === 'statuses' ? 'statuses' : 'places'}
                    statusFilter={statusFilter}
                    onChangeStatusFilter={setStatusFilter}
                    onOpenStatusesMode={(s) => {
                      setStatusFilter(s);
                      setManagerTab('statuses');
                    }}
                    lang={lang}
                    timeFormat={timeFormat}
                    actor={staffUser}
                    places={visiblePlaces}
                    apartments={visibleApartments}
                    galleryPhotos={galleryPhotos}
                    bookings={bookings}
                    expenses={expenses}
                    notificationsCount={visibleNotifications.length}
                    onBookApartment={handleBookApartment}
                    onBookAdvanceForApartment={handleBookAdvanceForApartment}
                    onNewAdvanceBooking={handleNewAdvanceBooking}
                    onEditBooking={handleEditBooking}
                  />
                ) : null}

                {managerTab === 'admin' ? (
                  <AdminScreen
                    lang={lang}
                    timeFormat={timeFormat}
                    actor={staffUser}
                    staffList={staffUsers}
                    places={places}
                    apartments={apartments}
                    logs={operationLogs}
                  />
                ) : null}

                {managerTab === 'settings' ? (
                  <SettingsScreen
                    lang={lang}
                    timeFormat={timeFormat}
                    theme={theme}
                    staffUser={staffUser}
                    pushStatus={pushStatus}
                    onChangeLang={handleChangeLang}
                    onChangeTimeFormat={handleChangeTimeFormat}
                    onChangeTheme={handleChangeTheme}
                    onActivatePush={handleActivatePush}
                    onSignOut={handleSignOut}
                  />
                ) : null}
              </>
            ) : (
              <>
                {workerTab === 'tasks' ? (
                  <WorkerScreen
                    lang={lang}
                    timeFormat={timeFormat}
                    worker={staffUser}
                    places={visiblePlaces}
                    apartments={visibleApartments}
                    pushStatus={pushStatus}
                    onActivatePush={handleActivatePush}
                  />
                ) : null}

                {workerTab === 'settings' ? (
                  <SettingsScreen
                    lang={lang}
                    timeFormat={timeFormat}
                    theme={theme}
                    staffUser={staffUser}
                    pushStatus={pushStatus}
                    onChangeLang={handleChangeLang}
                    onChangeTimeFormat={handleChangeTimeFormat}
                    onChangeTheme={handleChangeTheme}
                    onActivatePush={handleActivatePush}
                    onSignOut={handleSignOut}
                  />
                ) : null}
              </>
            )}
          </ScrollView>

          {/* Sticky Bottom Tab Bar */}
          <View
            style={[
              styles.bottomBar,
              {
                paddingBottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 12 : 8),
                flexDirection: isRtl ? 'row-reverse' : 'row',
              },
            ]}
          >
            {staffUser.role === 'manager'
              ? managerNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = managerTab === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => setManagerTab(item.id)}
                      style={[styles.navItem, active && styles.navItemActive]}
                    >
                      <Icon size={19} color={active ? colors.white : colors.inkMuted} />
                      <Text
                        numberOfLines={1}
                        style={[styles.navLabel, active && styles.navLabelActive]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              : workerNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = workerTab === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => setWorkerTab(item.id)}
                      style={[styles.navItem, styles.navItemWorker, active && styles.navItemActive]}
                    >
                      <Icon size={20} color={active ? colors.white : colors.inkMuted} />
                      <Text
                        numberOfLines={1}
                        style={[styles.navLabel, active && styles.navLabelActive]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
          </View>

          {staffUser.role === 'manager' ? (
            <BookingModal
              visible={bookingModalOpen}
              onClose={() => {
                setBookingModalOpen(false);
                setBookingTargetApt(null);
                setBookingInitialPlaceId(undefined);
                setEditingBooking(null);
              }}
              lang={lang}
              timeFormat={timeFormat}
              actor={staffUser}
              apartment={bookingTargetApt}
              apartments={visibleApartments}
              initialBookingMode={bookingInitialMode}
              initialPlaceId={bookingInitialPlaceId}
              editingBooking={editingBooking}
              platforms={platforms}
            />
          ) : null}

          <NotificationsSheet
            visible={notifOpen}
            onClose={() => setNotifOpen(false)}
            lang={lang}
            timeFormat={timeFormat}
            uid={staffUser.uid}
            notifications={visibleNotifications}
            onMarkAllRead={async () => {
              await markNotificationsAsRead(staffUser.uid, visibleNotifications);
            }}
          />
        </View>
      )}
    </ThemeContext.Provider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    loadingScreen: {
      flex: 1,
      backgroundColor: c.bg,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      padding: 24,
    },
    loadingLogo: {
      width: 56,
      height: 56,
      borderRadius: 16,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingText: {
      fontSize: 14,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    container: {
      flex: 1,
      backgroundColor: c.bg,
    },
    header: {
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      paddingHorizontal: 14,
      paddingBottom: 10,
    },
    headerInner: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    brandRow: {
      flex: 1,
      alignItems: 'center',
      gap: 10,
    },
    brandIcon: {
      width: 38,
      height: 38,
      borderRadius: 11,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandTextWrap: {
      flex: 1,
    },
    brandTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: c.ink,
    },
    brandSubtitle: {
      fontSize: 11,
      fontWeight: '700',
      color: c.accent,
      marginTop: 1,
    },
    headerActions: {
      alignItems: 'center',
      gap: 8,
    },
    bellBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    badge: {
      position: 'absolute',
      top: -4,
      right: -4,
      minWidth: 19,
      height: 19,
      borderRadius: 10,
      backgroundColor: c.red,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      color: c.white,
      fontSize: 10,
      fontWeight: '800',
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: 14,
      paddingTop: 14,
      gap: 12,
    },
    toastCard: {
      backgroundColor: c.accentBg,
      borderColor: c.accentSoft,
      borderWidth: 1,
      borderRadius: 14,
      padding: 12,
      alignItems: 'center',
      gap: 10,
    },
    toastText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      color: c.accentText,
      lineHeight: 18,
    },
    toastClose: {
      width: 28,
      height: 28,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    syncErrorCard: {
      backgroundColor: c.redBg,
      borderColor: c.redBorder,
      borderWidth: 1,
      borderRadius: 12,
      padding: 12,
    },
    syncErrorText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    pushPromptBanner: {
      backgroundColor: c.primary,
      borderRadius: 16,
      padding: 14,
      gap: 10,
    },
    rowGap: {
      alignItems: 'center',
      gap: 10,
    },
    pushPromptTitle: {
      color: c.white,
      fontSize: 13,
      fontWeight: '800',
    },
    pushPromptDesc: {
      color: '#CBD5E1',
      fontSize: 11,
      fontWeight: '600',
      marginTop: 2,
      lineHeight: 16,
    },
    pushPromptActions: {
      gap: 8,
    },
    pushEnableBtn: {
      flex: 1,
      minHeight: 38,
      borderRadius: 10,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    pushEnableBtnText: {
      color: c.white,
      fontSize: 12,
      fontWeight: '800',
    },
    pushDismissBtn: {
      minHeight: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#334155',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
    },
    pushDismissBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    bottomBar: {
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.border,
      paddingTop: 6,
      paddingHorizontal: 6,
      gap: 4,
      alignItems: 'center',
      justifyContent: 'space-around',
    },
    navItem: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 7,
      paddingHorizontal: 4,
      borderRadius: 12,
      gap: 3,
    },
    navItemWorker: {
      paddingVertical: 9,
    },
    navItemActive: {
      backgroundColor: c.primary,
    },
    navLabel: {
      fontSize: 10,
      fontWeight: '700',
      color: c.inkMuted,
    },
    navLabelActive: {
      color: c.white,
    },
  });
