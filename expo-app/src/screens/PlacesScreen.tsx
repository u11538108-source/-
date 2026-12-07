import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  BellRing,
  Building2,
  CalendarClock,
  CalendarPlus,
  Camera,
  CheckCircle2,
  Clock,
  Edit3,
  Image as ImageIcon,
  Layers,
  LogOut,
  Phone,
  PieChart,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { SheetModal } from '../components/SheetModal';
import {
  AppTextInput,
  EmptyCard,
  FieldLabel,
  OutlineButton,
  PrimaryButton,
  SegmentedTabs,
  StatusBadge,
} from '../components/UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import {
  activateUpcomingBooking,
  addGalleryPhoto,
  cancelBooking,
  createApartment,
  createPlace,
  deleteApartment,
  deleteGalleryPhoto,
  deletePlaceCascade,
  endBookingEarly,
  markApartmentCleaned,
  setTargetCoverPhoto,
  updateApartment,
  updatePlace,
  wipeOperationalDataKeepProperties,
} from '../services/firestoreActions';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import {
  Apartment,
  ApartmentStatus,
  Booking,
  Expense,
  GalleryPhoto,
  Language,
  Place,
  StaffUser,
  StatusFilterMode,
  TimeFormat,
} from '../types/apartments';
import { pickAndCompressImage } from '../utils/imageCompress';
import {
  buildRiyadhIso,
  extractRiyadhDateHourMinute,
  formatRiyadhDate,
  formatRiyadhDateTime,
  formatSAR,
  getBookingDurationInfo,
  getRemainingTime,
  getRiyadhTodayDateStr,
  normalizeIntegerInput,
} from '../utils/riyadhTime';
import { AccountingScreen } from './AccountingScreen';

type DistrictWorkspaceTab = 'available' | 'cleaning' | 'reserved' | 'upcoming' | 'accounting';
type ReservedDurationFilter = 'all' | 'daily' | 'extended';

function getDaysUntilStart(startDate: string | undefined, todayStr: string): number {
  if (!startDate || startDate <= todayStr) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  if (!sy || !sm || !sd || !ty || !tm || !td) return 0;
  return Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

interface PlacesScreenProps {
  mode: 'places' | 'statuses';
  statusFilter: StatusFilterMode;
  onChangeStatusFilter: (s: StatusFilterMode) => void;
  onOpenStatusesMode: (s: StatusFilterMode) => void;
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  galleryPhotos: GalleryPhoto[];
  bookings: Booking[];
  expenses: Expense[];
  notificationsCount?: number;
  onBookApartment: (apt: Apartment) => void;
  onBookAdvanceForApartment?: (apt: Apartment) => void;
  onNewAdvanceBooking?: (placeId?: string) => void;
  onEditBooking: (booking: Booking) => void;
}

export const PlacesScreen: React.FC<PlacesScreenProps> = ({
  mode,
  statusFilter,
  onChangeStatusFilter,
  onOpenStatusesMode,
  lang,
  timeFormat,
  actor,
  places,
  apartments,
  galleryPhotos,
  bookings,
  expenses,
  notificationsCount = 0,
  onBookApartment,
  onBookAdvanceForApartment,
  onNewAdvanceBooking,
  onEditBooking,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [districtTab, setDistrictTab] = useState<DistrictWorkspaceTab>('available');
  const [reservedDurationFilter, setReservedDurationFilter] =
    useState<ReservedDurationFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Clean start banner & feedback
  const [cleanStartDismissed, setCleanStartDismissed] = useState(false);
  const [confirmCleanStartOpen, setConfirmCleanStartOpen] = useState(false);
  const [cleanStartNotice, setCleanStartNotice] = useState<string | null>(null);

  // Place Modal
  const [placeSheetOpen, setPlaceSheetOpen] = useState(false);
  const [editingPlace, setEditingPlace] = useState<Place | null>(null);
  const [placeNameInput, setPlaceNameInput] = useState('');
  const [placeCoverInput, setPlaceCoverInput] = useState<string | null | undefined>(undefined);
  const [confirmDeletePlace, setConfirmDeletePlace] = useState<Place | null>(null);

  // Apartment Modal
  const [aptSheetOpen, setAptSheetOpen] = useState(false);
  const [editingApt, setEditingApt] = useState<Apartment | null>(null);
  const [aptNameInput, setAptNameInput] = useState('');
  const [aptPlaceIdInput, setAptPlaceIdInput] = useState('');
  const [aptStatusInput, setAptStatusInput] = useState<ApartmentStatus>('available');
  const [aptDateInput, setAptDateInput] = useState(getRiyadhTodayDateStr());
  const [aptHourInput, setAptHourInput] = useState('12');
  const [aptMinInput, setAptMinInput] = useState('00');
  const [aptCoverInput, setAptCoverInput] = useState<string | null | undefined>(undefined);
  const [confirmDeleteApt, setConfirmDeleteApt] = useState<Apartment | null>(null);

  // Destructive confirmations
  const [confirmCheckoutTarget, setConfirmCheckoutTarget] = useState<{
    apt: Apartment;
    booking?: Booking;
  } | null>(null);
  const [confirmCancelUpcomingTarget, setConfirmCancelUpcomingTarget] = useState<Booking | null>(
    null
  );
  const [confirmDeletePhoto, setConfirmDeletePhoto] = useState<GalleryPhoto | null>(null);

  // Detail & Gallery Modals
  const [detailAptId, setDetailAptId] = useState<string | null>(null);
  const [galleryTarget, setGalleryTarget] = useState<{
    type: 'place' | 'apartment';
    id: string;
    title: string;
    coverPhoto?: string;
  } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    setSearchTerm('');
    setReservedDurationFilter('all');
  }, [selectedPlaceId]);

  const counts = useMemo(() => {
    let reserved = 0;
    let cleaning = 0;
    let available = 0;
    for (const a of apartments) {
      if (a.status === 'reserved') reserved += 1;
      else if (a.status === 'cleaning') cleaning += 1;
      else available += 1;
    }
    return { total: apartments.length, reserved, cleaning, available };
  }, [apartments]);

  const todayStr = getRiyadhTodayDateStr();

  const upcomingBookings = useMemo(() => {
    return bookings
      .filter((b) => b.status === 'upcoming')
      .sort((a, b) => (a.startDate || a.endAt || '').localeCompare(b.startDate || b.endAt || ''));
  }, [bookings]);

  const dueTodayUpcoming = useMemo(() => {
    return upcomingBookings.filter((b) => !b.startDate || b.startDate <= todayStr);
  }, [upcomingBookings, todayStr]);

  const upcomingByAptId = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of upcomingBookings) {
      const arr = map.get(b.apartmentId) || [];
      arr.push(b);
      map.set(b.apartmentId, arr);
    }
    return map;
  }, [upcomingBookings]);

  const selectedPlace = useMemo(
    () => places.find((p) => p.id === selectedPlaceId) || null,
    [places, selectedPlaceId]
  );

  const detailApartment = useMemo(
    () => apartments.find((a) => a.id === detailAptId) || null,
    [apartments, detailAptId]
  );

  const hasOperationalData =
    bookings.length > 0 || expenses.length > 0 || notificationsCount > 0;

  const findActiveBooking = (apt: Apartment): Booking | undefined => {
    if (apt.currentBookingId) {
      const m = bookings.find((b) => b.id === apt.currentBookingId);
      if (m) return m;
    }
    return bookings.find((b) => b.apartmentId === apt.id && b.status === 'active');
  };

  const openAddPlace = () => {
    setEditingPlace(null);
    setPlaceNameInput('');
    setPlaceCoverInput(undefined);
    setErrMsg(null);
    setPlaceSheetOpen(true);
  };

  const openEditPlace = (place: Place) => {
    setEditingPlace(place);
    setPlaceNameInput(place.name);
    setPlaceCoverInput(place.coverPhoto);
    setErrMsg(null);
    setPlaceSheetOpen(true);
  };

  const handleSavePlace = async () => {
    if (!placeNameInput.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      if (editingPlace) {
        await updatePlace(actor, editingPlace, placeNameInput, placeCoverInput, apartments);
      } else {
        const newId = await createPlace(
          actor,
          placeNameInput,
          typeof placeCoverInput === 'string' ? placeCoverInput : undefined
        );
        setSelectedPlaceId(newId);
        setDistrictTab('available');
      }
      setPlaceSheetOpen(false);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر حفظ الحي' : 'Failed to save district');
    } finally {
      setBusy(false);
    }
  };

  const openAddApartment = (preferredPlaceId?: string) => {
    if (places.length === 0) {
      openAddPlace();
      return;
    }
    setEditingApt(null);
    setAptNameInput('');
    setAptPlaceIdInput(preferredPlaceId || selectedPlace?.id || places[0]?.id || '');
    setAptStatusInput('available');
    setAptDateInput(getRiyadhTodayDateStr());
    setAptHourInput('12');
    setAptMinInput('00');
    setAptCoverInput(undefined);
    setErrMsg(null);
    setAptSheetOpen(true);
  };

  const openEditApartment = (apt: Apartment) => {
    setEditingApt(apt);
    setAptNameInput(apt.name);
    setAptPlaceIdInput(apt.placeId);
    setAptStatusInput(apt.status);
    const refIso =
      apt.status === 'reserved'
        ? apt.bookingEndAt
        : apt.status === 'cleaning'
          ? apt.cleaningRequiredAt
          : undefined;
    if (refIso) {
      const p = extractRiyadhDateHourMinute(refIso);
      setAptDateInput(p.dateStr);
      setAptHourInput(String(p.hour).padStart(2, '0'));
      setAptMinInput(String(p.minute).padStart(2, '0'));
    } else {
      setAptDateInput(getRiyadhTodayDateStr());
      setAptHourInput('12');
      setAptMinInput('00');
    }
    setAptCoverInput(apt.coverPhoto);
    setErrMsg(null);
    setAptSheetOpen(true);
  };

  const handleSaveApartment = async () => {
    if (!aptNameInput.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const chosenPlace = places.find((p) => p.id === aptPlaceIdInput);
      const hh = Math.min(23, Math.max(0, Number(normalizeIntegerInput(aptHourInput)) || 0));
      const mm = Math.min(59, Math.max(0, Number(normalizeIntegerInput(aptMinInput)) || 0));
      const targetIso = buildRiyadhIso(aptDateInput || getRiyadhTodayDateStr(), hh, mm);

      if (editingApt) {
        await updateApartment(actor, editingApt, {
          name: aptNameInput,
          coverPhoto: aptCoverInput,
          place: chosenPlace,
          status: aptStatusInput,
          bookingEndAt: aptStatusInput === 'reserved' ? targetIso : null,
          cleaningRequiredAt: aptStatusInput === 'cleaning' ? targetIso : null,
        });
      } else if (chosenPlace || selectedPlace) {
        const parent = chosenPlace || selectedPlace!;
        await createApartment(
          actor,
          parent,
          aptNameInput,
          typeof aptCoverInput === 'string' ? aptCoverInput : undefined
        );
      }
      setAptSheetOpen(false);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر حفظ الشقة' : 'Failed to save apartment');
    } finally {
      setBusy(false);
    }
  };

  const handlePickCover = async (
    source: 'library' | 'camera',
    setter: (dataUrl: string) => void
  ) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const imgs = await pickAndCompressImage({ source, maxBytes: 240000 });
      if (imgs[0]) setter(imgs[0]);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر اختيار أو ضغط الصورة' : 'Could not pick image');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadGallery = async (source: 'library' | 'camera') => {
    if (!galleryTarget) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const imgs = await pickAndCompressImage({
        source,
        maxBytes: 320000,
        allowMultiple: source === 'library',
      });
      for (const dataUrl of imgs) {
        await addGalleryPhoto(actor, galleryTarget.type, galleryTarget.id, dataUrl);
      }
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر رفع الصورة' : 'Failed to upload photo');
    } finally {
      setBusy(false);
    }
  };

  const handleSafeActivateUpcoming = async (b: Booking) => {
    setBusy(true);
    setErrMsg(null);
    try {
      await activateUpcomingBooking(actor, b);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر تفعيل الحجز المسبق' : 'Failed to activate advance booking');
    } finally {
      setBusy(false);
    }
  };

  const handleSafeMarkCleaned = async (apt: Apartment) => {
    setBusy(true);
    setErrMsg(null);
    try {
      await markApartmentCleaned(actor, apt);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر تحديث حالة الشقة' : 'Failed to update status');
    } finally {
      setBusy(false);
    }
  };

  const renderApartmentCard = (apt: Apartment, showPlaceSubtitle = false) => {
    const activeBooking = apt.status === 'reserved' ? findActiveBooking(apt) : undefined;
    const aptUpcoming = upcomingByAptId.get(apt.id) || [];
    const nextUpcoming = aptUpcoming[0];
    const remaining = getRemainingTime(apt.bookingEndAt || activeBooking?.endAt, lang);
    const durationInfo =
      apt.status === 'reserved' && activeBooking ? getBookingDurationInfo(activeBooking) : null;
    const statusLabel =
      apt.status === 'reserved'
        ? t.statusReserved
        : apt.status === 'cleaning'
          ? t.statusCleaning
          : t.statusAvailable;

    return (
      <View key={apt.id} style={styles.unitCard}>
        {apt.coverPhoto ? (
          <Image source={{ uri: apt.coverPhoto }} style={styles.unitCover} />
        ) : (
          <View style={styles.unitCoverPlaceholder}>
            <BedDouble size={28} color={colors.inkSubtle} />
          </View>
        )}

        <View style={styles.unitBody}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={styles.flex1}>
              <Text style={[styles.unitTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                {apt.name}
              </Text>
              {showPlaceSubtitle ? (
                <Text style={[styles.unitPlace, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {apt.placeName}
                </Text>
              ) : null}
            </View>
            <StatusBadge status={apt.status} label={statusLabel} isRtl={isRtl} />
          </View>

          {apt.status === 'reserved' ? (
            <View style={styles.reservedBox}>
              {activeBooking ? (
                <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={styles.guestNameText}>
                    {activeBooking.guestName || t.guestNotSpecified}
                  </Text>
                  <Text style={[styles.priceText, TABULAR_NUMS]}>
                    {formatSAR(activeBooking.price, lang)}
                  </Text>
                </View>
              ) : null}

              {durationInfo ? (
                <View style={styles.extendedMetaStack}>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Text style={styles.extendedMetaLabel}>{t.checkInLabel}</Text>
                    <Text style={[styles.extendedMetaVal, TABULAR_NUMS]}>
                      {formatRiyadhDate(durationInfo.checkInDateStr, lang)}
                    </Text>
                  </View>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Text style={styles.extendedMetaLabel}>{t.bookingEndAt}</Text>
                    <Text style={[styles.extendedMetaVal, TABULAR_NUMS]}>
                      {formatRiyadhDateTime(
                        apt.bookingEndAt || activeBooking?.endAt,
                        lang,
                        timeFormat
                      )}
                    </Text>
                  </View>
                  {durationInfo.isMoreThanOneDay ? (
                    <View
                      style={[
                        styles.rowBetween,
                        styles.extendedMetaFooter,
                        { flexDirection: isRtl ? 'row-reverse' : 'row' },
                      ]}
                    >
                      <Text style={styles.extendedMetaLabel}>{t.daysCountLabel}</Text>
                      <Text style={[styles.extendedMetaVal, { color: colors.red }, TABULAR_NUMS]}>
                        {durationInfo.daysCount}{' '}
                        {durationInfo.daysCount === 1 ? t.dayUnit : t.daysUnit}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Clock size={13} color={colors.redDark} />
                <Text style={[styles.remainingText, TABULAR_NUMS]}>{remaining.label}</Text>
              </View>
            </View>
          ) : null}

          {apt.status === 'cleaning' && apt.cleaningRequiredAt ? (
            <View style={styles.cleaningBox}>
              <Text
                style={[
                  styles.cleaningText,
                  TABULAR_NUMS,
                  { textAlign: isRtl ? 'right' : 'left' },
                ]}
              >
                {t.cleaningRequiredSince}:{' '}
                {formatRiyadhDateTime(apt.cleaningRequiredAt, lang, timeFormat)}
              </Text>
            </View>
          ) : null}

          {apt.status === 'available' && apt.lastCleanedAt ? (
            <Text
              style={[
                styles.metaTimeText,
                TABULAR_NUMS,
                { textAlign: isRtl ? 'right' : 'left' },
              ]}
            >
              {t.lastCleanedInfo}: {formatRiyadhDateTime(apt.lastCleanedAt, lang, timeFormat)}
            </Text>
          ) : null}

          {nextUpcoming ? (
            <TouchableOpacity
              onPress={() => {
                if (selectedPlace && selectedPlace.id === apt.placeId) {
                  setDistrictTab('upcoming');
                } else {
                  onOpenStatusesMode('upcoming');
                }
              }}
              style={[
                styles.upcomingTagBox,
                (!nextUpcoming.startDate || nextUpcoming.startDate <= todayStr) &&
                  styles.upcomingTagBoxDue,
                { flexDirection: isRtl ? 'row-reverse' : 'row' },
              ]}
            >
              <CalendarClock
                size={13}
                color={
                  !nextUpcoming.startDate || nextUpcoming.startDate <= todayStr
                    ? colors.amberDark
                    : colors.indigoDark
                }
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.upcomingTagText,
                  (!nextUpcoming.startDate || nextUpcoming.startDate <= todayStr) && {
                    color: colors.amberDark,
                  },
                ]}
              >
                {t.bookingStatusUpcoming}: {formatRiyadhDate(nextUpcoming.startDate, lang)} ·{' '}
                {nextUpcoming.guestName || t.guestNotSpecified}
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* Primary 1-tap state action + secondary controls */}
          <View style={styles.unitFooterCol}>
            {apt.status === 'available' ? (
              <View style={[styles.unitActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <PrimaryButton
                    label={t.bookNowBtn}
                    onPress={() => onBookApartment(apt)}
                    tone="dark"
                    icon={<CalendarPlus size={15} color={colors.accentBright} />}
                    isRtl={isRtl}
                  />
                </View>
                {onBookAdvanceForApartment ? (
                  <OutlineButton
                    label={t.tabPreBooking}
                    onPress={() => onBookAdvanceForApartment(apt)}
                    tone="teal"
                    icon={<CalendarClock size={14} color={colors.accent} />}
                    isRtl={isRtl}
                  />
                ) : null}
              </View>
            ) : apt.status === 'reserved' ? (
              <View style={[styles.unitActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <PrimaryButton
                    label={t.checkoutToCleaningBtn}
                    onPress={() => setConfirmCheckoutTarget({ apt, booking: activeBooking })}
                    tone="amber"
                    disabled={busy}
                    icon={<LogOut size={15} color={colors.white} />}
                    isRtl={isRtl}
                  />
                </View>
                {activeBooking ? (
                  <OutlineButton
                    label={t.edit}
                    onPress={() => onEditBooking(activeBooking)}
                    icon={<Edit3 size={14} color={colors.inkSecondary} />}
                    isRtl={isRtl}
                  />
                ) : null}
              </View>
            ) : (
              <PrimaryButton
                label={t.finishCleaningBtn}
                onPress={() => void handleSafeMarkCleaned(apt)}
                tone="teal"
                disabled={busy}
                icon={<Sparkles size={15} color={colors.white} />}
                isRtl={isRtl}
              />
            )}

            <View style={[styles.unitActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.flex1}>
                <OutlineButton
                  label={t.viewDetails}
                  onPress={() => setDetailAptId(apt.id)}
                  isRtl={isRtl}
                />
              </View>
              <TouchableOpacity
                onPress={() => openEditApartment(apt)}
                style={styles.iconSquareBtn}
              >
                <Edit3 size={16} color={colors.inkSecondary} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    );
  };

  const renderUpcomingCard = (b: Booking) => {
    const daysLeft = getDaysUntilStart(b.startDate, todayStr);
    const isDueToday = daysLeft === 0;
    const linkedApt = apartments.find((a) => a.id === b.apartmentId);
    const countdownLabel = isDueToday
      ? t.advanceBookingDueTodayBadge
      : daysLeft === 1
        ? t.advanceBookingTomorrow
        : lang === 'ar'
          ? `بعد ${daysLeft} ${t.advanceBookingDaysLeft}`
          : `In ${daysLeft}d`;

    return (
      <View key={b.id} style={[styles.advCard, isDueToday && styles.advCardDue]}>
        <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <View style={styles.flex1}>
            <Text style={[styles.advPlaceText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {b.placeName}
            </Text>
            <Text style={[styles.unitTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {b.apartmentName}
            </Text>
            {linkedApt && linkedApt.status !== 'available' ? (
              <Text style={[styles.advLiveNote, { textAlign: isRtl ? 'right' : 'left' }]}>
                {linkedApt.status === 'reserved' ? t.statusReserved : t.statusCleaning} (
                {lang === 'ar' ? 'حالياً' : 'now'})
              </Text>
            ) : null}
          </View>
          <View style={[styles.advBadge, isDueToday && styles.advBadgeDue]}>
            <Text
              style={[
                styles.advBadgeText,
                TABULAR_NUMS,
                isDueToday && styles.advBadgeTextDue,
              ]}
            >
              {countdownLabel}
            </Text>
          </View>
        </View>

        <View style={styles.advMetaBox}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={styles.guestNameText}>{b.guestName || t.guestNotSpecified}</Text>
            <Text style={[styles.priceText, TABULAR_NUMS]}>{formatSAR(b.price, lang)}</Text>
          </View>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            {b.guestPhone ? (
              <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Phone size={12} color={colors.inkMuted} />
                <Text style={[styles.metaTimeText, TABULAR_NUMS]}>{b.guestPhone}</Text>
              </View>
            ) : (
              <View />
            )}
            <Text style={styles.metaTimeText}>{b.platform}</Text>
          </View>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={[styles.advStartLabel, TABULAR_NUMS]}>
              {t.advanceBookingCheckInDate}: {formatRiyadhDate(b.startDate, lang)}
            </Text>
            <Text style={[styles.metaTimeText, TABULAR_NUMS]}>
              {formatRiyadhDateTime(b.endAt, lang, timeFormat)}
            </Text>
          </View>
        </View>

        <View style={[styles.unitActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <View style={styles.flex1}>
            <PrimaryButton
              label={t.advanceBookingActivateBtn}
              onPress={() => void handleSafeActivateUpcoming(b)}
              tone={isDueToday ? 'amber' : 'teal'}
              disabled={busy}
              icon={<CheckCircle2 size={15} color={colors.white} />}
              isRtl={isRtl}
            />
          </View>
          <TouchableOpacity onPress={() => onEditBooking(b)} style={styles.iconSquareBtn}>
            <Edit3 size={16} color={colors.inkSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setConfirmCancelUpcomingTarget(b)}
            style={styles.iconSquareBtn}
          >
            <Trash2 size={16} color={colors.red} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderReservedSplitList = (reservedUnits: Apartment[], showPlaceSubtitle: boolean) => {
    const withDur = reservedUnits.map((apt) => {
      const booking = findActiveBooking(apt);
      const info = booking ? getBookingDurationInfo(booking) : null;
      return { apt, isExtended: Boolean(info?.isMoreThanOneDay) };
    });
    const dailyItems = withDur.filter((x) => !x.isExtended).map((x) => x.apt);
    const extendedItems = withDur.filter((x) => x.isExtended).map((x) => x.apt);

    return (
      <View style={styles.sectionStack}>
        <SegmentedTabs
          value={reservedDurationFilter}
          onChange={setReservedDurationFilter}
          options={[
            { key: 'all', label: `${lang === 'ar' ? 'الكل' : 'All'} (${reservedUnits.length})` },
            { key: 'daily', label: `${t.bookedDailyTab} (${dailyItems.length})` },
            { key: 'extended', label: `${t.bookedExtendedTab} (${extendedItems.length})` },
          ]}
          isRtl={isRtl}
        />

        {reservedDurationFilter !== 'extended' ? (
          <View style={styles.groupBlock}>
            <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={styles.subSectionTitle}>{t.bookedDailyTab}</Text>
              <View style={styles.countBadge}>
                <Text style={[styles.countBadgeText, TABULAR_NUMS]}>{dailyItems.length}</Text>
              </View>
            </View>
            {dailyItems.length === 0 ? (
              <EmptyCard title={t.noDailyBookings} />
            ) : (
              dailyItems.map((apt) => renderApartmentCard(apt, showPlaceSubtitle))
            )}
          </View>
        ) : null}

        {reservedDurationFilter !== 'daily' ? (
          <View style={styles.groupBlock}>
            <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={styles.subSectionTitle}>{t.bookedExtendedTab}</Text>
              <View style={styles.countBadgeExtended}>
                <Text style={[styles.countBadgeExtendedText, TABULAR_NUMS]}>
                  {extendedItems.length}
                </Text>
              </View>
            </View>
            {extendedItems.length === 0 ? (
              <EmptyCard title={t.noExtendedBookings} />
            ) : (
              extendedItems.map((apt) => renderApartmentCard(apt, showPlaceSubtitle))
            )}
          </View>
        ) : null}
      </View>
    );
  };

  const detailPhotos = useMemo(() => {
    if (!detailApartment) return [];
    return galleryPhotos.filter(
      (p) => p.targetType === 'apartment' && p.targetId === detailApartment.id
    );
  }, [galleryPhotos, detailApartment]);

  const detailBookings = useMemo(() => {
    if (!detailApartment) return [];
    return bookings
      .filter((b) => b.apartmentId === detailApartment.id)
      .sort((a, b) => (b.endAt || '').localeCompare(a.endAt || ''));
  }, [bookings, detailApartment]);

  const detailAccounting = useMemo(() => {
    if (!detailApartment) return { rev: 0, exp: 0, net: 0 };
    const rev = bookings
      .filter(
        (b) =>
          b.apartmentId === detailApartment.id &&
          b.status !== 'cancelled' &&
          b.status !== 'upcoming'
      )
      .reduce((s, b) => s + (Number(b.desiredPrice ?? b.price) || 0), 0);
    const exp = expenses
      .filter((e) => e.apartmentId === detailApartment.id)
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { rev, exp, net: rev - exp };
  }, [bookings, expenses, detailApartment]);

  const activeGalleryPhotos = useMemo(() => {
    if (!galleryTarget) return [];
    return galleryPhotos.filter(
      (p) => p.targetType === galleryTarget.type && p.targetId === galleryTarget.id
    );
  }, [galleryPhotos, galleryTarget]);

  const renderGeneralStatusesView = () => {
    const title =
      statusFilter === 'upcoming'
        ? t.advanceBookingsTitle
        : statusFilter === 'reserved'
          ? t.generalReservedTitle
          : statusFilter === 'cleaning'
            ? t.generalCleaningTitle
            : t.generalAvailableTitle;

    const matchingUnits =
      statusFilter === 'upcoming'
        ? []
        : apartments.filter((a) => a.status === statusFilter);

    const grouped =
      statusFilter === 'upcoming' || statusFilter === 'reserved'
        ? []
        : places
            .map((place) => ({
              place,
              units: matchingUnits.filter((a) => a.placeId === place.id),
            }))
            .filter((g) => g.units.length > 0);

    return (
      <View style={styles.sectionStack}>
        <View style={styles.headerCard}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={styles.flex1}>
              <Text style={[styles.sectionHeading, { textAlign: isRtl ? 'right' : 'left' }]}>
                {title}
              </Text>
              <Text style={[styles.mutedDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                {statusFilter === 'upcoming' ? t.advanceBookingsDesc : t.groupedByPlaceNote}
              </Text>
            </View>
            {statusFilter === 'upcoming' && onNewAdvanceBooking ? (
              <TouchableOpacity
                onPress={() => onNewAdvanceBooking()}
                style={[styles.advAddBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <Plus size={14} color={colors.white} />
                <Text style={styles.advAddBtnText}>{t.advanceBookingAddBtn}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <SegmentedTabs
            value={statusFilter}
            onChange={onChangeStatusFilter}
            options={[
              { key: 'available', label: `${t.tabAvailable} (${counts.available})` },
              { key: 'cleaning', label: `${t.tabCleaning} (${counts.cleaning})` },
              { key: 'reserved', label: `${t.tabReserved} (${counts.reserved})` },
              {
                key: 'upcoming',
                label: `${t.tabPreBooking} (${upcomingBookings.length})`,
              },
            ]}
            isRtl={isRtl}
          />
        </View>

        {statusFilter === 'upcoming' ? (
          upcomingBookings.length === 0 ? (
            <EmptyCard
              title={t.advanceBookingNoItems}
              icon={<CalendarClock size={24} color={colors.indigo} />}
              action={
                onNewAdvanceBooking ? (
                  <PrimaryButton
                    label={t.advanceBookingAddBtn}
                    onPress={() => onNewAdvanceBooking()}
                    tone="teal"
                    icon={<Plus size={16} color={colors.white} />}
                    isRtl={isRtl}
                  />
                ) : undefined
              }
            />
          ) : (
            upcomingBookings.map(renderUpcomingCard)
          )
        ) : statusFilter === 'reserved' ? (
          matchingUnits.length === 0 ? (
            <EmptyCard title={t.noUnitsInStatus} />
          ) : (
            renderReservedSplitList(matchingUnits, true)
          )
        ) : grouped.length === 0 ? (
          <EmptyCard title={t.noUnitsInStatus} />
        ) : (
          grouped.map(({ place, units }) => (
            <View key={place.id} style={styles.groupBlock}>
              <View style={[styles.groupHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Building2 size={16} color={colors.accent} />
                  <Text style={styles.groupTitle}>{place.name}</Text>
                </View>
                <Text style={[styles.groupCount, TABULAR_NUMS]}>
                  {units.length} {t.apartmentsCount}
                </Text>
              </View>
              {units.map((u) => renderApartmentCard(u, false))}
            </View>
          ))
        )}
      </View>
    );
  };

  const renderPlaceDetailView = (place: Place) => {
    const allPlaceApts = apartments.filter((a) => a.placeId === place.id);
    const filteredBySearch = allPlaceApts.filter(
      (a) =>
        !searchTerm.trim() ||
        a.name.toLowerCase().includes(searchTerm.trim().toLowerCase())
    );

    const availableApts = filteredBySearch.filter((a) => a.status === 'available');
    const cleaningApts = filteredBySearch.filter((a) => a.status === 'cleaning');
    const reservedApts = filteredBySearch.filter((a) => a.status === 'reserved');
    const placeUpcoming = upcomingBookings.filter((b) => b.placeId === place.id);
    const placeDueUpcoming = placeUpcoming.filter((b) => !b.startDate || b.startDate <= todayStr);

    const rawCounts = {
      available: allPlaceApts.filter((a) => a.status === 'available').length,
      cleaning: allPlaceApts.filter((a) => a.status === 'cleaning').length,
      reserved: allPlaceApts.filter((a) => a.status === 'reserved').length,
      upcoming: placeUpcoming.length,
    };

    const districtTabs: { key: DistrictWorkspaceTab; label: string; badgeTone: string }[] = [
      { key: 'available', label: `${t.tabAvailable} (${rawCounts.available})`, badgeTone: colors.green },
      { key: 'cleaning', label: `${t.tabCleaning} (${rawCounts.cleaning})`, badgeTone: colors.amber },
      { key: 'reserved', label: `${t.tabReserved} (${rawCounts.reserved})`, badgeTone: colors.red },
      { key: 'upcoming', label: `${t.tabPreBooking} (${rawCounts.upcoming})`, badgeTone: colors.indigo },
      { key: 'accounting', label: t.tabAccounting, badgeTone: colors.accent },
    ];

    return (
      <View style={styles.sectionStack}>
        <View style={styles.headerCard}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => {
                setSelectedPlaceId(null);
                setSearchTerm('');
              }}
              style={[styles.backBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
            >
              <BackIcon size={16} color={colors.ink} />
              <Text style={styles.backBtnText}>{t.backToPlaces}</Text>
            </TouchableOpacity>

            <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                onPress={() => openAddApartment(place.id)}
                style={[styles.compactDarkBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <Plus size={14} color={colors.accentBright} />
                <Text style={styles.compactDarkBtnText}>{t.addApartmentCompact}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  setGalleryTarget({
                    type: 'place',
                    id: place.id,
                    title: place.name,
                    coverPhoto: place.coverPhoto,
                  })
                }
                style={styles.iconSquareBtn}
              >
                <ImageIcon size={16} color={colors.accent} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => openEditPlace(place)} style={styles.iconSquareBtn}>
                <Edit3 size={16} color={colors.inkSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={[styles.sectionHeading, { textAlign: isRtl ? 'right' : 'left' }]}>
              {place.name}
            </Text>
            <Text style={[styles.groupCount, TABULAR_NUMS]}>
              {allPlaceApts.length} {t.apartmentsCount}
            </Text>
          </View>

          {/* 5-Tab Horizontal Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[
              styles.districtTabsRow,
              { flexDirection: isRtl ? 'row-reverse' : 'row' },
            ]}
          >
            {districtTabs.map((tab) => {
              const active = districtTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setDistrictTab(tab.key)}
                  style={[
                    styles.districtTabBtn,
                    active && styles.districtTabBtnActive,
                    { flexDirection: isRtl ? 'row-reverse' : 'row' },
                  ]}
                >
                  {tab.key === 'accounting' ? (
                    <PieChart size={13} color={active ? colors.white : tab.badgeTone} />
                  ) : (
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: active ? colors.accentBright : tab.badgeTone },
                      ]}
                    />
                  )}
                  <Text
                    style={[
                      styles.districtTabText,
                      active && styles.districtTabTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {districtTab !== 'upcoming' && districtTab !== 'accounting' ? (
            <View style={styles.searchWrap}>
              <Search size={16} color={colors.inkSubtle} />
              <AppTextInput
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholder={t.searchApartments}
                isRtl={isRtl}
                style={styles.searchInput}
              />
            </View>
          ) : null}
        </View>

        {/* Tab 1: Available */}
        {districtTab === 'available' ? (
          availableApts.length === 0 ? (
            <EmptyCard
              title={t.noApartmentsInPlace}
              action={
                <OutlineButton
                  label={t.addApartmentCompact}
                  onPress={() => openAddApartment(place.id)}
                  tone="teal"
                  icon={<Plus size={15} color={colors.accent} />}
                  isRtl={isRtl}
                />
              }
            />
          ) : (
            availableApts.map((u) => renderApartmentCard(u, false))
          )
        ) : null}

        {/* Tab 2: Needs Cleaning / Prep */}
        {districtTab === 'cleaning' ? (
          cleaningApts.length === 0 ? (
            <EmptyCard title={t.noApartmentsInPlace} />
          ) : (
            cleaningApts.map((u) => renderApartmentCard(u, false))
          )
        ) : null}

        {/* Tab 3: Reserved (<=1 day vs >1 day) */}
        {districtTab === 'reserved' ? (
          reservedApts.length === 0 ? (
            <EmptyCard title={t.noApartmentsInPlace} />
          ) : (
            renderReservedSplitList(reservedApts, false)
          )
        ) : null}

        {/* Tab 4: Pre-Bookings inside District */}
        {districtTab === 'upcoming' ? (
          <View style={styles.sectionStack}>
            <View style={styles.headerCard}>
              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <Text style={[styles.groupTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {t.advanceBookingsTitle} — {place.name}
                  </Text>
                  <Text style={[styles.mutedDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {t.advanceBookingsDesc}
                  </Text>
                </View>
                {onNewAdvanceBooking ? (
                  <TouchableOpacity
                    onPress={() => onNewAdvanceBooking(place.id)}
                    style={[styles.advAddBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                  >
                    <Plus size={14} color={colors.white} />
                    <Text style={styles.advAddBtnText}>{t.advanceBookingAddBtn}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {placeDueUpcoming.length > 0 ? (
              <View style={styles.dueAlertBanner}>
                <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <BellRing size={16} color={colors.amberDark} />
                  <Text style={styles.dueAlertTitle}>
                    {t.advanceBookingDueAlertTitle} ({placeDueUpcoming.length})
                  </Text>
                </View>
              </View>
            ) : null}

            {placeUpcoming.length === 0 ? (
              <EmptyCard
                title={t.advanceBookingNoItems}
                icon={<CalendarClock size={24} color={colors.indigo} />}
              />
            ) : (
              placeUpcoming.map(renderUpcomingCard)
            )}
          </View>
        ) : null}

        {/* Tab 5: District Accounting */}
        {districtTab === 'accounting' ? (
          <AccountingScreen
            lang={lang}
            timeFormat={timeFormat}
            actor={actor}
            places={places}
            apartments={apartments}
            bookings={bookings}
            expenses={expenses}
            lockedPlaceId={place.id}
            embedded
            onEditBooking={onEditBooking}
          />
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {/* Clean Start Success Notice */}
      {cleanStartNotice ? (
        <View style={[styles.successBanner, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <CheckCircle2 size={16} color={colors.greenDark} />
          <Text style={[styles.successBannerText, { textAlign: isRtl ? 'right' : 'left' }]}>
            {cleanStartNotice}
          </Text>
          <TouchableOpacity onPress={() => setCleanStartNotice(null)}>
            <X size={16} color={colors.greenDark} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Clean Start Banner when legacy operational data exists */}
      {mode === 'places' && !selectedPlace && hasOperationalData && !cleanStartDismissed ? (
        <View style={styles.cleanStartBanner}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={[styles.cleanStartTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.cleanStartTitle}
            </Text>
            <TouchableOpacity onPress={() => setCleanStartDismissed(true)}>
              <X size={16} color={colors.inkMuted} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.mutedDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.cleanStartBannerDesc}
          </Text>
          <OutlineButton
            label={t.cleanStartBtn}
            onPress={() => setConfirmCleanStartOpen(true)}
            tone="danger"
            icon={<Trash2 size={14} color={colors.redDark} />}
            isRtl={isRtl}
          />
        </View>
      ) : null}

      {/* Due-Today Advance Booking Alert Banner */}
      {mode === 'places' && !selectedPlace && dueTodayUpcoming.length > 0 ? (
        <View style={styles.dueAlertBanner}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={[styles.rowStart, { flex: 1, flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <BellRing size={18} color={colors.amberDark} />
              <View style={styles.flex1}>
                <Text style={[styles.dueAlertTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {t.advanceBookingDueAlertTitle} ({dueTodayUpcoming.length})
                </Text>
                <Text style={[styles.dueAlertDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {t.advanceBookingDueAlertDesc}
                </Text>
              </View>
            </View>
          </View>
          {dueTodayUpcoming.map((b) => (
            <View
              key={b.id}
              style={[styles.dueAlertRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
            >
              <View style={styles.flex1}>
                <Text style={[styles.guestNameText, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {b.placeName} · {b.apartmentName}
                </Text>
                <Text style={[styles.metaTimeText, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {b.guestName || t.guestNotSpecified} · {formatSAR(b.price, lang)}
                </Text>
              </View>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void handleSafeActivateUpcoming(b)}
                style={styles.dueActivateBtn}
              >
                <Text style={styles.dueActivateBtnText}>{t.advanceBookingActivateBtn}</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      {mode === 'statuses' ? (
        renderGeneralStatusesView()
      ) : selectedPlace ? (
        renderPlaceDetailView(selectedPlace)
      ) : (
        <View style={styles.sectionStack}>
          {/* Concise 4-stat summary strip */}
          <View style={styles.kpiRow4}>
            <TouchableOpacity
              onPress={() => onOpenStatusesMode('available')}
              style={[styles.kpiMiniCard, { backgroundColor: colors.greenBg, borderColor: colors.greenBorder }]}
            >
              <Text style={[styles.kpiLabel, { color: colors.greenDark }]}>{t.availableCount}</Text>
              <Text style={[styles.kpiValue, TABULAR_NUMS, { color: colors.greenDark }]}>
                {counts.available}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onOpenStatusesMode('cleaning')}
              style={[styles.kpiMiniCard, { backgroundColor: colors.amberBg, borderColor: colors.amberBorder }]}
            >
              <Text style={[styles.kpiLabel, { color: colors.amberDark }]}>{t.cleaningCount}</Text>
              <Text style={[styles.kpiValue, TABULAR_NUMS, { color: colors.amberDark }]}>
                {counts.cleaning}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onOpenStatusesMode('reserved')}
              style={[styles.kpiMiniCard, { backgroundColor: colors.redBg, borderColor: colors.redBorder }]}
            >
              <Text style={[styles.kpiLabel, { color: colors.redDark }]}>{t.reservedCount}</Text>
              <Text style={[styles.kpiValue, TABULAR_NUMS, { color: colors.redDark }]}>
                {counts.reserved}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onOpenStatusesMode('upcoming')}
              style={[styles.kpiMiniCard, { backgroundColor: colors.indigoBg, borderColor: colors.indigoBorder }]}
            >
              <Text style={[styles.kpiLabel, { color: colors.indigoDark }]}>{t.tabPreBooking}</Text>
              <Text style={[styles.kpiValue, TABULAR_NUMS, { color: colors.indigoDark }]}>
                {upcomingBookings.length}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Compact Top Action Row: Districts title + compact Add Apartment & Add District buttons */}
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={styles.sectionHeading}>{t.placesTitle}</Text>
            <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                onPress={() => openAddApartment()}
                style={[styles.compactDarkBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <Plus size={14} color={colors.accentBright} />
                <Text style={styles.compactDarkBtnText}>{t.addApartmentCompact}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={openAddPlace}
                style={[styles.compactOutlineBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <Plus size={14} color={colors.ink} />
                <Text style={styles.compactOutlineBtnText}>{t.addDistrictCompact}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {places.length === 0 ? (
            <EmptyCard
              title={t.noPlacesTitle}
              description={t.noPlacesDesc}
              icon={<Layers size={24} color={colors.accent} />}
              action={
                <PrimaryButton
                  label={t.addPlace}
                  onPress={openAddPlace}
                  tone="teal"
                  icon={<Plus size={16} color={colors.white} />}
                  isRtl={isRtl}
                />
              }
            />
          ) : (
            places.map((place) => {
              const units = apartments.filter((a) => a.placeId === place.id);
              const av = units.filter((a) => a.status === 'available').length;
              const c = units.filter((a) => a.status === 'cleaning').length;
              const r = units.filter((a) => a.status === 'reserved').length;
              const upc = upcomingBookings.filter((b) => b.placeId === place.id).length;

              return (
                <View key={place.id} style={styles.placeCard}>
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedPlaceId(place.id);
                      setDistrictTab('available');
                    }}
                  >
                    {place.coverPhoto ? (
                      <Image source={{ uri: place.coverPhoto }} style={styles.placeCover} />
                    ) : (
                      <View style={styles.placeCoverPlaceholder}>
                        <Building2 size={30} color={colors.inkSubtle} />
                      </View>
                    )}
                    <View style={styles.placeBody}>
                      <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                        <Text style={styles.placeTitle}>{place.name}</Text>
                        <Text style={[styles.groupCount, TABULAR_NUMS]}>
                          {units.length} {t.apartmentsCount}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.placeMetricsRow,
                          { flexDirection: isRtl ? 'row-reverse' : 'row' },
                        ]}
                      >
                        <View style={[styles.miniStat, { backgroundColor: colors.greenBg }]}>
                          <Text style={[styles.miniStatText, TABULAR_NUMS, { color: colors.greenDark }]}>
                            {t.tabAvailable}: {av}
                          </Text>
                        </View>
                        <View style={[styles.miniStat, { backgroundColor: colors.amberBg }]}>
                          <Text style={[styles.miniStatText, TABULAR_NUMS, { color: colors.amberDark }]}>
                            {t.tabCleaning}: {c}
                          </Text>
                        </View>
                        <View style={[styles.miniStat, { backgroundColor: colors.redBg }]}>
                          <Text style={[styles.miniStatText, TABULAR_NUMS, { color: colors.redDark }]}>
                            {t.tabReserved}: {r}
                          </Text>
                        </View>
                        {upc > 0 ? (
                          <View style={[styles.miniStat, { backgroundColor: colors.indigoBg }]}>
                            <Text style={[styles.miniStatText, TABULAR_NUMS, { color: colors.indigoDark }]}>
                              {t.tabPreBooking}: {upc}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </TouchableOpacity>
                  <View style={[styles.placeFooter, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <TouchableOpacity
                      onPress={() => {
                        setSelectedPlaceId(place.id);
                        setDistrictTab('available');
                      }}
                    >
                      <Text style={styles.placeOpenLink}>{t.viewDetails}</Text>
                    </TouchableOpacity>
                    <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <TouchableOpacity
                        onPress={() =>
                          setGalleryTarget({
                            type: 'place',
                            id: place.id,
                            title: place.name,
                            coverPhoto: place.coverPhoto,
                          })
                        }
                        style={styles.iconSquareBtn}
                      >
                        <ImageIcon size={16} color={colors.inkSecondary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openEditPlace(place)}
                        style={styles.iconSquareBtn}
                      >
                        <Edit3 size={16} color={colors.inkSecondary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setConfirmDeletePlace(place)}
                        style={styles.iconSquareBtn}
                      >
                        <Trash2 size={16} color={colors.red} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Add/Edit Place Sheet */}
      <SheetModal
        visible={placeSheetOpen}
        onClose={() => setPlaceSheetOpen(false)}
        title={editingPlace ? t.editPlace : t.addPlace}
        isRtl={isRtl}
      >
        {errMsg ? <Text style={styles.errInline}>{errMsg}</Text> : null}
        <View>
          <FieldLabel text={`${t.placeNameLabel} *`} isRtl={isRtl} />
          <AppTextInput
            value={placeNameInput}
            onChangeText={setPlaceNameInput}
            placeholder={t.placeNamePlaceholder}
            isRtl={isRtl}
          />
        </View>

        <FieldLabel text={t.mainPhoto} isRtl={isRtl} />
        {typeof placeCoverInput === 'string' ? (
          <View style={styles.previewWrap}>
            <Image source={{ uri: placeCoverInput }} style={styles.previewImg} />
            <OutlineButton
              label={t.removeCoverPhoto}
              onPress={() => setPlaceCoverInput(null)}
              tone="danger"
              isRtl={isRtl}
            />
          </View>
        ) : null}

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.addFromGallery}
              onPress={() => void handlePickCover('library', (u) => setPlaceCoverInput(u))}
              icon={<ImageIcon size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.takePhoto}
              onPress={() => void handlePickCover('camera', (u) => setPlaceCoverInput(u))}
              icon={<Camera size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
        </View>

        <PrimaryButton
          label={busy ? t.saving : t.save}
          onPress={() => void handleSavePlace()}
          loading={busy}
          disabled={!placeNameInput.trim()}
          isRtl={isRtl}
        />
      </SheetModal>

      {/* Add/Edit Apartment Pop-up */}
      <SheetModal
        visible={aptSheetOpen}
        onClose={() => setAptSheetOpen(false)}
        title={editingApt ? t.editApartment : t.addApartment}
        isRtl={isRtl}
      >
        {errMsg ? <Text style={styles.errInline}>{errMsg}</Text> : null}

        <View>
          <FieldLabel text={`${t.placeField} *`} isRtl={isRtl} />
          <View style={styles.chipWrap}>
            {places.map((p) => {
              const active = p.id === aptPlaceIdInput;
              return (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => setAptPlaceIdInput(p.id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View>
          <FieldLabel text={`${t.apartmentNameLabel} *`} isRtl={isRtl} />
          <AppTextInput
            value={aptNameInput}
            onChangeText={setAptNameInput}
            placeholder={t.apartmentNamePlaceholder}
            isRtl={isRtl}
          />
        </View>

        {editingApt ? (
          <View style={styles.manualBox}>
            <FieldLabel text={t.apartmentStatusField} isRtl={isRtl} />
            <SegmentedTabs
              value={aptStatusInput}
              onChange={setAptStatusInput}
              options={[
                { key: 'available', label: t.statusAvailable },
                { key: 'reserved', label: t.statusReserved },
                { key: 'cleaning', label: t.statusCleaning },
              ]}
              isRtl={isRtl}
            />

            {aptStatusInput !== 'available' ? (
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <FieldLabel text={t.endDateLabel} isRtl={isRtl} />
                  <AppTextInput value={aptDateInput} onChangeText={setAptDateInput} forceLtr />
                </View>
                <View style={{ width: 64 }}>
                  <FieldLabel text={t.endHourLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={aptHourInput}
                    onChangeText={(v) => setAptHourInput(normalizeIntegerInput(v))}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
                <View style={{ width: 64 }}>
                  <FieldLabel text={t.endMinuteLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={aptMinInput}
                    onChangeText={(v) => setAptMinInput(normalizeIntegerInput(v))}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <FieldLabel text={t.mainPhoto} isRtl={isRtl} />
        {typeof aptCoverInput === 'string' ? (
          <View style={styles.previewWrap}>
            <Image source={{ uri: aptCoverInput }} style={styles.previewImg} />
            <OutlineButton
              label={t.removeCoverPhoto}
              onPress={() => setAptCoverInput(null)}
              tone="danger"
              isRtl={isRtl}
            />
          </View>
        ) : null}

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.addFromGallery}
              onPress={() => void handlePickCover('library', (u) => setAptCoverInput(u))}
              icon={<ImageIcon size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.takePhoto}
              onPress={() => void handlePickCover('camera', (u) => setAptCoverInput(u))}
              icon={<Camera size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
        </View>

        <PrimaryButton
          label={busy ? t.saving : t.save}
          onPress={() => void handleSaveApartment()}
          loading={busy}
          disabled={!aptNameInput.trim()}
          isRtl={isRtl}
        />

        {editingApt ? (
          <OutlineButton
            label={t.deleteApartment}
            onPress={() => {
              setAptSheetOpen(false);
              setConfirmDeleteApt(editingApt);
            }}
            tone="danger"
            icon={<Trash2 size={15} color={colors.redDark} />}
            isRtl={isRtl}
          />
        ) : null}
      </SheetModal>

      {/* Apartment Detail Sheet */}
      <SheetModal
        visible={detailApartment !== null}
        onClose={() => setDetailAptId(null)}
        title={detailApartment?.name || ''}
        subtitle={detailApartment?.placeName}
        isRtl={isRtl}
      >
        {detailApartment ? (
          <View style={styles.sectionStack}>
            {detailApartment.coverPhoto ? (
              <TouchableOpacity
                onPress={() => setLightboxUrl(detailApartment.coverPhoto || null)}
              >
                <Image source={{ uri: detailApartment.coverPhoto }} style={styles.detailCover} />
              </TouchableOpacity>
            ) : null}

            <View style={styles.twoCol}>
              <View style={styles.flex1}>
                <OutlineButton
                  label={`${t.photosGallery} (${detailPhotos.length})`}
                  onPress={() =>
                    setGalleryTarget({
                      type: 'apartment',
                      id: detailApartment.id,
                      title: detailApartment.name,
                      coverPhoto: detailApartment.coverPhoto,
                    })
                  }
                  icon={<ImageIcon size={15} color={colors.accent} />}
                  isRtl={isRtl}
                />
              </View>
              <View style={styles.flex1}>
                <OutlineButton
                  label={t.editApartment}
                  onPress={() => {
                    const target = detailApartment;
                    setDetailAptId(null);
                    openEditApartment(target);
                  }}
                  icon={<Edit3 size={15} color={colors.inkSecondary} />}
                  isRtl={isRtl}
                />
              </View>
            </View>

            <View style={styles.kpiRow3}>
              <View style={styles.miniMetricCard}>
                <Text style={styles.miniMetricLabel}>{t.totalRevenue}</Text>
                <Text style={[styles.miniMetricVal, TABULAR_NUMS, { color: colors.accent }]}>
                  {formatSAR(detailAccounting.rev, lang)}
                </Text>
              </View>
              <View style={styles.miniMetricCard}>
                <Text style={styles.miniMetricLabel}>{t.totalExpenses}</Text>
                <Text style={[styles.miniMetricVal, TABULAR_NUMS, { color: colors.redDark }]}>
                  {formatSAR(detailAccounting.exp, lang)}
                </Text>
              </View>
              <View style={styles.miniMetricCard}>
                <Text style={styles.miniMetricLabel}>{t.netProfitLabel}</Text>
                <Text style={[styles.miniMetricVal, TABULAR_NUMS, { color: colors.ink }]}>
                  {formatSAR(detailAccounting.net, lang)}
                </Text>
              </View>
            </View>

            <Text style={[styles.groupTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.apartmentBookingsHistory} ({detailBookings.length})
            </Text>

            {detailBookings.length === 0 ? (
              <Text style={[styles.mutedDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.noBookingsYet}
              </Text>
            ) : (
              detailBookings.slice(0, 12).map((b) => (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => {
                    setDetailAptId(null);
                    onEditBooking(b);
                  }}
                  style={styles.historyRow}
                >
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Text style={styles.historyGuest}>{b.guestName || t.guestNotSpecified}</Text>
                    <Text style={[styles.priceText, TABULAR_NUMS]}>{formatSAR(b.price, lang)}</Text>
                  </View>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    {b.guestPhone ? (
                      <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                        <Phone size={12} color={colors.inkMuted} />
                        <Text style={[styles.mutedDesc, TABULAR_NUMS]}>
                          {b.guestPhone} · {b.platform}
                        </Text>
                      </View>
                    ) : (
                      <Text style={[styles.mutedDesc, TABULAR_NUMS]}>{b.platform}</Text>
                    )}
                    <Text style={[styles.mutedDesc, TABULAR_NUMS]}>
                      {formatRiyadhDateTime(b.endAt, lang, timeFormat)}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        ) : null}
      </SheetModal>

      {/* Gallery Sheet */}
      <SheetModal
        visible={galleryTarget !== null}
        onClose={() => setGalleryTarget(null)}
        title={t.photosGallery}
        subtitle={galleryTarget?.title}
        isRtl={isRtl}
      >
        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <PrimaryButton
              label={t.addFromGallery}
              onPress={() => void handleUploadGallery('library')}
              loading={busy}
              tone="teal"
              icon={<ImageIcon size={15} color={colors.white} />}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <PrimaryButton
              label={t.takePhoto}
              onPress={() => void handleUploadGallery('camera')}
              loading={busy}
              tone="dark"
              icon={<Camera size={15} color={colors.accentBright} />}
              isRtl={isRtl}
            />
          </View>
        </View>

        {activeGalleryPhotos.length === 0 ? (
          <EmptyCard title={t.noPhotosYet} />
        ) : (
          <View style={styles.galleryGrid}>
            {activeGalleryPhotos.map((p) => (
              <View key={p.id} style={styles.galleryItem}>
                <TouchableOpacity onPress={() => setLightboxUrl(p.dataUrl)}>
                  <Image source={{ uri: p.dataUrl }} style={styles.galleryThumb} />
                </TouchableOpacity>
                <View
                  style={[
                    styles.rowBetween,
                    { flexDirection: isRtl ? 'row-reverse' : 'row', padding: 8 },
                  ]}
                >
                  <TouchableOpacity
                    onPress={() =>
                      galleryTarget &&
                      void setTargetCoverPhoto(
                        actor,
                        galleryTarget.type,
                        galleryTarget.id,
                        p.dataUrl
                      )
                    }
                    style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                  >
                    <Star size={14} color={colors.accent} />
                    <Text style={styles.setMainText}>{t.setAsMainPhoto}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setConfirmDeletePhoto(p)}>
                    <Trash2 size={15} color={colors.red} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}
      </SheetModal>

      {/* Lightbox Modal */}
      <Modal
        visible={lightboxUrl !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxUrl(null)}
      >
        <View style={styles.lightboxRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setLightboxUrl(null)} />
          {lightboxUrl ? (
            <Image source={{ uri: lightboxUrl }} style={styles.lightboxImg} resizeMode="contain" />
          ) : null}
          <TouchableOpacity onPress={() => setLightboxUrl(null)} style={styles.lightboxClose}>
            <X size={24} color={colors.white} />
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Confirm Delete Place */}
      <ConfirmSheet
        visible={confirmDeletePlace !== null}
        title={t.confirmDeleteTitle}
        message={t.confirmDeletePlace}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeletePlace(null)}
        onConfirm={async () => {
          if (!confirmDeletePlace) return;
          setBusy(true);
          try {
            await deletePlaceCascade(actor, confirmDeletePlace, apartments, galleryPhotos);
            if (selectedPlaceId === confirmDeletePlace.id) setSelectedPlaceId(null);
            setConfirmDeletePlace(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Delete Apartment */}
      <ConfirmSheet
        visible={confirmDeleteApt !== null}
        title={t.confirmDeleteTitle}
        message={t.confirmDeleteApartment}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeleteApt(null)}
        onConfirm={async () => {
          if (!confirmDeleteApt) return;
          setBusy(true);
          try {
            await deleteApartment(actor, confirmDeleteApt, galleryPhotos);
            if (detailAptId === confirmDeleteApt.id) setDetailAptId(null);
            setConfirmDeleteApt(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Delete Photo */}
      <ConfirmSheet
        visible={confirmDeletePhoto !== null}
        title={t.confirmDeleteTitle}
        message={t.deletePhoto}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeletePhoto(null)}
        onConfirm={async () => {
          if (!confirmDeletePhoto) return;
          setBusy(true);
          try {
            await deleteGalleryPhoto(confirmDeletePhoto.id);
            setConfirmDeletePhoto(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Checkout to Needs Prep */}
      <ConfirmSheet
        visible={confirmCheckoutTarget !== null}
        title={t.checkoutToCleaningBtn}
        message={t.confirmCheckoutMsg}
        confirmLabel={t.checkoutToCleaningBtn}
        cancelLabel={t.cancel}
        destructive={false}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmCheckoutTarget(null)}
        onConfirm={async () => {
          if (!confirmCheckoutTarget) return;
          setBusy(true);
          try {
            if (confirmCheckoutTarget.booking) {
              await endBookingEarly(actor, confirmCheckoutTarget.booking);
            } else {
              await updateApartment(actor, confirmCheckoutTarget.apt, {
                name: confirmCheckoutTarget.apt.name,
                coverPhoto: undefined,
                status: 'cleaning',
                cleaningRequiredAt: new Date().toISOString(),
              });
            }
            setConfirmCheckoutTarget(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Cancel Pre-Booking */}
      <ConfirmSheet
        visible={confirmCancelUpcomingTarget !== null}
        title={t.cancelBookingBtn}
        message={t.confirmCancelBookingMsg}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmCancelUpcomingTarget(null)}
        onConfirm={async () => {
          if (!confirmCancelUpcomingTarget) return;
          setBusy(true);
          try {
            await cancelBooking(actor, confirmCancelUpcomingTarget);
            setConfirmCancelUpcomingTarget(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Clean Start Wipe */}
      <ConfirmSheet
        visible={confirmCleanStartOpen}
        title={t.cleanStartTitle}
        message={t.confirmCleanStartMsg}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmCleanStartOpen(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await wipeOperationalDataKeepProperties(actor);
            setConfirmCleanStartOpen(false);
            setCleanStartDismissed(true);
            setCleanStartNotice(t.cleanStartSuccess);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: {
      gap: 14,
    },
    flex1: {
      flex: 1,
    },
    sectionStack: {
      gap: 12,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    rowStart: {
      alignItems: 'center',
      gap: 6,
    },
    twoCol: {
      flexDirection: 'row',
      gap: 10,
    },
    kpiRow4: {
      flexDirection: 'row',
      gap: 8,
    },
    kpiMiniCard: {
      flex: 1,
      borderWidth: 1,
      borderRadius: 12,
      padding: 10,
      gap: 4,
      alignItems: 'center',
    },
    kpiLabel: {
      fontSize: 10,
      fontWeight: '700',
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
      color: c.ink,
    },
    compactDarkBtn: {
      backgroundColor: c.primary,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
      alignItems: 'center',
      gap: 5,
    },
    compactDarkBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.white,
    },
    compactOutlineBtn: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
      alignItems: 'center',
      gap: 5,
    },
    compactOutlineBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    cleanStartBanner: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 16,
      padding: 14,
      gap: 8,
    },
    cleanStartTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: c.ink,
    },
    successBanner: {
      backgroundColor: c.greenBg,
      borderWidth: 1,
      borderColor: c.greenBorder,
      borderRadius: 14,
      padding: 12,
      alignItems: 'center',
      gap: 8,
    },
    successBannerText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      color: c.greenDark,
    },
    districtTabsRow: {
      gap: 8,
      paddingVertical: 2,
    },
    districtTabBtn: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      alignItems: 'center',
      gap: 6,
    },
    districtTabBtnActive: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    districtTabText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    districtTabTextActive: {
      color: c.white,
    },
    sectionHeading: {
      fontSize: 17,
      fontWeight: '800',
      color: c.ink,
    },
    subSectionTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: c.ink,
    },
    countBadge: {
      backgroundColor: c.surfaceAlt,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    countBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    countBadgeExtended: {
      backgroundColor: c.indigoBg,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    countBadgeExtendedText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.indigoDark,
    },
    placeCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      overflow: 'hidden',
    },
    placeCover: {
      width: '100%',
      height: 128,
    },
    placeCoverPlaceholder: {
      width: '100%',
      height: 92,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    placeBody: {
      padding: 14,
      gap: 10,
    },
    placeTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: c.ink,
    },
    placeMetricsRow: {
      flexWrap: 'wrap',
      gap: 6,
    },
    miniStat: {
      flexGrow: 1,
      borderRadius: 8,
      paddingVertical: 6,
      paddingHorizontal: 8,
      alignItems: 'center',
    },
    miniStatText: {
      fontSize: 11,
      fontWeight: '700',
    },
    placeFooter: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: c.surfaceAlt,
      backgroundColor: c.bg,
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    placeOpenLink: {
      fontSize: 13,
      fontWeight: '700',
      color: c.accent,
    },
    iconSquareBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 14,
      gap: 10,
    },
    mutedDesc: {
      fontSize: 12,
      color: c.inkMuted,
      lineHeight: 18,
    },
    backBtn: {
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: c.bg,
    },
    backBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    groupCount: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkMuted,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.bg,
      paddingHorizontal: 12,
    },
    searchInput: {
      flex: 1,
      borderWidth: 0,
      backgroundColor: 'transparent',
      paddingHorizontal: 0,
    },
    groupBlock: {
      gap: 10,
    },
    groupHeader: {
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    groupTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: c.ink,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    unitCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      overflow: 'hidden',
    },
    unitCover: {
      width: '100%',
      height: 120,
    },
    unitCoverPlaceholder: {
      width: '100%',
      height: 84,
      backgroundColor: c.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unitBody: {
      padding: 14,
      gap: 10,
    },
    unitTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: c.ink,
    },
    unitPlace: {
      fontSize: 12,
      color: c.inkMuted,
      marginTop: 2,
    },
    reservedBox: {
      backgroundColor: c.redBg,
      borderWidth: 1,
      borderColor: c.redBorder,
      borderRadius: 12,
      padding: 10,
      gap: 6,
    },
    guestNameText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.ink,
    },
    priceText: {
      fontSize: 13,
      fontWeight: '800',
      color: c.accent,
    },
    extendedMetaStack: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.redBorder,
      borderRadius: 10,
      paddingHorizontal: 9,
      paddingVertical: 8,
      gap: 5,
    },
    extendedMetaFooter: {
      borderTopWidth: 1,
      borderTopColor: c.redBorder,
      paddingTop: 5,
      marginTop: 2,
    },
    extendedMetaLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: c.inkMuted,
    },
    extendedMetaVal: {
      fontSize: 11,
      fontWeight: '800',
      color: c.ink,
      flexShrink: 1,
    },
    remainingText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    metaTimeText: {
      fontSize: 11,
      color: c.inkMuted,
    },
    cleaningBox: {
      backgroundColor: c.amberBg,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 10,
      padding: 9,
    },
    cleaningText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.amberDark,
    },
    unitFooterCol: {
      gap: 8,
    },
    unitActions: {
      alignItems: 'center',
      gap: 8,
    },
    upcomingTagBox: {
      backgroundColor: c.indigoBg,
      borderWidth: 1,
      borderColor: c.indigoBorder,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 7,
      alignItems: 'center',
      gap: 6,
    },
    upcomingTagBoxDue: {
      backgroundColor: c.amberBg,
      borderColor: c.amberBorder,
    },
    upcomingTagText: {
      flex: 1,
      fontSize: 11,
      fontWeight: '700',
      color: c.indigoDark,
    },
    dueAlertBanner: {
      backgroundColor: c.amberBg,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 16,
      padding: 14,
      gap: 10,
    },
    dueAlertTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: c.amberDark,
    },
    dueAlertDesc: {
      fontSize: 12,
      color: c.amberDark,
      marginTop: 2,
    },
    dueAlertRow: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 12,
      padding: 10,
      alignItems: 'center',
      gap: 10,
    },
    dueActivateBtn: {
      backgroundColor: c.amber,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    dueActivateBtnText: {
      fontSize: 12,
      fontWeight: '800',
      color: c.white,
    },
    advAddBtn: {
      backgroundColor: c.indigo,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
      alignItems: 'center',
      gap: 4,
    },
    advAddBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.white,
    },
    advCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.indigoBorder,
      borderRadius: 18,
      padding: 14,
      gap: 10,
    },
    advCardDue: {
      borderColor: c.amberBorder,
      backgroundColor: c.amberBg,
    },
    advPlaceText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.indigo,
    },
    advLiveNote: {
      fontSize: 11,
      fontWeight: '600',
      color: c.amberDark,
      marginTop: 2,
    },
    advBadge: {
      backgroundColor: c.indigoBg,
      borderWidth: 1,
      borderColor: c.indigoBorder,
      borderRadius: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    advBadgeDue: {
      backgroundColor: c.amberBg,
      borderColor: c.amberBorder,
    },
    advBadgeText: {
      fontSize: 11,
      fontWeight: '800',
      color: c.indigoDark,
    },
    advBadgeTextDue: {
      color: c.amberDark,
    },
    advMetaBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 10,
      gap: 6,
    },
    advStartLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: c.indigoDark,
    },
    previewWrap: {
      gap: 8,
    },
    previewImg: {
      width: '100%',
      height: 150,
      borderRadius: 12,
    },
    manualBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      gap: 10,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: c.surface,
    },
    chipActive: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    chipText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
    },
    chipTextActive: {
      color: c.white,
    },
    errInline: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    detailCover: {
      width: '100%',
      height: 180,
      borderRadius: 14,
    },
    kpiRow3: {
      flexDirection: 'row',
      gap: 8,
    },
    miniMetricCard: {
      flex: 1,
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 10,
      gap: 4,
    },
    miniMetricLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: c.inkMuted,
    },
    miniMetricVal: {
      fontSize: 13,
      fontWeight: '800',
    },
    historyRow: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 10,
      gap: 6,
    },
    historyGuest: {
      fontSize: 13,
      fontWeight: '700',
      color: c.ink,
    },
    galleryGrid: {
      gap: 10,
    },
    galleryItem: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      overflow: 'hidden',
      backgroundColor: c.surface,
    },
    galleryThumb: {
      width: '100%',
      height: 160,
    },
    setMainText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
    },
    lightboxRoot: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.92)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    lightboxImg: {
      width: '94%',
      height: '80%',
    },
    lightboxClose: {
      position: 'absolute',
      top: 48,
      right: 20,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(255,255,255,0.16)',
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
