import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckSquare,
  Download,
  Edit3,
  Plus,
  Receipt,
  Search,
  Square,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { getExpenseCategoryLabel, TRANSLATIONS } from '../i18n/translations';
import {
  createExpense,
  deleteAccountingRecordsBatch,
  deleteBooking,
  deleteExpense,
  updateExpense,
} from '../services/firestoreActions';
import {
  Apartment,
  Booking,
  Expense,
  ExpenseCategory,
  Language,
  Place,
  StaffUser,
} from '../types/apartments';
import { compressImageFile } from '../utils/imageCompress';
import {
  formatRiyadhDate,
  formatSAR,
  getRiyadhDateKeyFromTimestamp,
  getRiyadhMonthStr,
  getRiyadhTodayDateStr,
  normalizeDecimalInput,
} from '../utils/riyadhTime';
import { BottomSheet } from './BottomSheet';

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'annual_rent',
  'monthly_rent',
  'electricity',
  'cleaning',
  'personal_supplies',
  'linens',
  'maintenance',
  'other',
];

function getCutoffPresetDate(daysBack: number): string {
  const target = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function formatSaveError(err: unknown, lang: Language): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return lang === 'ar'
      ? 'لا توجد صلاحية كافية في Firebase لتنفيذ العملية. تأكد من تسجيل الدخول بحساب المدير.'
      : 'Permission denied in Firebase. Make sure you are signed in as Manager.';
  }
  if (lower.includes('offline') || lower.includes('network')) {
    return lang === 'ar'
      ? 'يبدو أن الاتصال بالإنترنت منقطع. تحقق من الشبكة وحاول مجدداً.'
      : 'Network appears offline. Check your connection and try again.';
  }
  return lang === 'ar'
    ? 'تعذر حفظ المصروف، تحقق من القيم المدخلة والاتصال.'
    : 'Failed to save expense. Please check inputs and connection.';
}

interface AccountingViewProps {
  lang: Language;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
  bookings: Booking[];
  expenses: Expense[];
  lockedPlaceId?: string;
  embedded?: boolean;
  onEditBooking?: (booking: Booking) => void;
}

export const AccountingView: React.FC<AccountingViewProps> = ({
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
  const todayStr = getRiyadhTodayDateStr();
  const currentMonthStr = getRiyadhMonthStr();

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

  const [subTab, setSubTab] = useState<'daily' | 'monthly' | 'expenses' | 'net'>('daily');
  const [revenueBasis, setRevenueBasis] = useState<'desired' | 'customer'>('desired');
  const [dailyDate, setDailyDate] = useState(todayStr);
  const [selectedYear, setSelectedYear] = useState(currentMonthStr.slice(0, 4));
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr.slice(5, 7));

  // Expenses Tab Filters & Multi-Select Delete
  const [expSearch, setExpSearch] = useState('');
  const [expFilterPlace, setExpFilterPlace] = useState(lockedPlaceId || 'ALL');
  const [expFilterCategory, setExpFilterCategory] = useState('ALL');
  const [expSelectMode, setExpSelectMode] = useState(false);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [confirmBulkDeleteExpenses, setConfirmBulkDeleteExpenses] = useState(false);

  // Net Profit Filters & Ledger Tab
  const [filterPlaceId, setFilterPlaceId] = useState<string>(lockedPlaceId || 'ALL');
  const [filterAptId, setFilterAptId] = useState<string>('ALL');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterStartDate, setFilterStartDate] = useState<string>(`${currentMonthStr}-01`);
  const [filterEndDate, setFilterEndDate] = useState<string>(todayStr);
  const [ledgerKind, setLedgerKind] = useState<'bookings' | 'expenses'>('bookings');

  // Expense Form Sheet
  const [expSheetOpen, setExpSheetOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<Expense | null>(null);
  const [expPlaceId, setExpPlaceId] = useState(lockedPlaceId || '');
  const [expAptId, setExpAptId] = useState('ALL');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('electricity');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayStr);
  const [expPeriodKey, setExpPeriodKey] = useState(currentMonthStr);
  const [expNotes, setExpNotes] = useState('');
  const [expReceipt, setExpReceipt] = useState<string | null | undefined>(undefined);
  const [expError, setExpError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  // Confirmations
  const [confirmDeleteExp, setConfirmDeleteExp] = useState<Expense | null>(null);
  const [confirmDeleteBooking, setConfirmDeleteBooking] = useState<Booking | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);

  // Old Records / Bulk Accounting Cleanup Sheet
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupTarget, setCleanupTarget] = useState<'both' | 'bookings' | 'expenses'>('both');
  const [cleanupPlaceId, setCleanupPlaceId] = useState<string>(lockedPlaceId || 'ALL');
  const [cleanupCutoffMode, setCleanupCutoffMode] = useState<'before_date' | 'all'>('before_date');
  const [cleanupCutoffDate, setCleanupCutoffDate] = useState<string>(() => getCutoffPresetDate(30));
  const [cleanupIncludeActive, setCleanupIncludeActive] = useState(false);
  const [cleanupError, setCleanupError] = useState<string | null>(null);

  const receiptInputRef = useRef<HTMLInputElement>(null);

  const getBookingDateKey = (b: Booking): string => {
    if (b.startDate && /^\d{4}-\d{2}-\d{2}$/.test(b.startDate)) return b.startDate;
    return getRiyadhDateKeyFromTimestamp(b.endAt);
  };

  const validBookings = useMemo(
    () => bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'upcoming'),
    [bookings]
  );

  const getBookingRevenue = (b: Booking): number => {
    if (revenueBasis === 'desired' && typeof b.desiredPrice === 'number') {
      return Number(b.desiredPrice) || 0;
    }
    return Number(b.price) || 0;
  };

  const bookingStatusBadge = (status: Booking['status']) => {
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

  // Today / Month quick summary
  const todayStats = useMemo(() => {
    const rev = validBookings
      .filter((b) => getBookingDateKey(b) === todayStr)
      .reduce((s, b) => s + getBookingRevenue(b), 0);
    const exp = expenses
      .filter((e) => e.expenseDate === todayStr)
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { rev, exp, net: rev - exp };
  }, [validBookings, expenses, todayStr, revenueBasis]);

  const monthKey = `${selectedYear}-${selectedMonth}`;

  const monthStats = useMemo(() => {
    const rev = validBookings
      .filter((b) => getBookingDateKey(b).startsWith(monthKey))
      .reduce((s, b) => s + getBookingRevenue(b), 0);
    const exp = expenses
      .filter((e) => e.expenseDate.startsWith(monthKey))
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { rev, exp, net: rev - exp };
  }, [validBookings, expenses, monthKey, revenueBasis]);

  // Daily Revenue breakdown + individual entries (including cancelled so user can delete them if desired)
  const dailyData = useMemo(() => {
    const dayValidBookings = validBookings.filter((b) => getBookingDateKey(b) === dailyDate);
    const dayAllBookings = bookings
      .filter((b) => getBookingDateKey(b) === dailyDate)
      .sort((a, b) => (b.endAt || '').localeCompare(a.endAt || ''));

    const byPlace = new Map<string, { placeName: string; total: number }>();
    const byApt = new Map<
      string,
      { placeName: string; apartmentName: string; total: number; count: number }
    >();

    let grandTotal = 0;
    for (const b of dayValidBookings) {
      const amt = getBookingRevenue(b);
      grandTotal += amt;
      const pEntry = byPlace.get(b.placeId) || { placeName: b.placeName, total: 0 };
      pEntry.total += amt;
      byPlace.set(b.placeId, pEntry);

      const aEntry = byApt.get(b.apartmentId) || {
        placeName: b.placeName,
        apartmentName: b.apartmentName,
        total: 0,
        count: 0,
      };
      aEntry.total += amt;
      aEntry.count += 1;
      byApt.set(b.apartmentId, aEntry);
    }

    return {
      grandTotal,
      byPlace: Array.from(byPlace.values()),
      byApt: Array.from(byApt.values()),
      entries: dayAllBookings,
    };
  }, [validBookings, bookings, dailyDate, revenueBasis]);

  // Monthly Revenue & Previous Months Comparison + individual entries
  const monthlyData = useMemo(() => {
    const mBookings = validBookings.filter((b) => getBookingDateKey(b).startsWith(monthKey));
    const mAllBookings = bookings
      .filter((b) => getBookingDateKey(b).startsWith(monthKey))
      .sort((a, b) => getBookingDateKey(b).localeCompare(getBookingDateKey(a)));

    const byPlace = new Map<string, { placeName: string; total: number }>();
    const byApt = new Map<
      string,
      { placeName: string; apartmentName: string; total: number; count: number }
    >();

    let grandTotal = 0;
    for (const b of mBookings) {
      const amt = getBookingRevenue(b);
      grandTotal += amt;
      const pEntry = byPlace.get(b.placeId) || { placeName: b.placeName, total: 0 };
      pEntry.total += amt;
      byPlace.set(b.placeId, pEntry);

      const aEntry = byApt.get(b.apartmentId) || {
        placeName: b.placeName,
        apartmentName: b.apartmentName,
        total: 0,
        count: 0,
      };
      aEntry.total += amt;
      aEntry.count += 1;
      byApt.set(b.apartmentId, aEntry);
    }

    const monthTotals = new Map<string, number>();
    const baseDate = new Date(Number(selectedYear), Number(selectedMonth) - 1, 1);
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthTotals.set(key, 0);
    }
    for (const b of validBookings) {
      const m = getBookingDateKey(b).slice(0, 7);
      monthTotals.set(m, (monthTotals.get(m) || 0) + getBookingRevenue(b));
    }

    const comparison = Array.from(monthTotals.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 6);

    return {
      grandTotal,
      byPlace: Array.from(byPlace.values()),
      byApt: Array.from(byApt.values()),
      comparison,
      entries: mAllBookings,
    };
  }, [validBookings, bookings, monthKey, selectedYear, selectedMonth, revenueBasis]);

  // Filtered Expenses List for Expenses Tab
  const filteredExpensesList = useMemo(() => {
    const q = expSearch.trim().toLowerCase();
    return [...expenses]
      .filter((e) => {
        if (expFilterPlace !== 'ALL' && e.placeId !== expFilterPlace) return false;
        if (expFilterCategory !== 'ALL' && e.category !== expFilterCategory) return false;
        if (q) {
          const hay = `${e.placeName} ${e.apartmentName} ${e.notes || ''} ${e.expenseDate} ${getExpenseCategoryLabel(e.category, lang)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
  }, [expenses, expFilterPlace, expFilterCategory, expSearch, lang]);

  // Filtered Net Profit Report + Detailed Entries
  const netReport = useMemo(() => {
    const revBookings = validBookings
      .filter((b) => {
        const d = getBookingDateKey(b);
        if (filterStartDate && d < filterStartDate) return false;
        if (filterEndDate && d > filterEndDate) return false;
        if (filterPlaceId !== 'ALL' && b.placeId !== filterPlaceId) return false;
        if (filterAptId !== 'ALL' && b.apartmentId !== filterAptId) return false;
        return true;
      })
      .sort((a, b) => getBookingDateKey(b).localeCompare(getBookingDateKey(a)));

    const filteredExpenses = expenses
      .filter((e) => {
        if (filterStartDate && e.expenseDate < filterStartDate) return false;
        if (filterEndDate && e.expenseDate > filterEndDate) return false;
        if (filterPlaceId !== 'ALL' && e.placeId !== filterPlaceId) return false;
        if (filterAptId !== 'ALL' && e.apartmentId !== filterAptId) return false;
        if (filterCategory !== 'ALL' && e.category !== filterCategory) return false;
        return true;
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));

    const totalRev = revBookings.reduce((s, b) => s + getBookingRevenue(b), 0);
    const totalExp = filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const placeMap = new Map<string, { name: string; rev: number; exp: number }>();
    for (const b of revBookings) {
      const p = placeMap.get(b.placeId) || { name: b.placeName, rev: 0, exp: 0 };
      p.rev += getBookingRevenue(b);
      placeMap.set(b.placeId, p);
    }
    for (const e of filteredExpenses) {
      const p = placeMap.get(e.placeId) || { name: e.placeName, rev: 0, exp: 0 };
      p.exp += Number(e.amount) || 0;
      placeMap.set(e.placeId, p);
    }

    const aptMap = new Map<
      string,
      { placeName: string; aptName: string; rev: number; exp: number }
    >();
    for (const b of revBookings) {
      const a = aptMap.get(b.apartmentId) || {
        placeName: b.placeName,
        aptName: b.apartmentName,
        rev: 0,
        exp: 0,
      };
      a.rev += getBookingRevenue(b);
      aptMap.set(b.apartmentId, a);
    }
    for (const e of filteredExpenses) {
      const key = `${e.placeId}_${e.apartmentId}`;
      const a = aptMap.get(e.apartmentId === 'ALL' ? key : e.apartmentId) || {
        placeName: e.placeName,
        aptName: e.apartmentName,
        rev: 0,
        exp: 0,
      };
      a.exp += Number(e.amount) || 0;
      aptMap.set(e.apartmentId === 'ALL' ? key : e.apartmentId, a);
    }

    return {
      totalRev,
      totalExp,
      netProfit: totalRev - totalExp,
      byPlace: Array.from(placeMap.values()),
      byApt: Array.from(aptMap.values()),
      revBookings,
      filteredExpenses,
    };
  }, [
    validBookings,
    expenses,
    filterStartDate,
    filterEndDate,
    filterPlaceId,
    filterAptId,
    filterCategory,
    revenueBasis,
  ]);

  // Cleanup Matching Preview
  const cleanupMatches = useMemo(() => {
    const matchedBookings =
      cleanupTarget === 'expenses'
        ? []
        : bookings.filter((b) => {
            if (!cleanupIncludeActive && b.status === 'active') return false;
            if (cleanupPlaceId !== 'ALL' && b.placeId !== cleanupPlaceId) return false;
            if (cleanupCutoffMode === 'before_date' && cleanupCutoffDate) {
              const d = getBookingDateKey(b);
              if (d >= cleanupCutoffDate) return false;
            }
            return true;
          });

    const matchedExpenses =
      cleanupTarget === 'bookings'
        ? []
        : expenses.filter((e) => {
            if (cleanupPlaceId !== 'ALL' && e.placeId !== cleanupPlaceId) return false;
            if (cleanupCutoffMode === 'before_date' && cleanupCutoffDate) {
              if (e.expenseDate >= cleanupCutoffDate) return false;
            }
            return true;
          });

    const bookingsSum = matchedBookings.reduce((s, b) => s + getBookingRevenue(b), 0);
    const expensesSum = matchedExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return {
      bookings: matchedBookings,
      expenses: matchedExpenses,
      bookingsSum,
      expensesSum,
      totalRecords: matchedBookings.length + matchedExpenses.length,
    };
  }, [
    bookings,
    expenses,
    cleanupTarget,
    cleanupPlaceId,
    cleanupCutoffMode,
    cleanupCutoffDate,
    cleanupIncludeActive,
    revenueBasis,
  ]);

  const effectiveExpPlaceId = lockedPlaceId || expPlaceId || places[0]?.id || '';

  const openAddExpense = () => {
    setEditingExp(null);
    const firstPlace = lockedPlaceId || places[0]?.id || '';
    setExpPlaceId(firstPlace);
    setExpAptId('ALL');
    setExpCategory('electricity');
    setExpAmount('');
    setExpDate(todayStr);
    setExpPeriodKey(currentMonthStr);
    setExpNotes('');
    setExpReceipt(undefined);
    setExpError(null);
    setExpSheetOpen(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExp(exp);
    setExpPlaceId(exp.placeId);
    setExpAptId(exp.apartmentId);
    setExpCategory(exp.category);
    setExpAmount(String(exp.amount));
    setExpDate(exp.expenseDate);
    setExpPeriodKey(exp.periodKey || exp.expenseDate.slice(0, 7));
    setExpNotes(exp.notes || '');
    setExpReceipt(exp.receiptPhoto);
    setExpError(null);
    setExpSheetOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    const placeObj = places.find((p) => p.id === effectiveExpPlaceId);
    if (!placeObj) {
      setExpError(
        places.length === 0
          ? t.noPlacesForExpenseHint
          : lang === 'ar'
            ? 'يرجى اختيار المكان'
            : 'Please select a place'
      );
      return;
    }

    const cleanAmtStr = normalizeDecimalInput(expAmount).trim();
    const numAmt = cleanAmtStr === '' ? Number.NaN : Number(cleanAmtStr);
    if (Number.isNaN(numAmt) || numAmt <= 0 || numAmt > 10000000) {
      setExpError(
        lang === 'ar'
          ? 'يرجى إدخال مبلغ صحيح أكبر من صفر'
          : 'Please enter a valid amount greater than 0'
      );
      return;
    }

    const cleanDate = expDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      setExpError(
        lang === 'ar' ? 'يرجى تحديد تاريخ صحيح للمصروف' : 'Please select a valid expense date'
      );
      return;
    }

    const isRent = expCategory === 'monthly_rent' || expCategory === 'annual_rent';
    const cleanPeriod = isRent ? expPeriodKey.trim().slice(0, 40) : undefined;

    if (isRent && cleanPeriod) {
      const dup = expenses.find(
        (existing) =>
          existing.id !== editingExp?.id &&
          existing.placeId === placeObj.id &&
          existing.apartmentId === expAptId &&
          existing.category === expCategory &&
          existing.periodKey === cleanPeriod
      );
      if (dup) {
        setExpError(t.duplicateRentWarning);
        return;
      }
    }

    const aptObj = apartments.find((a) => a.id === expAptId);
    const apartmentName =
      expAptId === 'ALL' ? t.expenseAllApartments : aptObj?.name || t.expenseAllApartments;

    setBusy(true);
    try {
      if (editingExp) {
        await updateExpense(actor, editingExp, {
          placeId: placeObj.id,
          placeName: placeObj.name,
          apartmentId: expAptId,
          apartmentName,
          category: expCategory,
          amount: numAmt,
          expenseDate: cleanDate,
          periodKey: cleanPeriod,
          notes: expNotes || undefined,
          receiptPhoto: expReceipt,
        });
      } else {
        await createExpense(actor, {
          placeId: placeObj.id,
          placeName: placeObj.name,
          apartmentId: expAptId,
          apartmentName,
          category: expCategory,
          amount: numAmt,
          expenseDate: cleanDate,
          periodKey: cleanPeriod,
          notes: expNotes || undefined,
          receiptPhoto: typeof expReceipt === 'string' ? expReceipt : undefined,
        });
      }
      setExpSheetOpen(false);
      setSubTab('expenses');
      setStatusFeedback(
        lang === 'ar'
          ? editingExp
            ? 'تم تحديث المصروف بنجاح.'
            : 'تمت إضافة المصروف بنجاح.'
          : editingExp
            ? 'Expense updated successfully.'
            : 'Expense added successfully.'
      );
    } catch (err) {
      console.error('Expense save failed:', err);
      setExpError(formatSaveError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadReceipt = async (file: File | undefined) => {
    if (!file) return;
    setExpError(null);
    setBusy(true);
    try {
      const compressed = await compressImageFile(file, 900, 0.72);
      setExpReceipt(compressed);
    } catch {
      setExpError(
        lang === 'ar'
          ? 'تعذر قراءة الصورة المختارة. جرّب صورة أخرى بصيغة JPG أو PNG.'
          : 'Could not read selected image. Try JPG or PNG.'
      );
    } finally {
      setBusy(false);
      if (receiptInputRef.current) {
        receiptInputRef.current.value = '';
      }
    }
  };

  const toggleExpenseSelection = (id: string) => {
    setSelectedExpenseIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirmDeleteSelectedExpenses = async () => {
    const targets = expenses.filter((e) => selectedExpenseIds.includes(e.id));
    if (targets.length === 0) return;
    setBusy(true);
    try {
      await deleteAccountingRecordsBatch({
        actor,
        bookingsToDelete: [],
        expensesToDelete: targets,
        apartments,
        reasonLabel: 'حذف مجموعة مصروفات محددة',
      });
      setSelectedExpenseIds([]);
      setExpSelectMode(false);
      setConfirmBulkDeleteExpenses(false);
      setStatusFeedback(
        lang === 'ar'
          ? `تم حذف ${targets.length} مصروف نهائياً.`
          : `Deleted ${targets.length} expenses permanently.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCleanup = async () => {
    if (cleanupMatches.totalRecords === 0) return;
    setCleanupError(null);
    setBusy(true);
    try {
      const res = await deleteAccountingRecordsBatch({
        actor,
        bookingsToDelete: cleanupMatches.bookings,
        expensesToDelete: cleanupMatches.expenses,
        apartments,
        reasonLabel:
          cleanupCutoffMode === 'before_date'
            ? `تنظيف السجلات الأقدم من ${cleanupCutoffDate}`
            : 'تنظيف شامل للحسابات',
      });
      setCleanupOpen(false);
      setStatusFeedback(
        lang === 'ar'
          ? `تم حذف ${res.deletedBookings} حجز و ${res.deletedExpenses} مصروف نهائياً من المحاسبة.`
          : `Deleted ${res.deletedBookings} bookings and ${res.deletedExpenses} expenses.`
      );
    } catch (err) {
      setCleanupError(formatSaveError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Place', 'Apartment', 'Revenue (SAR)', 'Expenses (SAR)', 'Net Profit (SAR)'];
    const rows = netReport.byApt.map((r) => [
      `"${r.placeName.replace(/"/g, '""')}"`,
      `"${r.aptName.replace(/"/g, '""')}"`,
      r.rev.toFixed(2),
      r.exp.toFixed(2),
      (r.rev - r.exp).toFixed(2),
    ]);
    rows.push([
      '"TOTAL"',
      '""',
      netReport.totalRev.toFixed(2),
      netReport.totalExp.toFixed(2),
      netReport.netProfit.toFixed(2),
    ]);
    const csvContent = `\uFEFF${[headers.join(','), ...rows.map((r) => r.join(','))].join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apartments-report-${filterStartDate || 'all'}-to-${filterEndDate || 'now'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const placeApartmentsForForm = useMemo(
    () => apartments.filter((a) => a.placeId === effectiveExpPlaceId),
    [apartments, effectiveExpPlaceId]
  );

  const filterApartmentsList = useMemo(
    () =>
      filterPlaceId === 'ALL'
        ? apartments
        : apartments.filter((a) => a.placeId === filterPlaceId),
    [apartments, filterPlaceId]
  );

  const renderBookingLedgerCard = (b: Booking) => {
    const st = bookingStatusBadge(b.status);
    const countedAmt = getBookingRevenue(b);
    return (
      <div
        key={b.id}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] p-3"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
              {st.label}
            </span>
            <span className="truncate text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {b.placeName} · {b.apartmentName}
            </span>
          </div>
          <p className="truncate text-xs text-[#475569] dark:text-[#CBD5E1]">
            {b.guestName || t.guestNotSpecified} · <span className="font-semibold">{b.platform}</span>
          </p>
          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {formatRiyadhDate(getBookingDateKey(b), lang)}
            {b.status === 'cancelled'
              ? lang === 'ar'
                ? ' · (غير محسوب بالإيرادات لكونه ملغى)'
                : ' · (excluded: cancelled)'
              : ''}
          </p>
        </div>

        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="text-start sm:text-end tabular-nums">
            <p
              className={`text-sm font-bold ${
                b.status === 'cancelled'
                  ? 'text-[#94A3B8] line-through'
                  : 'text-[#047857] dark:text-[#6EE7B7]'
              }`}
            >
              {formatSAR(countedAmt, lang)}
            </p>
            {typeof b.desiredPrice === 'number' && b.desiredPrice !== b.price && (
              <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                {revenueBasis === 'desired'
                  ? `${t.customerPriceShort}: ${formatSAR(b.price, lang)}`
                  : `${t.desiredPriceShort}: ${formatSAR(b.desiredPrice, lang)}`}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onEditBooking && (
              <button
                type="button"
                onClick={() => onEditBooking(b)}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] hover:border-[#0D9488] hover:text-[#0D9488]"
                aria-label={t.editBookingTitle}
                title={t.editBookingTitle}
              >
                <Edit3 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmDeleteBooking(b)}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#EF4444] dark:text-[#FCA5A5] hover:bg-[#FEE2E2]"
              aria-label={t.delete}
              title={t.deleteBookingForeverBtn}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-5'}>
      {/* Header + Subtabs */}
      <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {lockedPlaceId && places[0]
                ? `${t.accountingTitle} · ${places[0].name}`
                : t.accountingTitle}
            </h2>
            <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              {t.netProfitFormula}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={openAddExpense}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] dark:bg-[#0D9488] px-3.5 text-xs font-semibold text-white hover:opacity-90 sm:flex-none"
            >
              <Plus className="h-4 w-4 text-[#86F2E4] dark:text-white" />
              <span>{t.addExpenseBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCleanupPlaceId(lockedPlaceId || 'ALL');
                setCleanupError(null);
                setCleanupOpen(true);
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] px-3.5 text-xs font-bold text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] sm:flex-none"
            >
              <Trash2 className="h-4 w-4" />
              <span>{t.accountingCleanupBtn}</span>
            </button>
          </div>
        </div>

        {statusFeedback && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#99F6E4] dark:border-[#115E59] bg-[#F0FDFA] dark:bg-[#042F2E] px-3.5 py-2.5 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4]">
            <span>{statusFeedback}</span>
            <button
              type="button"
              onClick={() => setStatusFeedback(null)}
              className="text-[11px] font-bold underline"
            >
              {t.close}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              { id: 'daily', label: t.dailyRevenueTab },
              { id: 'monthly', label: t.monthlyRevenueTab },
              { id: 'expenses', label: t.expensesTab },
              { id: 'net', label: t.netProfitTab },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                subTab === tab.id
                  ? 'border-[#0F172A] dark:border-[#0D9488] bg-[#0F172A] dark:bg-[#0D9488] text-white'
                  : 'border-[#E2E8F0] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#334155]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Revenue Basis Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] p-2.5 text-xs">
          <span className="font-bold text-[#475569] dark:text-[#CBD5E1]">{t.revenueBasisLabel}:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRevenueBasis('desired')}
              className={`min-h-[34px] rounded-lg px-3 font-bold transition-colors ${
                revenueBasis === 'desired'
                  ? 'bg-[#0D9488] text-white'
                  : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155]'
              }`}
            >
              {t.revenueBasisDesired}
            </button>
            <button
              type="button"
              onClick={() => setRevenueBasis('customer')}
              className={`min-h-[34px] rounded-lg px-3 font-bold transition-colors ${
                revenueBasis === 'customer'
                  ? 'bg-[#0F172A] dark:bg-[#334155] text-white'
                  : 'bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155]'
              }`}
            >
              {t.revenueBasisCustomer}
            </button>
          </div>
        </div>
      </div>

      {/* Daily Revenue Tab */}
      {subTab === 'daily' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                {t.todayRevenue}
              </p>
              <p className="mt-1 text-2xl font-bold text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                {formatSAR(dailyData.grandTotal, lang)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {formatRiyadhDate(dailyDate, lang)}
              </p>
            </div>
            <input
              type="date"
              dir="ltr"
              value={dailyDate}
              onChange={(e) => setDailyDate(e.target.value)}
              className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byPlaceBreakdown}
              </h3>
              {dailyData.byPlace.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
              ) : (
                <div className="space-y-2">
                  {dailyData.byPlace.map((p, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs font-bold"
                    >
                      <span className="text-[#0F172A] dark:text-[#F1F5F9]">{p.placeName}</span>
                      <span className="text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                        {formatSAR(p.total, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byApartmentBreakdown}
              </h3>
              {dailyData.byApt.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
              ) : (
                <div className="space-y-2">
                  {dailyData.byApt.map((a, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                          {a.apartmentName}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {a.placeName}
                        </p>
                      </div>
                      <span className="font-bold text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                        {formatSAR(a.total, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Individual Daily Entries (Edit / Delete) */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.dayBookingsListTitle}
              </h3>
              <span className="text-xs font-bold text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                ({dailyData.entries.length})
              </span>
            </div>
            {dailyData.entries.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
            ) : (
              <div className="space-y-2">
                {dailyData.entries.map((b) => renderBookingLedgerCard(b))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Monthly Revenue Tab */}
      {subTab === 'monthly' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                {t.monthRevenue}
              </p>
              <p className="mt-1 text-2xl font-bold text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                {formatSAR(monthlyData.grandTotal, lang)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              >
                {Array.from({ length: 12 }, (_, idx) => {
                  const m = String(idx + 1).padStart(2, '0');
                  return (
                    <option key={m} value={m}>
                      {t.selectMonth}: {m}
                    </option>
                  );
                })}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              >
                {['2024', '2025', '2026', '2027', '2028'].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byPlaceBreakdown}
              </h3>
              {monthlyData.byPlace.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
              ) : (
                monthlyData.byPlace.map((p, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs font-bold"
                  >
                    <span className="text-[#0F172A] dark:text-[#F1F5F9]">{p.placeName}</span>
                    <span className="text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                      {formatSAR(p.total, lang)}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byApartmentBreakdown}
              </h3>
              {monthlyData.byApt.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
              ) : (
                monthlyData.byApt.map((a, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                        {a.apartmentName}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {a.placeName}
                      </p>
                    </div>
                    <span className="font-bold text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                      {formatSAR(a.total, lang)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Month comparison */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#0D9488]" />
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.monthComparison}
              </h3>
            </div>
            <div className="space-y-2.5">
              {(() => {
                const maxVal = Math.max(
                  1,
                  ...monthlyData.comparison.map(([, val]) => val)
                );
                return monthlyData.comparison.map(([mKey, val]) => (
                  <div key={mKey} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span dir="ltr" className="text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                        {mKey}
                      </span>
                      <span className="text-[#047857] dark:text-[#6EE7B7] tabular-nums">
                        {formatSAR(val, lang)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#1E293B]">
                      <div
                        className="h-full rounded-full bg-[#0D9488]"
                        style={{ width: `${Math.round((val / maxVal) * 100)}%` }}
                      />
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>

          {/* Individual Monthly Entries (Edit / Delete) */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.monthBookingsListTitle} ({monthKey})
              </h3>
              <span className="text-xs font-bold text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                ({monthlyData.entries.length})
              </span>
            </div>
            {monthlyData.entries.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
            ) : (
              <div className="space-y-2">
                {monthlyData.entries.map((b) => renderBookingLedgerCard(b))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Expenses & Costs Tab */}
      {subTab === 'expenses' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] p-3.5 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            {t.rentMethodNote}
          </div>

          {/* Filters + Actions Bar */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={openAddExpense}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0F766E]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.addExpenseBtn}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {expenses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpSelectMode((v) => !v);
                      setSelectedExpenseIds([]);
                    }}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                      expSelectMode
                        ? 'border-[#0F172A] dark:border-[#0D9488] bg-[#0F172A] dark:bg-[#0D9488] text-white'
                        : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                    }`}
                  >
                    <CheckSquare className="h-4 w-4" />
                    <span>{expSelectMode ? t.cancelSelectModeBtn : t.selectModeBtn}</span>
                  </button>
                )}
              </div>
            </div>

            {expSelectMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] p-3">
                <button
                  type="button"
                  onClick={() => {
                    const visibleIds = filteredExpensesList.map((e) => e.id);
                    const allSelected =
                      visibleIds.length > 0 &&
                      visibleIds.every((id) => selectedExpenseIds.includes(id));
                    setSelectedExpenseIds(allSelected ? [] : visibleIds);
                  }}
                  className="min-h-[38px] rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] px-3 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]"
                >
                  {t.selectAllVisibleBtn} ({filteredExpensesList.length})
                </button>

                <button
                  type="button"
                  disabled={selectedExpenseIds.length === 0}
                  onClick={() => setConfirmBulkDeleteExpenses(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#EF4444] px-3.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>
                    {t.deleteSelectedBtn} ({selectedExpenseIds.length})
                  </span>
                </button>
              </div>
            )}

            <div
              className={`grid grid-cols-1 gap-2.5 ${
                lockedPlaceId ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
              }`}
            >
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="text"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  placeholder={lang === 'ar' ? 'ابحث في المصروفات أو الملاحظات...' : 'Search expenses...'}
                  className="h-[44px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] ps-9 pe-3 text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>

              {!lockedPlaceId && (
                <select
                  value={expFilterPlace}
                  onChange={(e) => setExpFilterPlace(e.target.value)}
                  className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
                >
                  <option value="ALL">{t.allPlaces}</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={expFilterCategory}
                onChange={(e) => setExpFilterCategory(e.target.value)}
                className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="ALL">{t.allCategories}</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getExpenseCategoryLabel(c, lang)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredExpensesList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#111827] p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
                {lang === 'ar' ? 'لا توجد مصروفات مطابقة.' : 'No matching expenses found.'}
              </p>
              <button
                type="button"
                onClick={openAddExpense}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] dark:bg-[#0D9488] px-4 text-xs font-bold text-white"
              >
                <Plus className="h-4 w-4 text-[#86F2E4] dark:text-white" />
                <span>{t.addExpenseBtn}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredExpensesList.map((exp) => {
                const isSelected = selectedExpenseIds.includes(exp.id);
                return (
                  <div
                    key={exp.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-xs transition-colors ${
                      isSelected
                        ? 'border-[#EF4444] bg-[#FEF2F2]/60 dark:bg-[#2A1215]'
                        : 'border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      {expSelectMode && (
                        <button
                          type="button"
                          onClick={() => toggleExpenseSelection(exp.id)}
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#0F172A] dark:text-[#F1F5F9]"
                          aria-label={t.selectModeBtn}
                        >
                          {isSelected ? (
                            <CheckSquare className="h-5 w-5 text-[#EF4444]" />
                          ) : (
                            <Square className="h-5 w-5 text-[#94A3B8]" />
                          )}
                        </button>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[#FEF2F2] dark:bg-[#2A1215] px-2 py-0.5 text-[11px] font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                            {getExpenseCategoryLabel(exp.category, lang)}
                          </span>
                          <span className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                            {exp.placeName} · {exp.apartmentName}
                          </span>
                        </div>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {formatRiyadhDate(exp.expenseDate, lang)}
                          {exp.periodKey ? ` · (${exp.periodKey})` : ''}
                        </p>
                        {exp.notes && (
                          <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">{exp.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
                      <span className="text-base font-bold text-[#B91C1C] dark:text-[#FCA5A5] tabular-nums">
                        {formatSAR(exp.amount, lang)}
                      </span>
                      <div className="flex items-center gap-2">
                        {exp.receiptPhoto && (
                          <button
                            type="button"
                            onClick={() => setReceiptPreview(exp.receiptPhoto || null)}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-[#0D9488]"
                            aria-label={t.expenseReceiptLabel}
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditExpense(exp)}
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1]"
                          aria-label={t.edit}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExp(exp)}
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#EF4444] dark:text-[#FCA5A5]"
                          aria-label={t.delete}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Net Profit & Reports Tab */}
      {subTab === 'net' && (
        <div className="space-y-4">
          {/* Today & Selected Month Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-2">
              <p className="text-xs font-bold text-[#64748B] dark:text-[#94A3B8]">
                {t.todayNetProfit}
              </p>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  todayStats.net >= 0
                    ? 'text-[#047857] dark:text-[#6EE7B7]'
                    : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                }`}
              >
                {formatSAR(todayStats.net, lang)}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                {t.todayRevenue}: {formatSAR(todayStats.rev, lang)} · {t.todayExpenses}:{' '}
                {formatSAR(todayStats.exp, lang)}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-2">
              <p className="text-xs font-bold text-[#64748B] dark:text-[#94A3B8]">
                {t.monthNetProfit} ({monthKey})
              </p>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  monthStats.net >= 0
                    ? 'text-[#047857] dark:text-[#6EE7B7]'
                    : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                }`}
              >
                {formatSAR(monthStats.net, lang)}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                {t.monthRevenue}: {formatSAR(monthStats.rev, lang)} · {t.monthExpenses}:{' '}
                {formatSAR(monthStats.exp, lang)}
              </p>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div
              className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 ${
                lockedPlaceId ? 'lg:grid-cols-4' : 'lg:grid-cols-5'
              }`}
            >
              {!lockedPlaceId && (
                <select
                  value={filterPlaceId}
                  onChange={(e) => {
                    setFilterPlaceId(e.target.value);
                    setFilterAptId('ALL');
                  }}
                  className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
                >
                  <option value="ALL">{t.allPlaces}</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={filterAptId}
                onChange={(e) => setFilterAptId(e.target.value)}
                className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="ALL">{t.allApartments}</option>
                {filterApartmentsList.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.placeName} · {a.name}
                  </option>
                ))}
              </select>

              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="h-[44px] rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="ALL">{t.allCategories}</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getExpenseCategoryLabel(c, lang)}
                  </option>
                ))}
              </select>

              <input
                type="date"
                dir="ltr"
                value={filterStartDate}
                onChange={(e) => setFilterStartDate(e.target.value)}
                aria-label={t.startDateFilter}
                className="h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              />

              <input
                type="date"
                dir="ltr"
                value={filterEndDate}
                onChange={(e) => setFilterEndDate(e.target.value)}
                aria-label={t.endDateFilter}
                className="h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
              <div className="rounded-xl bg-[#ECFDF5] dark:bg-[#08261E] p-3.5">
                <p className="text-xs font-semibold text-[#047857] dark:text-[#6EE7B7]">
                  {t.totalRevenue}
                </p>
                <p className="mt-1 text-xl font-bold text-[#065F46] dark:text-[#A7F3D0] tabular-nums">
                  {formatSAR(netReport.totalRev, lang)}
                </p>
              </div>
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] p-3.5">
                <p className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                  {t.totalExpenses}
                </p>
                <p className="mt-1 text-xl font-bold text-[#991B1B] dark:text-[#FECACA] tabular-nums">
                  {formatSAR(netReport.totalExp, lang)}
                </p>
              </div>
              <div className="rounded-xl bg-[#0F172A] dark:bg-[#0D9488] p-3.5 text-white">
                <p className="text-xs font-semibold text-[#86F2E4] dark:text-white/90">
                  {t.netProfitLabel}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {formatSAR(netReport.netProfit, lang)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setFilterStartDate('');
                  setFilterEndDate('');
                  setFilterPlaceId(lockedPlaceId || 'ALL');
                  setFilterAptId('ALL');
                  setFilterCategory('ALL');
                }}
                className="inline-flex min-h-[42px] items-center rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3.5 text-xs font-bold text-[#475569] dark:text-[#CBD5E1]"
              >
                {lang === 'ar' ? 'عرض جميع الفترات (من البداية)' : 'Show All Dates'}
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#1E293B] px-4 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#0D9488]"
              >
                <Download className="h-4 w-4 text-[#0D9488]" />
                <span>{t.exportCsv}</span>
              </button>
            </div>
          </div>

          {/* Breakdown by Place & Apartment */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byPlaceBreakdown}
              </h3>
              {netReport.byPlace.map((p, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#F1F5F9] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-[#0F172A] dark:text-[#F1F5F9]">{p.name}</span>
                    <span
                      className={`tabular-nums ${
                        p.rev - p.exp >= 0
                          ? 'text-[#047857] dark:text-[#6EE7B7]'
                          : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {formatSAR(p.rev - p.exp, lang)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {t.totalRevenue}: {formatSAR(p.rev, lang)} · {t.totalExpenses}:{' '}
                    {formatSAR(p.exp, lang)}
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.byApartmentBreakdown}
              </h3>
              {netReport.byApt.map((a, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#F1F5F9] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-[#0F172A] dark:text-[#F1F5F9]">
                      {a.placeName} · {a.aptName}
                    </span>
                    <span
                      className={`tabular-nums ${
                        a.rev - a.exp >= 0
                          ? 'text-[#047857] dark:text-[#6EE7B7]'
                          : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {formatSAR(a.rev - a.exp, lang)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {t.totalRevenue}: {formatSAR(a.rev, lang)} · {t.totalExpenses}:{' '}
                    {formatSAR(a.exp, lang)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Filtered Detailed Ledger (Can Delete Any Entry) */}
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#273244] bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.filteredLedgerTitle}
              </h3>
              <div className="flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] p-1">
                <button
                  type="button"
                  onClick={() => setLedgerKind('bookings')}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-bold ${
                    ledgerKind === 'bookings'
                      ? 'bg-[#0F172A] dark:bg-[#0D9488] text-white'
                      : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {t.navBookings} ({netReport.revBookings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerKind('expenses')}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-bold ${
                    ledgerKind === 'expenses'
                      ? 'bg-[#0F172A] dark:bg-[#0D9488] text-white'
                      : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {t.expensesTab} ({netReport.filteredExpenses.length})
                </button>
              </div>
            </div>

            {ledgerKind === 'bookings' ? (
              netReport.revBookings.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t.noBookingsYet}</p>
              ) : (
                <div className="space-y-2">
                  {netReport.revBookings.map((b) => renderBookingLedgerCard(b))}
                </div>
              )
            ) : netReport.filteredExpenses.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {lang === 'ar' ? 'لا توجد مصروفات ضمن الفلتر.' : 'No expenses in range.'}
              </p>
            ) : (
              <div className="space-y-2">
                {netReport.filteredExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] dark:border-[#273244] bg-[#F8FAFC] dark:bg-[#1E293B] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[#FEF2F2] dark:bg-[#2A1215] px-2 py-0.5 text-[10px] font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                          {getExpenseCategoryLabel(exp.category, lang)}
                        </span>
                        <span className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                          {exp.placeName} · {exp.apartmentName}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                        {formatRiyadhDate(exp.expenseDate, lang)}
                        {exp.notes ? ` · ${exp.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5] tabular-nums">
                        {formatSAR(exp.amount, lang)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditExpense(exp)}
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#CBD5E1]"
                        aria-label={t.edit}
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExp(exp)}
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#EF4444] dark:text-[#FCA5A5]"
                        aria-label={t.delete}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add/Edit Expense Sheet */}
      <BottomSheet
        isOpen={expSheetOpen}
        onClose={() => setExpSheetOpen(false)}
        title={editingExp ? t.editExpenseTitle : t.addExpenseBtn}
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          {places.length === 0 && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCD34D] dark:border-[#78350F] bg-[#FFFBEB] dark:bg-[#271A0A] p-3 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]"
            >
              {t.noPlacesForExpenseHint}
            </div>
          )}

          {expError && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] p-3 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {expError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.placeField} *
              </label>
              <select
                value={effectiveExpPlaceId}
                onChange={(e) => {
                  setExpPlaceId(e.target.value);
                  setExpAptId('ALL');
                }}
                disabled={places.length === 0 || Boolean(lockedPlaceId)}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] disabled:opacity-60"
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
                {t.apartmentField}
              </label>
              <select
                value={expAptId}
                onChange={(e) => setExpAptId(e.target.value)}
                disabled={places.length === 0}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] disabled:opacity-50"
              >
                <option value="ALL">{t.expenseAllApartments}</option>
                {placeApartmentsForForm.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.expenseCategoryLabel} *
            </label>
            <select
              value={expCategory}
              onChange={(e) => {
                const next = e.target.value as ExpenseCategory;
                setExpCategory(next);
                if (next === 'annual_rent') {
                  setExpPeriodKey((expDate || todayStr).slice(0, 4));
                } else if (next === 'monthly_rent') {
                  setExpPeriodKey((expDate || todayStr).slice(0, 7));
                }
              }}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {getExpenseCategoryLabel(cat, lang)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.expenseAmountLabel} *
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(normalizeDecimalInput(e.target.value))}
                placeholder="0"
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-left text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.expenseDateLabel} *
              </label>
              <input
                type="date"
                dir="ltr"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
          </div>

          {(expCategory === 'monthly_rent' || expCategory === 'annual_rent') && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.expensePeriodLabel}
              </label>
              <input
                type="text"
                dir="ltr"
                value={expPeriodKey}
                onChange={(e) => setExpPeriodKey(e.target.value)}
                placeholder={expCategory === 'annual_rent' ? '2026' : '2026-03'}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-left text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.bookingNotesLabel}
            </label>
            <textarea
              rows={2}
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
              className="w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs text-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.expenseReceiptLabel}
            </label>
            {typeof expReceipt === 'string' && (
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-[#334155]">
                <img src={expReceipt} alt="" className="h-36 w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setExpReceipt(null)}
                  className="w-full py-2 text-xs font-semibold text-[#EF4444] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1215]"
                >
                  {t.deletePhoto}
                </button>
              </div>
            )}
            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUploadReceipt(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => receiptInputRef.current?.click()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              <Camera className="h-4 w-4 text-[#0D9488]" />
              <span>{t.addPhotoFromDevice}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={busy || places.length === 0}
            className="min-h-[48px] w-full rounded-xl bg-[#0F172A] dark:bg-[#0D9488] text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {busy ? t.saving : t.save}
          </button>
        </form>
      </BottomSheet>

      {/* Old / Unwanted Accounting Records Cleanup Sheet */}
      <BottomSheet
        isOpen={cleanupOpen}
        onClose={() => setCleanupOpen(false)}
        title={t.accountingCleanupTitle}
        subtitle={t.accountingCleanupDesc}
      >
        <div className="space-y-4">
          {cleanupError && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] p-3 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {cleanupError}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.cleanupTargetLabel}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  { id: 'both', label: t.cleanupTargetBoth },
                  { id: 'bookings', label: t.cleanupTargetBookings },
                  { id: 'expenses', label: t.cleanupTargetExpenses },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCleanupTarget(opt.id)}
                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                    cleanupTarget === opt.id
                      ? 'border-[#0F172A] dark:border-[#0D9488] bg-[#0F172A] dark:bg-[#0D9488] text-white'
                      : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!lockedPlaceId && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.placeField}
              </label>
              <select
                value={cleanupPlaceId}
                onChange={(e) => setCleanupPlaceId(e.target.value)}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="ALL">{t.allPlaces}</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.cleanupCutoffLabel}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setCleanupCutoffMode('before_date')}
                className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold ${
                  cleanupCutoffMode === 'before_date'
                    ? 'border-[#0D9488] bg-[#F0FDFA] dark:bg-[#042F2E] text-[#0F766E] dark:text-[#5EEAD4]'
                    : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                }`}
              >
                {t.cleanupBeforeDateOption}
              </button>
              <button
                type="button"
                onClick={() => setCleanupCutoffMode('all')}
                className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold ${
                  cleanupCutoffMode === 'all'
                    ? 'border-[#EF4444] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#B91C1C] dark:text-[#FCA5A5]'
                    : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]'
                }`}
              >
                {t.cleanupAllOption}
              </button>
            </div>

            {cleanupCutoffMode === 'before_date' && (
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] p-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: lang === 'ar' ? 'أقدم من شهر' : '> 1 month', days: 30 },
                    { label: lang === 'ar' ? 'أقدم من 3 أشهر' : '> 3 months', days: 90 },
                    { label: lang === 'ar' ? 'أقدم من 6 أشهر' : '> 6 months', days: 180 },
                    { label: lang === 'ar' ? 'أقدم من سنة' : '> 1 year', days: 365 },
                  ].map((preset) => (
                    <button
                      key={preset.days}
                      type="button"
                      onClick={() => setCleanupCutoffDate(getCutoffPresetDate(preset.days))}
                      className="min-h-[34px] rounded-lg border border-[#CBD5E1] dark:border-[#475569] bg-white dark:bg-[#111827] px-2.5 text-[11px] font-bold text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#0D9488]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  dir="ltr"
                  value={cleanupCutoffDate}
                  onChange={(e) => setCleanupCutoffDate(e.target.value)}
                  className="h-[44px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#111827] px-3 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums"
                />
              </div>
            )}
          </div>

          {cleanupTarget !== 'expenses' && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs text-[#0F172A] dark:text-[#F1F5F9]">
              <input
                type="checkbox"
                checked={cleanupIncludeActive}
                onChange={(e) => setCleanupIncludeActive(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#EF4444]"
              />
              <span className="font-semibold leading-relaxed">{t.cleanupIncludeActiveLabel}</span>
            </label>
          )}

          {/* Live Preview */}
          <div
            className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
              cleanupMatches.totalRecords > 0
                ? 'border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5]'
                : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8]'
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {cleanupMatches.totalRecords === 0
                  ? t.cleanupPreviewEmpty
                  : lang === 'ar'
                    ? `سيتم حذف ${cleanupMatches.bookings.length} سجل حجز (${formatSAR(cleanupMatches.bookingsSum, lang)}) و ${cleanupMatches.expenses.length} مصروف (${formatSAR(cleanupMatches.expensesSum, lang)}) نهائياً.`
                    : `Will permanently delete ${cleanupMatches.bookings.length} bookings (${formatSAR(cleanupMatches.bookingsSum, lang)}) and ${cleanupMatches.expenses.length} expenses (${formatSAR(cleanupMatches.expensesSum, lang)}).`}
              </span>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || cleanupMatches.totalRecords === 0}
              onClick={handleConfirmCleanup}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white hover:bg-[#DC2626] disabled:opacity-50"
            >
              {busy
                ? t.saving
                : `${t.cleanupConfirmBtn} (${cleanupMatches.totalRecords})`}
            </button>
            <button
              type="button"
              onClick={() => setCleanupOpen(false)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Receipt Preview */}
      <BottomSheet
        isOpen={Boolean(receiptPreview)}
        onClose={() => setReceiptPreview(null)}
        title={t.expenseReceiptLabel}
      >
        {receiptPreview && (
          <div className="space-y-3">
            <img
              src={receiptPreview}
              alt=""
              className="max-h-[65dvh] w-full rounded-xl object-contain"
            />
            <button
              type="button"
              onClick={() => setReceiptPreview(null)}
              className="min-h-[44px] w-full rounded-xl bg-[#0F172A] dark:bg-[#0D9488] text-xs font-semibold text-white"
            >
              {t.close}
            </button>
          </div>
        )}
      </BottomSheet>

      {/* Confirm Delete Single Expense */}
      <BottomSheet
        isOpen={Boolean(confirmDeleteExp)}
        onClose={() => setConfirmDeleteExp(null)}
        title={t.confirmDeleteTitle}
        compactOnMobile
      >
        {confirmDeleteExp && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs space-y-1">
              <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {getExpenseCategoryLabel(confirmDeleteExp.category, lang)} ·{' '}
                {confirmDeleteExp.placeName}
              </p>
              <p className="font-semibold text-[#B91C1C] dark:text-[#FCA5A5] tabular-nums">
                {formatSAR(confirmDeleteExp.amount, lang)} ·{' '}
                {formatRiyadhDate(confirmDeleteExp.expenseDate, lang)}
              </p>
            </div>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{t.confirmDeleteExpense}</p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await deleteExpense(actor, confirmDeleteExp);
                    setConfirmDeleteExp(null);
                    setStatusFeedback(
                      lang === 'ar' ? 'تم حذف المصروف نهائياً.' : 'Expense deleted.'
                    );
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
                onClick={() => setConfirmDeleteExp(null)}
                className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Confirm Delete Selected Expenses Batch */}
      <BottomSheet
        isOpen={confirmBulkDeleteExpenses}
        onClose={() => setConfirmBulkDeleteExpenses(false)}
        title={t.confirmDeleteTitle}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
            {lang === 'ar'
              ? `هل أنت متأكد من حذف ${selectedExpenseIds.length} مصروفات محددة نهائياً؟`
              : `Are you sure you want to permanently delete ${selectedExpenseIds.length} selected expenses?`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDeleteSelectedExpenses}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? t.saving : t.confirmYesDelete}
            </button>
            <button
              type="button"
              onClick={() => setConfirmBulkDeleteExpenses(false)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Confirm Delete Single Booking Record from Accounting */}
      <BottomSheet
        isOpen={Boolean(confirmDeleteBooking)}
        onClose={() => setConfirmDeleteBooking(null)}
        title={t.confirmDeleteTitle}
        compactOnMobile
      >
        {confirmDeleteBooking && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] p-3 text-xs space-y-1">
              <p className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {confirmDeleteBooking.placeName} · {confirmDeleteBooking.apartmentName}
              </p>
              <p className="text-[#475569] dark:text-[#CBD5E1]">
                {confirmDeleteBooking.guestName} ·{' '}
                {formatSAR(getBookingRevenue(confirmDeleteBooking), lang)}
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
                    setStatusFeedback(
                      lang === 'ar' ? 'تم حذف سجل الحجز نهائياً.' : 'Booking record deleted.'
                    );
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
                className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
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
