import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import {
  activateUpcomingBooking,
  cancelBooking,
  createBooking,
  createPlatform,
  deleteBooking,
  endBookingEarly,
  updateBooking,
} from '../services/firestoreActions';
import {
  Apartment,
  Booking,
  BookingPlatform,
  Language,
  Place,
  StaffUser,
  TimeFormat,
} from '../types/apartments';
import {
  buildRiyadhIso,
  extractRiyadhDateHourMinute,
  formatRiyadhDate,
  formatRiyadhDateTime,
  getRemainingTime,
  getRiyadhCurrentHourMinute,
  getRiyadhTodayDateStr,
  normalizeDecimalInput,
  normalizeIntegerInput,
  shiftRiyadhDateTime,
} from '../utils/riyadhTime';
import { BottomSheet } from './BottomSheet';

const DEFAULT_PLATFORMS = ['Booking.com', 'Airbnb', 'Gathern / جاذر إن', 'مباشر / Direct'];

const QUICK_HOURS = [
  { hour: 12, labelAr: '12:00 م', labelEn: '12:00 PM', isDefault: true },
  { hour: 14, labelAr: '2:00 م', labelEn: '2:00 PM', isDefault: false },
  { hour: 16, labelAr: '4:00 م', labelEn: '4:00 PM', isDefault: false },
  { hour: 18, labelAr: '6:00 م', labelEn: '6:00 PM', isDefault: false },
  { hour: 22, labelAr: '10:00 م', labelEn: '10:00 PM', isDefault: false },
  { hour: 0, labelAr: '12:00 ص', labelEn: '12:00 AM', isDefault: false },
];

const QUICK_DAYS = [
  { days: 0, labelAr: 'اليوم', labelEn: 'Today' },
  { days: 1, labelAr: 'يوم واحد', labelEn: '1 Day' },
  { days: 2, labelAr: 'يومين', labelEn: '2 Days' },
  { days: 3, labelAr: '3 أيام', labelEn: '3 Days' },
  { days: 7, labelAr: 'أسبوع', labelEn: '1 Week' },
];

const QUICK_START_OFFSETS = [
  { days: 1, labelAr: 'غداً', labelEn: 'Tomorrow' },
  { days: 3, labelAr: 'بعد 3 أيام', labelEn: 'In 3 Days' },
  { days: 7, labelAr: 'بعد أسبوع', labelEn: 'In 1 Week' },
  { days: 14, labelAr: 'بعد أسبوعين', labelEn: 'In 2 Weeks' },
];

interface BookingSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  platforms: BookingPlatform[];
  initialApartment?: Apartment | null;
  initialPlaceId?: string;
  initialBookingMode?: 'immediate' | 'upcoming';
  editingBooking?: Booking | null;
}

export const BookingSheet: React.FC<BookingSheetProps> = ({
  isOpen,
  onClose,
  lang,
  timeFormat,
  actor,
  places,
  apartments,
  platforms,
  initialApartment,
  initialPlaceId,
  initialBookingMode,
  editingBooking,
}) => {
  const t = TRANSLATIONS[lang];

  const [selectedApartmentId, setSelectedApartmentId] = useState<string>('');
  const [bookingMode, setBookingMode] = useState<'immediate' | 'upcoming'>('immediate');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [platform, setPlatform] = useState(DEFAULT_PLATFORMS[0]);
  const [showAddPlatform, setShowAddPlatform] = useState(false);
  const [newPlatformName, setNewPlatformName] = useState('');
  const [price, setPrice] = useState('');
  const [desiredPrice, setDesiredPrice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState(getRiyadhTodayDateStr());
  const [endHour, setEndHour] = useState(12);
  const [endMinute, setEndMinute] = useState(0);
  const [durDays, setDurDays] = useState('1');
  const [durHours, setDurHours] = useState('0');
  const [durMinutes, setDurMinutes] = useState('0');
  const [showAdvancedTime, setShowAdvancedTime] = useState(false);
  const [bookingStatus, setBookingStatus] = useState<Booking['status']>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    'early_end' | 'cancel' | 'delete_forever' | null
  >(null);

  const allPlatformOptions = useMemo(() => {
    const names = new Set<string>(DEFAULT_PLATFORMS);
    platforms.forEach((p) => {
      if (p.name) names.add(p.name);
    });
    if (editingBooking?.platform) names.add(editingBooking.platform);
    return Array.from(names);
  }, [platforms, editingBooking]);

  const selectableApartments = useMemo(() => {
    const base = initialPlaceId && !editingBooking
      ? apartments.filter((a) => a.placeId === initialPlaceId)
      : apartments;
    if (editingBooking || bookingMode === 'upcoming') return base.length > 0 ? base : apartments;
    const avail = base.filter((a) => a.status === 'available' || a.id === initialApartment?.id);
    return avail.length > 0 ? avail : apartments.filter((a) => a.status === 'available' || a.id === initialApartment?.id);
  }, [apartments, editingBooking, bookingMode, initialApartment, initialPlaceId]);

  const initializedForRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedForRef.current = null;
      return;
    }

    const sig = editingBooking
      ? `edit:${editingBooking.id}`
      : `new:${initialApartment?.id || 'any'}:${initialPlaceId || 'all'}:${initialBookingMode || 'immediate'}`;
    if (initializedForRef.current === sig) {
      return;
    }
    initializedForRef.current = sig;

    setErrorMsg(null);
    setConfirmAction(null);
    setShowAddPlatform(false);
    setNewPlatformName('');
    setShowAdvancedTime(false);

    if (editingBooking) {
      setSelectedApartmentId(editingBooking.apartmentId);
      setGuestName(editingBooking.guestName);
      setGuestPhone(editingBooking.guestPhone);
      setPlatform(editingBooking.platform);
      setPrice(String(editingBooking.price));
      setDesiredPrice(
        typeof editingBooking.desiredPrice === 'number'
          ? String(editingBooking.desiredPrice)
          : ''
      );
      setStartDate(editingBooking.startDate || getRiyadhTodayDateStr());
      const parsed = extractRiyadhDateHourMinute(editingBooking.endAt);
      setEndDate(parsed.dateStr);
      setEndHour(parsed.hour);
      setEndMinute(parsed.minute);
      setBookingStatus(editingBooking.status);
      setBookingMode(editingBooking.status === 'upcoming' ? 'upcoming' : 'immediate');
      setNotes(editingBooking.notes || '');

      const startMs = editingBooking.startDate
        ? new Date(`${editingBooking.startDate}T12:00:00+03:00`).getTime()
        : Date.now();
      const endMs = new Date(editingBooking.endAt).getTime();
      if (!Number.isNaN(endMs) && !Number.isNaN(startMs) && endMs > startMs) {
        const diffMins = Math.round((endMs - startMs) / 60000);
        setDurDays(String(Math.floor(diffMins / (60 * 24))));
        setDurHours(String(Math.floor((diffMins % (60 * 24)) / 60)));
        setDurMinutes(String(diffMins % 60));
      } else {
        setDurDays('1');
        setDurHours('0');
        setDurMinutes('0');
      }
      return;
    }

    const nextMode = initialBookingMode === 'upcoming' ? 'upcoming' : 'immediate';
    const scopedPool = initialPlaceId
      ? apartments.filter((a) => a.placeId === initialPlaceId)
      : apartments;
    const pool = scopedPool.length > 0 ? scopedPool : apartments;
    const defaultApt =
      initialApartment ||
      (nextMode === 'upcoming' ? pool[0] : pool.find((a) => a.status === 'available')) ||
      pool[0];
    setSelectedApartmentId(defaultApt?.id || '');
    setBookingMode(nextMode);
    setGuestName('');
    setGuestPhone('');
    setPlatform(allPlatformOptions[0] || DEFAULT_PLATFORMS[0]);
    setPrice('');
    setDesiredPrice('');
    const todayStr = getRiyadhTodayDateStr();
    const initialStart =
      nextMode === 'upcoming'
        ? shiftRiyadhDateTime(todayStr, 12, 0, 7 * 1440).dateStr
        : todayStr;
    setStartDate(initialStart);
    const checkout = shiftRiyadhDateTime(initialStart, 12, 0, 24 * 60);
    setEndDate(checkout.dateStr);
    setEndHour(12);
    setEndMinute(0);
    setDurDays('1');
    setDurHours('0');
    setDurMinutes('0');
    setBookingStatus(nextMode === 'upcoming' ? 'upcoming' : 'active');
    setNotes('');
  }, [
    isOpen,
    editingBooking,
    initialApartment,
    initialPlaceId,
    initialBookingMode,
    apartments,
    allPlatformOptions,
  ]);

  const targetApartment = useMemo(
    () => apartments.find((a) => a.id === selectedApartmentId) || null,
    [apartments, selectedApartmentId]
  );

  const previewEndIso = useMemo(
    () => (endDate ? buildRiyadhIso(endDate, endHour, endMinute) : ''),
    [endDate, endHour, endMinute]
  );

  const previewRemaining = useMemo(
    () => getRemainingTime(previewEndIso, lang),
    [previewEndIso, lang]
  );

  const activeDayPreset = useMemo(() => {
    const base = startDate || getRiyadhTodayDateStr();
    const match = QUICK_DAYS.find((d) => {
      const target = shiftRiyadhDateTime(base, 12, 0, d.days * 1440).dateStr;
      return target === endDate;
    });
    return match ? match.days : null;
  }, [startDate, endDate]);

  const formatHourOption = (hour24: number) => {
    if (timeFormat === '24h') {
      return `${String(hour24).padStart(2, '0')}:00`;
    }
    const suffix = hour24 >= 12 ? (lang === 'ar' ? 'م' : 'PM') : lang === 'ar' ? 'ص' : 'AM';
    const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    return `${h12} ${suffix}`;
  };

  const applyStartDateWithShift = (nextStartDate: string) => {
    if (!nextStartDate) return;
    const daysCount = Math.max(1, Number(durDays) || 1);
    setStartDate(nextStartDate);
    const shifted = shiftRiyadhDateTime(nextStartDate, endHour, endMinute, daysCount * 1440);
    setEndDate(shifted.dateStr);
    if (nextStartDate > getRiyadhTodayDateStr()) {
      setBookingMode('upcoming');
    }
  };

  const handleSelectBookingMode = (nextMode: 'immediate' | 'upcoming') => {
    setBookingMode(nextMode);
    const todayStr = getRiyadhTodayDateStr();
    if (nextMode === 'upcoming') {
      if (!startDate || startDate <= todayStr) {
        const weekAhead = shiftRiyadhDateTime(todayStr, 12, 0, 7 * 1440).dateStr;
        applyStartDateWithShift(weekAhead);
      }
      if (!selectedApartmentId && apartments[0]) {
        setSelectedApartmentId(apartments[0].id);
      }
    } else {
      const daysCount = Math.max(1, Number(durDays) || 1);
      setStartDate(todayStr);
      setEndDate(shiftRiyadhDateTime(todayStr, endHour, endMinute, daysCount * 1440).dateStr);
      const currentApt = apartments.find((a) => a.id === selectedApartmentId);
      if (currentApt && currentApt.status !== 'available' && currentApt.id !== initialApartment?.id) {
        const avail = apartments.find((a) => a.status === 'available');
        setSelectedApartmentId(avail?.id || '');
      }
    }
  };

  const applyQuickDays = (days: number) => {
    const base = startDate || getRiyadhTodayDateStr();
    const shifted = shiftRiyadhDateTime(base, endHour, endMinute, days * 1440);
    setEndDate(shifted.dateStr);
    setDurDays(String(days));
    setDurHours('0');
    setDurMinutes('0');
  };

  const applyQuickHour = (hour: number) => {
    setEndHour(hour);
    setEndMinute(0);
  };

  const applyDuration = (anchor: 'now' | 'start') => {
    const d = Math.max(0, Number(durDays) || 0);
    const h = Math.max(0, Number(durHours) || 0);
    const m = Math.max(0, Number(durMinutes) || 0);
    const totalMinutes = d * 24 * 60 + h * 60 + m;

    if (anchor === 'now') {
      const nowToday = getRiyadhTodayDateStr();
      const nowHm = getRiyadhCurrentHourMinute();
      const shifted = shiftRiyadhDateTime(nowToday, nowHm.hour, nowHm.minute, totalMinutes);
      setEndDate(shifted.dateStr);
      setEndHour(shifted.hour);
      setEndMinute(shifted.minute);
    } else {
      const baseDate = startDate || getRiyadhTodayDateStr();
      const shifted = shiftRiyadhDateTime(baseDate, endHour, endMinute, totalMinutes);
      setEndDate(shifted.dateStr);
      setEndHour(shifted.hour);
      setEndMinute(shifted.minute);
    }
  };

  const handleQuickShift = (deltaMinutes: number) => {
    const shifted = shiftRiyadhDateTime(endDate, endHour, endMinute, deltaMinutes);
    setEndDate(shifted.dateStr);
    setEndHour(shifted.hour);
    setEndMinute(shifted.minute);
  };

  const handleTimeInputChange = (timeStr: string) => {
    const [hhStr, mmStr] = timeStr.split(':');
    const hh = Number(hhStr);
    const mm = Number(mmStr);
    if (!Number.isNaN(hh) && hh >= 0 && hh <= 23) setEndHour(hh);
    if (!Number.isNaN(mm) && mm >= 0 && mm <= 59) setEndMinute(mm);
  };

  const handleAddPlatform = async () => {
    const clean = newPlatformName.trim();
    if (!clean) return;
    setSaving(true);
    try {
      await createPlatform(actor, clean);
      setPlatform(clean);
      setNewPlatformName('');
      setShowAddPlatform(false);
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر إضافة المنصة' : 'Could not add platform');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!targetApartment) {
      setErrorMsg(lang === 'ar' ? 'يرجى اختيار الشقة أولاً' : 'Please select an apartment');
      return;
    }
    const cleanGuestName = guestName.trim();
    const cleanGuestPhone = guestPhone.trim();
    const cleanPriceStr = normalizeDecimalInput(price).trim();
    const numericPrice = cleanPriceStr === '' ? 0 : Number(cleanPriceStr);
    if (Number.isNaN(numericPrice) || numericPrice < 0 || numericPrice > 10000000) {
      setErrorMsg(
        lang === 'ar' ? 'يرجى إدخال سعر زبون صحيح' : 'Please enter a valid customer price'
      );
      return;
    }

    const cleanDesiredStr = normalizeDecimalInput(desiredPrice).trim();
    const numericDesired =
      cleanDesiredStr === '' ? undefined : Number(cleanDesiredStr);
    if (
      numericDesired !== undefined &&
      (Number.isNaN(numericDesired) || numericDesired < 0 || numericDesired > 10000000)
    ) {
      setErrorMsg(
        lang === 'ar' ? 'يرجى إدخال السعر المطلوب بشكل صحيح' : 'Please enter a valid desired price'
      );
      return;
    }

    if (!endDate) {
      setErrorMsg(lang === 'ar' ? 'يرجى تحديد تاريخ الانتهاء' : 'Please select an end date');
      return;
    }

    const endAtIso = buildRiyadhIso(endDate, endHour, endMinute);
    setSaving(true);
    try {
      if (editingBooking) {
        await updateBooking(actor, editingBooking, {
          targetApartment,
          guestName: cleanGuestName,
          guestPhone: cleanGuestPhone,
          platform,
          price: numericPrice,
          desiredPrice: numericDesired,
          startDate: startDate || undefined,
          endAt: endAtIso,
          notes: notes || undefined,
          status: bookingStatus,
        });
      } else {
        await createBooking(actor, targetApartment, {
          guestName: cleanGuestName,
          guestPhone: cleanGuestPhone,
          platform,
          price: numericPrice,
          desiredPrice: numericDesired,
          startDate: startDate || undefined,
          endAt: endAtIso,
          notes: notes || undefined,
          status: bookingMode === 'upcoming' ? 'upcoming' : 'active',
        });
      }
      onClose();
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر حفظ الحجز، تحقق من البيانات' : 'Failed to save booking');
    } finally {
      setSaving(false);
    }
  };

  const handleActivateUpcoming = async () => {
    if (!editingBooking) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await activateUpcomingBooking(actor, editingBooking);
      onClose();
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر تفعيل الحجز المسبق' : 'Failed to activate advance booking');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmEarlyEnd = async () => {
    if (!editingBooking) return;
    setSaving(true);
    try {
      await endBookingEarly(actor, editingBooking);
      onClose();
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر إنهاء الحجز' : 'Failed to end booking');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!editingBooking) return;
    setSaving(true);
    try {
      await cancelBooking(actor, editingBooking);
      onClose();
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر إلغاء الحجز' : 'Failed to cancel booking');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteForever = async () => {
    if (!editingBooking) return;
    setSaving(true);
    try {
      const linkedApt = apartments.find((a) => a.id === editingBooking.apartmentId);
      await deleteBooking(actor, editingBooking, linkedApt);
      onClose();
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر حذف الحجز' : 'Failed to delete booking');
    } finally {
      setSaving(false);
    }
  };

  const placeNameDisplay =
    targetApartment?.placeName ||
    places.find((p) => p.id === targetApartment?.placeId)?.name ||
    '';

  const timeInputValue = `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={editingBooking ? t.editBookingTitle : t.bookingScreenTitle}
      subtitle={
        targetApartment ? `${placeNameDisplay} · ${targetApartment.name}` : undefined
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-semibold text-[#B91C1C]"
          >
            {errorMsg}
          </div>
        )}

        {/* Immediate vs Advance Pre-Booking Mode Switch (New Booking) */}
        {!editingBooking && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#334155] dark:bg-[#0F172A]">
              <button
                type="button"
                onClick={() => handleSelectBookingMode('immediate')}
                className={`min-h-[40px] rounded-lg px-2 text-xs font-bold transition-colors ${
                  bookingMode === 'immediate'
                    ? 'bg-[#0F172A] text-white shadow-xs dark:bg-[#0D9488]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                }`}
              >
                {t.advanceBookingModeImmediate}
              </button>
              <button
                type="button"
                onClick={() => handleSelectBookingMode('upcoming')}
                className={`min-h-[40px] rounded-lg px-2 text-xs font-bold transition-colors ${
                  bookingMode === 'upcoming'
                    ? 'bg-[#4F46E5] text-white shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                }`}
              >
                {t.advanceBookingModeUpcoming}
              </button>
            </div>

            {bookingMode === 'upcoming' && (
              <div className="rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/70 p-3.5 space-y-2.5 dark:border-[#3730A3] dark:bg-[#1E1B4B]/45">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3730A3] dark:text-[#C7D2FE]">
                    {t.advanceBookingCheckInDate}
                  </span>
                  <span className="text-[11px] font-bold text-[#4F46E5] tabular-nums dark:text-[#A5B4FC]">
                    {formatRiyadhDate(startDate, lang)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_START_OFFSETS.map((preset) => {
                    const targetDate = shiftRiyadhDateTime(
                      getRiyadhTodayDateStr(),
                      12,
                      0,
                      preset.days * 1440
                    ).dateStr;
                    const active = startDate === targetDate;
                    return (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => applyStartDateWithShift(targetDate)}
                        className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                          active
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : 'border-[#C7D2FE] bg-white text-[#312E81] hover:border-[#4F46E5] dark:border-[#3730A3] dark:bg-[#0F172A] dark:text-[#C7D2FE]'
                        }`}
                      >
                        {lang === 'ar' ? preset.labelAr : preset.labelEn}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="date"
                  dir="ltr"
                  value={startDate}
                  onChange={(e) => applyStartDateWithShift(e.target.value)}
                  className="h-[42px] w-full rounded-xl border border-[#C7D2FE] bg-white px-3 text-xs font-bold text-[#0F172A] tabular-nums focus:border-[#4F46E5] focus:outline-none dark:border-[#3730A3] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
                <p className="text-[11px] font-medium text-[#4338CA] dark:text-[#A5B4FC]">
                  {t.advanceBookingNoteHint}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Apartment Selector (only shown when needed or pre-booking allows all) */}
        {(editingBooking || !initialApartment || bookingMode === 'upcoming') && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.placeField} / {t.apartmentField}
            </label>
            <select
              value={selectedApartmentId}
              onChange={(e) => setSelectedApartmentId(e.target.value)}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-medium text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              {selectableApartments.length === 0 ? (
                <option value="">{t.noUnitsInStatus}</option>
              ) : (
                selectableApartments.map((apt) => {
                  const statusSuffix =
                    apt.status === 'reserved'
                      ? ` (${t.statusReserved})`
                      : apt.status === 'cleaning'
                        ? ` (${t.statusCleaning})`
                        : '';
                  return (
                    <option key={apt.id} value={apt.id}>
                      {apt.placeName} — {apt.name}
                      {statusSuffix}
                    </option>
                  );
                })
              )}
            </select>
          </div>
        )}

        {/* Guest Name & Phone (Optional) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.guestNameLabel}
            </label>
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder={t.guestNamePlaceholder}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.guestPhoneLabel}
            </label>
            <input
              type="tel"
              dir="ltr"
              value={guestPhone}
              onChange={(e) => setGuestPhone(e.target.value)}
              placeholder="05XXXXXXXX"
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-left text-sm text-[#0F172A] tabular-nums focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
        </div>

        {/* 1-Tap Booking Platform Chips */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.platformLabel} *
            </label>
            <button
              type="button"
              onClick={() => setShowAddPlatform((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.addNewPlatform}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allPlatformOptions.map((opt) => {
              const active = platform === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setPlatform(opt)}
                  className={`min-h-[38px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                    active
                      ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          {showAddPlatform && (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                value={newPlatformName}
                onChange={(e) => setNewPlatformName(e.target.value)}
                placeholder={t.newPlatformPlaceholder}
                className="h-[42px] flex-1 rounded-xl border border-[#0D9488] bg-white px-3 text-sm text-[#0F172A] focus:outline-none dark:bg-[#0F172A] dark:text-[#F1F5F9]"
              />
              <button
                type="button"
                disabled={saving || !newPlatformName.trim()}
                onClick={handleAddPlatform}
                className="min-h-[42px] rounded-xl bg-[#0D9488] px-4 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                {t.save}
              </button>
            </div>
          )}
        </div>

        {/* Prices */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.priceSarLabel}
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={price}
              onChange={(e) => setPrice(normalizeDecimalInput(e.target.value))}
              placeholder="0"
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-left text-sm font-semibold text-[#0F172A] tabular-nums focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.desiredPriceSarLabel}
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={desiredPrice}
              onChange={(e) => setDesiredPrice(normalizeDecimalInput(e.target.value))}
              placeholder={price || '0'}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-left text-sm font-semibold text-[#0D9488] tabular-nums focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#5EEAD4]"
            />
          </div>
        </div>

        {/* Simple & Fast Checkout Time Picker (Defaults to 12:00 PM) */}
        <div className="rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3 dark:border-[#334155] dark:bg-[#0F172A]">
          {/* Live Summary Banner */}
          <div className="rounded-xl border border-[#0D9488]/25 bg-white px-3 py-2.5 space-y-1.5 dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[#0D9488]" />
                <div className="text-xs font-bold text-[#0F172A] tabular-nums dark:text-[#F1F5F9]">
                  {t.bookingEndAt}:{' '}
                  <span className="text-[#0D9488] dark:text-[#5EEAD4]">
                    {previewEndIso ? formatRiyadhDateTime(previewEndIso, lang, timeFormat) : '—'}
                  </span>
                </div>
              </div>
              <span className="rounded-md bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857] tabular-nums dark:bg-[#064E3B] dark:text-[#6EE7B7]">
                {previewRemaining.label}
              </span>
            </div>
            <div className="text-[11px] font-semibold text-[#64748B] tabular-nums dark:text-[#94A3B8]">
              {t.checkInLabel}:{' '}
              <span className="text-[#0F172A] dark:text-[#E2E8F0]">
                {formatRiyadhDate(startDate || getRiyadhTodayDateStr(), lang)}
              </span>
            </div>
          </div>

          {/* 1-Tap Days Selection */}
          <div>
            <span className="mb-1.5 block text-[11px] font-bold text-[#475569] dark:text-[#CBD5E1]">
              {lang === 'ar' ? 'مدة الحجز (الأيام)' : 'Booking Duration'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_DAYS.map((preset) => {
                const active = activeDayPreset === preset.days;
                return (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => applyQuickDays(preset.days)}
                    className={`min-h-[36px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#0D9488] bg-[#0D9488] text-white'
                        : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#111827] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {lang === 'ar' ? preset.labelAr : preset.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1-Tap Checkout Hour Presets (Default 12:00 PM) */}
          <div>
            <span className="mb-1.5 block text-[11px] font-bold text-[#475569] dark:text-[#CBD5E1]">
              {lang === 'ar'
                ? 'وقت انتهاء الحجز (الافتراضي 12 الظهر)'
                : 'Checkout Time (Default 12:00 PM)'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_HOURS.map((qh) => {
                const active = endHour === qh.hour && endMinute === 0;
                const label = lang === 'ar' ? qh.labelAr : qh.labelEn;
                return (
                  <button
                    key={qh.hour}
                    type="button"
                    onClick={() => applyQuickHour(qh.hour)}
                    className={`min-h-[36px] rounded-xl border px-3 text-xs font-bold tabular-nums transition-colors ${
                      active
                        ? 'border-[#0F172A] bg-[#0F172A] text-[#86F2E4] dark:border-[#0D9488] dark:bg-[#0D9488] dark:text-white'
                        : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#111827] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {label}
                    {qh.isDefault && lang === 'ar' ? ' · افتراضي' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fast 1-Tap Fine Tuning */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {[
              { label: lang === 'ar' ? '-1 يوم' : '-1d', mins: -1440 },
              { label: lang === 'ar' ? '-1 ساعة' : '-1h', mins: -60 },
              { label: lang === 'ar' ? '+30 د' : '+30m', mins: 30 },
              { label: lang === 'ar' ? '+1 ساعة' : '+1h', mins: 60 },
              { label: lang === 'ar' ? '+1 يوم' : '+1d', mins: 1440 },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => handleQuickShift(btn.mins)}
                className="min-h-[32px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-bold text-[#475569] hover:border-[#0D9488] hover:text-[#0D9488] tabular-nums dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1]"
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Collapsible Manual / Custom Time Controls */}
          <button
            type="button"
            onClick={() => setShowAdvancedTime((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-dashed border-[#CBD5E1] bg-white/70 px-3 py-2 text-[11px] font-bold text-[#475569] hover:border-[#0D9488] hover:text-[#0D9488] dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1]"
          >
            <span className="flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" />
              <span>
                {lang === 'ar'
                  ? 'تعديل التاريخ أو الوقت يدوياً (خيارات مخصصة)'
                  : 'Custom Date & Time Options'}
              </span>
            </span>
            {showAdvancedTime ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showAdvancedTime && (
            <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3 dark:border-[#334155] dark:bg-[#111827]">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {t.startDateLabel}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-[40px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {t.endDateLabel}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-[40px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {t.directTimeInputLabel}
                  </label>
                  <input
                    type="time"
                    dir="ltr"
                    value={timeInputValue}
                    onChange={(e) => handleTimeInputChange(e.target.value)}
                    className="h-[40px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {t.endHourLabel}
                  </label>
                  <select
                    value={endHour}
                    onChange={(e) => setEndHour(Number(e.target.value))}
                    className="h-[38px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {formatHourOption(h)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {t.endMinuteLabel}
                  </label>
                  <select
                    value={endMinute}
                    onChange={(e) => setEndMinute(Number(e.target.value))}
                    className="h-[38px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  >
                    {Array.from({ length: 60 }, (_, m) => (
                      <option key={m} value={m}>
                        {String(m).padStart(2, '0')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="border-t border-[#F1F5F9] pt-2.5 space-y-2 dark:border-[#1E293B]">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      {t.durationDaysLabel}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={durDays}
                      onChange={(e) => setDurDays(normalizeIntegerInput(e.target.value))}
                      className="h-[36px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-center text-xs font-bold text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      {t.durationHoursLabel}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={durHours}
                      onChange={(e) => setDurHours(normalizeIntegerInput(e.target.value))}
                      className="h-[36px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-center text-xs font-bold text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      {t.durationMinutesLabel}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={durMinutes}
                      onChange={(e) => setDurMinutes(normalizeIntegerInput(e.target.value))}
                      className="h-[36px] w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-center text-xs font-bold text-[#0F172A] tabular-nums dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => applyDuration('now')}
                    className="min-h-[36px] rounded-lg bg-[#0D9488] px-2 text-[11px] font-bold text-white hover:bg-[#0F766E]"
                  >
                    {t.applyDurationFromNowBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDuration('start')}
                    className="min-h-[36px] rounded-lg border border-[#0D9488] bg-[#ECFDF5] px-2 text-[11px] font-bold text-[#047857] hover:bg-[#D1FAE5] dark:bg-[#064E3B]/60 dark:text-[#6EE7B7]"
                  >
                    {t.applyDurationFromStartBtn}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Booking Status Manual Override (when editing) */}
        {editingBooking && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.bookingStatusField}
            </label>
            <select
              value={bookingStatus}
              onChange={(e) => setBookingStatus(e.target.value as Booking['status'])}
              className="h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-bold text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="active">{t.bookingStatusActive}</option>
              <option value="upcoming">{t.bookingStatusUpcoming}</option>
              <option value="ended_early">{t.bookingStatusEndedEarly}</option>
              <option value="completed">{t.bookingStatusCompleted}</option>
              <option value="cancelled">{t.bookingStatusCancelled}</option>
            </select>
          </div>
        )}

        {/* Notes (single clean input) */}
        <div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.bookingNotesLabel}
            className="h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
          />
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={saving || (!editingBooking && selectableApartments.length === 0)}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B] disabled:opacity-50 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
        >
          <CheckCircle2 className="h-4 w-4 text-[#86F2E4] dark:text-white" />
          <span>{saving ? t.saving : editingBooking ? t.saveBookingBtn : t.confirmBookingBtn}</span>
        </button>

        {/* Booking Actions: Early Checkout, Cancel & Permanent Delete */}
        {editingBooking && (
          <div className="space-y-2.5 border-t border-[#E2E8F0] pt-4 dark:border-[#1E293B]">
            {confirmAction === 'early_end' ? (
              <div className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-3.5 space-y-2.5 dark:border-[#92400E] dark:bg-[#451A03]/50">
                <p className="text-xs font-semibold text-[#92400E] dark:text-[#FDE68A]">
                  {t.confirmEarlyEndMsg}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmEarlyEnd}
                    className="min-h-[44px] flex-1 rounded-xl bg-[#D97706] px-3 text-xs font-bold text-white hover:bg-[#B45309]"
                  >
                    {t.endBookingNowBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                  >
                    {t.cancel}
                  </button>
                </div>
              </div>
            ) : confirmAction === 'cancel' ? (
              <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 space-y-2.5 dark:border-[#7F1D1D] dark:bg-[#450A0A]/50">
                <p className="text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                  {t.confirmCancelBookingMsg}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmCancelBooking}
                    className="min-h-[44px] flex-1 rounded-xl bg-[#EF4444] px-3 text-xs font-bold text-white hover:bg-[#DC2626]"
                  >
                    {t.cancelBookingBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                  >
                    {t.cancel}
                  </button>
                </div>
              </div>
            ) : confirmAction === 'delete_forever' ? (
              <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 space-y-2.5 dark:border-[#7F1D1D] dark:bg-[#450A0A]/50">
                <p className="text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                  {t.confirmDeleteBookingForeverMsg}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmDeleteForever}
                    className="min-h-[44px] flex-1 rounded-xl bg-[#B91C1C] px-3 text-xs font-bold text-white hover:bg-[#991B1B]"
                  >
                    {t.confirmYesDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                  >
                    {t.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {editingBooking.status === 'upcoming' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleActivateUpcoming}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-3 text-xs font-bold text-white hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{t.advanceBookingActivateBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction('cancel')}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/50 dark:text-[#FCA5A5]"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>{t.cancelBookingBtn}</span>
                    </button>
                  </div>
                )}
                {editingBooking.status === 'active' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setConfirmAction('early_end')}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3 text-xs font-bold text-[#B45309] hover:bg-[#FEF3C7] dark:border-[#B45309] dark:bg-[#451A03]/50 dark:text-[#FCD34D]"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>{t.endBookingNowBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction('cancel')}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/50 dark:text-[#FCA5A5]"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>{t.cancelBookingBtn}</span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmAction('delete_forever')}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-bold text-[#EF4444] hover:bg-[#FEF2F2] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#FCA5A5]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{t.deleteBookingForeverBtn}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </form>
    </BottomSheet>
  );
};
