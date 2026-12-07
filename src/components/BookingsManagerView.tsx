import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Edit3, Phone, Plus, Search, Trash2 } from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import { activateUpcomingBooking, deleteBooking } from '../services/firestoreActions';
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
import { BottomSheet } from './BottomSheet';

interface BookingsManagerViewProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  bookings: Booking[];
  onNewBooking: () => void;
  onEditBooking: (booking: Booking) => void;
}

export const BookingsManagerView: React.FC<BookingsManagerViewProps> = ({
  lang,
  timeFormat,
  actor,
  places,
  apartments,
  bookings,
  onNewBooking,
  onEditBooking,
}) => {
  const t = TRANSLATIONS[lang];
  const [subTab, setSubTab] = useState<'active' | 'upcoming' | 'all'>('active');
  const [placeFilter, setPlaceFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteBooking, setConfirmDeleteBooking] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);

  const todayStr = getRiyadhTodayDateStr();
  const upcomingCount = useMemo(
    () => bookings.filter((b) => b.status === 'upcoming').length,
    [bookings]
  );

  const hasAnyApartment = apartments.length > 0;

  const filteredBookings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bookings
      .filter((b) => {
        if (subTab === 'active' && b.status !== 'active') return false;
        if (subTab === 'upcoming' && b.status !== 'upcoming') return false;
        if (placeFilter !== 'ALL' && b.placeId !== placeFilter) return false;
        if (q) {
          const hay =
            `${b.placeName} ${b.apartmentName} ${b.guestName} ${b.guestPhone} ${b.platform}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        subTab === 'upcoming'
          ? (a.startDate || a.endAt || '').localeCompare(b.startDate || b.endAt || '')
          : (b.endAt || '').localeCompare(a.endAt || '')
      );
  }, [bookings, subTab, placeFilter, searchTerm]);

  const statusLabel = (status: Booking['status']) => {
    switch (status) {
      case 'active':
        return { label: t.bookingStatusActive, cls: 'bg-[#FEF2F2] text-[#B91C1C]' };
      case 'upcoming':
        return { label: t.bookingStatusUpcoming, cls: 'bg-[#EEF2FF] text-[#4338CA]' };
      case 'ended_early':
        return { label: t.bookingStatusEndedEarly, cls: 'bg-[#FFFBEB] text-[#B45309]' };
      case 'completed':
        return { label: t.bookingStatusCompleted, cls: 'bg-[#ECFDF5] text-[#047857]' };
      case 'cancelled':
        return { label: t.bookingStatusCancelled, cls: 'bg-[#F1F5F9] text-[#64748B]' };
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 space-y-3.5 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {t.navBookings}
            </h2>
            <p className="text-xs text-[#64748B] tabular-nums dark:text-[#94A3B8]">
              {bookings.filter((b) => b.status === 'active').length} {t.activeBookingsTab}
            </p>
          </div>
          <button
            type="button"
            disabled={!hasAnyApartment}
            onClick={onNewBooking}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 sm:w-auto dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
          >
            <Plus className="h-4 w-4 text-[#86F2E4] dark:text-white" />
            <span>{t.bookApartment}</span>
          </button>
        </div>

        {/* Subtabs & filters */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#334155] dark:bg-[#0F172A]">
            <button
              type="button"
              onClick={() => setSubTab('active')}
              className={`min-h-[38px] flex-1 rounded-lg px-1.5 text-xs font-bold transition-colors ${
                subTab === 'active'
                  ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {t.activeBookingsTab}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('upcoming')}
              className={`min-h-[38px] flex-1 rounded-lg px-1.5 text-xs font-bold transition-colors ${
                subTab === 'upcoming'
                  ? 'bg-[#EEF2FF] text-[#4338CA] shadow-xs dark:bg-[#1E1B4B] dark:text-[#A5B4FC]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {t.upcomingBookingsTab} ({upcomingCount})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('all')}
              className={`min-h-[38px] flex-1 rounded-lg px-1.5 text-xs font-bold transition-colors ${
                subTab === 'all'
                  ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F1F5F9]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {t.allBookingsTab}
            </button>
          </div>

          <select
            value={placeFilter}
            onChange={(e) => setPlaceFilter(e.target.value)}
            className="h-[46px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
          >
            <option value="ALL">{t.allPlaces}</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t.guestNamePlaceholder}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] ps-9 pe-3 text-xs text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
        </div>
      </div>

      {filteredBookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-sm font-medium text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
          {t.noBookingsYet}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredBookings.map((b) => {
            const st = statusLabel(b.status);
            const rem = getRemainingTime(b.endAt, lang);
            return (
              <div
                key={b.id}
                className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs space-y-3 dark:border-[#1E293B] dark:bg-[#111827]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0D9488] dark:text-[#5EEAD4]">
                      {b.placeName}
                    </p>
                    <h3 className="truncate text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {b.apartmentName}
                    </h3>
                  </div>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                <div className="rounded-xl bg-[#F8FAFC] p-3 text-xs space-y-1.5 dark:bg-[#0F172A]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {b.guestName || t.guestNotSpecified}
                    </span>
                    <div className="text-end tabular-nums">
                      <span className="font-bold text-[#047857] dark:text-[#34D399]">
                        {formatSAR(b.price, lang)}
                      </span>
                      {typeof b.desiredPrice === 'number' && (
                        <p className="text-[11px] font-semibold text-[#0D9488] dark:text-[#5EEAD4]">
                          {t.desiredPriceShort}: {formatSAR(b.desiredPrice, lang)}
                        </p>
                      )}
                    </div>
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
                  <div className="flex items-center justify-between gap-2 pt-1 text-[#475569] tabular-nums dark:text-[#CBD5E1]">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3.5 w-3.5 text-[#0D9488]" />
                      {b.status === 'upcoming' && b.startDate
                        ? `${t.advanceBookingCheckInDate}: ${formatRiyadhDate(b.startDate, lang)}`
                        : formatRiyadhDateTime(b.endAt, lang, timeFormat)}
                    </span>
                    {b.status === 'active' && (
                      <span className="font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                        {rem.label}
                      </span>
                    )}
                    {b.status === 'upcoming' && (!b.startDate || b.startDate <= todayStr) && (
                      <span className="font-bold text-[#D97706] dark:text-[#FBBF24]">
                        {t.advanceBookingDueTodayBadge}
                      </span>
                    )}
                  </div>
                  {b.notes && <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{b.notes}</p>}
                </div>

                <div className="flex items-center gap-2">
                  {b.status === 'upcoming' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await activateUpcomingBooking(actor, b);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#4F46E5] px-3 text-xs font-bold text-white hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{t.advanceBookingActivateBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEditBooking(b)}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
                  >
                    <Edit3 className="h-4 w-4 text-[#0D9488]" />
                    <span>
                      {b.status === 'active'
                        ? `${t.editBookingTitle} / ${t.endBookingNowBtn}`
                        : t.editBookingTitle}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteBooking(b)}
                    className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] text-[#EF4444] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
                    aria-label={t.deleteBookingForeverBtn}
                    title={t.deleteBookingForeverBtn}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        isOpen={Boolean(confirmDeleteBooking)}
        onClose={() => setConfirmDeleteBooking(null)}
        title={t.confirmDeleteTitle}
        compactOnMobile
      >
        {confirmDeleteBooking && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F8FAFC] p-3 text-xs space-y-1 dark:bg-[#0F172A]">
              <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {confirmDeleteBooking.placeName} · {confirmDeleteBooking.apartmentName}
              </p>
              <p className="text-[#475569] dark:text-[#CBD5E1]">
                {confirmDeleteBooking.guestName} · {formatSAR(confirmDeleteBooking.price, lang)}
              </p>
            </div>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
              {t.confirmDeleteBookingForeverMsg}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const linkedApt = apartments.find(
                      (a) => a.id === confirmDeleteBooking.apartmentId
                    );
                    await deleteBooking(actor, confirmDeleteBooking, linkedApt);
                    setConfirmDeleteBooking(null);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
              >
                {busy ? t.saving : t.confirmYesDelete}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteBooking(null)}
                className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
