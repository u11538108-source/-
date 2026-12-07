import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react-native';
import { ConfirmSheet } from './ConfirmSheet';
import { SheetModal } from './SheetModal';
import {
  AppTextInput,
  FieldLabel,
  OutlineButton,
  PrimaryButton,
  SegmentedTabs,
} from './UiPrimitives';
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
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import {
  Apartment,
  Booking,
  BookingPlatform,
  Language,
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

const QUICK_DAYS = [
  { days: 0, labelAr: 'اليوم', labelEn: 'Today' },
  { days: 1, labelAr: 'يوم واحد', labelEn: '1 Day' },
  { days: 2, labelAr: 'يومين', labelEn: '2 Days' },
  { days: 3, labelAr: '3 أيام', labelEn: '3 Days' },
  { days: 7, labelAr: 'أسبوع', labelEn: '1 Week' },
];

const QUICK_HOURS = [
  { hour: 12, labelAr: '12:00 م (افتراضي)', labelEn: '12:00 PM (Default)' },
  { hour: 14, labelAr: '2:00 م', labelEn: '2:00 PM' },
  { hour: 16, labelAr: '4:00 م', labelEn: '4:00 PM' },
  { hour: 18, labelAr: '6:00 م', labelEn: '6:00 PM' },
  { hour: 22, labelAr: '10:00 م', labelEn: '10:00 PM' },
  { hour: 0, labelAr: '12:00 ص', labelEn: '12:00 AM' },
];

const QUICK_START_OFFSETS = [
  { days: 1, labelAr: 'غداً', labelEn: 'Tomorrow' },
  { days: 3, labelAr: 'بعد 3 أيام', labelEn: 'In 3 Days' },
  { days: 7, labelAr: 'بعد أسبوع', labelEn: 'In 1 Week' },
  { days: 14, labelAr: 'بعد أسبوعين', labelEn: 'In 2 Weeks' },
];

interface BookingModalProps {
  visible: boolean;
  onClose: () => void;
  lang: Language;
  timeFormat?: TimeFormat;
  actor: StaffUser;
  apartment: Apartment | null;
  apartments: Apartment[];
  initialBookingMode?: 'immediate' | 'upcoming';
  initialPlaceId?: string;
  editingBooking: Booking | null;
  platforms: BookingPlatform[];
}

export const BookingModal: React.FC<BookingModalProps> = ({
  visible,
  onClose,
  lang,
  timeFormat = '12h',
  actor,
  apartment,
  apartments,
  initialBookingMode,
  initialPlaceId,
  editingBooking,
  platforms,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [targetAptId, setTargetAptId] = useState('');
  const [bookingMode, setBookingMode] = useState<'immediate' | 'upcoming'>('immediate');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [platform, setPlatform] = useState('');
  const [addingPlatform, setAddingPlatform] = useState(false);
  const [newPlatformName, setNewPlatformName] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [desiredPriceStr, setDesiredPriceStr] = useState('');
  const [startDate, setStartDate] = useState(getRiyadhTodayDateStr());
  const [endDate, setEndDate] = useState(getRiyadhTodayDateStr());
  const [endHour, setEndHour] = useState(12);
  const [endMinute, setEndMinute] = useState(0);
  const [durationDays, setDurationDays] = useState('1');
  const [durationHours, setDurationHours] = useState('0');
  const [durationMinutes, setDurationMinutes] = useState('0');
  const [showAdvancedTime, setShowAdvancedTime] = useState(false);
  const [bookingStatus, setBookingStatus] = useState<Booking['status']>('active');
  const [notes, setNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'early' | 'cancel' | 'delete' | null>(null);

  const platformNames = useMemo(() => {
    const base = ['Gathern', 'Booking', 'Airbnb', 'Direct'];
    const merged = new Set([...base, ...platforms.map((p) => p.name)]);
    if (editingBooking?.platform) merged.add(editingBooking.platform);
    return Array.from(merged);
  }, [platforms, editingBooking]);

  useEffect(() => {
    if (!visible) return;
    setErrMsg(null);
    setAddingPlatform(false);
    setNewPlatformName('');
    setConfirmMode(null);
    setShowAdvancedTime(false);

    if (editingBooking) {
      setTargetAptId(editingBooking.apartmentId);
      setGuestName(editingBooking.guestName);
      setGuestPhone(editingBooking.guestPhone);
      setPlatform(editingBooking.platform);
      setPriceStr(String(editingBooking.price ?? ''));
      setDesiredPriceStr(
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
      setDurationDays('1');
      setDurationHours('0');
      setDurationMinutes('0');
    } else {
      const nextMode = initialBookingMode === 'upcoming' ? 'upcoming' : 'immediate';
      const scopedPool = initialPlaceId
        ? apartments.filter((a) => a.placeId === initialPlaceId)
        : apartments;
      const defaultApt =
        apartment ||
        (nextMode === 'upcoming'
          ? scopedPool[0] || apartments[0]
          : scopedPool.find((a) => a.status === 'available') ||
            apartments.find((a) => a.status === 'available')) ||
        scopedPool[0] ||
        apartments[0];
      setTargetAptId(defaultApt?.id || '');
      setBookingMode(nextMode);
      setGuestName('');
      setGuestPhone('');
      setPlatform(platformNames[0] || 'Direct');
      setPriceStr('');
      setDesiredPriceStr('');
      const today = getRiyadhTodayDateStr();
      const initialStart =
        nextMode === 'upcoming'
          ? shiftRiyadhDateTime(today, 12, 0, 7 * 1440).dateStr
          : today;
      setStartDate(initialStart);
      const checkout = shiftRiyadhDateTime(initialStart, 12, 0, 24 * 60);
      setEndDate(checkout.dateStr);
      setEndHour(12);
      setEndMinute(0);
      setDurationDays('1');
      setDurationHours('0');
      setDurationMinutes('0');
      setBookingStatus(nextMode === 'upcoming' ? 'upcoming' : 'active');
      setNotes('');
    }
  }, [visible, editingBooking, apartment, initialBookingMode, initialPlaceId]);

  const effectiveApartment = useMemo(() => {
    return (
      apartments.find((a) => a.id === targetAptId) ||
      apartment ||
      null
    );
  }, [apartments, targetAptId, apartment]);

  const selectableApartments = useMemo(() => {
    const base = initialPlaceId
      ? apartments.filter((a) => a.placeId === initialPlaceId || a.id === apartment?.id)
      : apartments;
    if (editingBooking || bookingMode === 'upcoming') return base;
    return base.filter((a) => a.status === 'available' || a.id === apartment?.id);
  }, [apartments, editingBooking, bookingMode, apartment, initialPlaceId]);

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

  const applyStartDateWithShift = (nextStartDate: string) => {
    if (!nextStartDate) return;
    const daysCount = Math.max(1, Number(normalizeIntegerInput(durationDays)) || 1);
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
      if (!targetAptId && apartments[0]) {
        setTargetAptId(apartments[0].id);
      }
    } else {
      const daysCount = Math.max(1, Number(normalizeIntegerInput(durationDays)) || 1);
      setStartDate(todayStr);
      setEndDate(shiftRiyadhDateTime(todayStr, endHour, endMinute, daysCount * 1440).dateStr);
      const currentApt = apartments.find((a) => a.id === targetAptId);
      if (currentApt && currentApt.status !== 'available' && currentApt.id !== apartment?.id) {
        const avail = apartments.find((a) => a.status === 'available');
        setTargetAptId(avail?.id || '');
      }
    }
  };

  const applyQuickDays = (days: number) => {
    const base = startDate || getRiyadhTodayDateStr();
    const shifted = shiftRiyadhDateTime(base, endHour, endMinute, days * 1440);
    setEndDate(shifted.dateStr);
    setDurationDays(String(days));
    setDurationHours('0');
    setDurationMinutes('0');
  };

  const applyQuickHour = (hour: number) => {
    setEndHour(hour);
    setEndMinute(0);
  };

  const applyDuration = (from: 'now' | 'start') => {
    const days = Math.max(0, Number(normalizeIntegerInput(durationDays)) || 0);
    const hours = Math.max(0, Number(normalizeIntegerInput(durationHours)) || 0);
    const mins = Math.max(0, Number(normalizeIntegerInput(durationMinutes)) || 0);
    const totalMins = days * 24 * 60 + hours * 60 + mins;
    if (totalMins <= 0) return;

    if (from === 'now') {
      const nowHm = getRiyadhCurrentHourMinute();
      const next = shiftRiyadhDateTime(
        getRiyadhTodayDateStr(),
        nowHm.hour,
        nowHm.minute,
        totalMins
      );
      setEndDate(next.dateStr);
      setEndHour(next.hour);
      setEndMinute(next.minute);
    } else {
      const baseDate = startDate || getRiyadhTodayDateStr();
      const next = shiftRiyadhDateTime(baseDate, endHour, endMinute, totalMins);
      setEndDate(next.dateStr);
      setEndHour(next.hour);
      setEndMinute(next.minute);
    }
  };

  const quickShift = (deltaMins: number) => {
    const next = shiftRiyadhDateTime(endDate, endHour, endMinute, deltaMins);
    setEndDate(next.dateStr);
    setEndHour(next.hour);
    setEndMinute(next.minute);
  };

  const handleAddPlatform = async () => {
    const clean = newPlatformName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      await createPlatform(actor, clean);
      setPlatform(clean);
      setNewPlatformName('');
      setAddingPlatform(false);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر إضافة المنصة' : 'Failed to add platform');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!effectiveApartment) return;
    const cleanName = guestName.trim();
    const cleanPhone = guestPhone.trim();
    const cleanPlatform = platform.trim() || 'Direct';

    const parsedPrice = Number(normalizeDecimalInput(priceStr)) || 0;
    const desiredClean = normalizeDecimalInput(desiredPriceStr);
    const parsedDesired = desiredClean !== '' ? Number(desiredClean) : undefined;
    const endAtIso = buildRiyadhIso(endDate || getRiyadhTodayDateStr(), endHour, endMinute);

    setBusy(true);
    setErrMsg(null);
    try {
      if (editingBooking) {
        await updateBooking(actor, editingBooking, {
          targetApartment: effectiveApartment,
          guestName: cleanName,
          guestPhone: cleanPhone,
          platform: cleanPlatform,
          price: parsedPrice,
          desiredPrice: parsedDesired,
          startDate: startDate.trim() || undefined,
          endAt: endAtIso,
          notes: notes.trim() || undefined,
          status: bookingStatus,
        });
      } else {
        await createBooking(actor, effectiveApartment, {
          guestName: cleanName,
          guestPhone: cleanPhone,
          platform: cleanPlatform,
          price: parsedPrice,
          desiredPrice: parsedDesired,
          startDate: startDate.trim() || undefined,
          endAt: endAtIso,
          notes: notes.trim() || undefined,
          status: bookingMode === 'upcoming' ? 'upcoming' : 'active',
        });
      }
      onClose();
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر حفظ الحجز. تأكد من الحقول.' : 'Failed to save booking.');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateUpcoming = async () => {
    if (!editingBooking) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await activateUpcomingBooking(actor, editingBooking);
      onClose();
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر تفعيل الحجز المسبق.' : 'Failed to activate advance booking.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!editingBooking || !confirmMode) return;
    setBusy(true);
    setErrMsg(null);
    try {
      if (confirmMode === 'early') {
        await endBookingEarly(actor, editingBooking);
      } else if (confirmMode === 'cancel') {
        await cancelBooking(actor, editingBooking);
      } else {
        const linked = apartments.find((a) => a.id === editingBooking.apartmentId);
        await deleteBooking(actor, editingBooking, linked);
      }
      setConfirmMode(null);
      onClose();
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر تنفيذ الإجراء.' : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const subtitle = effectiveApartment
    ? `${effectiveApartment.placeName} · ${effectiveApartment.name}`
    : editingBooking
      ? `${editingBooking.placeName} · ${editingBooking.apartmentName}`
      : undefined;

  return (
    <>
      <SheetModal
        visible={visible}
        onClose={onClose}
        title={editingBooking ? t.editBookingTitle : t.bookingScreenTitle}
        subtitle={subtitle}
        isRtl={isRtl}
      >
        {errMsg ? (
          <View style={styles.errBox}>
            <Text style={[styles.errText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {errMsg}
            </Text>
          </View>
        ) : null}

        {!editingBooking ? (
          <View style={styles.block}>
            <SegmentedTabs
              value={bookingMode}
              onChange={handleSelectBookingMode}
              options={[
                { key: 'immediate', label: t.advanceBookingModeImmediate },
                { key: 'upcoming', label: t.advanceBookingModeUpcoming },
              ]}
              isRtl={isRtl}
            />
            {bookingMode === 'upcoming' ? (
              <View style={styles.advanceBox}>
                <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={styles.advanceTitle}>{t.advanceBookingCheckInDate}</Text>
                  <Text style={[styles.advanceDateBadge, TABULAR_NUMS]}>
                    {formatRiyadhDate(startDate, lang)}
                  </Text>
                </View>
                <View style={styles.chipGrid}>
                  {QUICK_START_OFFSETS.map((preset) => {
                    const targetDate = shiftRiyadhDateTime(
                      getRiyadhTodayDateStr(),
                      12,
                      0,
                      preset.days * 1440
                    ).dateStr;
                    const active = startDate === targetDate;
                    return (
                      <TouchableOpacity
                        key={preset.days}
                        onPress={() => applyStartDateWithShift(targetDate)}
                        style={[styles.advanceChip, active && styles.advanceChipActive]}
                      >
                        <Text
                          style={[
                            styles.advanceChipText,
                            active && styles.advanceChipTextActive,
                          ]}
                        >
                          {lang === 'ar' ? preset.labelAr : preset.labelEn}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <AppTextInput
                  value={startDate}
                  onChangeText={applyStartDateWithShift}
                  placeholder="YYYY-MM-DD"
                  forceLtr
                />
                <Text style={[styles.advanceHint, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {t.advanceBookingNoteHint}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {(editingBooking || !apartment || bookingMode === 'upcoming') && selectableApartments.length > 0 ? (
          <View style={styles.block}>
            <FieldLabel text={t.apartmentField} isRtl={isRtl} />
            <View style={styles.chipGrid}>
              {selectableApartments.map((a) => {
                const active = a.id === targetAptId;
                const statusSuffix =
                  a.status === 'reserved'
                    ? ` (${t.statusReserved})`
                    : a.status === 'cleaning'
                      ? ` (${t.statusCleaning})`
                      : '';
                return (
                  <TouchableOpacity
                    key={a.id}
                    onPress={() => setTargetAptId(a.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {a.placeName} · {a.name}
                      {statusSuffix}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <FieldLabel text={t.guestNameLabel} isRtl={isRtl} />
            <AppTextInput
              value={guestName}
              onChangeText={setGuestName}
              placeholder={t.guestNamePlaceholder}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <FieldLabel text={t.guestPhoneLabel} isRtl={isRtl} />
            <AppTextInput
              value={guestPhone}
              onChangeText={setGuestPhone}
              placeholder="05XXXXXXXX"
              keyboardType="phone-pad"
              forceLtr
            />
          </View>
        </View>

        <View style={styles.block}>
          <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <FieldLabel text={t.platformLabel} isRtl={isRtl} />
            <TouchableOpacity
              onPress={() => setAddingPlatform((v) => !v)}
              style={[styles.inlineLink, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
            >
              <Plus size={14} color={colors.accent} />
              <Text style={styles.inlineLinkText}>{t.addNewPlatform}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.chipGrid}>
            {platformNames.map((p) => {
              const active = platform === p;
              return (
                <TouchableOpacity
                  key={p}
                  onPress={() => setPlatform(p)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{p}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {addingPlatform ? (
            <View style={[styles.inlineAddRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.flex1}>
                <AppTextInput
                  value={newPlatformName}
                  onChangeText={setNewPlatformName}
                  placeholder={t.newPlatformPlaceholder}
                  isRtl={isRtl}
                />
              </View>
              <TouchableOpacity
                onPress={handleAddPlatform}
                disabled={busy || !newPlatformName.trim()}
                style={styles.smallAddBtn}
              >
                <Text style={styles.smallAddBtnText}>{t.save}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Pricing */}
        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <FieldLabel text={t.priceSarLabel} isRtl={isRtl} />
            <AppTextInput
              value={priceStr}
              onChangeText={(v) => setPriceStr(normalizeDecimalInput(v))}
              placeholder="0"
              keyboardType="decimal-pad"
              forceLtr
            />
          </View>
          <View style={styles.flex1}>
            <FieldLabel text={t.desiredPriceSarLabel} isRtl={isRtl} />
            <AppTextInput
              value={desiredPriceStr}
              onChangeText={(v) => setDesiredPriceStr(normalizeDecimalInput(v))}
              placeholder={priceStr || '0'}
              keyboardType="decimal-pad"
              forceLtr
            />
          </View>
        </View>

        {/* Simple & Fast Checkout Time Section (Default 12:00 PM) */}
        <View style={styles.sectionBox}>
          <View style={styles.summaryBannerWrap}>
            <View style={[styles.summaryBanner, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={[styles.summaryLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Clock size={16} color={colors.accent} />
                <Text style={[styles.summaryText, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {t.bookingEndAt}:{' '}
                  {previewEndIso
                    ? formatRiyadhDateTime(previewEndIso, lang, timeFormat)
                    : `${endDate} · 12:00`}
                </Text>
              </View>
              <View style={styles.remainingTag}>
                <Text style={[styles.remainingText, TABULAR_NUMS]}>{previewRemaining.label}</Text>
              </View>
            </View>
            <Text style={[styles.summaryCheckInLine, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.checkInLabel}: {formatRiyadhDate(startDate || getRiyadhTodayDateStr(), lang)}
            </Text>
          </View>

          <View style={styles.block}>
            <FieldLabel
              text={lang === 'ar' ? 'مدة الحجز (الأيام)' : 'Booking Duration'}
              isRtl={isRtl}
            />
            <View style={styles.chipGrid}>
              {QUICK_DAYS.map((preset) => {
                const active = activeDayPreset === preset.days;
                return (
                  <TouchableOpacity
                    key={preset.days}
                    onPress={() => applyQuickDays(preset.days)}
                    style={[styles.dayChip, active && styles.dayChipActive]}
                  >
                    <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                      {lang === 'ar' ? preset.labelAr : preset.labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.block}>
            <FieldLabel
              text={
                lang === 'ar'
                  ? 'وقت انتهاء الحجز (الافتراضي 12 الظهر)'
                  : 'Checkout Time (Default 12:00 PM)'
              }
              isRtl={isRtl}
            />
            <View style={styles.chipGrid}>
              {QUICK_HOURS.map((qh) => {
                const active = endHour === qh.hour && endMinute === 0;
                return (
                  <TouchableOpacity
                    key={qh.hour}
                    onPress={() => applyQuickHour(qh.hour)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, TABULAR_NUMS, active && styles.chipTextActive]}>
                      {lang === 'ar' ? qh.labelAr : qh.labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.chipGrid}>
            {[
              { label: lang === 'ar' ? '-1 يوم' : '-1d', delta: -1440 },
              { label: lang === 'ar' ? '-1 ساعة' : '-1h', delta: -60 },
              { label: lang === 'ar' ? '+30 د' : '+30m', delta: 30 },
              { label: lang === 'ar' ? '+1 ساعة' : '+1h', delta: 60 },
              { label: lang === 'ar' ? '+1 يوم' : '+1d', delta: 1440 },
            ].map((q) => (
              <TouchableOpacity
                key={q.label}
                onPress={() => quickShift(q.delta)}
                style={styles.quickBtn}
              >
                <Text style={[styles.quickBtnText, TABULAR_NUMS]}>{q.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            onPress={() => setShowAdvancedTime((v) => !v)}
            style={[styles.advancedToggle, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
          >
            <Text style={styles.advancedToggleText}>
              {lang === 'ar'
                ? 'تعديل التاريخ أو الوقت يدوياً (خيارات مخصصة)'
                : 'Custom Date & Time Options'}
            </Text>
            {showAdvancedTime ? (
              <ChevronUp size={16} color={colors.inkSecondary} />
            ) : (
              <ChevronDown size={16} color={colors.inkSecondary} />
            )}
          </TouchableOpacity>

          {showAdvancedTime ? (
            <View style={styles.advancedBox}>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <FieldLabel text={t.startDateLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="YYYY-MM-DD"
                    forceLtr
                  />
                </View>
                <View style={styles.flex1}>
                  <FieldLabel text={t.endDateLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={endDate}
                    onChangeText={setEndDate}
                    placeholder="YYYY-MM-DD"
                    forceLtr
                  />
                </View>
              </View>

              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <FieldLabel text={t.endHourLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={String(endHour).padStart(2, '0')}
                    onChangeText={(v) => {
                      const n = Number(normalizeIntegerInput(v)) || 0;
                      setEndHour(Math.min(23, Math.max(0, n)));
                    }}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
                <View style={styles.flex1}>
                  <FieldLabel text={t.endMinuteLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={String(endMinute).padStart(2, '0')}
                    onChangeText={(v) => {
                      const n = Number(normalizeIntegerInput(v)) || 0;
                      setEndMinute(Math.min(59, Math.max(0, n)));
                    }}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
              </View>

              <View style={styles.threeCol}>
                <View style={styles.flex1}>
                  <FieldLabel text={t.durationDaysLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={durationDays}
                    onChangeText={(v) => setDurationDays(normalizeIntegerInput(v))}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
                <View style={styles.flex1}>
                  <FieldLabel text={t.durationHoursLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={durationHours}
                    onChangeText={(v) => setDurationHours(normalizeIntegerInput(v))}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
                <View style={styles.flex1}>
                  <FieldLabel text={t.durationMinutesLabel} isRtl={isRtl} />
                  <AppTextInput
                    value={durationMinutes}
                    onChangeText={(v) => setDurationMinutes(normalizeIntegerInput(v))}
                    keyboardType="number-pad"
                    forceLtr
                  />
                </View>
              </View>

              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <OutlineButton
                    label={t.applyDurationFromNowBtn}
                    onPress={() => applyDuration('now')}
                    tone="teal"
                    isRtl={isRtl}
                  />
                </View>
                <View style={styles.flex1}>
                  <OutlineButton
                    label={t.applyDurationFromStartBtn}
                    onPress={() => applyDuration('start')}
                    isRtl={isRtl}
                  />
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {editingBooking ? (
          <View style={styles.block}>
            <FieldLabel text={t.bookingStatusField} isRtl={isRtl} />
            <SegmentedTabs
              value={bookingStatus}
              onChange={setBookingStatus}
              options={[
                { key: 'active', label: t.bookingStatusActive },
                { key: 'upcoming', label: t.bookingStatusUpcoming },
                { key: 'ended_early', label: t.bookingStatusEndedEarly },
                { key: 'completed', label: t.bookingStatusCompleted },
                { key: 'cancelled', label: t.bookingStatusCancelled },
              ]}
              isRtl={isRtl}
            />
          </View>
        ) : null}

        <View style={styles.block}>
          <AppTextInput
            value={notes}
            onChangeText={setNotes}
            placeholder={t.bookingNotesLabel}
            isRtl={isRtl}
          />
        </View>

        <PrimaryButton
          label={busy ? t.saving : editingBooking ? t.saveBookingBtn : t.confirmBookingBtn}
          onPress={handleSubmit}
          loading={busy}
          tone="dark"
          icon={<CalendarPlus size={18} color={colors.accentBright} />}
          isRtl={isRtl}
        />

        {editingBooking ? (
          <View style={styles.editActions}>
            {editingBooking.status === 'upcoming' ? (
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <PrimaryButton
                    label={t.advanceBookingActivateBtn}
                    onPress={() => void handleActivateUpcoming()}
                    tone="teal"
                    disabled={busy}
                    isRtl={isRtl}
                  />
                </View>
                <View style={styles.flex1}>
                  <OutlineButton
                    label={t.cancelBookingBtn}
                    onPress={() => setConfirmMode('cancel')}
                    tone="danger"
                    disabled={busy}
                    isRtl={isRtl}
                  />
                </View>
              </View>
            ) : null}
            {editingBooking.status === 'active' ? (
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <PrimaryButton
                    label={t.endBookingNowBtn}
                    onPress={() => setConfirmMode('early')}
                    tone="amber"
                    disabled={busy}
                    isRtl={isRtl}
                  />
                </View>
                <View style={styles.flex1}>
                  <OutlineButton
                    label={t.cancelBookingBtn}
                    onPress={() => setConfirmMode('cancel')}
                    tone="danger"
                    disabled={busy}
                    isRtl={isRtl}
                  />
                </View>
              </View>
            ) : null}
            <OutlineButton
              label={t.deleteBookingForeverBtn}
              onPress={() => setConfirmMode('delete')}
              tone="danger"
              disabled={busy}
              icon={<Trash2 size={15} color={colors.redDark} />}
              isRtl={isRtl}
            />
          </View>
        ) : null}
      </SheetModal>

      <ConfirmSheet
        visible={confirmMode !== null}
        title={t.confirmDeleteTitle}
        message={
          confirmMode === 'early'
            ? t.confirmEarlyEndMsg
            : confirmMode === 'cancel'
              ? t.confirmCancelBookingMsg
              : t.confirmDeleteBookingForeverMsg
        }
        confirmLabel={confirmMode === 'delete' ? t.confirmYesDelete : t.save}
        cancelLabel={t.cancel}
        destructive
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmMode(null)}
        onConfirm={() => void handleConfirmAction()}
      />
    </>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    flex1: {
      flex: 1,
    },
    block: {
      gap: 6,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    inlineLink: {
      alignItems: 'center',
      gap: 4,
    },
    inlineLinkText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
    },
    inlineAddRow: {
      gap: 8,
      alignItems: 'center',
      marginTop: 4,
    },
    smallAddBtn: {
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    smallAddBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.white,
    },
    chipGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      minHeight: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingHorizontal: 11,
      justifyContent: 'center',
    },
    chipActive: {
      borderColor: c.primary,
      backgroundColor: c.primary,
    },
    chipText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
    },
    chipTextActive: {
      color: c.white,
      fontWeight: '700',
    },
    dayChip: {
      minHeight: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      justifyContent: 'center',
    },
    dayChipActive: {
      borderColor: c.accent,
      backgroundColor: c.accent,
    },
    dayChipText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    dayChipTextActive: {
      color: c.white,
    },
    twoCol: {
      flexDirection: 'row',
      gap: 10,
    },
    threeCol: {
      flexDirection: 'row',
      gap: 8,
    },
    sectionBox: {
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: 16,
      backgroundColor: c.bg,
      padding: 12,
      gap: 10,
    },
    summaryBannerWrap: {
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: 'rgba(13, 148, 136, 0.25)',
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 6,
    },
    summaryBanner: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    summaryCheckInLine: {
      fontSize: 11,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    summaryLeft: {
      flex: 1,
      alignItems: 'center',
      gap: 8,
    },
    summaryText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '800',
      color: c.ink,
    },
    remainingTag: {
      backgroundColor: c.greenBg,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    remainingText: {
      fontSize: 11,
      fontWeight: '800',
      color: c.greenDark,
    },
    quickBtn: {
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: c.borderStrong,
      backgroundColor: c.surface,
      justifyContent: 'center',
    },
    quickBtnText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    advancedToggle: {
      alignItems: 'center',
      justifyContent: 'space-between',
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.borderStrong,
      borderRadius: 10,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    advancedToggleText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    advancedBox: {
      gap: 10,
      backgroundColor: c.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      padding: 10,
    },
    errBox: {
      backgroundColor: c.redBg,
      borderWidth: 1,
      borderColor: c.redBorder,
      borderRadius: 12,
      padding: 10,
    },
    errText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    editActions: {
      gap: 10,
      marginTop: 6,
    },
    advanceBox: {
      borderWidth: 1,
      borderColor: c.indigoBorder,
      backgroundColor: c.indigoBg,
      borderRadius: 14,
      padding: 12,
      gap: 8,
    },
    advanceTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: c.indigoDark,
    },
    advanceDateBadge: {
      fontSize: 12,
      fontWeight: '700',
      color: c.indigo,
    },
    advanceChip: {
      minHeight: 34,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.indigoBorder,
      backgroundColor: c.surface,
      paddingHorizontal: 11,
      justifyContent: 'center',
    },
    advanceChipActive: {
      borderColor: c.indigo,
      backgroundColor: c.indigo,
    },
    advanceChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.indigoDark,
    },
    advanceChipTextActive: {
      color: c.white,
    },
    advanceHint: {
      fontSize: 11,
      fontWeight: '600',
      color: c.indigoDark,
    },
  });
