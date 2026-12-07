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
  Camera,
  CheckSquare,
  Edit3,
  Image as ImageIcon,
  Plus,
  Receipt,
  Search,
  Square,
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
} from '../components/UiPrimitives';
import { getExpenseCategoryLabel, TRANSLATIONS } from '../i18n/translations';
import {
  createExpense,
  deleteAccountingRecordsBatch,
  deleteBooking,
  deleteExpense,
  updateExpense,
} from '../services/firestoreActions';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import {
  Apartment,
  Booking,
  Expense,
  ExpenseCategory,
  Language,
  Place,
  StaffUser,
  TimeFormat,
} from '../types/apartments';
import { pickAndCompressImage } from '../utils/imageCompress';
import {
  formatRiyadhDate,
  formatSAR,
  getRiyadhDateKeyFromTimestamp,
  getRiyadhMonthStr,
  getRiyadhTodayDateStr,
  normalizeDecimalInput,
} from '../utils/riyadhTime';

interface AccountingScreenProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  bookings: Booking[];
  expenses: Expense[];
  lockedPlaceId?: string;
  embedded?: boolean;
  onEditBooking: (booking: Booking) => void;
}

type AccountingSubTab = 'daily' | 'monthly' | 'expenses' | 'net_profit';
type RevenueBasis = 'desired' | 'customer';
type CleanupTarget = 'both' | 'bookings' | 'expenses';
type CleanupCutoffMode = 'before_date' | 'all';

const CATEGORIES: ExpenseCategory[] = [
  'annual_rent',
  'monthly_rent',
  'electricity',
  'cleaning',
  'personal_supplies',
  'linens',
  'maintenance',
  'other',
];

export const AccountingScreen: React.FC<AccountingScreenProps> = ({
  lang,
  actor,
  places: allPlaces,
  apartments: allApartments,
  bookings: allBookings,
  expenses: allExpenses,
  lockedPlaceId,
  embedded = false,
  onEditBooking,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const places = useMemo(
    () => (lockedPlaceId ? allPlaces.filter((p) => p.id === lockedPlaceId) : allPlaces),
    [allPlaces, lockedPlaceId]
  );
  const apartments = useMemo(
    () => (lockedPlaceId ? allApartments.filter((a) => a.placeId === lockedPlaceId) : allApartments),
    [allApartments, lockedPlaceId]
  );
  const bookings = useMemo(
    () => (lockedPlaceId ? allBookings.filter((b) => b.placeId === lockedPlaceId) : allBookings),
    [allBookings, lockedPlaceId]
  );
  const expenses = useMemo(
    () => (lockedPlaceId ? allExpenses.filter((e) => e.placeId === lockedPlaceId) : allExpenses),
    [allExpenses, lockedPlaceId]
  );

  const [subTab, setSubTab] = useState<AccountingSubTab>('daily');
  const [revenueBasis, setRevenueBasis] = useState<RevenueBasis>('desired');
  const [selectedDate, setSelectedDate] = useState(getRiyadhTodayDateStr());
  const [selectedMonth, setSelectedMonth] = useState(getRiyadhMonthStr());

  // Net Profit Filters
  const [filterPlaceId, setFilterPlaceId] = useState(lockedPlaceId || 'all');
  const [filterAptId, setFilterAptId] = useState('all');
  const [startDate, setStartDate] = useState(`${getRiyadhMonthStr()}-01`);
  const [endDate, setEndDate] = useState(getRiyadhTodayDateStr());

  // Expenses Filters & Bulk Delete
  const [expSearch, setExpSearch] = useState('');
  const [expFilterPlaceId, setExpFilterPlaceId] = useState(lockedPlaceId || 'all');
  const [expFilterCat, setExpFilterCat] = useState<'all' | ExpenseCategory>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  useEffect(() => {
    if (lockedPlaceId) {
      setFilterPlaceId(lockedPlaceId);
      setExpFilterPlaceId(lockedPlaceId);
      setExpPlaceId(lockedPlaceId);
    }
  }, [lockedPlaceId]);

  // Add/Edit Expense Modal
  const [expSheetOpen, setExpSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expPlaceId, setExpPlaceId] = useState(lockedPlaceId || '');
  const [expAptId, setExpAptId] = useState('ALL');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('cleaning');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getRiyadhTodayDateStr());
  const [expPeriodKey, setExpPeriodKey] = useState(getRiyadhMonthStr());
  const [expNotes, setExpNotes] = useState('');
  const [expReceipt, setExpReceipt] = useState<string | null | undefined>(undefined);
  const [expErr, setExpErr] = useState<string | null>(null);

  // Cleanup Modal
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupTarget, setCleanupTarget] = useState<CleanupTarget>('both');
  const [cleanupCutoffMode, setCleanupCutoffMode] = useState<CleanupCutoffMode>('before_date');
  const [cleanupBeforeDate, setCleanupBeforeDate] = useState(getRiyadhTodayDateStr());
  const [cleanupIncludeActive, setCleanupIncludeActive] = useState(false);
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);

  // Delete confirmations & Lightbox
  const [confirmDeleteExpense, setConfirmDeleteExpense] = useState<Expense | null>(null);
  const [confirmDeleteBooking, setConfirmDeleteBooking] = useState<Booking | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const getBookingDateKey = (b: Booking): string => {
    if (b.startDate && /^\d{4}-\d{2}-\d{2}/.test(b.startDate)) {
      return b.startDate.slice(0, 10);
    }
    return getRiyadhDateKeyFromTimestamp(b.createdAt || b.endAt);
  };

  const getBookingRevenueAmount = (b: Booking): number => {
    if (revenueBasis === 'desired') {
      return Number(b.desiredPrice ?? b.price) || 0;
    }
    return Number(b.price) || 0;
  };

  const nonCancelledBookings = useMemo(
    () => bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'upcoming'),
    [bookings]
  );

  // Daily Summary
  const dailyData = useMemo(() => {
    const dayBookings = nonCancelledBookings.filter(
      (b) => getBookingDateKey(b) === selectedDate
    );
    const dayExpenses = expenses.filter((e) => e.expenseDate === selectedDate);
    const rev = dayBookings.reduce((s, b) => s + getBookingRevenueAmount(b), 0);
    const exp = dayExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const byPlace = places.map((p) => {
      const pRev = dayBookings
        .filter((b) => b.placeId === p.id)
        .reduce((s, b) => s + getBookingRevenueAmount(b), 0);
      const pExp = dayExpenses
        .filter((e) => e.placeId === p.id)
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      return { place: p, rev: pRev, exp: pExp, net: pRev - pExp };
    });

    return { rev, exp, net: rev - exp, dayBookings, byPlace };
  }, [nonCancelledBookings, expenses, selectedDate, places, revenueBasis]);

  // Monthly Summary
  const monthlyData = useMemo(() => {
    const monthBookings = nonCancelledBookings.filter((b) =>
      getBookingDateKey(b).startsWith(selectedMonth)
    );
    const monthExpenses = expenses.filter((e) =>
      (e.expenseDate || '').startsWith(selectedMonth)
    );
    const rev = monthBookings.reduce((s, b) => s + getBookingRevenueAmount(b), 0);
    const exp = monthExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const byPlace = places.map((p) => {
      const pRev = monthBookings
        .filter((b) => b.placeId === p.id)
        .reduce((s, b) => s + getBookingRevenueAmount(b), 0);
      const pExp = monthExpenses
        .filter((e) => e.placeId === p.id)
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      return { place: p, rev: pRev, exp: pExp, net: pRev - pExp };
    });

    const [yStr, mStr] = selectedMonth.split('-');
    const baseY = Number(yStr) || 2026;
    const baseM = (Number(mStr) || 1) - 1;
    const history: { key: string; rev: number; exp: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(baseY, baseM - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const mRev = nonCancelledBookings
        .filter((b) => getBookingDateKey(b).startsWith(key))
        .reduce((s, b) => s + getBookingRevenueAmount(b), 0);
      const mExp = expenses
        .filter((e) => (e.expenseDate || '').startsWith(key))
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      history.push({ key, rev: mRev, exp: mExp });
    }
    const maxHist = Math.max(1, ...history.map((h) => Math.max(h.rev, h.exp)));

    return { rev, exp, net: rev - exp, monthBookings, byPlace, history, maxHist };
  }, [nonCancelledBookings, expenses, selectedMonth, places, revenueBasis]);

  // Expenses Filtered
  const filteredExpenses = useMemo(() => {
    const q = expSearch.trim().toLowerCase();
    return expenses
      .filter((e) => {
        if (expFilterPlaceId !== 'all' && e.placeId !== expFilterPlaceId) return false;
        if (expFilterCat !== 'all' && e.category !== expFilterCat) return false;
        if (!q) return true;
        return (
          e.placeName.toLowerCase().includes(q) ||
          e.apartmentName.toLowerCase().includes(q) ||
          (e.notes || '').toLowerCase().includes(q) ||
          getExpenseCategoryLabel(e.category, lang).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || ''));
  }, [expenses, expSearch, expFilterPlaceId, expFilterCat, lang]);

  // Net Profit Filtered
  const netProfitData = useMemo(() => {
    const fBookings = nonCancelledBookings.filter((b) => {
      const dk = getBookingDateKey(b);
      if (startDate && dk < startDate) return false;
      if (endDate && dk > endDate) return false;
      if (filterPlaceId !== 'all' && b.placeId !== filterPlaceId) return false;
      if (filterAptId !== 'all' && b.apartmentId !== filterAptId) return false;
      return true;
    });
    const fExpenses = expenses.filter((e) => {
      if (startDate && e.expenseDate < startDate) return false;
      if (endDate && e.expenseDate > endDate) return false;
      if (filterPlaceId !== 'all' && e.placeId !== filterPlaceId) return false;
      if (filterAptId !== 'all' && e.apartmentId !== filterAptId) return false;
      return true;
    });
    const rev = fBookings.reduce((s, b) => s + getBookingRevenueAmount(b), 0);
    const exp = fExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return {
      rev,
      exp,
      net: rev - exp,
      bookings: fBookings.sort((a, b) => getBookingDateKey(b).localeCompare(getBookingDateKey(a))),
      expenses: fExpenses.sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || '')),
    };
  }, [
    nonCancelledBookings,
    expenses,
    startDate,
    endDate,
    filterPlaceId,
    filterAptId,
    revenueBasis,
  ]);

  const cleanupCandidates = useMemo(() => {
    const bList =
      cleanupTarget === 'expenses'
        ? []
        : bookings.filter((b) => {
            if (!cleanupIncludeActive && b.status === 'active') return false;
            if (cleanupCutoffMode === 'all') return true;
            return getBookingDateKey(b) < cleanupBeforeDate;
          });
    const eList =
      cleanupTarget === 'bookings'
        ? []
        : expenses.filter((e) => {
            if (cleanupCutoffMode === 'all') return true;
            return (e.expenseDate || '') < cleanupBeforeDate;
          });
    return { bookings: bList, expenses: eList };
  }, [
    bookings,
    expenses,
    cleanupTarget,
    cleanupCutoffMode,
    cleanupBeforeDate,
    cleanupIncludeActive,
  ]);

  const openAddExpense = () => {
    if (places.length === 0) {
      setExpErr(t.noPlacesForExpenseHint);
      return;
    }
    setEditingExpense(null);
    setExpPlaceId(lockedPlaceId || places[0]?.id || '');
    setExpAptId('ALL');
    setExpCategory('cleaning');
    setExpAmount('');
    setExpDate(getRiyadhTodayDateStr());
    setExpPeriodKey(getRiyadhMonthStr());
    setExpNotes('');
    setExpReceipt(undefined);
    setExpErr(null);
    setExpSheetOpen(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExpense(exp);
    setExpPlaceId(lockedPlaceId || exp.placeId);
    setExpAptId(exp.apartmentId);
    setExpCategory(exp.category);
    setExpAmount(String(exp.amount));
    setExpDate(exp.expenseDate);
    setExpPeriodKey(exp.periodKey || getRiyadhMonthStr());
    setExpNotes(exp.notes || '');
    setExpReceipt(exp.receiptPhoto);
    setExpErr(null);
    setExpSheetOpen(true);
  };

  const handleSaveExpense = async () => {
    const chosenPlace = places.find((p) => p.id === (lockedPlaceId || expPlaceId));
    if (!chosenPlace) {
      setExpErr(t.noPlacesForExpenseHint);
      return;
    }
    const parsedAmount = Number(normalizeDecimalInput(expAmount));
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setExpErr(lang === 'ar' ? 'يرجى إدخال مبلغ صحيح أكبر من 0' : 'Enter a valid amount > 0');
      return;
    }

    const isRent = expCategory === 'monthly_rent' || expCategory === 'annual_rent';
    const cleanPeriod = isRent ? expPeriodKey.trim() || expDate.slice(0, 7) : undefined;
    if (isRent && cleanPeriod) {
      const duplicate = expenses.find(
        (e) =>
          e.id !== editingExpense?.id &&
          e.placeId === chosenPlace.id &&
          e.apartmentId === expAptId &&
          e.category === expCategory &&
          e.periodKey === cleanPeriod
      );
      if (duplicate) {
        setExpErr(t.duplicateRentWarning);
        return;
      }
    }

    const chosenApt = apartments.find((a) => a.id === expAptId);
    const aptName = expAptId === 'ALL' ? t.expenseAllApartments : chosenApt?.name || 'ALL';

    setBusy(true);
    setExpErr(null);
    try {
      if (editingExpense) {
        await updateExpense(actor, editingExpense, {
          placeId: chosenPlace.id,
          placeName: chosenPlace.name,
          apartmentId: expAptId,
          apartmentName: aptName,
          category: expCategory,
          amount: parsedAmount,
          expenseDate: expDate.trim() || getRiyadhTodayDateStr(),
          periodKey: cleanPeriod,
          notes: expNotes.trim() || undefined,
          receiptPhoto: expReceipt,
        });
      } else {
        await createExpense(actor, {
          placeId: chosenPlace.id,
          placeName: chosenPlace.name,
          apartmentId: expAptId,
          apartmentName: aptName,
          category: expCategory,
          amount: parsedAmount,
          expenseDate: expDate.trim() || getRiyadhTodayDateStr(),
          periodKey: cleanPeriod,
          notes: expNotes.trim() || undefined,
          receiptPhoto: typeof expReceipt === 'string' ? expReceipt : undefined,
        });
      }
      setExpSheetOpen(false);
    } catch {
      setExpErr(lang === 'ar' ? 'تعذر حفظ المصروف' : 'Failed to save expense');
    } finally {
      setBusy(false);
    }
  };

  const handlePickReceipt = async (source: 'library' | 'camera') => {
    setBusy(true);
    setExpErr(null);
    try {
      const imgs = await pickAndCompressImage({ source, maxBytes: 320000 });
      if (imgs[0]) setExpReceipt(imgs[0]);
    } catch {
      setExpErr(lang === 'ar' ? 'تعذر اختيار صورة الفاتورة' : 'Failed to pick receipt');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectExpense = (id: string) => {
    setSelectedExpenseIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const renderBookingRecordRow = (b: Booking) => (
    <View key={b.id} style={styles.ledgerCard}>
      <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <View style={styles.flex1}>
          <Text style={[styles.ledgerTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {b.placeName} · {b.apartmentName}
          </Text>
          <Text style={[styles.ledgerMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
            {b.guestName || t.guestNotSpecified} · {b.platform} · {formatRiyadhDate(getBookingDateKey(b), lang)}
          </Text>
        </View>
        <Text style={[styles.revValue, TABULAR_NUMS]}>
          +{formatSAR(getBookingRevenueAmount(b), lang)}
        </Text>
      </View>
      <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <TouchableOpacity onPress={() => onEditBooking(b)} style={styles.smallIconTextBtn}>
          <Edit3 size={14} color={colors.inkSecondary} />
          <Text style={styles.smallBtnLabel}>{t.edit}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setConfirmDeleteBooking(b)}
          style={[styles.smallIconTextBtn, styles.smallDelBtn]}
        >
          <Trash2 size={14} color={colors.redDark} />
          <Text style={[styles.smallBtnLabel, { color: colors.redDark }]}>{t.delete}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      {/* Top Header + Controls */}
      <View style={styles.headerCard}>
        {!embedded ? (
          <Text style={[styles.pageTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.accountingTitle}
          </Text>
        ) : null}

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <PrimaryButton
              label={t.addExpenseBtn}
              onPress={openAddExpense}
              tone="teal"
              icon={<Plus size={15} color={colors.white} />}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.accountingCleanupBtn}
              onPress={() => setCleanupOpen(true)}
              tone="danger"
              icon={<Trash2 size={15} color={colors.redDark} />}
              isRtl={isRtl}
            />
          </View>
        </View>

        <FieldLabel text={t.revenueBasisLabel} isRtl={isRtl} />
        <SegmentedTabs
          value={revenueBasis}
          onChange={setRevenueBasis}
          options={[
            { key: 'desired', label: t.revenueBasisDesired },
            { key: 'customer', label: t.revenueBasisCustomer },
          ]}
          isRtl={isRtl}
        />

        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          options={[
            { key: 'daily', label: t.dailyRevenueTab },
            { key: 'monthly', label: t.monthlyRevenueTab },
            { key: 'expenses', label: t.expensesTab },
            { key: 'net_profit', label: t.netProfitTab },
          ]}
          isRtl={isRtl}
        />
      </View>

      {/* SUBTAB: DAILY */}
      {subTab === 'daily' ? (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <FieldLabel text={t.expenseDateLabel} isRtl={isRtl} />
            <AppTextInput value={selectedDate} onChangeText={setSelectedDate} forceLtr />
            <View style={styles.kpiRow3}>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.todayRevenue}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.accent }]}>
                  {formatSAR(dailyData.rev, lang)}
                </Text>
              </View>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.todayExpenses}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.redDark }]}>
                  {formatSAR(dailyData.exp, lang)}
                </Text>
              </View>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.todayNetProfit}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.ink }]}>
                  {formatSAR(dailyData.net, lang)}
                </Text>
              </View>
            </View>
          </View>

          {!lockedPlaceId ? (
            <>
              <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.byPlaceBreakdown}
              </Text>
              {dailyData.byPlace.map((item) => (
                <View key={item.place.id} style={styles.breakdownRow}>
                  <Text style={[styles.breakdownTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {item.place.name}
                  </Text>
                  <Text
                    style={[
                      styles.breakdownMeta,
                      TABULAR_NUMS,
                      { textAlign: isRtl ? 'right' : 'left' },
                    ]}
                  >
                    {t.totalRevenue}: {formatSAR(item.rev, lang)} · {t.totalExpenses}:{' '}
                    {formatSAR(item.exp, lang)} · {t.netProfitLabel}: {formatSAR(item.net, lang)}
                  </Text>
                </View>
              ))}
            </>
          ) : null}

          <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.dayBookingsListTitle} ({dailyData.dayBookings.length})
          </Text>
          {dailyData.dayBookings.length === 0 ? (
            <EmptyCard title={t.noBookingsYet} />
          ) : (
            dailyData.dayBookings.map(renderBookingRecordRow)
          )}
        </View>
      ) : null}

      {/* SUBTAB: MONTHLY */}
      {subTab === 'monthly' ? (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <FieldLabel text={t.selectMonth} isRtl={isRtl} />
            <AppTextInput value={selectedMonth} onChangeText={setSelectedMonth} forceLtr />
            <View style={styles.kpiRow3}>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.monthRevenue}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.accent }]}>
                  {formatSAR(monthlyData.rev, lang)}
                </Text>
              </View>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.monthExpenses}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.redDark }]}>
                  {formatSAR(monthlyData.exp, lang)}
                </Text>
              </View>
              <View style={styles.kpiMini}>
                <Text style={styles.kpiMiniLabel}>{t.monthNetProfit}</Text>
                <Text style={[styles.kpiMiniVal, TABULAR_NUMS, { color: colors.ink }]}>
                  {formatSAR(monthlyData.net, lang)}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.monthComparison}
            </Text>
            {monthlyData.history.map((h) => (
              <View key={h.key} style={styles.barGroup}>
                <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.barMonth, TABULAR_NUMS]}>{h.key}</Text>
                  <Text style={[styles.barVals, TABULAR_NUMS]}>
                    +{formatSAR(h.rev, lang)} / -{formatSAR(h.exp, lang)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFillRev,
                      { width: `${Math.round((h.rev / monthlyData.maxHist) * 100)}%` },
                    ]}
                  />
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFillExp,
                      { width: `${Math.round((h.exp / monthlyData.maxHist) * 100)}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>

          <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.monthBookingsListTitle} ({monthlyData.monthBookings.length})
          </Text>
          {monthlyData.monthBookings.length === 0 ? (
            <EmptyCard title={t.noBookingsYet} />
          ) : (
            monthlyData.monthBookings.map(renderBookingRecordRow)
          )}
        </View>
      ) : null}

      {/* SUBTAB: EXPENSES */}
      {subTab === 'expenses' ? (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <View style={styles.searchWrap}>
              <Search size={16} color={colors.inkSubtle} />
              <AppTextInput
                value={expSearch}
                onChangeText={setExpSearch}
                placeholder={t.filterByCategory}
                isRtl={isRtl}
                style={styles.searchInput}
              />
            </View>

            {!lockedPlaceId ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsScroll}
              >
                <TouchableOpacity
                  onPress={() => setExpFilterPlaceId('all')}
                  style={[styles.chip, expFilterPlaceId === 'all' && styles.chipActive]}
                >
                  <Text style={[styles.chipText, expFilterPlaceId === 'all' && styles.chipTextActive]}>
                    {t.allPlaces}
                  </Text>
                </TouchableOpacity>
                {places.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setExpFilterPlaceId(p.id)}
                    style={[styles.chip, expFilterPlaceId === p.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, expFilterPlaceId === p.id && styles.chipTextActive]}>
                      {p.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsScroll}
            >
              <TouchableOpacity
                onPress={() => setExpFilterCat('all')}
                style={[styles.chip, expFilterCat === 'all' && styles.chipActive]}
              >
                <Text style={[styles.chipText, expFilterCat === 'all' && styles.chipTextActive]}>
                  {t.allCategories}
                </Text>
              </TouchableOpacity>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setExpFilterCat(c)}
                  style={[styles.chip, expFilterCat === c && styles.chipActive]}
                >
                  <Text style={[styles.chipText, expFilterCat === c && styles.chipTextActive]}>
                    {getExpenseCategoryLabel(c, lang)}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {filteredExpenses.length > 0 ? (
              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <TouchableOpacity
                  onPress={() => {
                    setSelectMode((v) => !v);
                    setSelectedExpenseIds([]);
                  }}
                  style={styles.smallIconTextBtn}
                >
                  <Text style={styles.smallBtnLabel}>
                    {selectMode ? t.cancelSelectModeBtn : t.selectModeBtn}
                  </Text>
                </TouchableOpacity>
                {selectMode ? (
                  <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <TouchableOpacity
                      onPress={() => setSelectedExpenseIds(filteredExpenses.map((e) => e.id))}
                      style={styles.smallIconTextBtn}
                    >
                      <Text style={styles.smallBtnLabel}>{t.selectAllVisibleBtn}</Text>
                    </TouchableOpacity>
                    {selectedExpenseIds.length > 0 ? (
                      <TouchableOpacity
                        onPress={() => setConfirmBulkDelete(true)}
                        style={[styles.smallIconTextBtn, styles.smallDelBtn]}
                      >
                        <Text style={[styles.smallBtnLabel, { color: colors.redDark }]}>
                          {t.deleteSelectedBtn} ({selectedExpenseIds.length})
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>

          {filteredExpenses.length === 0 ? (
            <EmptyCard
              title={t.noBookingsYet}
              icon={<Receipt size={24} color={colors.inkSubtle} />}
            />
          ) : (
            filteredExpenses.map((exp) => {
              const checked = selectedExpenseIds.includes(exp.id);
              return (
                <View key={exp.id} style={styles.ledgerCard}>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    {selectMode ? (
                      <TouchableOpacity onPress={() => toggleSelectExpense(exp.id)}>
                        {checked ? (
                          <CheckSquare size={20} color={colors.accent} />
                        ) : (
                          <Square size={20} color={colors.inkSubtle} />
                        )}
                      </TouchableOpacity>
                    ) : null}
                    <View style={styles.flex1}>
                      <Text style={[styles.ledgerTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                        {getExpenseCategoryLabel(exp.category, lang)}
                      </Text>
                      <Text style={[styles.ledgerMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
                        {exp.placeName} · {exp.apartmentName} · {formatRiyadhDate(exp.expenseDate, lang)}
                      </Text>
                    </View>
                    <Text style={[styles.expValue, TABULAR_NUMS]}>
                      -{formatSAR(exp.amount, lang)}
                    </Text>
                  </View>

                  {exp.notes ? (
                    <Text style={[styles.ledgerMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
                      {exp.notes}
                    </Text>
                  ) : null}

                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <TouchableOpacity
                        onPress={() => openEditExpense(exp)}
                        style={styles.smallIconTextBtn}
                      >
                        <Edit3 size={14} color={colors.inkSecondary} />
                        <Text style={styles.smallBtnLabel}>{t.edit}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setConfirmDeleteExpense(exp)}
                        style={[styles.smallIconTextBtn, styles.smallDelBtn]}
                      >
                        <Trash2 size={14} color={colors.redDark} />
                        <Text style={[styles.smallBtnLabel, { color: colors.redDark }]}>{t.delete}</Text>
                      </TouchableOpacity>
                    </View>
                    {exp.receiptPhoto ? (
                      <TouchableOpacity
                        onPress={() => setReceiptPreviewUrl(exp.receiptPhoto || null)}
                        style={styles.smallIconTextBtn}
                      >
                        <ImageIcon size={14} color={colors.accent} />
                        <Text style={[styles.smallBtnLabel, { color: colors.accent }]}>
                          {t.expenseReceiptLabel}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : null}

      {/* SUBTAB: NET PROFIT & REPORTS */}
      {subTab === 'net_profit' ? (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <View style={styles.twoCol}>
              <View style={styles.flex1}>
                <FieldLabel text={t.startDateFilter} isRtl={isRtl} />
                <AppTextInput value={startDate} onChangeText={setStartDate} forceLtr />
              </View>
              <View style={styles.flex1}>
                <FieldLabel text={t.endDateFilter} isRtl={isRtl} />
                <AppTextInput value={endDate} onChangeText={setEndDate} forceLtr />
              </View>
            </View>

            {!lockedPlaceId ? (
              <>
                <FieldLabel text={t.filterByPlace} isRtl={isRtl} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsScroll}
                >
                  <TouchableOpacity
                    onPress={() => {
                      setFilterPlaceId('all');
                      setFilterAptId('all');
                    }}
                    style={[styles.chip, filterPlaceId === 'all' && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, filterPlaceId === 'all' && styles.chipTextActive]}>
                      {t.allPlaces}
                    </Text>
                  </TouchableOpacity>
                  {places.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => {
                        setFilterPlaceId(p.id);
                        setFilterAptId('all');
                      }}
                      style={[styles.chip, filterPlaceId === p.id && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, filterPlaceId === p.id && styles.chipTextActive]}>
                        {p.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            ) : null}

            <View style={styles.netFormulaCard}>
              <Text style={[styles.netFormulaNote, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.netProfitFormula}
              </Text>
              <Text style={[styles.netProfitBig, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}>
                {formatSAR(netProfitData.net, lang)}
              </Text>
              <Text style={[styles.netSubLine, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.totalRevenue}: {formatSAR(netProfitData.rev, lang)} · {t.totalExpenses}:{' '}
                {formatSAR(netProfitData.exp, lang)}
              </Text>
            </View>
          </View>

          <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.filteredLedgerTitle} ({netProfitData.bookings.length + netProfitData.expenses.length})
          </Text>

          {netProfitData.bookings.map(renderBookingRecordRow)}
          {netProfitData.expenses.map((exp) => (
            <View key={exp.id} style={styles.ledgerCard}>
              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <Text style={[styles.ledgerTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {getExpenseCategoryLabel(exp.category, lang)}
                  </Text>
                  <Text style={[styles.ledgerMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {exp.placeName} · {exp.apartmentName} · {formatRiyadhDate(exp.expenseDate, lang)}
                  </Text>
                </View>
                <Text style={[styles.expValue, TABULAR_NUMS]}>-{formatSAR(exp.amount, lang)}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setConfirmDeleteExpense(exp)}
                style={[
                  styles.smallIconTextBtn,
                  styles.smallDelBtn,
                  { alignSelf: isRtl ? 'flex-end' : 'flex-start' },
                ]}
              >
                <Trash2 size={14} color={colors.redDark} />
                <Text style={[styles.smallBtnLabel, { color: colors.redDark }]}>{t.delete}</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      {/* Add/Edit Expense Modal */}
      <SheetModal
        visible={expSheetOpen}
        onClose={() => setExpSheetOpen(false)}
        title={editingExpense ? t.editExpenseTitle : t.addExpenseBtn}
        isRtl={isRtl}
      >
        {expErr ? <Text style={styles.errInline}>{expErr}</Text> : null}

        {!lockedPlaceId ? (
          <>
            <FieldLabel text={t.placeField} isRtl={isRtl} />
            <View style={styles.chipWrap}>
              {places.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => {
                    setExpPlaceId(p.id);
                    setExpAptId('ALL');
                  }}
                  style={[styles.chip, expPlaceId === p.id && styles.chipActive]}
                >
                  <Text style={[styles.chipText, expPlaceId === p.id && styles.chipTextActive]}>
                    {p.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}

        <FieldLabel text={t.apartmentField} isRtl={isRtl} />
        <View style={styles.chipWrap}>
          <TouchableOpacity
            onPress={() => setExpAptId('ALL')}
            style={[styles.chip, expAptId === 'ALL' && styles.chipActive]}
          >
            <Text style={[styles.chipText, expAptId === 'ALL' && styles.chipTextActive]}>
              {t.expenseAllApartments}
            </Text>
          </TouchableOpacity>
          {apartments
            .filter((a) => a.placeId === (lockedPlaceId || expPlaceId))
            .map((a) => (
              <TouchableOpacity
                key={a.id}
                onPress={() => setExpAptId(a.id)}
                style={[styles.chip, expAptId === a.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, expAptId === a.id && styles.chipTextActive]}>
                  {a.name}
                </Text>
              </TouchableOpacity>
            ))}
        </View>

        <FieldLabel text={t.expenseCategoryLabel} isRtl={isRtl} />
        <View style={styles.chipWrap}>
          {CATEGORIES.map((c) => (
            <TouchableOpacity
              key={c}
              onPress={() => setExpCategory(c)}
              style={[styles.chip, expCategory === c && styles.chipActive]}
            >
              <Text style={[styles.chipText, expCategory === c && styles.chipTextActive]}>
                {getExpenseCategoryLabel(c, lang)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <FieldLabel text={`${t.expenseAmountLabel} *`} isRtl={isRtl} />
            <AppTextInput
              value={expAmount}
              onChangeText={(v) => setExpAmount(normalizeDecimalInput(v))}
              keyboardType="decimal-pad"
              forceLtr
              placeholder="0"
            />
          </View>
          <View style={styles.flex1}>
            <FieldLabel text={t.expenseDateLabel} isRtl={isRtl} />
            <AppTextInput value={expDate} onChangeText={setExpDate} forceLtr />
          </View>
        </View>

        {expCategory === 'monthly_rent' || expCategory === 'annual_rent' ? (
          <View>
            <FieldLabel text={t.expensePeriodLabel} isRtl={isRtl} />
            <AppTextInput value={expPeriodKey} onChangeText={setExpPeriodKey} forceLtr />
          </View>
        ) : null}

        <View>
          <FieldLabel text={t.bookingNotesLabel} isRtl={isRtl} />
          <AppTextInput value={expNotes} onChangeText={setExpNotes} isRtl={isRtl} />
        </View>

        <FieldLabel text={t.expenseReceiptLabel} isRtl={isRtl} />
        {typeof expReceipt === 'string' ? (
          <View style={{ gap: 8 }}>
            <Image source={{ uri: expReceipt }} style={styles.receiptImg} />
            <OutlineButton
              label={t.removeCoverPhoto}
              onPress={() => setExpReceipt(null)}
              tone="danger"
              isRtl={isRtl}
            />
          </View>
        ) : null}

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.addFromGallery}
              onPress={() => void handlePickReceipt('library')}
              icon={<ImageIcon size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
          <View style={styles.flex1}>
            <OutlineButton
              label={t.takePhoto}
              onPress={() => void handlePickReceipt('camera')}
              icon={<Camera size={15} color={colors.accent} />}
              isRtl={isRtl}
            />
          </View>
        </View>

        <PrimaryButton
          label={busy ? t.saving : t.save}
          onPress={() => void handleSaveExpense()}
          loading={busy}
          isRtl={isRtl}
        />
      </SheetModal>

      {/* Old Records Cleanup Sheet */}
      <SheetModal
        visible={cleanupOpen}
        onClose={() => setCleanupOpen(false)}
        title={t.accountingCleanupTitle}
        isRtl={isRtl}
      >
        <Text style={[styles.ledgerMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
          {t.accountingCleanupDesc}
        </Text>

        <FieldLabel text={t.cleanupTargetLabel} isRtl={isRtl} />
        <SegmentedTabs
          value={cleanupTarget}
          onChange={setCleanupTarget}
          options={[
            { key: 'both', label: t.cleanupTargetBoth },
            { key: 'bookings', label: t.cleanupTargetBookings },
            { key: 'expenses', label: t.cleanupTargetExpenses },
          ]}
          isRtl={isRtl}
        />

        <FieldLabel text={t.cleanupCutoffLabel} isRtl={isRtl} />
        <SegmentedTabs
          value={cleanupCutoffMode}
          onChange={setCleanupCutoffMode}
          options={[
            { key: 'before_date', label: t.cleanupBeforeDateOption },
            { key: 'all', label: t.cleanupAllOption },
          ]}
          isRtl={isRtl}
        />

        {cleanupCutoffMode === 'before_date' ? (
          <View>
            <FieldLabel text={t.expenseDateLabel} isRtl={isRtl} />
            <AppTextInput value={cleanupBeforeDate} onChangeText={setCleanupBeforeDate} forceLtr />
          </View>
        ) : null}

        {cleanupTarget !== 'expenses' ? (
          <TouchableOpacity
            onPress={() => setCleanupIncludeActive((v) => !v)}
            style={[styles.checkRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
          >
            {cleanupIncludeActive ? (
              <CheckSquare size={20} color={colors.accent} />
            ) : (
              <Square size={20} color={colors.inkSubtle} />
            )}
            <Text style={[styles.checkLabel, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.cleanupIncludeActiveLabel}
            </Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.cleanupPreviewBox}>
          <Text
            style={[styles.cleanupPreviewText, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}
          >
            {cleanupCandidates.bookings.length + cleanupCandidates.expenses.length === 0
              ? t.cleanupPreviewEmpty
              : `${cleanupCandidates.bookings.length} ${t.navBookings} · ${cleanupCandidates.expenses.length} ${t.expensesTab}`}
          </Text>
        </View>

        <PrimaryButton
          label={t.cleanupConfirmBtn}
          onPress={() => setConfirmCleanupOpen(true)}
          disabled={cleanupCandidates.bookings.length + cleanupCandidates.expenses.length === 0}
          tone="danger"
          isRtl={isRtl}
        />
      </SheetModal>

      {/* Confirm Cleanup */}
      <ConfirmSheet
        visible={confirmCleanupOpen}
        title={t.confirmDeleteTitle}
        message={`${t.cleanupConfirmBtn}: ${cleanupCandidates.bookings.length} + ${cleanupCandidates.expenses.length}`}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmCleanupOpen(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await deleteAccountingRecordsBatch({
              actor,
              bookingsToDelete: cleanupCandidates.bookings,
              expensesToDelete: cleanupCandidates.expenses,
              apartments,
              reasonLabel: t.accountingCleanupTitle,
            });
            setConfirmCleanupOpen(false);
            setCleanupOpen(false);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Single Expense Delete */}
      <ConfirmSheet
        visible={confirmDeleteExpense !== null}
        title={t.confirmDeleteTitle}
        message={t.confirmDeleteExpense}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeleteExpense(null)}
        onConfirm={async () => {
          if (!confirmDeleteExpense) return;
          setBusy(true);
          try {
            await deleteExpense(actor, confirmDeleteExpense);
            setConfirmDeleteExpense(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Single Booking Delete */}
      <ConfirmSheet
        visible={confirmDeleteBooking !== null}
        title={t.confirmDeleteTitle}
        message={t.confirmDeleteBookingForeverMsg}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeleteBooking(null)}
        onConfirm={async () => {
          if (!confirmDeleteBooking) return;
          setBusy(true);
          try {
            const linked = apartments.find((a) => a.id === confirmDeleteBooking.apartmentId);
            await deleteBooking(actor, confirmDeleteBooking, linked);
            setConfirmDeleteBooking(null);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Confirm Bulk Expense Delete */}
      <ConfirmSheet
        visible={confirmBulkDelete}
        title={t.confirmDeleteTitle}
        message={`${t.deleteSelectedBtn} (${selectedExpenseIds.length})`}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const targets = expenses.filter((e) => selectedExpenseIds.includes(e.id));
            await deleteAccountingRecordsBatch({
              actor,
              bookingsToDelete: [],
              expensesToDelete: targets,
              apartments,
              reasonLabel: t.deleteSelectedBtn,
            });
            setSelectedExpenseIds([]);
            setSelectMode(false);
            setConfirmBulkDelete(false);
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Receipt Lightbox */}
      <Modal
        visible={receiptPreviewUrl !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReceiptPreviewUrl(null)}
      >
        <View style={styles.lightboxRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setReceiptPreviewUrl(null)} />
          {receiptPreviewUrl ? (
            <Image
              source={{ uri: receiptPreviewUrl }}
              style={styles.lightboxImg}
              resizeMode="contain"
            />
          ) : null}
          <TouchableOpacity onPress={() => setReceiptPreviewUrl(null)} style={styles.lightboxClose}>
            <X size={24} color={colors.white} />
          </TouchableOpacity>
        </View>
      </Modal>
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
    sectionStack: {
      gap: 10,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    rowStart: {
      alignItems: 'center',
      gap: 8,
    },
    twoCol: {
      flexDirection: 'row',
      gap: 8,
    },
    headerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 14,
      gap: 10,
    },
    pageTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: c.ink,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 14,
      gap: 10,
    },
    sectionTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: c.ink,
    },
    kpiRow3: {
      flexDirection: 'row',
      gap: 8,
    },
    kpiMini: {
      flex: 1,
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 10,
      gap: 4,
    },
    kpiMiniLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: c.inkMuted,
    },
    kpiMiniVal: {
      fontSize: 13,
      fontWeight: '800',
    },
    breakdownRow: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    breakdownTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: c.ink,
    },
    breakdownMeta: {
      fontSize: 11,
      color: c.inkSecondary,
    },
    barGroup: {
      gap: 4,
    },
    barMonth: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    barVals: {
      fontSize: 11,
      fontWeight: '600',
      color: c.inkMuted,
    },
    barTrack: {
      height: 7,
      borderRadius: 4,
      backgroundColor: c.surfaceAlt,
      overflow: 'hidden',
    },
    barFillRev: {
      height: '100%',
      backgroundColor: c.accent,
    },
    barFillExp: {
      height: '100%',
      backgroundColor: c.red,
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
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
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
    ledgerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      gap: 8,
    },
    ledgerTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: c.ink,
    },
    ledgerMeta: {
      fontSize: 12,
      color: c.inkMuted,
    },
    revValue: {
      fontSize: 14,
      fontWeight: '800',
      color: c.accent,
    },
    expValue: {
      fontSize: 14,
      fontWeight: '800',
      color: c.redDark,
    },
    smallIconTextBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: c.bg,
    },
    smallDelBtn: {
      borderColor: c.redBorder,
      backgroundColor: c.redBg,
    },
    smallBtnLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: c.ink,
    },
    netFormulaCard: {
      backgroundColor: c.primary,
      borderRadius: 14,
      padding: 14,
      gap: 4,
    },
    netFormulaNote: {
      fontSize: 11,
      color: '#CBD5E1',
    },
    netProfitBig: {
      fontSize: 24,
      fontWeight: '800',
      color: c.accentBright,
    },
    netSubLine: {
      fontSize: 12,
      color: c.white,
    },
    errInline: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    receiptImg: {
      width: '100%',
      height: 160,
      borderRadius: 12,
    },
    checkRow: {
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
    },
    checkLabel: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      color: c.ink,
    },
    cleanupPreviewBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 12,
    },
    cleanupPreviewText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.ink,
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
