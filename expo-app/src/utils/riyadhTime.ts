import { Language, TimeFormat } from '../types/apartments';

const RIYADH_TZ = 'Asia/Riyadh';

export function getRiyadhTodayDateStr(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: RIYADH_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    const riyadhMs = Date.now() + 3 * 60 * 60 * 1000;
    return new Date(riyadhMs).toISOString().slice(0, 10);
  }
}

export function getRiyadhMonthStr(): string {
  return getRiyadhTodayDateStr().slice(0, 7);
}

export function getRiyadhCurrentHourMinute(): { hour: number; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: RIYADH_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    return {
      hour: Number(parts.find((p) => p.type === 'hour')?.value || 12) % 24,
      minute: Number(parts.find((p) => p.type === 'minute')?.value || 0),
    };
  } catch {
    const d = new Date(Date.now() + 3 * 60 * 60 * 1000);
    return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
  }
}

export function buildRiyadhIso(dateStr: string, hour24: number, minute: number): string {
  const hh = String(Math.min(23, Math.max(0, hour24))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, minute))).padStart(2, '0');
  const parsed = new Date(`${dateStr}T${hh}:${mm}:00+03:00`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

export function extractRiyadhDateHourMinute(iso: string): {
  dateStr: string;
  hour: number;
  minute: number;
} {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateStr: getRiyadhTodayDateStr(), hour: 12, minute: 0 };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: RIYADH_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);

    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 12) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    return { dateStr: `${y}-${m}-${day}`, hour, minute };
  } catch {
    const riyadh = new Date(d.getTime() + 3 * 60 * 60 * 1000);
    return {
      dateStr: riyadh.toISOString().slice(0, 10),
      hour: riyadh.getUTCHours(),
      minute: riyadh.getUTCMinutes(),
    };
  }
}

const AR_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];
const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatFallbackDateParts(date: Date, lang: Language): string {
  const riyadh = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const wd = riyadh.getUTCDay();
  const day = riyadh.getUTCDate();
  const month = riyadh.getUTCMonth();
  const year = riyadh.getUTCFullYear();
  if (lang === 'ar') {
    return `${AR_WEEKDAYS[wd]}، ${day} ${AR_MONTHS[month]} ${year}`;
  }
  return `${EN_WEEKDAYS[wd]}, ${EN_MONTHS[month]} ${day}, ${year}`;
}

export function formatRiyadhDateTime(
  value: unknown,
  lang: Language,
  timeFormat: TimeFormat
): string {
  const date = toDate(value);
  if (!date) return '—';
  try {
    const locale = lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US';
    return new Intl.DateTimeFormat(locale, {
      timeZone: RIYADH_TZ,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: timeFormat === '12h',
    }).format(date);
  } catch {
    const riyadh = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    const h24 = riyadh.getUTCHours();
    const min = String(riyadh.getUTCMinutes()).padStart(2, '0');
    const timePart =
      timeFormat === '24h'
        ? `${String(h24).padStart(2, '0')}:${min}`
        : `${h24 % 12 === 0 ? 12 : h24 % 12}:${min} ${
            h24 >= 12 ? (lang === 'ar' ? 'م' : 'PM') : lang === 'ar' ? 'ص' : 'AM'
          }`;
    return `${formatFallbackDateParts(date, lang)} · ${timePart}`;
  }
}

export function formatRiyadhDate(dateStr: string | undefined, lang: Language): string {
  if (!dateStr) return '—';
  const date = new Date(`${dateStr}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime())) return dateStr;
  try {
    const locale = lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US';
    return new Intl.DateTimeFormat(locale, {
      timeZone: RIYADH_TZ,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return formatFallbackDateParts(date, lang);
  }
}

export function getRiyadhDateKeyFromTimestamp(value: unknown): string {
  const date = toDate(value);
  if (!date) return getRiyadhTodayDateStr();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: RIYADH_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
}

export function getRemainingTime(endAtIso: string | undefined, lang: Language): {
  expired: boolean;
  label: string;
} {
  if (!endAtIso) {
    return { expired: false, label: '—' };
  }
  const targetMs = new Date(endAtIso).getTime();
  if (Number.isNaN(targetMs)) {
    return { expired: false, label: '—' };
  }
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) {
    return {
      expired: true,
      label: lang === 'ar' ? 'انتهى الموعد' : 'Expired',
    };
  }
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (lang === 'ar') {
    const chunks: string[] = [];
    if (days > 0) chunks.push(`${days} ي`);
    if (hours > 0) chunks.push(`${hours} س`);
    chunks.push(`${minutes} د`);
    return { expired: false, label: `متبقي ${chunks.join(' · ')}` };
  }
  const chunks: string[] = [];
  if (days > 0) chunks.push(`${days}d`);
  if (hours > 0) chunks.push(`${hours}h`);
  chunks.push(`${minutes}m`);
  return { expired: false, label: `${chunks.join(' ')} left` };
}

export function formatSAR(amount: number, lang: Language): string {
  const rounded = Math.round(amount * 100) / 100;
  const num = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rounded);
  return lang === 'ar' ? `${num} ر.س` : `${num} SAR`;
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as {
      toDate?: () => Date;
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof maybeTs.toDate === 'function') {
      try {
        const d = maybeTs.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    if (typeof maybeTs.toMillis === 'function') {
      try {
        const d = new Date(maybeTs.toMillis());
        return Number.isNaN(d.getTime()) ? null : d;
      } catch {
        return null;
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      const ms = maybeTs.seconds * 1000 + Math.floor((maybeTs.nanoseconds ?? 0) / 1e6);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function normalizeDecimalInput(raw: string): string {
  const mapped = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫,]/g, '.');
  let result = '';
  let hasDot = false;
  for (const ch of mapped) {
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (ch === '.' && !hasDot) {
      result += ch;
      hasDot = true;
    }
  }
  return result;
}

export function normalizeIntegerInput(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, '');
}

export function shiftRiyadhDateTime(
  dateStr: string,
  hour24: number,
  minute: number,
  deltaMinutes: number
): { dateStr: string; hour: number; minute: number } {
  const currentIso = buildRiyadhIso(dateStr || getRiyadhTodayDateStr(), hour24, minute);
  const shiftedMs = new Date(currentIso).getTime() + deltaMinutes * 60 * 1000;
  return extractRiyadhDateHourMinute(new Date(shiftedMs).toISOString());
}

export interface BookingDurationInfo {
  checkInDateStr: string;
  checkOutDateStr: string;
  daysCount: number;
  isMoreThanOneDay: boolean;
}

export function getBookingDurationInfo(booking: {
  startDate?: string;
  endAt: string;
  createdAt?: unknown;
}): BookingDurationInfo {
  const checkOutDateStr = extractRiyadhDateHourMinute(booking.endAt).dateStr;
  const checkInDateStr =
    booking.startDate && /^\d{4}-\d{2}-\d{2}$/.test(booking.startDate)
      ? booking.startDate
      : booking.createdAt
        ? getRiyadhDateKeyFromTimestamp(booking.createdAt)
        : checkOutDateStr;

  const inNoonMs = new Date(`${checkInDateStr}T12:00:00+03:00`).getTime();
  const outNoonMs = new Date(`${checkOutDateStr}T12:00:00+03:00`).getTime();
  let calendarDays = 1;
  if (!Number.isNaN(inNoonMs) && !Number.isNaN(outNoonMs)) {
    calendarDays = Math.round((outNoonMs - inNoonMs) / (24 * 60 * 60 * 1000));
  }
  const daysCount = Math.max(1, calendarDays);
  const isMoreThanOneDay = calendarDays > 1;

  return {
    checkInDateStr,
    checkOutDateStr,
    daysCount,
    isMoreThanOneDay,
  };
}
