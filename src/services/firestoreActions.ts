import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  createWorkerAuthAccount,
  db,
  handleFirestoreError,
  OperationType,
  usernameToAuthEmail,
} from '../firebase';
import {
  Apartment,
  ApartmentStatus,
  AppNotification,
  Booking,
  Expense,
  ExpenseCategory,
  GalleryPhoto,
  Language,
  Place,
  StaffRole,
  StaffUser,
  WorkerAccessScope,
} from '../types/apartments';
import {
  syncAllActiveBookingsToServer,
  syncServerBookingSchedule,
  syncStaffPolicyToServer,
  triggerServerPushNotify,
} from '../utils/pushNotifications';
import { getRiyadhTodayDateStr, makeSafeId } from '../utils/riyadhTime';

function clampStr(val: string | undefined, max: number): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

export async function logOperation(params: {
  actionType: string;
  actor: StaffUser;
  details: string;
  placeId?: string;
  placeName?: string;
  apartmentId?: string;
  apartmentName?: string;
  beforeData?: string;
  afterData?: string;
}): Promise<void> {
  const id = makeSafeId('log');
  const path = `operationLogs/${id}`;
  try {
    const safeActorName = (params.actor.name || 'Staff').trim().slice(0, 100) || 'Staff';
    const payload: Record<string, unknown> = {
      actionType: params.actionType.slice(0, 64),
      actorUid: params.actor.uid,
      actorName: safeActorName,
      actorRole: params.actor.role,
      details: params.details.trim().slice(0, 500) || params.actionType,
      createdAt: serverTimestamp(),
    };
    if (params.placeId) payload.placeId = params.placeId.slice(0, 128);
    if (params.placeName) payload.placeName = params.placeName.slice(0, 120);
    if (params.apartmentId) payload.apartmentId = params.apartmentId.slice(0, 128);
    if (params.apartmentName) payload.apartmentName = params.apartmentName.slice(0, 120);
    const before = clampStr(params.beforeData, 400);
    const after = clampStr(params.afterData, 400);
    if (before) payload.beforeData = before;
    if (after) payload.afterData = after;

    await setDoc(doc(db, 'operationLogs', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createPlace(
  actor: StaffUser,
  name: string,
  coverPhoto?: string
): Promise<string> {
  const id = makeSafeId('place');
  const path = `places/${id}`;
  try {
    const payload: Record<string, unknown> = {
      name: name.trim().slice(0, 120),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (coverPhoto && coverPhoto.length <= 250000) {
      payload.coverPhoto = coverPhoto;
    }
    await setDoc(doc(db, 'places', id), payload);
    await logOperation({
      actionType: 'place_created',
      actor,
      placeId: id,
      placeName: name.trim(),
      details: `إضافة مكان جديد: ${name.trim()}`,
      afterData: `name=${name.trim()}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePlace(
  actor: StaffUser,
  place: Place,
  newName: string,
  coverPhoto: string | null | undefined,
  childApartments: Apartment[]
): Promise<void> {
  const path = `places/${place.id}`;
  const cleanName = newName.trim().slice(0, 120);
  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      name: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (coverPhoto === null) {
      updatePayload.coverPhoto = deleteField();
    } else if (typeof coverPhoto === 'string' && coverPhoto.length <= 250000) {
      updatePayload.coverPhoto = coverPhoto;
    }
    batch.update(doc(db, 'places', place.id), updatePayload);

    if (cleanName !== place.name) {
      for (const apt of childApartments) {
        if (apt.placeId === place.id) {
          batch.update(doc(db, 'apartments', apt.id), {
            placeName: cleanName,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    await batch.commit();

    await logOperation({
      actionType: 'place_updated',
      actor,
      placeId: place.id,
      placeName: cleanName,
      details: `تعديل بيانات المكان: ${cleanName}`,
      beforeData: `name=${place.name}`,
      afterData: `name=${cleanName}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlaceCascade(
  actor: StaffUser,
  place: Place,
  childApartments: Apartment[],
  relatedPhotos: GalleryPhoto[]
): Promise<void> {
  const path = `places/${place.id}`;
  try {
    const nowIso = new Date().toISOString();
    const targetApts = childApartments.filter((apt) => apt.placeId === place.id);
    const activeBookingIds = Array.from(
      new Set(
        targetApts
          .map((apt) => apt.currentBookingId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const bookingSnaps = await Promise.all(
      activeBookingIds.map((id) => getDoc(doc(db, 'bookings', id)))
    );

    const batch = writeBatch(db);
    bookingSnaps.forEach((snap) => {
      if (snap.exists() && snap.data()?.status === 'active') {
        batch.update(snap.ref, {
          status: 'cancelled',
          endedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
      }
    });
    for (const apt of targetApts) {
      batch.delete(doc(db, 'apartments', apt.id));
    }
    for (const photo of relatedPhotos) {
      const belongsToPlace = photo.targetType === 'place' && photo.targetId === place.id;
      const belongsToApt =
        photo.targetType === 'apartment' &&
        targetApts.some((a) => a.id === photo.targetId);
      if (belongsToPlace || belongsToApt) {
        batch.delete(doc(db, 'galleryPhotos', photo.id));
      }
    }
    batch.delete(doc(db, 'places', place.id));
    await batch.commit();

    for (const id of activeBookingIds) {
      void syncServerBookingSchedule({ action: 'remove', bookingId: id });
    }

    await logOperation({
      actionType: 'place_deleted',
      actor,
      placeId: place.id,
      placeName: place.name,
      details: `حذف المكان: ${place.name}`,
      beforeData: `name=${place.name}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createApartment(
  actor: StaffUser,
  place: Place,
  name: string,
  coverPhoto?: string
): Promise<string> {
  const id = makeSafeId('apt');
  const path = `apartments/${id}`;
  const cleanName = name.trim().slice(0, 120);
  try {
    const payload: Record<string, unknown> = {
      placeId: place.id,
      placeName: place.name,
      name: cleanName,
      status: 'available',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (coverPhoto && coverPhoto.length <= 250000) {
      payload.coverPhoto = coverPhoto;
    }
    await setDoc(doc(db, 'apartments', id), payload);
    await logOperation({
      actionType: 'apartment_created',
      actor,
      placeId: place.id,
      placeName: place.name,
      apartmentId: id,
      apartmentName: cleanName,
      details: `إضافة شقة: ${cleanName} (${place.name})`,
      afterData: `status=available`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateApartment(
  actor: StaffUser,
  apartment: Apartment,
  input: {
    name: string;
    coverPhoto: string | null | undefined;
    place?: Place;
    status?: ApartmentStatus;
    bookingEndAt?: string | null;
    cleaningRequiredAt?: string | null;
  }
): Promise<void> {
  const path = `apartments/${apartment.id}`;
  const cleanName = input.name.trim().slice(0, 120);
  const nextPlace = input.place;
  const nextStatus = input.status ?? apartment.status;
  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      name: cleanName,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (nextPlace && nextPlace.id !== apartment.placeId) {
      updatePayload.placeId = nextPlace.id;
      updatePayload.placeName = nextPlace.name;
    }
    if (input.coverPhoto === null) {
      updatePayload.coverPhoto = deleteField();
    } else if (typeof input.coverPhoto === 'string' && input.coverPhoto.length <= 250000) {
      updatePayload.coverPhoto = input.coverPhoto;
    }

    const currentBookingSnap = apartment.currentBookingId
      ? await getDoc(doc(db, 'bookings', apartment.currentBookingId))
      : null;

    if (nextStatus === 'reserved') {
      if (input.bookingEndAt) {
        updatePayload.bookingEndAt = input.bookingEndAt;
      }
      updatePayload.cleaningRequiredAt = deleteField();
      if (currentBookingSnap && currentBookingSnap.exists()) {
        const bookingSync: Record<string, unknown> = {
          apartmentName: cleanName,
          updatedAt: serverTimestamp(),
        };
        if (input.bookingEndAt) {
          bookingSync.endAt = input.bookingEndAt;
        }
        if (nextPlace && nextPlace.id !== apartment.placeId) {
          bookingSync.placeId = nextPlace.id;
          bookingSync.placeName = nextPlace.name;
        }
        batch.update(currentBookingSnap.ref, bookingSync);
      }
    } else if (nextStatus === 'cleaning') {
      updatePayload.cleaningRequiredAt =
        input.cleaningRequiredAt || apartment.cleaningRequiredAt || new Date().toISOString();
      updatePayload.currentBookingId = deleteField();
      updatePayload.bookingEndAt = deleteField();
      if (
        currentBookingSnap &&
        currentBookingSnap.exists() &&
        currentBookingSnap.data()?.status === 'active'
      ) {
        batch.update(currentBookingSnap.ref, {
          status: 'ended_early',
          endedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      updatePayload.currentBookingId = deleteField();
      updatePayload.bookingEndAt = deleteField();
      updatePayload.cleaningRequiredAt = deleteField();
      if (
        currentBookingSnap &&
        currentBookingSnap.exists() &&
        currentBookingSnap.data()?.status === 'active'
      ) {
        batch.update(currentBookingSnap.ref, {
          status: 'cancelled',
          endedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const movedToCleaning = nextStatus === 'cleaning' && apartment.status !== 'cleaning';
    const manualCleanNotifId = movedToCleaning ? makeSafeId('notif') : null;
    const effectivePlaceId = nextPlace?.id || apartment.placeId;
    const effectivePlaceName = nextPlace?.name || apartment.placeName;

    if (movedToCleaning && manualCleanNotifId) {
      batch.set(doc(db, 'notifications', manualCleanNotifId), {
        type: 'booking_ended',
        targetRole: 'all',
        placeName: effectivePlaceName,
        apartmentName: cleanName,
        actorName: actor.name.slice(0, 100),
        dedupeKey: manualCleanNotifId,
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'apartments', apartment.id), updatePayload);
    await batch.commit();

    if (apartment.currentBookingId) {
      if (nextStatus === 'reserved' && input.bookingEndAt) {
        void syncServerBookingSchedule({
          action: 'upsert',
          bookingId: apartment.currentBookingId,
          placeId: effectivePlaceId,
          placeName: effectivePlaceName,
          apartmentId: apartment.id,
          apartmentName: cleanName,
          endAt: input.bookingEndAt,
        });
      } else if (nextStatus !== 'reserved') {
        void syncServerBookingSchedule({
          action: 'remove',
          bookingId: apartment.currentBookingId,
        });
      }
    }

    if (movedToCleaning && manualCleanNotifId) {
      void triggerServerPushNotify({
        type: 'manual_cleaning',
        targetRole: 'all',
        placeId: effectivePlaceId,
        placeName: effectivePlaceName,
        apartmentId: apartment.id,
        apartmentName: cleanName,
        actorName: actor.name,
        dedupeKey: manualCleanNotifId,
      });
    }

    await logOperation({
      actionType: 'apartment_updated',
      actor,
      placeId: nextPlace?.id || apartment.placeId,
      placeName: nextPlace?.name || apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: cleanName,
      details: `تعديل الشقة يدوياً: ${cleanName} (${nextPlace?.name || apartment.placeName})`,
      beforeData: `name=${apartment.name}, status=${apartment.status}`,
      afterData: `name=${cleanName}, status=${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteApartment(
  actor: StaffUser,
  apartment: Apartment,
  relatedPhotos: GalleryPhoto[]
): Promise<void> {
  const path = `apartments/${apartment.id}`;
  try {
    const currentBookingSnap = apartment.currentBookingId
      ? await getDoc(doc(db, 'bookings', apartment.currentBookingId))
      : null;
    const batch = writeBatch(db);
    if (
      currentBookingSnap &&
      currentBookingSnap.exists() &&
      currentBookingSnap.data()?.status === 'active'
    ) {
      batch.update(currentBookingSnap.ref, {
        status: 'cancelled',
        endedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const p of relatedPhotos) {
      if (p.targetType === 'apartment' && p.targetId === apartment.id) {
        batch.delete(doc(db, 'galleryPhotos', p.id));
      }
    }
    batch.delete(doc(db, 'apartments', apartment.id));
    await batch.commit();

    if (apartment.currentBookingId) {
      void syncServerBookingSchedule({
        action: 'remove',
        bookingId: apartment.currentBookingId,
      });
    }

    await logOperation({
      actionType: 'apartment_deleted',
      actor,
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      details: `حذف الشقة: ${apartment.name} (${apartment.placeName})`,
      beforeData: `status=${apartment.status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addGalleryPhoto(
  actor: StaffUser,
  targetType: 'place' | 'apartment',
  targetId: string,
  dataUrl: string
): Promise<string> {
  const id = makeSafeId('photo');
  const path = `galleryPhotos/${id}`;
  try {
    await setDoc(doc(db, 'galleryPhotos', id), {
      targetType,
      targetId,
      dataUrl,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteGalleryPhoto(photoId: string): Promise<void> {
  const path = `galleryPhotos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'galleryPhotos', photoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function setTargetCoverPhoto(
  actor: StaffUser,
  targetType: 'place' | 'apartment',
  targetId: string,
  dataUrl: string | null
): Promise<void> {
  const collectionName = targetType === 'place' ? 'places' : 'apartments';
  const path = `${collectionName}/${targetId}`;
  try {
    await updateDoc(doc(db, collectionName, targetId), {
      coverPhoto: dataUrl === null ? deleteField() : dataUrl,
      updatedAt: serverTimestamp(),
    });
    await logOperation({
      actionType: 'cover_photo_updated',
      actor,
      details: `تحديث الصورة الرئيسية (${targetType})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPlatform(actor: StaffUser, name: string): Promise<string> {
  const id = makeSafeId('plat');
  const path = `platforms/${id}`;
  try {
    await setDoc(doc(db, 'platforms', id), {
      name: name.trim().slice(0, 80),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createBooking(
  actor: StaffUser,
  apartment: Apartment,
  input: {
    guestName: string;
    guestPhone: string;
    platform: string;
    price: number;
    desiredPrice?: number;
    startDate?: string;
    endAt: string;
    notes?: string;
    status?: 'active' | 'upcoming';
  }
): Promise<string> {
  const bookingId = makeSafeId('bk');
  const path = `bookings/${bookingId}`;
  try {
    const cleanPrice = Math.max(0, Number(input.price) || 0);
    const hasDesired =
      typeof input.desiredPrice === 'number' &&
      !Number.isNaN(input.desiredPrice) &&
      input.desiredPrice >= 0;
    const todayStr = getRiyadhTodayDateStr();
    const cleanStart = clampStr(input.startDate, 40);
    const isUpcoming =
      input.status === 'upcoming' ||
      (input.status !== 'active' && Boolean(cleanStart && cleanStart > todayStr));
    const initialStatus: 'active' | 'upcoming' = isUpcoming ? 'upcoming' : 'active';

    const safeGuestName = (input.guestName || '').trim().slice(0, 120);
    const safeGuestPhone = (input.guestPhone || '').trim().slice(0, 32);
    const guestLabel = safeGuestName || 'بدون اسم';

    const bookingPayload: Record<string, unknown> = {
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      guestName: safeGuestName,
      guestPhone: safeGuestPhone,
      platform: input.platform.trim().slice(0, 80) || 'Direct',
      price: cleanPrice,
      endAt: input.endAt,
      status: initialStatus,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (hasDesired) {
      bookingPayload.desiredPrice = input.desiredPrice;
    }
    const cleanNotes = clampStr(input.notes, 500);
    bookingPayload.startDate = cleanStart || todayStr;
    if (cleanNotes) bookingPayload.notes = cleanNotes;

    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings', bookingId), bookingPayload);
    if (!isUpcoming) {
      batch.update(doc(db, 'apartments', apartment.id), {
        status: 'reserved',
        currentBookingId: bookingId,
        bookingEndAt: input.endAt,
        cleaningRequiredAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (!isUpcoming) {
      void syncServerBookingSchedule({
        action: 'upsert',
        bookingId,
        placeId: apartment.placeId,
        placeName: apartment.placeName,
        apartmentId: apartment.id,
        apartmentName: apartment.name,
        endAt: input.endAt,
      });
    }

    await logOperation({
      actionType: isUpcoming ? 'advance_booking_created' : 'booking_created',
      actor,
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      details: isUpcoming
        ? `حجز مسبق (${cleanStart || '—'}): ${apartment.name} - ${guestLabel} (${input.platform.trim() || 'Direct'})`
        : `حجز جديد: ${apartment.name} - ${guestLabel} (${input.platform.trim() || 'Direct'})`,
      beforeData: `status=${apartment.status}`,
      afterData: `bookingStatus=${initialStatus}, price=${cleanPrice}${hasDesired ? `, desired=${input.desiredPrice}` : ''}, endAt=${input.endAt}`,
    });
    return bookingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBooking(
  actor: StaffUser,
  booking: Booking,
  input: {
    targetApartment?: Apartment;
    guestName: string;
    guestPhone: string;
    platform: string;
    price: number;
    desiredPrice?: number;
    startDate?: string;
    endAt: string;
    notes?: string;
    status?: Booking['status'];
  }
): Promise<void> {
  const path = `bookings/${booking.id}`;
  try {
    const cleanPrice = Math.max(0, Number(input.price) || 0);
    const hasDesired =
      typeof input.desiredPrice === 'number' &&
      !Number.isNaN(input.desiredPrice) &&
      input.desiredPrice >= 0;
    const nextStatus = input.status ?? booking.status;
    const nextApt = input.targetApartment;
    const nextAptId = nextApt ? nextApt.id : booking.apartmentId;
    const nextAptName = nextApt ? nextApt.name : booking.apartmentName;
    const nextPlaceId = nextApt ? nextApt.placeId : booking.placeId;
    const nextPlaceName = nextApt ? nextApt.placeName : booking.placeName;
    const movedApartment = Boolean(nextApt && nextApt.id !== booking.apartmentId);

    const bookingUpdate: Record<string, unknown> = {
      placeId: nextPlaceId,
      placeName: nextPlaceName,
      apartmentId: nextAptId,
      apartmentName: nextAptName,
      guestName: (input.guestName || '').trim().slice(0, 120),
      guestPhone: (input.guestPhone || '').trim().slice(0, 32),
      platform: input.platform.trim().slice(0, 80) || 'Direct',
      price: cleanPrice,
      desiredPrice: hasDesired ? input.desiredPrice : deleteField(),
      startDate: clampStr(input.startDate, 40) ?? deleteField(),
      endAt: input.endAt,
      notes: clampStr(input.notes, 500) ?? deleteField(),
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };

    if (nextStatus === 'active' || nextStatus === 'upcoming') {
      bookingUpdate.endedAt = deleteField();
    } else if (!booking.endedAt) {
      bookingUpdate.endedAt = new Date().toISOString();
    }

    const [oldAptSnap, nextAptSnap] = await Promise.all([
      movedApartment && booking.status === 'active'
        ? getDoc(doc(db, 'apartments', booking.apartmentId))
        : Promise.resolve(null),
      nextStatus === 'active' || booking.status === 'active'
        ? getDoc(doc(db, 'apartments', nextAptId))
        : Promise.resolve(null),
    ]);

    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.id), bookingUpdate);

    if (movedApartment && booking.status === 'active' && oldAptSnap?.exists()) {
      batch.update(oldAptSnap.ref, {
        status: 'available',
        currentBookingId: deleteField(),
        bookingEndAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }

    if (nextStatus === 'active' && nextAptSnap?.exists()) {
      batch.update(nextAptSnap.ref, {
        status: 'reserved',
        currentBookingId: booking.id,
        bookingEndAt: input.endAt,
        cleaningRequiredAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else if (booking.status === 'active' && nextAptSnap?.exists()) {
      const resetToAvailable = nextStatus === 'cancelled' || nextStatus === 'upcoming';
      batch.update(nextAptSnap.ref, {
        status: resetToAvailable ? 'available' : 'cleaning',
        ...(resetToAvailable
          ? { cleaningRequiredAt: deleteField() }
          : { cleaningRequiredAt: new Date().toISOString() }),
        currentBookingId: deleteField(),
        bookingEndAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    const movedActiveToCleaning =
      booking.status === 'active' &&
      nextStatus !== 'active' &&
      nextStatus !== 'cancelled' &&
      nextStatus !== 'upcoming';
    const bookingCleanNotifId = movedActiveToCleaning ? makeSafeId('notif') : null;
    if (movedActiveToCleaning && bookingCleanNotifId) {
      batch.set(doc(db, 'notifications', bookingCleanNotifId), {
        type: 'early_checkout',
        targetRole: 'all',
        placeName: nextPlaceName,
        apartmentName: nextAptName,
        actorName: actor.name.slice(0, 100),
        dedupeKey: bookingCleanNotifId,
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();

    if (nextStatus === 'active') {
      void syncServerBookingSchedule({
        action: 'upsert',
        bookingId: booking.id,
        placeId: nextPlaceId,
        placeName: nextPlaceName,
        apartmentId: nextAptId,
        apartmentName: nextAptName,
        endAt: input.endAt,
      });
    } else {
      void syncServerBookingSchedule({ action: 'remove', bookingId: booking.id });
    }

    if (movedActiveToCleaning && bookingCleanNotifId) {
      void triggerServerPushNotify({
        type: 'early_checkout',
        targetRole: 'all',
        placeId: nextPlaceId,
        placeName: nextPlaceName,
        apartmentId: nextAptId,
        apartmentName: nextAptName,
        actorName: actor.name,
        dedupeKey: bookingCleanNotifId,
      });
    }

    await logOperation({
      actionType: 'booking_updated',
      actor,
      placeId: nextPlaceId,
      placeName: nextPlaceName,
      apartmentId: nextAptId,
      apartmentName: nextAptName,
      details: `تعديل الحجز يدوياً: ${nextAptName} (${(input.guestName || '').trim() || 'بدون اسم'})`,
      beforeData: `apt=${booking.apartmentName}, price=${booking.price}${typeof booking.desiredPrice === 'number' ? `, desired=${booking.desiredPrice}` : ''}, endAt=${booking.endAt}, status=${booking.status}`,
      afterData: `apt=${nextAptName}, price=${cleanPrice}${hasDesired ? `, desired=${input.desiredPrice}` : ''}, endAt=${input.endAt}, status=${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBooking(
  actor: StaffUser,
  booking: Booking,
  linkedApartment?: Apartment
): Promise<void> {
  const path = `bookings/${booking.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'bookings', booking.id));
    if (
      linkedApartment &&
      (linkedApartment.currentBookingId === booking.id ||
        (booking.status === 'active' && linkedApartment.status === 'reserved'))
    ) {
      batch.update(doc(db, 'apartments', linkedApartment.id), {
        status: 'available',
        currentBookingId: deleteField(),
        bookingEndAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    void syncServerBookingSchedule({ action: 'remove', bookingId: booking.id });

    await logOperation({
      actionType: 'booking_deleted',
      actor,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      details: `حذف الحجز نهائياً: ${booking.apartmentName} (${booking.guestName})`,
      beforeData: `price=${booking.price}, status=${booking.status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function endBookingEarly(
  actor: StaffUser,
  booking: Booking
): Promise<void> {
  const nowIso = new Date().toISOString();
  const path = `bookings/${booking.id}`;
  try {
    const aptSnap = await getDoc(doc(db, 'apartments', booking.apartmentId));
    const notifId = makeSafeId('notif');
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.id), {
      status: 'ended_early',
      endedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    if (aptSnap.exists()) {
      batch.update(aptSnap.ref, {
        status: 'cleaning',
        cleaningRequiredAt: nowIso,
        currentBookingId: deleteField(),
        bookingEndAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'notifications', notifId), {
      type: 'early_checkout',
      targetRole: 'all',
      placeName: booking.placeName,
      apartmentName: booking.apartmentName,
      actorName: actor.name,
      dedupeKey: `early_${booking.id}`,
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    void syncServerBookingSchedule({ action: 'remove', bookingId: booking.id });
    void triggerServerPushNotify({
      type: 'early_checkout',
      targetRole: 'all',
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      actorName: actor.name,
      dedupeKey: `early_${booking.id}`,
    });

    await logOperation({
      actionType: 'booking_ended_early',
      actor,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      details: `إنهاء الحجز مبكراً وتحويل ${booking.apartmentName} إلى التنظيف`,
      beforeData: `status=reserved`,
      afterData: `status=cleaning`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelBooking(
  actor: StaffUser,
  booking: Booking
): Promise<void> {
  const nowIso = new Date().toISOString();
  const path = `bookings/${booking.id}`;
  try {
    const wasActive = booking.status === 'active';
    const aptSnap = wasActive ? await getDoc(doc(db, 'apartments', booking.apartmentId)) : null;
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.id), {
      status: 'cancelled',
      endedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    if (wasActive && aptSnap?.exists()) {
      batch.update(aptSnap.ref, {
        status: 'available',
        currentBookingId: deleteField(),
        bookingEndAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (wasActive) {
      void syncServerBookingSchedule({ action: 'remove', bookingId: booking.id });
    }

    await logOperation({
      actionType: 'booking_cancelled',
      actor,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      details: `إلغاء حجز ${booking.apartmentName} (${booking.guestName})`,
      beforeData: `status=${booking.status}`,
      afterData: `status=cancelled`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function activateUpcomingBooking(
  actor: StaffUser,
  booking: Booking
): Promise<void> {
  const path = `bookings/${booking.id}`;
  try {
    const aptSnap = await getDoc(doc(db, 'apartments', booking.apartmentId));
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.id), {
      status: 'active',
      endedAt: deleteField(),
      updatedAt: serverTimestamp(),
    });
    if (aptSnap.exists()) {
      batch.update(aptSnap.ref, {
        status: 'reserved',
        currentBookingId: booking.id,
        bookingEndAt: booking.endAt,
        cleaningRequiredAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    void syncServerBookingSchedule({
      action: 'upsert',
      bookingId: booking.id,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      endAt: booking.endAt,
    });

    await logOperation({
      actionType: 'advance_booking_activated',
      actor,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      details: `تفعيل الحجز المسبق: ${booking.apartmentName} (${booking.guestName})`,
      beforeData: `bookingStatus=${booking.status}`,
      afterData: `bookingStatus=active, apartmentStatus=reserved`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function notifyAdvanceBookingArrived(booking: Booking): Promise<boolean> {
  if (booking.status !== 'upcoming') return false;
  const notifId = `notif_adv_${booking.id}`.slice(0, 120);
  try {
    const existing = await getDoc(doc(db, 'notifications', notifId));
    if (existing.exists()) return false;

    const guestActor = (booking.guestName || '').trim().slice(0, 100) || 'حجز مسبق';
    await setDoc(doc(db, 'notifications', notifId), {
      type: 'advance_booking_today',
      targetRole: 'manager',
      placeName: booking.placeName,
      apartmentName: booking.apartmentName,
      actorName: guestActor,
      dedupeKey: notifId,
      readBy: [],
      createdAt: serverTimestamp(),
    });

    void triggerServerPushNotify({
      type: 'advance_booking_today',
      targetRole: 'manager',
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      actorName: guestActor,
      dedupeKey: notifId,
    });
    return true;
  } catch (err) {
    console.warn('Advance booking arrival notification skipped:', booking.id, err);
    return false;
  }
}

export async function markApartmentCleaned(
  actor: StaffUser,
  apartment: Apartment
): Promise<void> {
  const nowIso = new Date().toISOString();
  const path = `apartments/${apartment.id}`;
  try {
    const notifId = makeSafeId('notif');
    const batch = writeBatch(db);
    batch.update(doc(db, 'apartments', apartment.id), {
      status: 'available',
      lastCleanedBy: actor.name.slice(0, 100),
      lastCleanedAt: nowIso,
      currentBookingId: deleteField(),
      bookingEndAt: deleteField(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', notifId), {
      type: 'cleaning_done',
      targetRole: 'manager',
      placeName: apartment.placeName,
      apartmentName: apartment.name,
      actorName: actor.name.slice(0, 100),
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    void triggerServerPushNotify({
      type: 'cleaning_done',
      targetRole: 'manager',
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      actorName: actor.name,
      dedupeKey: notifId,
    });

    await logOperation({
      actionType: 'cleaning_completed',
      actor,
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      details: `تأكيد تنظيف ${apartment.name} (${apartment.placeName}) بواسطة ${actor.name}`,
      beforeData: `status=cleaning`,
      afterData: `status=available`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function processExpiredApartment(
  actor: StaffUser,
  apartment: Apartment
): Promise<boolean> {
  if (apartment.status !== 'reserved' || !apartment.bookingEndAt) return false;
  const endMs = new Date(apartment.bookingEndAt).getTime();
  if (Number.isNaN(endMs) || endMs > Date.now()) return false;

  const bookingId = apartment.currentBookingId;
  const nowIso = new Date().toISOString();
  const path = `apartments/${apartment.id}`;
  try {
    const bookingSnap =
      actor.role === 'manager' && bookingId
        ? await getDoc(doc(db, 'bookings', bookingId))
        : null;

    const batch = writeBatch(db);
    batch.update(doc(db, 'apartments', apartment.id), {
      status: 'cleaning',
      cleaningRequiredAt: apartment.bookingEndAt,
      currentBookingId: deleteField(),
      bookingEndAt: deleteField(),
      updatedAt: serverTimestamp(),
    });

    if (bookingSnap && bookingSnap.exists() && bookingSnap.data()?.status === 'active') {
      batch.update(bookingSnap.ref, {
        status: 'completed',
        endedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    // Deduplicated notification ID tied to bookingId (or timestamp bucket) so it never repeats
    const notifId = bookingId
      ? `notif_exp_${bookingId}`.slice(0, 120)
      : makeSafeId('notif_exp');
    const existingNotif = await getDoc(doc(db, 'notifications', notifId));
    if (!existingNotif.exists()) {
      await setDoc(doc(db, 'notifications', notifId), {
        type: 'booking_ended',
        targetRole: 'all',
        placeName: apartment.placeName,
        apartmentName: apartment.name,
        dedupeKey: notifId,
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }

    if (bookingId) {
      void syncServerBookingSchedule({ action: 'remove', bookingId });
    }
    void triggerServerPushNotify({
      type: 'booking_ended',
      targetRole: 'all',
      placeId: apartment.placeId,
      placeName: apartment.placeName,
      apartmentId: apartment.id,
      apartmentName: apartment.name,
      dedupeKey: notifId,
    });

    if (actor.role === 'manager') {
      await logOperation({
        actionType: 'booking_expired_to_cleaning',
        actor,
        placeId: apartment.placeId,
        placeName: apartment.placeName,
        apartmentId: apartment.id,
        apartmentName: apartment.name,
        details: `انتهى وقت حجز ${apartment.name} وتم تحويلها تلقائياً إلى التنظيف`,
        beforeData: `status=reserved`,
        afterData: `status=cleaning`,
      });
    }
    return true;
  } catch (error) {
    // Non-fatal concurrency conflict if another client already transitioned it
    console.warn('Auto-expiry transition skipped/failed:', path, error);
    return false;
  }
}

export async function reconcileExpiredBooking(
  actor: StaffUser,
  booking: Booking
): Promise<boolean> {
  if (actor.role !== 'manager' || booking.status !== 'active') return false;
  try {
    await updateDoc(doc(db, 'bookings', booking.id), {
      status: 'completed',
      endedAt: booking.endAt || new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    await logOperation({
      actionType: 'booking_expired_reconciled',
      actor,
      placeId: booking.placeId,
      placeName: booking.placeName,
      apartmentId: booking.apartmentId,
      apartmentName: booking.apartmentName,
      details: `تحديث حالة الحجز المنتهي إلى مكتمل: ${booking.apartmentName}`,
      beforeData: 'status=active',
      afterData: 'status=completed',
    });
    return true;
  } catch (error) {
    console.warn('Expired booking reconciliation skipped:', booking.id, error);
    return false;
  }
}

export async function createExpense(
  actor: StaffUser,
  input: {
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
  }
): Promise<string> {
  const id = makeSafeId('exp');
  const path = `expenses/${id}`;
  try {
    const safePlaceName = input.placeName.trim().slice(0, 120) || 'Place';
    const safeAptName = input.apartmentName.trim().slice(0, 120) || 'ALL';
    const payload: Record<string, unknown> = {
      placeId: input.placeId,
      placeName: safePlaceName,
      apartmentId: input.apartmentId,
      apartmentName: safeAptName,
      category: input.category,
      amount: Math.max(0, Number(input.amount) || 0),
      expenseDate: input.expenseDate.trim().slice(0, 20),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const period = clampStr(input.periodKey, 40);
    const notes = clampStr(input.notes, 500);
    if (period) payload.periodKey = period;
    if (notes) payload.notes = notes;
    if (input.receiptPhoto && input.receiptPhoto.length <= 350000) {
      payload.receiptPhoto = input.receiptPhoto;
    }

    await setDoc(doc(db, 'expenses', id), payload);
    await logOperation({
      actionType: 'expense_created',
      actor,
      placeId: input.placeId,
      placeName: safePlaceName,
      apartmentId: input.apartmentId,
      apartmentName: safeAptName,
      details: `إضافة مصروف (${input.category}) بقيمة ${input.amount} ر.س - ${safeAptName}`,
      afterData: `amount=${input.amount}, date=${input.expenseDate}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpense(
  actor: StaffUser,
  expense: Expense,
  input: {
    placeId: string;
    placeName: string;
    apartmentId: string;
    apartmentName: string;
    category: ExpenseCategory;
    amount: number;
    expenseDate: string;
    periodKey?: string;
    notes?: string;
    receiptPhoto?: string | null;
  }
): Promise<void> {
  const path = `expenses/${expense.id}`;
  try {
    const safePlaceName = input.placeName.trim().slice(0, 120) || 'Place';
    const safeAptName = input.apartmentName.trim().slice(0, 120) || 'ALL';
    const updatePayload: Record<string, unknown> = {
      placeId: input.placeId,
      placeName: safePlaceName,
      apartmentId: input.apartmentId,
      apartmentName: safeAptName,
      category: input.category,
      amount: Math.max(0, Number(input.amount) || 0),
      expenseDate: input.expenseDate.trim().slice(0, 20),
      periodKey: clampStr(input.periodKey, 40) ?? deleteField(),
      notes: clampStr(input.notes, 500) ?? deleteField(),
      updatedAt: serverTimestamp(),
    };
    if (input.receiptPhoto === null) {
      updatePayload.receiptPhoto = deleteField();
    } else if (typeof input.receiptPhoto === 'string' && input.receiptPhoto.length <= 350000) {
      updatePayload.receiptPhoto = input.receiptPhoto;
    }

    await updateDoc(doc(db, 'expenses', expense.id), updatePayload);
    await logOperation({
      actionType: 'expense_updated',
      actor,
      placeId: input.placeId,
      placeName: safePlaceName,
      apartmentId: input.apartmentId,
      apartmentName: safeAptName,
      details: `تعديل مصروف (${input.category}) - ${safeAptName}`,
      beforeData: `amount=${expense.amount}, date=${expense.expenseDate}`,
      afterData: `amount=${input.amount}, date=${input.expenseDate}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpense(actor: StaffUser, expense: Expense): Promise<void> {
  const path = `expenses/${expense.id}`;
  try {
    await deleteDoc(doc(db, 'expenses', expense.id));
    await logOperation({
      actionType: 'expense_deleted',
      actor,
      placeId: expense.placeId,
      placeName: expense.placeName,
      apartmentId: expense.apartmentId,
      apartmentName: expense.apartmentName,
      details: `حذف مصروف (${expense.category}) بقيمة ${expense.amount} ر.س`,
      beforeData: `amount=${expense.amount}, date=${expense.expenseDate}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAccountingRecordsBatch(params: {
  actor: StaffUser;
  bookingsToDelete: Booking[];
  expensesToDelete: Expense[];
  apartments: Apartment[];
  reasonLabel?: string;
}): Promise<{ deletedBookings: number; deletedExpenses: number }> {
  const { actor, bookingsToDelete, expensesToDelete, apartments, reasonLabel } = params;
  const totalCount = bookingsToDelete.length + expensesToDelete.length;
  if (totalCount === 0) {
    return { deletedBookings: 0, deletedExpenses: 0 };
  }

  const deletedBookingIds = new Set(bookingsToDelete.map((b) => b.id));
  const apartmentsToReset = apartments.filter(
    (apt) =>
      (apt.currentBookingId && deletedBookingIds.has(apt.currentBookingId)) ||
      bookingsToDelete.some(
        (b) => b.apartmentId === apt.id && b.status === 'active' && apt.status === 'reserved'
      )
  );

  type BatchOp =
    | { kind: 'deleteBooking'; id: string }
    | { kind: 'deleteExpense'; id: string }
    | { kind: 'resetApartment'; id: string };

  const ops: BatchOp[] = [
    ...apartmentsToReset.map((apt) => ({ kind: 'resetApartment' as const, id: apt.id })),
    ...bookingsToDelete.map((b) => ({ kind: 'deleteBooking' as const, id: b.id })),
    ...expensesToDelete.map((e) => ({ kind: 'deleteExpense' as const, id: e.id })),
  ];

  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const slice = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of slice) {
        if (op.kind === 'deleteBooking') {
          batch.delete(doc(db, 'bookings', op.id));
        } else if (op.kind === 'deleteExpense') {
          batch.delete(doc(db, 'expenses', op.id));
        } else {
          batch.update(doc(db, 'apartments', op.id), {
            status: 'available',
            currentBookingId: deleteField(),
            bookingEndAt: deleteField(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }

    for (const b of bookingsToDelete) {
      if (b.status === 'active') {
        void syncServerBookingSchedule({ action: 'remove', bookingId: b.id });
      }
    }

    await logOperation({
      actionType: 'accounting_cleanup',
      actor,
      details: `${reasonLabel ? `${reasonLabel}: ` : ''}حذف ${bookingsToDelete.length} سجل حجز و ${expensesToDelete.length} مصروف نهائياً من المحاسبة`,
      beforeData: `bookings=${bookingsToDelete.length}, expenses=${expensesToDelete.length}`,
    });

    return {
      deletedBookings: bookingsToDelete.length,
      deletedExpenses: expensesToDelete.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'accounting/batch');
  }
}

export async function createWorkerUser(
  actor: StaffUser,
  name: string,
  emailInput: string,
  password: string,
  role: StaffRole = 'worker',
  scopeConfig?: {
    accessScope: WorkerAccessScope;
    assignedPlaceIds?: string[];
    assignedApartmentIds?: string[];
  }
): Promise<void> {
  const cleanEmailInput = emailInput.trim().toLowerCase().slice(0, 160);
  const authEmail = cleanEmailInput.includes('@')
    ? cleanEmailInput
    : usernameToAuthEmail(cleanEmailInput);
  const cleanName = name.trim().slice(0, 100);
  const uid = await createWorkerAuthAccount(authEmail, password);
  const path = `users/${uid}`;
  const effectiveScope: WorkerAccessScope =
    role === 'manager' ? 'all' : scopeConfig?.accessScope || 'all';
  const safePlaceIds =
    effectiveScope === 'places'
      ? Array.from(new Set(scopeConfig?.assignedPlaceIds || [])).slice(0, 50)
      : [];
  const safeAptIds =
    effectiveScope === 'apartments'
      ? Array.from(new Set(scopeConfig?.assignedApartmentIds || [])).slice(0, 100)
      : [];

  try {
    const payload: Record<string, unknown> = {
      uid,
      name: cleanName,
      email: authEmail,
      role,
      active: true,
      preferredLang: 'ar',
      accessScope: effectiveScope,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (!cleanEmailInput.includes('@')) {
      payload.username = cleanEmailInput.slice(0, 60);
    }
    if (effectiveScope === 'places' && safePlaceIds.length > 0) {
      payload.assignedPlaceIds = safePlaceIds;
    }
    if (effectiveScope === 'apartments' && safeAptIds.length > 0) {
      payload.assignedApartmentIds = safeAptIds;
    }
    await setDoc(doc(db, 'users', uid), payload);
    await logOperation({
      actionType: role === 'manager' ? 'manager_created' : 'worker_created',
      actor,
      details: `إنشاء حساب ${role === 'manager' ? 'إدارة' : 'عامل'}: ${cleanName} (${authEmail})`,
      afterData: `role=${role}, scope=${effectiveScope}, active=true`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStaffMember(
  actor: StaffUser,
  target: StaffUser,
  input: {
    name: string;
    role: StaffRole;
    accessScope?: WorkerAccessScope;
    assignedPlaceIds?: string[];
    assignedApartmentIds?: string[];
  }
): Promise<void> {
  const path = `users/${target.uid}`;
  const cleanName = input.name.trim().slice(0, 100);
  const effectiveScope: WorkerAccessScope =
    input.role === 'manager' ? 'all' : input.accessScope || 'all';
  const safePlaceIds =
    effectiveScope === 'places'
      ? Array.from(new Set(input.assignedPlaceIds || [])).slice(0, 50)
      : [];
  const safeAptIds =
    effectiveScope === 'apartments'
      ? Array.from(new Set(input.assignedApartmentIds || [])).slice(0, 100)
      : [];

  try {
    await updateDoc(doc(db, 'users', target.uid), {
      name: cleanName,
      role: input.role,
      accessScope: effectiveScope,
      assignedPlaceIds: effectiveScope === 'places' ? safePlaceIds : deleteField(),
      assignedApartmentIds: effectiveScope === 'apartments' ? safeAptIds : deleteField(),
      updatedAt: serverTimestamp(),
    });
    void syncStaffPolicyToServer({
      uid: target.uid,
      role: input.role,
      accessScope: effectiveScope,
      assignedPlaceIds: safePlaceIds,
      assignedApartmentIds: safeAptIds,
    });
    await logOperation({
      actionType: 'staff_updated',
      actor,
      details: `تعديل بيانات الحساب: ${cleanName} (${input.role === 'manager' ? 'إدارة' : 'عامل'})`,
      beforeData: `name=${target.name}, role=${target.role}, scope=${target.accessScope || 'all'}`,
      afterData: `name=${cleanName}, role=${input.role}, scope=${effectiveScope}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleWorkerActive(
  actor: StaffUser,
  worker: StaffUser
): Promise<void> {
  const path = `users/${worker.uid}`;
  const nextActive = !worker.active;
  try {
    await updateDoc(doc(db, 'users', worker.uid), {
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
    void syncStaffPolicyToServer({
      uid: worker.uid,
      active: nextActive,
    });
    await logOperation({
      actionType: nextActive ? 'worker_enabled' : 'worker_disabled',
      actor,
      details: `${nextActive ? 'إعادة تفعيل' : 'إيقاف'} حساب: ${worker.name}`,
      beforeData: `active=${worker.active}`,
      afterData: `active=${nextActive}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkerDoc(actor: StaffUser, worker: StaffUser): Promise<void> {
  const path = `users/${worker.uid}`;
  try {
    await deleteDoc(doc(db, 'users', worker.uid));
    void syncStaffPolicyToServer({
      uid: worker.uid,
      deleted: true,
    });
    await logOperation({
      actionType: 'worker_removed',
      actor,
      details: `حذف صلاحية وصول العامل: ${worker.name} (${worker.email})`,
      beforeData: `role=${worker.role}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateUserPreferredLang(
  uid: string,
  preferredLang: Language
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredLang,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markNotificationsAsRead(
  uid: string,
  notifications: AppNotification[]
): Promise<void> {
  const unread = notifications.filter((n) => !n.readBy?.includes(uid));
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const notif of unread.slice(0, 30)) {
      batch.update(doc(db, 'notifications', notif.id), {
        readBy: arrayUnion(uid),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function wipeOperationalDataKeepProperties(actor: StaffUser): Promise<{
  deletedBookings: number;
  deletedExpenses: number;
  deletedNotifications: number;
  resetApartments: number;
}> {
  try {
    const [bookingsSnap, expensesSnap, notificationsSnap, apartmentsSnap] = await Promise.all([
      getDocs(collection(db, 'bookings')),
      getDocs(collection(db, 'expenses')),
      getDocs(collection(db, 'notifications')),
      getDocs(collection(db, 'apartments')),
    ]);

    type WipeOp =
      | { kind: 'deleteBooking'; id: string }
      | { kind: 'deleteExpense'; id: string }
      | { kind: 'deleteNotification'; id: string }
      | { kind: 'resetApartment'; id: string };

    const ops: WipeOp[] = [];
    let resetApartments = 0;

    apartmentsSnap.forEach((d) => {
      const data = d.data();
      if (
        data.status !== 'available' ||
        data.currentBookingId ||
        data.bookingEndAt ||
        data.cleaningRequiredAt
      ) {
        ops.push({ kind: 'resetApartment', id: d.id });
        resetApartments += 1;
      }
    });

    bookingsSnap.forEach((d) => ops.push({ kind: 'deleteBooking', id: d.id }));
    expensesSnap.forEach((d) => ops.push({ kind: 'deleteExpense', id: d.id }));
    notificationsSnap.forEach((d) => ops.push({ kind: 'deleteNotification', id: d.id }));

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const slice = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of slice) {
        if (op.kind === 'deleteBooking') {
          batch.delete(doc(db, 'bookings', op.id));
        } else if (op.kind === 'deleteExpense') {
          batch.delete(doc(db, 'expenses', op.id));
        } else if (op.kind === 'deleteNotification') {
          batch.delete(doc(db, 'notifications', op.id));
        } else {
          batch.update(doc(db, 'apartments', op.id), {
            status: 'available',
            currentBookingId: deleteField(),
            bookingEndAt: deleteField(),
            cleaningRequiredAt: deleteField(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }

    void syncAllActiveBookingsToServer([]);

    await logOperation({
      actionType: 'clean_start_wipe',
      actor,
      details: `بداية نظيفة: مسح ${bookingsSnap.size} حجز و ${expensesSnap.size} مصروف و ${notificationsSnap.size} إشعار مع بقاء الأحياء والشقق`,
      beforeData: `bookings=${bookingsSnap.size}, expenses=${expensesSnap.size}, notifications=${notificationsSnap.size}`,
      afterData: `resetApartments=${resetApartments}`,
    });

    return {
      deletedBookings: bookingsSnap.size,
      deletedExpenses: expensesSnap.size,
      deletedNotifications: notificationsSnap.size,
      resetApartments,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'clean_start_wipe');
  }
}

