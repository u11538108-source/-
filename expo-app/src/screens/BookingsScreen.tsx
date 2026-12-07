import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CalendarDays, CheckCircle2, Edit3, Phone, Search, Trash2 } from 'lucide-react-native';
import { ConfirmSheet } from '../components/ConfirmSheet';
import {
  AppTextInput,
  EmptyCard,
  SegmentedTabs,
} from '../components/UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import { activateUpcomingBooking, deleteBooking } from '../services/firestoreActions';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import {
  Apartment,
  Booking,
  Language,
  Place,
  StaffUser,
  TimeFormat,
} from '../types/apartments';
import {
  formatRiyadhDate,
  formatRiyadhDateTime,
  formatSAR,
  getRemainingTime,
  getRiyadhTodayDateStr,
} from '../utils/riyadhTime';

interface BookingsScreenProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  bookings: Booking[];
  onEditBooking: (booking: Booking) => void;
}

export const BookingsScreen: React.FC<BookingsScreenProps> = ({
  lang,
  timeFormat,
  actor,
  places,
  apartments,
  bookings,
  onEditBooking,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [tab, setTab] = useState<'active' | 'upcoming' | 'all'>('active');
  const [placeFilter, setPlaceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);

  const todayStr = getRiyadhTodayDateStr();

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings
      .filter((b) => {
        if (tab === 'active' && b.status !== 'active') return false;
        if (tab === 'upcoming' && b.status !== 'upcoming') return false;
        if (placeFilter !== 'all' && b.placeId !== placeFilter) return false;
        if (!q) return true;
        return (
          b.guestName.toLowerCase().includes(q) ||
          b.guestPhone.toLowerCase().includes(q) ||
          b.apartmentName.toLowerCase().includes(q) ||
          b.placeName.toLowerCase().includes(q) ||
          b.platform.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        tab === 'upcoming'
          ? (a.startDate || a.endAt || '').localeCompare(b.startDate || b.endAt || '')
          : (b.endAt || '').localeCompare(a.endAt || '')
      );
  }, [bookings, tab, placeFilter, search]);

  const statusLabel = (status: Booking['status']): string => {
    if (status === 'active') return t.bookingStatusActive;
    if (status === 'upcoming') return t.bookingStatusUpcoming;
    if (status === 'ended_early') return t.bookingStatusEndedEarly;
    if (status === 'completed') return t.bookingStatusCompleted;
    return t.bookingStatusCancelled;
  };

  return (
    <View style={styles.root}>
      <View style={styles.headerCard}>
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            {
              key: 'active',
              label: `${t.activeBookingsTab} (${bookings.filter((b) => b.status === 'active').length})`,
            },
            {
              key: 'upcoming',
              label: `${t.upcomingBookingsTab} (${bookings.filter((b) => b.status === 'upcoming').length})`,
            },
            { key: 'all', label: `${t.allBookingsTab} (${bookings.length})` },
          ]}
          isRtl={isRtl}
        />

        <View style={styles.searchWrap}>
          <Search size={16} color={colors.inkSubtle} />
          <AppTextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t.searchBookingsPlaceholder}
            isRtl={isRtl}
            style={styles.searchInput}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          <TouchableOpacity
            onPress={() => setPlaceFilter('all')}
            style={[styles.chip, placeFilter === 'all' && styles.chipActive]}
          >
            <Text style={[styles.chipText, placeFilter === 'all' && styles.chipTextActive]}>
              {t.allPlaces}
            </Text>
          </TouchableOpacity>
          {places.map((p) => {
            const active = placeFilter === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => setPlaceFilter(p.id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {filteredBookings.length === 0 ? (
        <EmptyCard
          title={t.noBookingsYet}
          icon={<CalendarDays size={24} color={colors.inkSubtle} />}
        />
      ) : (
        filteredBookings.map((b) => {
          const rem = b.status === 'active' ? getRemainingTime(b.endAt, lang) : null;
          const badgeTone =
            b.status === 'active'
              ? { bg: colors.redBg, text: colors.redDark }
              : b.status === 'upcoming'
                ? { bg: colors.indigoBg, text: colors.indigoDark }
                : b.status === 'completed'
                  ? { bg: colors.greenBg, text: colors.greenDark }
                  : { bg: colors.surfaceAlt, text: colors.inkSecondary };

          return (
            <View key={b.id} style={styles.card}>
              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <Text style={[styles.unitName, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {b.placeName} · {b.apartmentName}
                  </Text>
                  <Text style={[styles.guestText, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {b.guestName || t.guestNotSpecified} · {b.platform}
                  </Text>
                </View>
                <View style={[styles.statusTag, { backgroundColor: badgeTone.bg }]}>
                  <Text style={[styles.statusTagText, { color: badgeTone.text }]}>
                    {statusLabel(b.status)}
                  </Text>
                </View>
              </View>

              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                {b.guestPhone ? (
                  <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Phone size={13} color={colors.inkMuted} />
                    <Text style={[styles.metaText, TABULAR_NUMS]}>{b.guestPhone}</Text>
                  </View>
                ) : (
                  <View />
                )}
                <View style={{ alignItems: isRtl ? 'flex-start' : 'flex-end' }}>
                  <Text style={[styles.priceText, TABULAR_NUMS]}>
                    {formatSAR(b.price, lang)}
                  </Text>
                  {typeof b.desiredPrice === 'number' ? (
                    <Text style={[styles.desiredText, TABULAR_NUMS]}>
                      {t.desiredPriceShort}: {formatSAR(b.desiredPrice, lang)}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Text style={[styles.metaText, TABULAR_NUMS]}>
                  {b.status === 'upcoming' && b.startDate
                    ? `${t.advanceBookingCheckInDate}: ${formatRiyadhDate(b.startDate, lang)}`
                    : `${t.bookingEndAt}: ${formatRiyadhDateTime(b.endAt, lang, timeFormat)}`}
                </Text>
                {rem ? (
                  <Text style={[styles.remText, TABULAR_NUMS]}>{rem.label}</Text>
                ) : b.status === 'upcoming' && (!b.startDate || b.startDate <= todayStr) ? (
                  <Text style={[styles.remText, { color: colors.amberDark }]}>
                    {t.advanceBookingDueTodayBadge}
                  </Text>
                ) : null}
              </View>

              <View style={[styles.actionsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                {b.status === 'upcoming' ? (
                  <TouchableOpacity
                    disabled={busy}
                    onPress={async () => {
                      setBusy(true);
                      try {
                        await activateUpcomingBooking(actor, b);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: colors.indigo,
                        borderColor: colors.indigo,
                        flexDirection: isRtl ? 'row-reverse' : 'row',
                      },
                    ]}
                  >
                    <CheckCircle2 size={14} color={colors.white} />
                    <Text style={[styles.editBtnText, { color: colors.white }]}>
                      {t.advanceBookingActivateBtn}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => onEditBooking(b)}
                  style={[styles.actionBtn, styles.editBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                >
                  <Edit3 size={14} color={colors.ink} />
                  <Text style={styles.editBtnText}>{t.edit}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setConfirmDelete(b)}
                  style={[styles.actionBtn, styles.delBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                >
                  <Trash2 size={14} color={colors.redDark} />
                  <Text style={styles.delBtnText}>{t.delete}</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}

      <ConfirmSheet
        visible={confirmDelete !== null}
        title={t.confirmDeleteTitle}
        message={t.confirmDeleteBookingForeverMsg}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          setBusy(true);
          try {
            const linked = apartments.find((a) => a.id === confirmDelete.apartmentId);
            await deleteBooking(actor, confirmDelete, linked);
            setConfirmDelete(null);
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
      gap: 12,
    },
    flex1: {
      flex: 1,
    },
    headerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 14,
      gap: 10,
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
    chipsScroll: {
      gap: 8,
      paddingVertical: 2,
    },
    chip: {
      minHeight: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.bg,
      paddingHorizontal: 12,
      justifyContent: 'center',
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
      fontWeight: '700',
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 16,
      padding: 14,
      gap: 8,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    rowStart: {
      alignItems: 'center',
      gap: 6,
    },
    unitName: {
      fontSize: 14,
      fontWeight: '800',
      color: c.ink,
    },
    guestText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
      marginTop: 2,
    },
    statusTag: {
      borderRadius: 6,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    statusTagText: {
      fontSize: 11,
      fontWeight: '700',
    },
    metaText: {
      fontSize: 12,
      color: c.inkMuted,
    },
    priceText: {
      fontSize: 14,
      fontWeight: '800',
      color: c.accent,
    },
    desiredText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.greenDark,
    },
    remText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    actionsRow: {
      gap: 8,
      marginTop: 4,
    },
    actionBtn: {
      flex: 1,
      minHeight: 40,
      borderRadius: 10,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    editBtn: {
      borderColor: c.border,
      backgroundColor: c.bg,
    },
    delBtn: {
      borderColor: c.redBorder,
      backgroundColor: c.redBg,
    },
    editBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    delBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
  });
