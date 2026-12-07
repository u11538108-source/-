export type Language = 'ar' | 'en';
export type TimeFormat = '12h' | '24h';
export type StaffRole = 'manager' | 'worker';
export type WorkerAccessScope = 'all' | 'places' | 'apartments';
export type ApartmentStatus = 'reserved' | 'cleaning' | 'available';
export type StatusFilterMode = ApartmentStatus | 'upcoming';

export type ExpenseCategory =
  | 'annual_rent'
  | 'monthly_rent'
  | 'electricity'
  | 'cleaning'
  | 'personal_supplies'
  | 'linens'
  | 'maintenance'
  | 'other';

export interface StaffUser {
  uid: string;
  name: string;
  username?: string;
  email: string;
  role: StaffRole;
  active: boolean;
  preferredLang: Language;
  accessScope?: WorkerAccessScope;
  assignedPlaceIds?: string[];
  assignedApartmentIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Place {
  id: string;
  name: string;
  coverPhoto?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Apartment {
  id: string;
  placeId: string;
  placeName: string;
  name: string;
  status: ApartmentStatus;
  coverPhoto?: string;
  currentBookingId?: string;
  bookingEndAt?: string;
  cleaningRequiredAt?: string;
  lastCleanedBy?: string;
  lastCleanedAt?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GalleryPhoto {
  id: string;
  targetType: 'place' | 'apartment';
  targetId: string;
  dataUrl: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface Booking {
  id: string;
  placeId: string;
  placeName: string;
  apartmentId: string;
  apartmentName: string;
  guestName: string;
  guestPhone: string;
  platform: string;
  price: number;
  desiredPrice?: number;
  startDate?: string;
  endAt: string;
  notes?: string;
  status: 'active' | 'upcoming' | 'ended_early' | 'completed' | 'cancelled';
  endedAt?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  placeId: string;
  placeName: string;
  apartmentId: string;
  apartmentName: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  periodKey?: string;
  notes?: string;
  receiptPhoto?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingPlatform {
  id: string;
  name: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface OperationLog {
  id: string;
  actionType: string;
  placeId?: string;
  placeName?: string;
  apartmentId?: string;
  apartmentName?: string;
  actorUid: string;
  actorName: string;
  actorRole: StaffRole;
  details: string;
  beforeData?: string;
  afterData?: string;
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  type: 'booking_ended' | 'cleaning_done' | 'early_checkout' | 'rent_reminder' | 'advance_booking_today';
  targetRole: 'manager' | 'worker' | 'all';
  placeName: string;
  apartmentName: string;
  actorName?: string;
  dedupeKey?: string;
  readBy: string[];
  createdAt?: unknown;
}
