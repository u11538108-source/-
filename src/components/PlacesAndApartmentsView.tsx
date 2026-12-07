import React, { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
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
import { compressImageFile } from '../utils/imageCompress';
import {
  buildRiyadhIso,
  extractRiyadhDateHourMinute,
  formatRiyadhDate,
  formatRiyadhDateTime,
  formatSAR,
  getBookingDurationInfo,
  getRemainingTime,
  getRiyadhTodayDateStr,
} from '../utils/riyadhTime';
import { AccountingView } from './AccountingView';
import { BottomSheet } from './BottomSheet';

type DistrictWorkspaceTab = 'available' | 'cleaning' | 'reserved' | 'upcoming' | 'accounting';
type ReservedDurationFilter = 'all' | 'daily' | 'extended';

function getDaysUntilStart(startDate: string | undefined, todayStr: string): number {
  if (!startDate || startDate <= todayStr) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  if (!sy || !sm || !sd || !ty || !tm || !td) return 0;
  return Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

interface PlacesAndApartmentsViewProps {
  mode: 'places' | 'statuses';
  statusFilter: StatusFilterMode;
  onChangeStatusFilter: (status: StatusFilterMode) => void;
  onOpenStatusesMode: (status: StatusFilterMode) => void;
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  galleryPhotos: GalleryPhoto[];
  bookings: Booking[];
  expenses: Expense[];
  notificationsCount?: number;
  onBookApartment: (apartment: Apartment) => void;
  onBookAdvanceForApartment?: (apartment: Apartment) => void;
  onNewAdvanceBooking?: (placeId?: string) => void;
  onEditBooking: (booking: Booking) => void;
}

export const PlacesAndApartmentsView: React.FC<PlacesAndApartmentsViewProps> = ({
  mode,
  statusFilter,
  onChangeStatusFilter,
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
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const ForwardIcon = lang === 'ar' ? ArrowLeft : ArrowRight;

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [districtTab, setDistrictTab] = useState<DistrictWorkspaceTab>('available');
  const [reservedDurationFilter, setReservedDurationFilter] =
    useState<ReservedDurationFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [tick, setTick] = useState(0);

  // Clean start banner & feedback
  const [cleanStartDismissed, setCleanStartDismissed] = useState(false);
  const [confirmCleanStartOpen, setConfirmCleanStartOpen] = useState(false);
  const [cleanStartNotice, setCleanStartNotice] = useState<string | null>(null);

  // Place Add/Edit Sheet
  const [placeSheetOpen, setPlaceSheetOpen] = useState(false);
  const [editingPlace, setEditingPlace] = useState<Place | null>(null);
  const [placeNameInput, setPlaceNameInput] = useState('');
  const [placeCoverInput, setPlaceCoverInput] = useState<string | null | undefined>(undefined);
  const [confirmDeletePlace, setConfirmDeletePlace] = useState<Place | null>(null);

  // Apartment Add/Edit Sheet
  const [aptSheetOpen, setAptSheetOpen] = useState(false);
  const [editingApt, setEditingApt] = useState<Apartment | null>(null);
  const [aptNameInput, setAptNameInput] = useState('');
  const [aptPlaceIdInput, setAptPlaceIdInput] = useState('');
  const [aptStatusInput, setAptStatusInput] = useState<ApartmentStatus>('available');
  const [aptEndDateInput, setAptEndDateInput] = useState(getRiyadhTodayDateStr());
  const [aptEndTimeInput, setAptEndTimeInput] = useState('12:00');
  const [aptCleanDateInput, setAptCleanDateInput] = useState(getRiyadhTodayDateStr());
  const [aptCleanTimeInput, setAptCleanTimeInput] = useState('12:00');
  const [aptCoverInput, setAptCoverInput] = useState<string | null | undefined>(undefined);
  const [confirmDeleteApt, setConfirmDeleteApt] = useState<Apartment | null>(null);

  // Destructive Action Confirmations
  const [confirmCheckoutTarget, setConfirmCheckoutTarget] = useState<{
    apt: Apartment;
    booking?: Booking;
  } | null>(null);
  const [confirmCancelUpcomingTarget, setConfirmCancelUpcomingTarget] = useState<Booking | null>(
    null
  );
  const [confirmDeletePhoto, setConfirmDeletePhoto] = useState<GalleryPhoto | null>(null);

  // Detail & Gallery Sheets
  const [detailAptId, setDetailAptId] = useState<string | null>(null);
  const [galleryTarget, setGalleryTarget] = useState<{
    type: 'place' | 'apartment';
    id: string;
    title: string;
    coverPhoto?: string;
  } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const placeCoverRef = useRef<HTMLInputElement>(null);
  const aptCoverRef = useRef<HTMLInputElement>(null);
  const galleryFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((v) => v + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedPlace = useMemo(
    () => places.find((p) => p.id === selectedPlaceId) || null,
    [places, selectedPlaceId]
  );

  const detailApartment = useMemo(
    () => apartments.find((a) => a.id === detailAptId) || null,
    [apartments, detailAptId]
  );

  useEffect(() => {
    if (detailAptId && !detailApartment) {
      setDetailAptId(null);
    }
  }, [detailAptId, detailApartment]);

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

  const hasOperationalData =
    bookings.length > 0 || expenses.length > 0 || notificationsCount > 0;

  const findActiveBooking = (apt: Apartment): Booking | undefined => {
    if (apt.currentBookingId) {
      const match = bookings.find((b) => b.id === apt.currentBookingId);
      if (match) return match;
    }
    return bookings.find((b) => b.apartmentId === apt.id && b.status === 'active');
  };

  const getReservedMeta = (apt: Apartment) => {
    const activeBooking = findActiveBooking(apt);
    const info = getBookingDurationInfo({
      startDate: activeBooking?.startDate,
      endAt: activeBooking?.endAt || apt.bookingEndAt || new Date().toISOString(),
      createdAt: activeBooking?.createdAt,
    });
    return { activeBooking, info };
  };

  // --- Place Actions ---
  const openAddPlace = () => {
    setEditingPlace(null);
    setPlaceNameInput('');
    setPlaceCoverInput(undefined);
    setActionError(null);
    setPlaceSheetOpen(true);
  };

  const openEditPlace = (place: Place) => {
    setEditingPlace(place);
    setPlaceNameInput(place.name);
    setPlaceCoverInput(place.coverPhoto);
    setActionError(null);
    setPlaceSheetOpen(true);
  };

  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeNameInput.trim()) return;
    setBusy(true);
    setActionError(null);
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
      setActionError(lang === 'ar' ? 'تعذر حفظ الحي' : 'Failed to save district');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlaceConfirmed = async () => {
    if (!confirmDeletePlace) return;
    setBusy(true);
    try {
      await deletePlaceCascade(actor, confirmDeletePlace, apartments, galleryPhotos);
      if (selectedPlaceId === confirmDeletePlace.id) setSelectedPlaceId(null);
      setConfirmDeletePlace(null);
    } finally {
      setBusy(false);
    }
  };

  // --- Apartment Actions ---
  const openAddApartment = (preferredPlaceId?: string) => {
    setEditingApt(null);
    setAptNameInput('');
    setAptPlaceIdInput(preferredPlaceId || selectedPlace?.id || places[0]?.id || '');
    setAptStatusInput('available');
    setAptEndDateInput(getRiyadhTodayDateStr());
    setAptEndTimeInput('12:00');
    setAptCleanDateInput(getRiyadhTodayDateStr());
    setAptCleanTimeInput('12:00');
    setAptCoverInput(undefined);
    setActionError(null);
    setAptSheetOpen(true);
  };

  const openEditApartment = (apt: Apartment) => {
    setEditingApt(apt);
    setAptNameInput(apt.name);
    setAptPlaceIdInput(apt.placeId);
    setAptStatusInput(apt.status);
    if (apt.bookingEndAt) {
      const parsedEnd = extractRiyadhDateHourMinute(apt.bookingEndAt);
      setAptEndDateInput(parsedEnd.dateStr);
      setAptEndTimeInput(
        `${String(parsedEnd.hour).padStart(2, '0')}:${String(parsedEnd.minute).padStart(2, '0')}`
      );
    } else {
      setAptEndDateInput(getRiyadhTodayDateStr());
      setAptEndTimeInput('12:00');
    }
    if (apt.cleaningRequiredAt) {
      const parsedClean = extractRiyadhDateHourMinute(apt.cleaningRequiredAt);
      setAptCleanDateInput(parsedClean.dateStr);
      setAptCleanTimeInput(
        `${String(parsedClean.hour).padStart(2, '0')}:${String(parsedClean.minute).padStart(2, '0')}`
      );
    } else {
      setAptCleanDateInput(getRiyadhTodayDateStr());
      setAptCleanTimeInput('12:00');
    }
    setAptCoverInput(apt.coverPhoto);
    setActionError(null);
    setAptSheetOpen(true);
  };

  const handleSaveApartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aptNameInput.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      const chosenPlace = places.find((p) => p.id === aptPlaceIdInput) || selectedPlace;
      if (editingApt) {
        const [endH, endM] = aptEndTimeInput.split(':').map((v) => Number(v) || 0);
        const [cleanH, cleanM] = aptCleanTimeInput.split(':').map((v) => Number(v) || 0);
        const bookingEndAtIso =
          aptStatusInput === 'reserved' && aptEndDateInput
            ? buildRiyadhIso(aptEndDateInput, endH, endM)
            : null;
        const cleaningAtIso =
          aptStatusInput === 'cleaning' && aptCleanDateInput
            ? buildRiyadhIso(aptCleanDateInput, cleanH, cleanM)
            : null;

        await updateApartment(actor, editingApt, {
          name: aptNameInput,
          coverPhoto: aptCoverInput,
          place: chosenPlace || undefined,
          status: aptStatusInput,
          bookingEndAt: bookingEndAtIso,
          cleaningRequiredAt: cleaningAtIso,
        });
      } else if (chosenPlace) {
        await createApartment(
          actor,
          chosenPlace,
          aptNameInput,
          typeof aptCoverInput === 'string' ? aptCoverInput : undefined
        );
      }
      setAptSheetOpen(false);
    } catch {
      setActionError(lang === 'ar' ? 'تعذر حفظ الشقة' : 'Failed to save apartment');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAptConfirmed = async () => {
    if (!confirmDeleteApt) return;
    setBusy(true);
    try {
      await deleteApartment(actor, confirmDeleteApt, galleryPhotos);
      if (detailAptId === confirmDeleteApt.id) setDetailAptId(null);
      setConfirmDeleteApt(null);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCover = async (
    file: File | undefined,
    setter: (val: string) => void
  ) => {
    if (!file) return;
    setBusy(true);
    setActionError(null);
    try {
      const compressed = await compressImageFile(file, 850, 0.72);
      setter(compressed);
    } catch {
      setActionError(lang === 'ar' ? 'تعذر معالجة الصورة المختارة' : 'Could not process image');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadGalleryFiles = async (files: FileList | null) => {
    if (!files || !galleryTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      for (const file of Array.from(files).slice(0, 8)) {
        const compressed = await compressImageFile(file, 850, 0.72);
        await addGalleryPhoto(actor, galleryTarget.type, galleryTarget.id, compressed);
      }
    } catch {
      setActionError(lang === 'ar' ? 'تعذر رفع بعض الصور' : 'Failed to upload photos');
    } finally {
      setBusy(false);
    }
  };

  const handleSafeMarkCleaned = async (apt: Apartment) => {
    setBusy(true);
    setActionError(null);
    try {
      await markApartmentCleaned(actor, apt);
    } catch {
      setActionError(lang === 'ar' ? 'تعذر تحديث حالة التنظيف' : 'Failed to mark cleaned');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCheckoutToCleaning = async () => {
    if (!confirmCheckoutTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      if (confirmCheckoutTarget.booking) {
        await endBookingEarly(actor, confirmCheckoutTarget.booking);
      } else {
        await updateApartment(actor, confirmCheckoutTarget.apt, {
          name: confirmCheckoutTarget.apt.name,
          coverPhoto: confirmCheckoutTarget.apt.coverPhoto,
          status: 'cleaning',
          cleaningRequiredAt: new Date().toISOString(),
        });
      }
      setConfirmCheckoutTarget(null);
    } catch {
      setActionError(lang === 'ar' ? 'تعذر تسجيل الخروج' : 'Failed to check out');
    } finally {
      setBusy(false);
    }
  };

  const handleSafeActivateUpcoming = async (b: Booking) => {
    setBusy(true);
    setActionError(null);
    try {
      await activateUpcomingBooking(actor, b);
    } catch {
      setActionError(
        lang === 'ar' ? 'تعذر تفعيل الحجز المسبق' : 'Failed to activate advance booking'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancelUpcoming = async () => {
    if (!confirmCancelUpcomingTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      await cancelBooking(actor, confirmCancelUpcomingTarget);
      setConfirmCancelUpcomingTarget(null);
    } catch {
      setActionError(lang === 'ar' ? 'تعذر إلغاء الحجز' : 'Failed to cancel booking');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCleanStart = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await wipeOperationalDataKeepProperties(actor);
      setConfirmCleanStartOpen(false);
      setCleanStartDismissed(true);
      setCleanStartNotice(t.cleanStartSuccess);
    } catch {
      setActionError(
        lang === 'ar' ? 'تعذر مسح البيانات، تحقق من الاتصال' : 'Failed to clear operational data'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeletePhoto = async () => {
    if (!confirmDeletePhoto) return;
    setBusy(true);
    try {
      await deleteGalleryPhoto(confirmDeletePhoto.id);
      setConfirmDeletePhoto(null);
    } finally {
      setBusy(false);
    }
  };

  // --- Shared Apartment Card Renderer ---
  const renderApartmentCard = (apt: Apartment) => {
    const { activeBooking, info: durationInfo } =
      apt.status === 'reserved'
        ? getReservedMeta(apt)
        : { activeBooking: undefined, info: null };
    const aptUpcoming = upcomingByAptId.get(apt.id) || [];
    const nextUpcoming = aptUpcoming[0];
    const remaining = getRemainingTime(apt.bookingEndAt || activeBooking?.endAt, lang);
    void tick;

    const statusBadge =
      apt.status === 'reserved'
        ? {
            label: t.statusReserved,
            bg: 'bg-[#FEF2F2] dark:bg-[#450A0A]/85',
            text: 'text-[#B91C1C] dark:text-[#FCA5A5]',
            border: 'border-[#FCA5A5] dark:border-[#991B1B]',
            accentBar: 'bg-[#DC2626]',
          }
        : apt.status === 'cleaning'
          ? {
              label: t.statusCleaning,
              bg: 'bg-[#FFFBEB] dark:bg-[#451A03]/85',
              text: 'text-[#B45309] dark:text-[#FCD34D]',
              border: 'border-[#FCD34D] dark:border-[#92400E]',
              accentBar: 'bg-[#D97706]',
            }
          : {
              label: t.statusAvailable,
              bg: 'bg-[#ECFDF5] dark:bg-[#064E3B]/85',
              text: 'text-[#047857] dark:text-[#6EE7B7]',
              border: 'border-[#A7F3D0] dark:border-[#047857]',
              accentBar: 'bg-[#059669]',
            };

    return (
      <div
        key={apt.id}
        className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs transition-shadow hover:shadow-md dark:border-[#1E293B] dark:bg-[#111827]"
      >
        <div>
          <div className={`h-1 w-full ${statusBadge.accentBar}`} />

          {/* Clean Cover / Header */}
          {apt.coverPhoto ? (
            <div className="relative h-28 w-full bg-[#F1F5F9] dark:bg-[#1E293B]">
              <img
                src={apt.coverPhoto}
                alt={apt.name}
                className="h-full w-full object-cover"
              />
              <span
                className={`absolute top-2.5 start-2.5 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadge.bg} ${statusBadge.text} ${statusBadge.border}`}
              >
                {statusBadge.label}
              </span>
            </div>
          ) : null}

          <div className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                {!apt.coverPhoto && (
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadge.bg} ${statusBadge.text} ${statusBadge.border}`}
                  >
                    {statusBadge.label}
                  </span>
                )}
                <h4 className="truncate text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {apt.name}
                </h4>
                <p className="truncate text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {apt.placeName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openEditApartment(apt)}
                className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-white"
                aria-label={t.editApartment}
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>

            {apt.status === 'reserved' && durationInfo && (
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/75 p-3 text-xs space-y-2 dark:border-[#7F1D1D]/70 dark:bg-[#450A0A]/40">
                {activeBooking && (
                  <div className="flex items-center justify-between gap-2 font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    <span className="truncate">
                      {activeBooking.guestName || t.guestNotSpecified}
                    </span>
                    <div className="text-end tabular-nums">
                      <span className="text-[#059669] dark:text-[#34D399]">
                        {formatSAR(activeBooking.price, lang)}
                      </span>
                      {typeof activeBooking.desiredPrice === 'number' && (
                        <p className="text-[10px] text-[#0D9488] dark:text-[#5EEAD4]">
                          {t.desiredPriceShort}: {formatSAR(activeBooking.desiredPrice, lang)}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 rounded-lg border border-[#FCA5A5]/60 bg-white/85 px-2.5 py-2 text-[11px] dark:border-[#7F1D1D] dark:bg-[#0F172A]/80">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[#64748B] dark:text-[#94A3B8]">{t.checkInLabel}:</span>
                    <span className="font-bold text-[#0F172A] tabular-nums dark:text-[#F1F5F9]">
                      {formatRiyadhDate(durationInfo.checkInDateStr, lang)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[#64748B] dark:text-[#94A3B8]">{t.bookingEndAt}:</span>
                    <span className="font-bold text-[#0F172A] tabular-nums dark:text-[#F1F5F9]">
                      {formatRiyadhDateTime(
                        apt.bookingEndAt || activeBooking?.endAt,
                        lang,
                        timeFormat
                      )}
                    </span>
                  </div>
                  {durationInfo.isMoreThanOneDay && (
                    <div className="flex items-center justify-between gap-1.5 border-t border-[#FECACA]/60 pt-1 dark:border-[#7F1D1D]/50">
                      <span className="text-[#64748B] dark:text-[#94A3B8]">{t.daysCountLabel}:</span>
                      <span className="font-bold text-[#DC2626] tabular-nums dark:text-[#FCA5A5]">
                        {durationInfo.daysCount}{' '}
                        {durationInfo.daysCount === 1 ? t.dayUnit : t.daysUnit}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[#B91C1C] dark:text-[#FCA5A5]">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span className="tabular-nums">{remaining.label}</span>
                  </span>
                </div>
              </div>
            )}

            {apt.status === 'cleaning' && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E] space-y-1 dark:border-[#92400E]/60 dark:bg-[#451A03]/45 dark:text-[#FDE68A]">
                <p className="font-semibold">{t.taskStatusNeedsCleaning}</p>
                {apt.cleaningRequiredAt && (
                  <p className="text-[11px] tabular-nums">
                    {t.cleaningRequiredSince}:{' '}
                    {formatRiyadhDateTime(apt.cleaningRequiredAt, lang, timeFormat)}
                  </p>
                )}
              </div>
            )}

            {apt.status === 'available' && apt.lastCleanedAt && (
              <p className="text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                {t.lastCleanedInfo}: {formatRiyadhDateTime(apt.lastCleanedAt, lang, timeFormat)}
              </p>
            )}

            {nextUpcoming && (
              <button
                type="button"
                onClick={() => {
                  if (selectedPlace) {
                    setDistrictTab('upcoming');
                  } else {
                    setSelectedPlaceId(apt.placeId);
                    setDistrictTab('upcoming');
                  }
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                  !nextUpcoming.startDate || nextUpcoming.startDate <= todayStr
                    ? 'border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] dark:border-[#B45309] dark:bg-[#451A03]/50 dark:text-[#FCD34D]'
                    : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA] dark:border-[#3730A3] dark:bg-[#1E1B4B]/60 dark:text-[#A5B4FC]'
                }`}
              >
                <span className="inline-flex items-center gap-1 truncate">
                  <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {t.bookingStatusUpcoming}: {formatRiyadhDate(nextUpcoming.startDate, lang)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {aptUpcoming.length > 1
                    ? `+${aptUpcoming.length}`
                    : nextUpcoming.guestName || t.guestNotSpecified}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* 1-Tap Transition Actions Footer */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] px-4 py-3 dark:border-[#1E293B]">
          {apt.status === 'available' && (
            <>
              <button
                type="button"
                onClick={() => onBookApartment(apt)}
                className="flex min-h-[42px] min-w-[115px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-3 text-xs font-bold text-white hover:bg-[#047857]"
              >
                <CalendarPlus className="h-4 w-4 shrink-0" />
                <span>{t.bookNowBtn}</span>
              </button>
              {onBookAdvanceForApartment && (
                <button
                  type="button"
                  onClick={() => onBookAdvanceForApartment(apt)}
                  className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-3 text-xs font-bold text-[#4338CA] hover:bg-[#E0E7FF] dark:border-[#3730A3] dark:bg-[#1E1B4B]/60 dark:text-[#A5B4FC]"
                >
                  <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.tabPreBooking}</span>
                </button>
              )}
            </>
          )}

          {apt.status === 'reserved' && (
            <>
              <button
                type="button"
                onClick={() => setConfirmCheckoutTarget({ apt, booking: activeBooking })}
                className="flex min-h-[42px] min-w-[130px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#D97706] px-3 text-xs font-bold text-white hover:bg-[#B45309]"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>{t.checkoutToCleaningBtn}</span>
              </button>
              {activeBooking && (
                <button
                  type="button"
                  onClick={() => onEditBooking(activeBooking)}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{t.edit}</span>
                </button>
              )}
            </>
          )}

          {apt.status === 'cleaning' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSafeMarkCleaned(apt)}
              className="flex min-h-[42px] min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-3 text-xs font-bold text-white hover:bg-[#047857] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t.finishCleaningBtn}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setDetailAptId(apt.id)}
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#475569] hover:border-[#0D9488] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
          >
            {t.viewDetails}
          </button>
        </div>
      </div>
    );
  };

  // --- Shared Pre-Booking Card Renderer ---
  const renderUpcomingCard = (b: Booking) => {
    const isDueToday = !b.startDate || b.startDate <= todayStr;
    const daysLeft = getDaysUntilStart(b.startDate, todayStr);
    return (
      <div
        key={b.id}
        className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs space-y-3 dark:bg-[#111827] ${
          isDueToday
            ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/30'
            : 'border-[#C7D2FE] dark:border-[#3730A3]'
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#4F46E5] dark:text-[#A5B4FC]">{b.placeName}</p>
              <h4 className="truncate text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {b.apartmentName}
              </h4>
            </div>
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                isDueToday
                  ? 'bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03] dark:text-[#FCD34D]'
                  : 'bg-[#EEF2FF] text-[#4338CA] dark:bg-[#1E1B4B] dark:text-[#A5B4FC]'
              }`}
            >
              {isDueToday
                ? t.advanceBookingDueTodayBadge
                : daysLeft === 1
                  ? t.advanceBookingTomorrow
                  : `${daysLeft} ${t.advanceBookingDaysLeft}`}
            </span>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] p-3 text-xs space-y-1.5 dark:bg-[#0F172A]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {b.guestName || t.guestNotSpecified}
              </span>
              <span className="font-bold text-[#059669] tabular-nums dark:text-[#34D399]">
                {formatSAR(b.price, lang)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#64748B] dark:text-[#94A3B8]">
              {b.guestPhone ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="h-3.5 w-3.5" />
                  <span dir="ltr">{b.guestPhone}</span>
                </span>
              ) : (
                <span />
              )}
              <span className="font-semibold text-[#0F172A] dark:text-[#E2E8F0]">
                {b.platform}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[#475569] tabular-nums dark:text-[#CBD5E1]">
              <span>
                {t.checkInLabel}:{' '}
                <strong className="text-[#4F46E5] dark:text-[#A5B4FC]">
                  {formatRiyadhDate(b.startDate, lang)}
                </strong>
              </span>
              <span className="text-end">
                {t.checkOutLabel}:{' '}
                <strong>{formatRiyadhDateTime(b.endAt, lang, timeFormat)}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3 dark:border-[#1E293B]">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSafeActivateUpcoming(b)}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#4F46E5] px-3 text-xs font-bold text-white hover:bg-[#4338CA] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{t.advanceBookingActivateBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => onEditBooking(b)}
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-[#E2E8F0] px-3 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#334155] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            {t.edit}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmCancelUpcomingTarget(b)}
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
          >
            {t.cancel}
          </button>
        </div>
      </div>
    );
  };

  // --- Shared Reserved Sub-split Renderer ---
  const renderReservedSplit = (reservedList: Apartment[]) => {
    const dailyApts: Apartment[] = [];
    const extendedApts: Apartment[] = [];
    for (const apt of reservedList) {
      const { info } = getReservedMeta(apt);
      if (info.isMoreThanOneDay) {
        extendedApts.push(apt);
      } else {
        dailyApts.push(apt);
      }
    }

    return (
      <div className="space-y-4">
        {/* Sub-filter chips */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: `${t.allPlaces === 'جميع الأحياء' ? 'الكل' : 'All'} (${reservedList.length})` },
              { id: 'daily', label: `${t.bookedDailyTab} (${dailyApts.length})` },
              { id: 'extended', label: `${t.bookedExtendedTab} (${extendedApts.length})` },
            ] as { id: ReservedDurationFilter; label: string }[]
          ).map((f) => {
            const active = reservedDurationFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setReservedDurationFilter(f.id)}
                className={`min-h-[38px] rounded-xl border px-3.5 text-xs font-bold tabular-nums transition-colors ${
                  active
                    ? 'border-[#DC2626] bg-[#DC2626] text-white'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#DC2626]/50 dark:border-[#1E293B] dark:bg-[#111827] dark:text-[#CBD5E1]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {(reservedDurationFilter === 'all' || reservedDurationFilter === 'daily') && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
              <h4 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.bookedDailyTab}
              </h4>
              <span className="rounded-md bg-[#FEF2F2] px-2 py-0.5 text-xs font-bold text-[#DC2626] tabular-nums dark:bg-[#450A0A] dark:text-[#FCA5A5]">
                {dailyApts.length}
              </span>
            </div>
            {dailyApts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-5 text-center text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
                {t.noDailyBookings}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {dailyApts.map(renderApartmentCard)}
              </div>
            )}
          </section>
        )}

        {(reservedDurationFilter === 'all' || reservedDurationFilter === 'extended') && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
              <h4 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.bookedExtendedTab}
              </h4>
              <span className="rounded-md bg-[#FEF2F2] px-2 py-0.5 text-xs font-bold text-[#DC2626] tabular-nums dark:bg-[#450A0A] dark:text-[#FCA5A5]">
                {extendedApts.length}
              </span>
            </div>
            {extendedApts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-5 text-center text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
                {t.noExtendedBookings}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {extendedApts.map(renderApartmentCard)}
              </div>
            )}
          </section>
        )}
      </div>
    );
  };

  // --- Global Statuses Mode View ---
  const renderStatusesMode = () => {
    const q = searchTerm.trim().toLowerCase();

    if (statusFilter === 'upcoming') {
      const filteredUpcoming = upcomingBookings.filter((b) => {
        if (!q) return true;
        return `${b.placeName} ${b.apartmentName} ${b.guestName} ${b.platform}`
          .toLowerCase()
          .includes(q);
      });

      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/75 p-4 dark:border-[#3730A3] dark:bg-[#1E1B4B]/40">
            <div>
              <h2 className="text-lg font-bold text-[#312E81] dark:text-[#E0E7FF]">
                {t.advanceBookingsTitle}
              </h2>
              <p className="text-xs text-[#4338CA] dark:text-[#A5B4FC]">{t.advanceBookingsDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#6366F1]" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t.searchApartments}
                  className="h-[40px] w-44 rounded-xl border border-[#C7D2FE] bg-white ps-9 pe-3 text-xs text-[#0F172A] focus:border-[#4F46E5] focus:outline-none dark:border-[#3730A3] dark:bg-[#111827] dark:text-[#F1F5F9]"
                />
              </div>
              {onNewAdvanceBooking && (
                <button
                  type="button"
                  onClick={() => onNewAdvanceBooking()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-bold text-white hover:bg-[#4338CA]"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t.advanceBookingAddBtn}</span>
                </button>
              )}
            </div>
          </div>

          {filteredUpcoming.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
              {t.advanceBookingNoItems}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredUpcoming.map(renderUpcomingCard)}
            </div>
          )}
        </div>
      );
    }

    const matching = apartments.filter((a) => {
      if (a.status !== statusFilter) return false;
      if (!q) return true;
      return `${a.name} ${a.placeName}`.toLowerCase().includes(q);
    });

    const titleMap: Record<'available' | 'cleaning' | 'reserved', string> = {
      reserved: t.generalReservedTitle,
      cleaning: t.generalCleaningTitle,
      available: t.generalAvailableTitle,
    };

    const groupedByPlace = places
      .map((place) => ({
        place,
        units: matching.filter((a) => a.placeId === place.id),
      }))
      .filter((g) => g.units.length > 0);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E293B] dark:bg-[#111827]">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {titleMap[statusFilter]}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.groupedByPlaceNote}</p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t.searchApartments}
              className="h-[40px] w-48 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] ps-9 pe-3 text-xs text-[#0F172A] focus:border-[#0D9488] focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
        </div>

        {groupedByPlace.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
            {t.noUnitsInStatus}
          </div>
        ) : (
          groupedByPlace.map((group) => (
            <div key={group.place.id} className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  <Building2 className="h-4 w-4 text-[#0D9488]" />
                  <span>{group.place.name}</span>
                </h3>
                <span className="rounded-md bg-[#F1F5F9] px-2.5 py-0.5 text-xs font-bold text-[#475569] tabular-nums dark:bg-[#1E293B] dark:text-[#CBD5E1]">
                  {group.units.length}
                </span>
              </div>
              {statusFilter === 'reserved' ? (
                renderReservedSplit(group.units)
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.units.map(renderApartmentCard)}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    );
  };

  // --- Home View (Districts List) ---
  const renderPlacesHome = () => (
    <div className="space-y-4">
      {/* Compact Header with Small Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#111827]">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">{t.placesTitle}</h2>
          <p className="text-xs text-[#64748B] tabular-nums dark:text-[#94A3B8]">
            {places.length} {lang === 'ar' ? 'أحياء' : 'districts'} · {counts.total}{' '}
            {t.apartmentsCount}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={places.length === 0}
            onClick={() => openAddApartment()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0D9488] px-3 text-xs font-bold text-white transition-colors hover:bg-[#0F766E] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.addApartmentCompact}</span>
          </button>
          <button
            type="button"
            onClick={openAddPlace}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-bold text-[#0F172A] transition-colors hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
          >
            <Plus className="h-3.5 w-3.5 text-[#0D9488]" />
            <span>{t.addDistrictCompact}</span>
          </button>
        </div>
      </div>

      {/* 4 Concise Summary Stat Tiles */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E293B] dark:bg-[#111827]">
          <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            {t.totalApartments}
          </span>
          <p className="mt-1 text-xl font-bold text-[#0F172A] tabular-nums dark:text-[#F1F5F9]">
            {counts.total}
          </p>
        </div>
        <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5 dark:border-[#065F46] dark:bg-[#064E3B]/30">
          <span className="text-xs font-semibold text-[#047857] dark:text-[#6EE7B7]">
            {t.availableCount}
          </span>
          <p className="mt-1 text-xl font-bold text-[#059669] tabular-nums dark:text-[#34D399]">
            {counts.available}
          </p>
        </div>
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB]/80 p-3.5 dark:border-[#92400E] dark:bg-[#451A03]/35">
          <span className="text-xs font-semibold text-[#B45309] dark:text-[#FCD34D]">
            {t.cleaningCount}
          </span>
          <p className="mt-1 text-xl font-bold text-[#D97706] tabular-nums dark:text-[#FBBF24]">
            {counts.cleaning}
          </p>
        </div>
        <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2]/75 p-3.5 dark:border-[#991B1B] dark:bg-[#450A0A]/35">
          <span className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
            {t.reservedCount}
          </span>
          <p className="mt-1 text-xl font-bold text-[#DC2626] tabular-nums dark:text-[#F87171]">
            {counts.reserved}
          </p>
        </div>
      </div>

      {/* Clean-Start Success Notice */}
      {cleanStartNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs font-bold text-[#047857] dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]"
        >
          <span>{cleanStartNotice}</span>
          <button
            type="button"
            onClick={() => setCleanStartNotice(null)}
            className="rounded-lg p-1 hover:bg-black/5"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Clean-Start Wipe Banner (Only when legacy operational data exists) */}
      {hasOperationalData && !cleanStartDismissed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FCD34D] bg-[#FFFBEB] p-3.5 dark:border-[#92400E] dark:bg-[#451A03]/40">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-bold text-[#92400E] dark:text-[#FDE68A]">
              {t.cleanStartTitle}
            </p>
            <p className="text-[11px] leading-relaxed text-[#B45309] dark:text-[#FCD34D]">
              {t.cleanStartBannerDesc}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmCleanStartOpen(true)}
              className="min-h-[38px] rounded-xl bg-[#D97706] px-3.5 text-xs font-bold text-white hover:bg-[#B45309]"
            >
              {t.cleanStartBtn}
            </button>
            <button
              type="button"
              onClick={() => setCleanStartDismissed(true)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#92400E] hover:bg-[#FEF3C7] dark:text-[#FDE68A]"
              aria-label={t.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Due Today Pre-Booking Alert */}
      {dueTodayUpcoming.length > 0 && (
        <div className="rounded-2xl border border-[#F59E0B] bg-[#FFFBEB] p-4 space-y-2.5 dark:border-[#B45309] dark:bg-[#451A03]/45">
          <div className="flex items-center gap-2 text-xs font-bold text-[#92400E] dark:text-[#FDE68A]">
            <BellRing className="h-4 w-4 shrink-0 text-[#D97706]" />
            <span>
              {t.advanceBookingDueAlertTitle} ({dueTodayUpcoming.length})
            </span>
          </div>
          <div className="space-y-2">
            {dueTodayUpcoming.slice(0, 3).map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FDE68A] bg-white px-3 py-2 text-xs dark:border-[#92400E] dark:bg-[#111827]"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    {b.placeName} · {b.apartmentName}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {b.guestName || t.guestNotSpecified} · {formatSAR(b.price, lang)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSafeActivateUpcoming(b)}
                  className="min-h-[36px] rounded-xl bg-[#4F46E5] px-3 text-xs font-bold text-white hover:bg-[#4338CA] disabled:opacity-50"
                >
                  {t.advanceBookingActivateBtn}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Districts Grid */}
      {places.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center space-y-3 dark:border-[#334155] dark:bg-[#111827]">
          <Building2 className="mx-auto h-10 w-10 text-[#0D9488]" />
          <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {t.noPlacesTitle}
          </h3>
          <p className="mx-auto max-w-md text-xs text-[#64748B] dark:text-[#94A3B8]">
            {t.noPlacesDesc}
          </p>
          <button
            type="button"
            onClick={openAddPlace}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0F766E]"
          >
            <Plus className="h-4 w-4" />
            <span>{t.addDistrictCompact}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {places.map((place) => {
            const pApts = apartments.filter((a) => a.placeId === place.id);
            const readyCount = pApts.filter((a) => a.status === 'available').length;
            const cleaningCount = pApts.filter((a) => a.status === 'cleaning').length;
            const bookedCount = pApts.filter((a) => a.status === 'reserved').length;
            const pUpcomingCount = upcomingBookings.filter((b) => b.placeId === place.id).length;

            return (
              <div
                key={place.id}
                onClick={() => {
                  setSelectedPlaceId(place.id);
                  setDistrictTab('available');
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedPlaceId(place.id);
                    setDistrictTab('available');
                  }
                }}
                className="group cursor-pointer overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white text-start shadow-xs transition-all hover:border-[#0D9488] hover:shadow-md dark:border-[#1E293B] dark:bg-[#111827] dark:hover:border-[#0D9488]"
              >
                {place.coverPhoto ? (
                  <div className="relative h-28 w-full bg-[#F1F5F9] dark:bg-[#1E293B]">
                    <img
                      src={place.coverPhoto}
                      alt={place.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : null}

                <div className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {!place.coverPhoto && (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488]">
                          <Building2 className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-bold text-[#0F172A] group-hover:text-[#0D9488] dark:text-[#F1F5F9]">
                          {place.name}
                        </h3>
                        <p className="text-xs font-medium text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                          {pApts.length} {t.apartmentsCount}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openEditPlace(place)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                        aria-label={t.editPlace}
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <ForwardIcon className="h-4 w-4 text-[#94A3B8] group-hover:text-[#0D9488]" />
                    </div>
                  </div>

                  {/* Clean 3-State Grid */}
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-bold">
                    <div className="rounded-lg bg-[#ECFDF5] py-1.5 text-[#047857] tabular-nums dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]">
                      {t.tabAvailable}: {readyCount}
                    </div>
                    <div className="rounded-lg bg-[#FFFBEB] py-1.5 text-[#B45309] tabular-nums dark:bg-[#451A03]/50 dark:text-[#FCD34D]">
                      {t.tabCleaning}: {cleaningCount}
                    </div>
                    <div className="rounded-lg bg-[#FEF2F2] py-1.5 text-[#B91C1C] tabular-nums dark:bg-[#450A0A]/50 dark:text-[#FCA5A5]">
                      {t.tabReserved}: {bookedCount}
                    </div>
                  </div>

                  {pUpcomingCount > 0 && (
                    <div className="flex items-center justify-between rounded-lg bg-[#EEF2FF] px-2.5 py-1 text-[11px] font-bold text-[#4338CA] tabular-nums dark:bg-[#1E1B4B]/60 dark:text-[#A5B4FC]">
                      <span>{t.tabPreBooking}</span>
                      <span>{pUpcomingCount}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  // --- District Detail Workspace (5 Tabs) ---
  const renderPlaceDetail = (place: Place) => {
    const q = searchTerm.trim().toLowerCase();
    const placeApts = apartments.filter((a) => a.placeId === place.id);
    const filteredApts = q
      ? placeApts.filter((a) => a.name.toLowerCase().includes(q))
      : placeApts;

    const availableApts = filteredApts.filter((a) => a.status === 'available');
    const cleaningApts = filteredApts.filter((a) => a.status === 'cleaning');
    const reservedApts = filteredApts.filter((a) => a.status === 'reserved');

    const totalAvailable = placeApts.filter((a) => a.status === 'available').length;
    const totalCleaning = placeApts.filter((a) => a.status === 'cleaning').length;
    const totalReserved = placeApts.filter((a) => a.status === 'reserved').length;

    const placeUpcomingAll = upcomingBookings.filter((b) => b.placeId === place.id);
    const placeUpcomingFiltered = q
      ? placeUpcomingAll.filter((b) =>
          `${b.apartmentName} ${b.guestName} ${b.platform}`.toLowerCase().includes(q)
        )
      : placeUpcomingAll;
    const placeDueTodayCount = placeUpcomingAll.filter(
      (b) => !b.startDate || b.startDate <= todayStr
    ).length;

    const tabs: {
      id: DistrictWorkspaceTab;
      label: string;
      count?: number;
      activeCls: string;
      badgeCls: string;
    }[] = [
      {
        id: 'available',
        label: t.tabAvailable,
        count: totalAvailable,
        activeCls: 'bg-[#059669] text-white',
        badgeCls: 'bg-[#ECFDF5] text-[#047857] dark:bg-[#064E3B] dark:text-[#6EE7B7]',
      },
      {
        id: 'cleaning',
        label: t.tabCleaning,
        count: totalCleaning,
        activeCls: 'bg-[#D97706] text-white',
        badgeCls: 'bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03] dark:text-[#FCD34D]',
      },
      {
        id: 'reserved',
        label: t.tabReserved,
        count: totalReserved,
        activeCls: 'bg-[#DC2626] text-white',
        badgeCls: 'bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#450A0A] dark:text-[#FCA5A5]',
      },
      {
        id: 'upcoming',
        label: t.tabPreBooking,
        count: placeUpcomingAll.length,
        activeCls: 'bg-[#4F46E5] text-white',
        badgeCls:
          placeDueTodayCount > 0
            ? 'bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03] dark:text-[#FCD34D]'
            : 'bg-[#EEF2FF] text-[#4338CA] dark:bg-[#1E1B4B] dark:text-[#A5B4FC]',
      },
      {
        id: 'accounting',
        label: t.tabAccounting,
        activeCls: 'bg-[#0F172A] text-white dark:bg-[#0D9488]',
        badgeCls: '',
      },
    ];

    return (
      <div className="space-y-4">
        {/* Top District Header */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 space-y-3 dark:border-[#1E293B] dark:bg-[#111827]">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedPlaceId(null)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-bold text-[#0F172A] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
              >
                <BackIcon className="h-4 w-4" />
                <span>{t.backToPlaces}</span>
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {place.name}
                </h2>
                <p className="text-xs text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                  {placeApts.length} {t.apartmentsCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openAddApartment(place.id)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0D9488] px-3 text-xs font-bold text-white hover:bg-[#0F766E]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t.addApartmentCompact}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setGalleryTarget({
                    type: 'place',
                    id: place.id,
                    title: place.name,
                    coverPhoto: place.coverPhoto,
                  })
                }
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                aria-label={t.photosGallery}
              >
                <ImageIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => openEditPlace(place)}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                aria-label={t.editPlace}
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 5 District Tabs */}
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            {tabs.map((tab) => {
              const active = districtTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDistrictTab(tab.id)}
                  className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                    active
                      ? tab.activeCls
                      : 'text-[#475569] hover:bg-white hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {tab.id === 'accounting' && <PieChart className="h-3.5 w-3.5 shrink-0" />}
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : tab.badgeCls
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Search Bar (on non-accounting tabs) */}
          {districtTab !== 'accounting' && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.searchApartments}
                className="h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] ps-9 pe-3 text-xs text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
              />
            </div>
          )}
        </div>

        {/* Tab 1: الجاهزة */}
        {districtTab === 'available' &&
          (availableApts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
              {t.noApartmentsInPlace}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {availableApts.map(renderApartmentCard)}
            </div>
          ))}

        {/* Tab 2: تحتاج تنظيم */}
        {districtTab === 'cleaning' &&
          (cleaningApts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center space-y-2 dark:border-[#334155] dark:bg-[#111827]">
              <Sparkles className="mx-auto h-7 w-7 text-[#059669]" />
              <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">{t.noApartmentsInPlace}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {cleaningApts.map(renderApartmentCard)}
            </div>
          ))}

        {/* Tab 3: المحجوزة (Split into <=1 day and >1 day) */}
        {districtTab === 'reserved' &&
          (reservedApts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
              {t.noApartmentsInPlace}
            </div>
          ) : (
            renderReservedSplit(reservedApts)
          ))}

        {/* Tab 4: الحجز المسبق */}
        {districtTab === 'upcoming' && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/70 px-4 py-3 dark:border-[#3730A3] dark:bg-[#1E1B4B]/40">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#312E81] dark:text-[#E0E7FF]">
                  {t.advanceBookingsTitle} — {place.name}
                </h3>
                <p className="text-[11px] text-[#4338CA] dark:text-[#A5B4FC]">
                  {t.advanceBookingsDesc}
                </p>
              </div>
              {onNewAdvanceBooking && (
                <button
                  type="button"
                  onClick={() => onNewAdvanceBooking(place.id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-bold text-white hover:bg-[#4338CA]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.advanceBookingAddBtn}</span>
                </button>
              )}
            </div>

            {placeUpcomingFiltered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#C7D2FE] bg-white p-8 text-center text-sm text-[#64748B] dark:border-[#3730A3] dark:bg-[#111827] dark:text-[#94A3B8]">
                {t.advanceBookingNoItems}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {placeUpcomingFiltered.map(renderUpcomingCard)}
              </div>
            )}
          </div>
        )}

        {/* Tab 5: المحاسبة (Embedded for this District) */}
        {districtTab === 'accounting' && (
          <AccountingView
            lang={lang}
            actor={actor}
            places={places}
            apartments={apartments}
            bookings={bookings}
            expenses={expenses}
            lockedPlaceId={place.id}
            embedded
            onEditBooking={onEditBooking}
          />
        )}
      </div>
    );
  };

  // --- Detail & Gallery Data ---
  const detailAptHistory = useMemo(() => {
    if (!detailApartment) return [];
    return bookings
      .filter((b) => b.apartmentId === detailApartment.id)
      .sort((a, b) => (b.endAt || '').localeCompare(a.endAt || ''));
  }, [bookings, detailApartment]);

  const galleryPhotosForTarget = useMemo(() => {
    if (!galleryTarget) return [];
    return galleryPhotos.filter(
      (p) => p.targetType === galleryTarget.type && p.targetId === galleryTarget.id
    );
  }, [galleryPhotos, galleryTarget]);

  return (
    <div className="space-y-4">
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs font-bold text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A]/70 dark:text-[#FCA5A5]"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {mode === 'statuses' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E2E8F0] bg-white p-1.5 sm:grid-cols-4 dark:border-[#1E293B] dark:bg-[#111827]">
            {(
              [
                { id: 'available', label: `${t.tabAvailable} (${counts.available})` },
                { id: 'cleaning', label: `${t.tabCleaning} (${counts.cleaning})` },
                { id: 'reserved', label: `${t.tabReserved} (${counts.reserved})` },
                { id: 'upcoming', label: `${t.tabPreBooking} (${upcomingBookings.length})` },
              ] as { id: StatusFilterMode; label: string }[]
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onChangeStatusFilter(s.id)}
                className={`min-h-[42px] rounded-xl px-2 text-xs font-bold tabular-nums transition-colors ${
                  statusFilter === s.id
                    ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
                    : 'text-[#64748B] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {renderStatusesMode()}
        </div>
      ) : selectedPlace ? (
        renderPlaceDetail(selectedPlace)
      ) : (
        renderPlacesHome()
      )}

      {/* Place Add/Edit Sheet */}
      <BottomSheet
        isOpen={placeSheetOpen}
        onClose={() => setPlaceSheetOpen(false)}
        title={editingPlace ? t.editPlace : t.addPlace}
        compactOnMobile
      >
        <form onSubmit={handleSavePlace} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.placeNameLabel} *
            </label>
            <input
              type="text"
              required
              value={placeNameInput}
              onChange={(e) => setPlaceNameInput(e.target.value)}
              placeholder={t.placeNamePlaceholder}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.mainPhoto}
            </label>
            <input
              ref={placeCoverRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) =>
                handleUploadCover(e.target.files?.[0], (url) => setPlaceCoverInput(url))
              }
            />
            {typeof placeCoverInput === 'string' && (
              <div className="relative overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-[#334155]">
                <img
                  src={placeCoverInput}
                  alt={t.mainPhoto}
                  className="h-36 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPlaceCoverInput(null)}
                  className="absolute top-2 end-2 rounded-lg bg-[#EF4444] px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  {t.removeCoverPhoto}
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => placeCoverRef.current?.click()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold text-[#475569] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
            >
              <Camera className="h-4 w-4 text-[#0D9488]" />
              <span>{t.changeCoverPhoto}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] flex-1 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0F766E] disabled:opacity-50"
            >
              {busy ? t.saving : t.save}
            </button>
            {editingPlace && (
              <button
                type="button"
                onClick={() => {
                  setPlaceSheetOpen(false);
                  setConfirmDeletePlace(editingPlace);
                }}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 text-xs font-bold text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
              >
                <Trash2 className="h-4 w-4" />
                <span>{t.deletePlace}</span>
              </button>
            )}
          </div>
        </form>
      </BottomSheet>

      {/* Apartment Add/Edit Pop-up */}
      <BottomSheet
        isOpen={aptSheetOpen}
        onClose={() => setAptSheetOpen(false)}
        title={editingApt ? t.editApartment : t.addApartment}
        compactOnMobile
      >
        <form onSubmit={handleSaveApartment} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.placeField} *
            </label>
            <select
              required
              value={aptPlaceIdInput}
              onChange={(e) => setAptPlaceIdInput(e.target.value)}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.apartmentNameLabel} *
            </label>
            <input
              type="text"
              required
              value={aptNameInput}
              onChange={(e) => setAptNameInput(e.target.value)}
              placeholder={t.apartmentNamePlaceholder}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>

          {editingApt && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.apartmentStatusField}
                </label>
                <select
                  value={aptStatusInput}
                  onChange={(e) => setAptStatusInput(e.target.value as ApartmentStatus)}
                  className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-bold text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                >
                  <option value="available">{t.statusAvailable}</option>
                  <option value="cleaning">{t.statusCleaning}</option>
                  <option value="reserved">{t.statusReserved}</option>
                </select>
              </div>

              {aptStatusInput === 'reserved' && (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/60 p-3 space-y-2 dark:border-[#7F1D1D] dark:bg-[#450A0A]/40">
                  <span className="block text-xs font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                    {t.manualEndTimeLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      dir="ltr"
                      value={aptEndDateInput}
                      onChange={(e) => setAptEndDateInput(e.target.value)}
                      className="h-[40px] rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                    <input
                      type="time"
                      dir="ltr"
                      value={aptEndTimeInput}
                      onChange={(e) => setAptEndTimeInput(e.target.value)}
                      className="h-[40px] rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                  </div>
                </div>
              )}

              {aptStatusInput === 'cleaning' && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-2 dark:border-[#92400E] dark:bg-[#451A03]/45">
                  <span className="block text-xs font-bold text-[#92400E] dark:text-[#FDE68A]">
                    {t.manualCleaningTimeLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      dir="ltr"
                      value={aptCleanDateInput}
                      onChange={(e) => setAptCleanDateInput(e.target.value)}
                      className="h-[40px] rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                    <input
                      type="time"
                      dir="ltr"
                      value={aptCleanTimeInput}
                      onChange={(e) => setAptCleanTimeInput(e.target.value)}
                      className="h-[40px] rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.mainPhoto}
            </label>
            <input
              ref={aptCoverRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) =>
                handleUploadCover(e.target.files?.[0], (url) => setAptCoverInput(url))
              }
            />
            {typeof aptCoverInput === 'string' && (
              <div className="relative overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-[#334155]">
                <img
                  src={aptCoverInput}
                  alt={t.mainPhoto}
                  className="h-32 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setAptCoverInput(null)}
                  className="absolute top-2 end-2 rounded-lg bg-[#EF4444] px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  {t.removeCoverPhoto}
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => aptCoverRef.current?.click()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold text-[#475569] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
            >
              <Camera className="h-4 w-4 text-[#0D9488]" />
              <span>{t.changeCoverPhoto}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] flex-1 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0F766E] disabled:opacity-50"
            >
              {busy ? t.saving : t.save}
            </button>
            {editingApt && (
              <button
                type="button"
                onClick={() => {
                  setAptSheetOpen(false);
                  setConfirmDeleteApt(editingApt);
                }}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 text-xs font-bold text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
              >
                <Trash2 className="h-4 w-4" />
                <span>{t.deleteApartment}</span>
              </button>
            )}
          </div>
        </form>
      </BottomSheet>

      {/* Apartment Detail Sheet */}
      <BottomSheet
        isOpen={Boolean(detailApartment)}
        onClose={() => setDetailAptId(null)}
        title={detailApartment?.name || ''}
        subtitle={detailApartment?.placeName}
      >
        {detailApartment && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setGalleryTarget({
                    type: 'apartment',
                    id: detailApartment.id,
                    title: detailApartment.name,
                    coverPhoto: detailApartment.coverPhoto,
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-bold text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
              >
                <ImageIcon className="h-4 w-4 text-[#0D9488]" />
                <span>{t.photosGallery}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailAptId(null);
                  openEditApartment(detailApartment);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-bold text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
              >
                <Edit3 className="h-4 w-4 text-[#0D9488]" />
                <span>{t.editApartment}</span>
              </button>
            </div>

            {detailApartment.lastCleanedAt && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569] space-y-1 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]">
                <p>
                  {t.lastCleanedInfo}:{' '}
                  <strong className="tabular-nums">
                    {formatRiyadhDateTime(detailApartment.lastCleanedAt, lang, timeFormat)}
                  </strong>
                </p>
                {detailApartment.lastCleanedBy && (
                  <p>
                    {t.cleanedByLabel}: <strong>{detailApartment.lastCleanedBy}</strong>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#64748B] dark:text-[#94A3B8]">
                {t.apartmentBookingsHistory}
              </h4>
              {detailAptHistory.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-center text-xs text-[#64748B] dark:border-[#334155] dark:text-[#94A3B8]">
                  {t.noBookingsYet}
                </p>
              ) : (
                <div className="space-y-2">
                  {detailAptHistory.map((b) => {
                    const dur = getBookingDurationInfo(b);
                    return (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                            {b.guestName || t.guestNotSpecified} · {b.platform}
                          </p>
                          <p className="text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                            {formatRiyadhDate(dur.checkInDateStr, lang)} →{' '}
                            {formatRiyadhDateTime(b.endAt, lang, timeFormat)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#059669] tabular-nums dark:text-[#34D399]">
                            {formatSAR(b.price, lang)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailAptId(null);
                              onEditBooking(b);
                            }}
                            className="rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-bold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
                          >
                            {t.edit}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Gallery Sheet */}
      <BottomSheet
        isOpen={Boolean(galleryTarget)}
        onClose={() => setGalleryTarget(null)}
        title={t.photosGallery}
        subtitle={galleryTarget?.title}
      >
        {galleryTarget && (
          <div className="space-y-4">
            <input
              ref={galleryFileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => handleUploadGalleryFiles(e.target.files)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => galleryFileRef.current?.click()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0D9488] text-xs font-bold text-white hover:bg-[#0F766E] disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              <span>{busy ? t.saving : t.addPhotoFromDevice}</span>
            </button>

            {galleryPhotosForTarget.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                {t.noPhotosYet}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {galleryPhotosForTarget.map((photo) => {
                  const isCover = galleryTarget.coverPhoto === photo.dataUrl;
                  return (
                    <div
                      key={photo.id}
                      className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#0F172A]"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(photo.dataUrl)}
                        className="block h-28 w-full overflow-hidden"
                      >
                        <img
                          src={photo.dataUrl}
                          alt={galleryTarget.title}
                          className="h-full w-full object-cover"
                        />
                      </button>
                      <div className="flex items-center justify-between gap-1 p-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await setTargetCoverPhoto(
                              actor,
                              galleryTarget.type,
                              galleryTarget.id,
                              photo.dataUrl
                            );
                            setGalleryTarget({ ...galleryTarget, coverPhoto: photo.dataUrl });
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                            isCover
                              ? 'bg-[#0D9488] text-white'
                              : 'border border-[#E2E8F0] bg-white text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]'
                          }`}
                        >
                          <Star className="h-3 w-3" />
                          <span>{t.mainPhoto}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePhoto(photo)}
                          className="rounded-lg p-1.5 text-[#EF4444] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]"
                          aria-label={t.deletePhoto}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt="Preview"
            className="max-h-[90dvh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Confirmation Modals */}
      <BottomSheet
        isOpen={Boolean(confirmDeletePlace)}
        onClose={() => setConfirmDeletePlace(null)}
        title={t.confirmDeleteTitle}
        subtitle={confirmDeletePlace?.name}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.confirmDeletePlace}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDeletePlaceConfirmed}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.confirmYesDelete}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeletePlace(null)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={Boolean(confirmDeleteApt)}
        onClose={() => setConfirmDeleteApt(null)}
        title={t.confirmDeleteTitle}
        subtitle={confirmDeleteApt?.name}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.confirmDeleteApartment}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDeleteAptConfirmed}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.confirmYesDelete}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteApt(null)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={Boolean(confirmDeletePhoto)}
        onClose={() => setConfirmDeletePhoto(null)}
        title={t.confirmDeleteTitle}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.deletePhoto}؟</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDeletePhoto}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.confirmYesDelete}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeletePhoto(null)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={Boolean(confirmCheckoutTarget)}
        onClose={() => setConfirmCheckoutTarget(null)}
        title={t.checkoutToCleaningBtn}
        subtitle={
          confirmCheckoutTarget
            ? `${confirmCheckoutTarget.apt.placeName} · ${confirmCheckoutTarget.apt.name}`
            : undefined
        }
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.confirmCheckoutMsg}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmCheckoutToCleaning}
              className="min-h-[46px] flex-1 rounded-xl bg-[#D97706] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.checkoutToCleaningBtn}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCheckoutTarget(null)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={Boolean(confirmCancelUpcomingTarget)}
        onClose={() => setConfirmCancelUpcomingTarget(null)}
        title={t.cancelBookingBtn}
        subtitle={
          confirmCancelUpcomingTarget
            ? `${confirmCancelUpcomingTarget.placeName} · ${confirmCancelUpcomingTarget.apartmentName}`
            : undefined
        }
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.confirmCancelBookingMsg}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmCancelUpcoming}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.cancelBookingBtn}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCancelUpcomingTarget(null)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={confirmCleanStartOpen}
        onClose={() => setConfirmCleanStartOpen(false)}
        title={t.cleanStartTitle}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            {t.confirmCleanStartMsg}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmCleanStart}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.cleanStartBtn}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCleanStartOpen(false)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
