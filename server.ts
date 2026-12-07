import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import express from 'express';
import type webpushTypes from 'web-push';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushTypes;

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

interface PushKeys {
  p256dh: string;
  auth: string;
}

interface StoredSubscription {
  endpoint: string;
  keys: PushKeys;
  uid: string;
  name: string;
  role: 'manager' | 'worker';
  active: boolean;
  preferredLang: 'ar' | 'en';
  accessScope: 'all' | 'places' | 'apartments';
  assignedPlaceIds: string[];
  assignedApartmentIds: string[];
  updatedAt: number;
}

interface StoredExpoSubscription {
  token: string;
  platform: 'ios' | 'android' | 'unknown';
  uid: string;
  name: string;
  role: 'manager' | 'worker';
  active: boolean;
  preferredLang: 'ar' | 'en';
  accessScope: 'all' | 'places' | 'apartments';
  assignedPlaceIds: string[];
  assignedApartmentIds: string[];
  updatedAt: number;
}

interface ScheduledBooking {
  bookingId: string;
  placeId: string;
  placeName: string;
  apartmentId: string;
  apartmentName: string;
  endAt: string;
  notified: boolean;
  updatedAt: number;
}

interface ScheduledAdvanceBooking {
  bookingId: string;
  placeId: string;
  placeName: string;
  apartmentId: string;
  apartmentName: string;
  guestName?: string;
  startDate: string;
  notified: boolean;
  updatedAt: number;
}

interface PushStoreData {
  subscriptions: Record<string, StoredSubscription>;
  expoSubscriptions: Record<string, StoredExpoSubscription>;
  scheduledBookings: Record<string, ScheduledBooking>;
  scheduledAdvanceBookings: Record<string, ScheduledAdvanceBooking>;
  sentDedupeKeys: Record<string, number>;
}

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

interface VerifiedTokenPayload {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface VerifiedStaffProfile {
  uid: string;
  name: string;
  role: 'manager' | 'worker';
  active: boolean;
  preferredLang: 'ar' | 'en';
  accessScope: 'all' | 'places' | 'apartments';
  assignedPlaceIds: string[];
  assignedApartmentIds: string[];
}

type PushEventType =
  | 'booking_ended'
  | 'early_checkout'
  | 'manual_cleaning'
  | 'cleaning_done'
  | 'advance_booking_today';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const STORE_PATH = path.join(DATA_DIR, 'push-store.json');
const VAPID_PATH = path.join(DATA_DIR, 'vapid.json');
const BOOTSTRAP_ADMIN_EMAIL = 'dipale220@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
);

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadOrCreateVapid(): VapidConfig {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() || `mailto:${BOOTSTRAP_ADMIN_EMAIL}`;

  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv, subject };
  }

  ensureDataDir();
  if (fs.existsSync(VAPID_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VAPID_PATH, 'utf8')) as Partial<VapidConfig>;
      if (parsed.publicKey && parsed.privateKey) {
        return {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject: parsed.subject || subject,
        };
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  const generated = webpush.generateVAPIDKeys();
  const config: VapidConfig = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
  writeJsonAtomic(VAPID_PATH, config);
  return config;
}

function loadStore(): PushStoreData {
  ensureDataDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<PushStoreData>;
      return {
        subscriptions: raw.subscriptions && typeof raw.subscriptions === 'object' ? raw.subscriptions : {},
        expoSubscriptions:
          raw.expoSubscriptions && typeof raw.expoSubscriptions === 'object' ? raw.expoSubscriptions : {},
        scheduledBookings:
          raw.scheduledBookings && typeof raw.scheduledBookings === 'object' ? raw.scheduledBookings : {},
        scheduledAdvanceBookings:
          raw.scheduledAdvanceBookings && typeof raw.scheduledAdvanceBookings === 'object'
            ? raw.scheduledAdvanceBookings
            : {},
        sentDedupeKeys:
          raw.sentDedupeKeys && typeof raw.sentDedupeKeys === 'object' ? raw.sentDedupeKeys : {},
      };
    } catch {
      // Start clean if file is unreadable
    }
  }
  return {
    subscriptions: {},
    expoSubscriptions: {},
    scheduledBookings: {},
    scheduledAdvanceBookings: {},
    sentDedupeKeys: {},
  };
}

const vapidConfig = loadOrCreateVapid();
webpush.setVapidDetails(vapidConfig.subject, vapidConfig.publicKey, vapidConfig.privateKey);

const store: PushStoreData = loadStore();

function saveStore(): void {
  try {
    writeJsonAtomic(STORE_PATH, store);
  } catch (err) {
    console.error('Failed to persist push store:', err);
  }
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedTokenPayload> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token header');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) {
    throw new Error('Invalid token issuer');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing token subject');
  }
  if (!payload.exp || payload.exp <= nowSec - 30) {
    throw new Error('Token expired');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }

  let certs = await getGooglePublicCerts();
  let pem = certs[header.kid];
  if (!pem) {
    cachedCerts = null;
    certs = await getGooglePublicCerts();
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = decodeBase64Url(sigB64);
  if (!verifier.verify(pem, sigBuf)) {
    throw new Error('Invalid token signature');
  }

  return {
    uid: payload.sub,
    email: (payload.email || '').toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
  };
}

interface FirestoreRestValue {
  stringValue?: string;
  booleanValue?: boolean;
  arrayValue?: {
    values?: Array<{ stringValue?: string }>;
  };
}

function readStringArrayField(field: FirestoreRestValue | undefined): string[] {
  const vals = field?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals
    .map((v) => v?.stringValue)
    .filter((s): s is string => typeof s === 'string' && s.length > 0);
}

async function fetchVerifiedStaffProfile(
  tokenInfo: VerifiedTokenPayload,
  idToken: string
): Promise<VerifiedStaffProfile> {
  const isBootAdmin =
    tokenInfo.email === BOOTSTRAP_ADMIN_EMAIL && tokenInfo.emailVerified;

  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId
  )}/documents/users/${encodeURIComponent(tokenInfo.uid)}`;

  const resp = await fetch(docUrl, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (resp.status === 404 && isBootAdmin) {
    return {
      uid: tokenInfo.uid,
      name: 'المدير الرئيسي',
      role: 'manager',
      active: true,
      preferredLang: 'ar',
      accessScope: 'all',
      assignedPlaceIds: [],
      assignedApartmentIds: [],
    };
  }

  if (!resp.ok) {
    throw new Error(`Staff profile lookup failed (${resp.status})`);
  }

  const body = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
  const fields = body.fields || {};
  const roleRaw = fields.role?.stringValue;
  const role: 'manager' | 'worker' = roleRaw === 'manager' || isBootAdmin ? 'manager' : 'worker';
  const active = fields.active?.booleanValue ?? isBootAdmin;
  const preferredLang: 'ar' | 'en' = fields.preferredLang?.stringValue === 'en' ? 'en' : 'ar';
  const scopeRaw = fields.accessScope?.stringValue;
  const accessScope: 'all' | 'places' | 'apartments' =
    role === 'manager'
      ? 'all'
      : scopeRaw === 'places' || scopeRaw === 'apartments'
        ? scopeRaw
        : 'all';

  return {
    uid: tokenInfo.uid,
    name: fields.name?.stringValue || (role === 'manager' ? 'المدير' : 'عامل'),
    role,
    active,
    preferredLang,
    accessScope,
    assignedPlaceIds: readStringArrayField(fields.assignedPlaceIds),
    assignedApartmentIds: readStringArrayField(fields.assignedApartmentIds),
  };
}

async function authenticateRequest(
  req: express.Request
): Promise<{ profile: VerifiedStaffProfile; idToken: string } | null> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const idToken = match[1].trim();
  if (!idToken) return null;

  const tokenInfo = await verifyFirebaseIdToken(idToken);
  const profile = await fetchVerifiedStaffProfile(tokenInfo, idToken);
  if (!profile.active) {
    return null;
  }
  return { profile, idToken };
}

function buildLocalizedPushMessage(params: {
  type: PushEventType;
  lang: 'ar' | 'en';
  placeName: string;
  apartmentName: string;
  actorName?: string;
}): { title: string; body: string } {
  const unit = `${params.placeName} · ${params.apartmentName}`;
  if (params.lang === 'en') {
    switch (params.type) {
      case 'booking_ended':
        return {
          title: 'Booking Ended — Needs Cleaning',
          body: `Booking ended for ${unit}. Ready for cleaning now.`,
        };
      case 'early_checkout':
        return {
          title: 'Early Checkout — Needs Cleaning',
          body: `Early checkout for ${unit}. Needs cleaning now.`,
        };
      case 'manual_cleaning':
        return {
          title: 'Apartment Needs Cleaning',
          body: `${unit} was moved to the cleaning queue.`,
        };
      case 'cleaning_done':
        return {
          title: 'Cleaning Completed',
          body: `${unit}${params.actorName ? ` (${params.actorName})` : ''} is now clean and available.`,
        };
      case 'advance_booking_today':
        return {
          title: 'Advance Booking Check-In Today',
          body: `Advance booking for ${unit}${params.actorName ? ` (${params.actorName})` : ''} starts today. Ready to activate.`,
        };
    }
  }

  switch (params.type) {
    case 'booking_ended':
      return {
        title: 'انتهى الحجز — شقة تحتاج تنظيف',
        body: `انتهى حجز ${unit} والشقة تحتاج إلى تنظيف الآن.`,
      };
    case 'early_checkout':
      return {
        title: 'خروج مبكر — شقة تحتاج تنظيف',
        body: `تم إنهاء حجز ${unit} مبكراً والشقة تحتاج إلى تنظيف الآن.`,
      };
    case 'manual_cleaning':
      return {
        title: 'شقة تحتاج إلى تنظيف',
        body: `تم تحويل ${unit} إلى قائمة التنظيف الآن.`,
      };
    case 'cleaning_done':
      return {
        title: 'تم تنظيف الشقة',
        body: `تم تنظيف ${unit}${params.actorName ? ` (${params.actorName})` : ''} وأصبحت جاهزة للحجز.`,
      };
    case 'advance_booking_today':
      return {
        title: 'تنبيه حجز مسبق — موعد الدخول اليوم',
        body: `حان اليوم موعد الحجز المسبق لشقة ${unit}${params.actorName ? ` (${params.actorName})` : ''}. يمكنك تفعيله الآن.`,
      };
  }
}

type TargetableSubscription = Pick<
  StoredSubscription,
  'active' | 'role' | 'accessScope' | 'assignedPlaceIds' | 'assignedApartmentIds'
>;

function isValidExpoPushToken(token: string): boolean {
  return /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9\-_=+./:@]+\]$/.test(token.trim());
}

interface ExpoPushOutboundMessage {
  to: string;
  title: string;
  body: string;
  sound?: 'default';
  priority?: 'high' | 'normal' | 'default';
  channelId?: string;
  data?: Record<string, unknown>;
}

async function sendExpoPushBatch(
  messages: ExpoPushOutboundMessage[]
): Promise<{ sent: number; failed: number; removedTokens: number }> {
  if (messages.length === 0) {
    return { sent: 0, failed: 0, removedTokens: 0 };
  }

  let sent = 0;
  let failed = 0;
  let removedTokens = 0;

  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const resp = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(chunk),
      });

      if (!resp.ok) {
        failed += chunk.length;
        continue;
      }

      const body = (await resp.json()) as {
        data?: Array<{
          status?: 'ok' | 'error';
          details?: { error?: string };
        }>;
      };

      const tickets = Array.isArray(body.data) ? body.data : [];
      chunk.forEach((msg, idx) => {
        const ticket = tickets[idx];
        if (!ticket || ticket.status === 'ok') {
          sent += 1;
        } else {
          failed += 1;
          if (ticket.details?.error === 'DeviceNotRegistered') {
            if (store.expoSubscriptions[msg.to]) {
              delete store.expoSubscriptions[msg.to];
              removedTokens += 1;
            }
          }
        }
      });
    } catch {
      failed += chunk.length;
    }
  }

  return { sent, failed, removedTokens };
}

function subscriptionMatchesTarget(
  sub: TargetableSubscription,
  params: {
    targetRole: 'manager' | 'worker' | 'all';
    placeId?: string;
    apartmentId?: string;
  }
): boolean {
  if (!sub.active) return false;
  if (params.targetRole !== 'all' && sub.role !== params.targetRole) {
    return false;
  }
  if (sub.role === 'worker') {
    if (sub.accessScope === 'all') return true;
    if (sub.accessScope === 'places') {
      return Boolean(params.placeId && sub.assignedPlaceIds.includes(params.placeId));
    }
    if (sub.accessScope === 'apartments') {
      return Boolean(params.apartmentId && sub.assignedApartmentIds.includes(params.apartmentId));
    }
    return false;
  }
  return true;
}

async function dispatchPushToTargets(params: {
  type: PushEventType;
  targetRole: 'manager' | 'worker' | 'all';
  placeId?: string;
  placeName: string;
  apartmentId?: string;
  apartmentName: string;
  actorName?: string;
  dedupeKey?: string;
}): Promise<{ sent: number; failed: number; skippedDedupe?: boolean }> {
  if (params.dedupeKey && store.sentDedupeKeys[params.dedupeKey]) {
    return { sent: 0, failed: 0, skippedDedupe: true };
  }

  const allWebSubs = Object.values(store.subscriptions);
  const webTargets = allWebSubs.filter((sub) => subscriptionMatchesTarget(sub, params));

  const allExpoSubs = Object.values(store.expoSubscriptions);
  const expoTargets = allExpoSubs.filter((sub) => subscriptionMatchesTarget(sub, params));

  let sent = 0;
  let failed = 0;
  let storeChanged = false;

  if (params.dedupeKey) {
    store.sentDedupeKeys[params.dedupeKey] = Date.now();
    storeChanged = true;
  }

  await Promise.all(
    webTargets.map(async (sub) => {
      const msg = buildLocalizedPushMessage({
        type: params.type,
        lang: sub.preferredLang,
        placeName: params.placeName,
        apartmentName: params.apartmentName,
        actorName: params.actorName,
      });
      const payload = JSON.stringify({
        title: msg.title,
        body: msg.body,
        tag: params.dedupeKey || `${params.type}_${params.apartmentId || params.apartmentName}`,
        url: '/',
        lang: sub.preferredLang,
        type: params.type,
        placeId: params.placeId,
        apartmentId: params.apartmentId,
      });

      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          payload,
          {
            TTL: 60 * 60 * 12,
            urgency: 'high',
          }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          delete store.subscriptions[sub.endpoint];
          storeChanged = true;
        }
      }
    })
  );

  if (expoTargets.length > 0) {
    const expoMessages: ExpoPushOutboundMessage[] = expoTargets.map((sub) => {
      const msg = buildLocalizedPushMessage({
        type: params.type,
        lang: sub.preferredLang,
        placeName: params.placeName,
        apartmentName: params.apartmentName,
        actorName: params.actorName,
      });
      return {
        to: sub.token,
        title: msg.title,
        body: msg.body,
        sound: 'default',
        priority: 'high',
        channelId: 'apartments-alerts',
        data: {
          type: params.type,
          placeId: params.placeId,
          placeName: params.placeName,
          apartmentId: params.apartmentId,
          apartmentName: params.apartmentName,
          dedupeKey: params.dedupeKey,
        },
      };
    });
    const expoResult = await sendExpoPushBatch(expoMessages);
    sent += expoResult.sent;
    failed += expoResult.failed;
    if (expoResult.removedTokens > 0) {
      storeChanged = true;
    }
  }

  if (storeChanged) {
    saveStore();
  }

  console.log(
    `[push] dispatch type=${params.type} role=${params.targetRole} webTargets=${webTargets.length} expoTargets=${expoTargets.length} sent=${sent} failed=${failed}`
  );

  return { sent, failed };
}

let schedulerRunning = false;

function getRiyadhNowInfo(): { dateStr: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 12) % 24;
    return { dateStr: `${y}-${m}-${d}`, hour: h };
  } catch {
    const riyadh = new Date(Date.now() + 3 * 60 * 60 * 1000);
    return { dateStr: riyadh.toISOString().slice(0, 10), hour: riyadh.getUTCHours() };
  }
}

async function runBookingExpiryScheduler(): Promise<void> {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    const now = Date.now();
    const riyadhNow = getRiyadhNowInfo();
    let changed = false;

    for (const booking of Object.values(store.scheduledBookings)) {
      if (booking.notified) {
        if (now - booking.updatedAt > 48 * 60 * 60 * 1000) {
          delete store.scheduledBookings[booking.bookingId];
          changed = true;
        }
        continue;
      }
      const endMs = Date.parse(booking.endAt);
      if (Number.isNaN(endMs)) continue;
      if (endMs <= now) {
        booking.notified = true;
        booking.updatedAt = now;
        changed = true;
        await dispatchPushToTargets({
          type: 'booking_ended',
          targetRole: 'all',
          placeId: booking.placeId,
          placeName: booking.placeName,
          apartmentId: booking.apartmentId,
          apartmentName: booking.apartmentName,
          dedupeKey: `notif_exp_${booking.bookingId}`.slice(0, 120),
        });
      }
    }

    for (const adv of Object.values(store.scheduledAdvanceBookings)) {
      if (adv.notified) {
        if (now - adv.updatedAt > 48 * 60 * 60 * 1000) {
          delete store.scheduledAdvanceBookings[adv.bookingId];
          changed = true;
        }
        continue;
      }
      if (!adv.startDate) continue;
      const isDue =
        adv.startDate < riyadhNow.dateStr ||
        (adv.startDate === riyadhNow.dateStr && riyadhNow.hour >= 8);
      if (isDue) {
        adv.notified = true;
        adv.updatedAt = now;
        changed = true;
        await dispatchPushToTargets({
          type: 'advance_booking_today',
          targetRole: 'manager',
          placeId: adv.placeId,
          placeName: adv.placeName,
          apartmentId: adv.apartmentId,
          apartmentName: adv.apartmentName,
          actorName: adv.guestName,
          dedupeKey: `notif_adv_${adv.bookingId}`.slice(0, 120),
        });
      }
    }

    // Prune dedupe keys older than 7 days
    const dedupeCutoff = now - 7 * 24 * 60 * 60 * 1000;
    for (const [k, ts] of Object.entries(store.sentDedupeKeys)) {
      if (ts < dedupeCutoff) {
        delete store.sentDedupeKeys[k];
        changed = true;
      }
    }

    if (changed) {
      saveStore();
    }
  } catch (err) {
    console.error('Booking expiry push scheduler error:', err);
  } finally {
    schedulerRunning = false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', (req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      subscriptions: Object.keys(store.subscriptions).length,
      expoSubscriptions: Object.keys(store.expoSubscriptions).length,
      scheduledBookings: Object.keys(store.scheduledBookings).length,
    });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: vapidConfig.publicKey });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as {
        subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
        preferredLang?: 'ar' | 'en';
      };

      const endpoint = body.subscription?.endpoint?.trim();
      const p256dh = body.subscription?.keys?.p256dh?.trim();
      const authKey = body.subscription?.keys?.auth?.trim();
      if (!endpoint || !p256dh || !authKey) {
        res.status(400).json({ error: 'Invalid push subscription payload' });
        return;
      }

      const preferredLang: 'ar' | 'en' =
        body.preferredLang === 'en' || body.preferredLang === 'ar'
          ? body.preferredLang
          : profile.preferredLang;

      store.subscriptions[endpoint] = {
        endpoint,
        keys: { p256dh, auth: authKey },
        uid: profile.uid,
        name: profile.name,
        role: profile.role,
        active: profile.active,
        preferredLang,
        accessScope: profile.accessScope,
        assignedPlaceIds: profile.assignedPlaceIds,
        assignedApartmentIds: profile.assignedApartmentIds,
        updatedAt: Date.now(),
      };
      saveStore();
      const deviceCount = Object.values(store.subscriptions).filter(
        (s) => s.uid === profile.uid && s.active
      ).length;
      console.log(
        `[push] subscribed uid=${profile.uid} role=${profile.role} scope=${profile.accessScope} userDevices=${deviceCount}`
      );
      res.json({ ok: true, role: profile.role, deviceCount });
    } catch (err) {
      console.error('Push subscribe error:', err);
      res.status(500).json({ error: 'Failed to save subscription' });
    }
  });

  app.post('/api/push/status', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as { endpoint?: string };
      const endpoint = body.endpoint?.trim();
      const sub = endpoint ? store.subscriptions[endpoint] : undefined;
      const registered = Boolean(sub && sub.uid === profile.uid && sub.active);
      const deviceCount = Object.values(store.subscriptions).filter(
        (s) => s.uid === profile.uid && s.active
      ).length;
      res.json({ ok: true, registered, deviceCount });
    } catch (err) {
      console.error('Push status error:', err);
      res.status(500).json({ error: 'Failed to check status' });
    }
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const body = req.body as { endpoint?: string; removeAllForUser?: boolean };
      let changed = false;
      if (body.endpoint && store.subscriptions[body.endpoint]) {
        if (
          store.subscriptions[body.endpoint].uid === authResult.profile.uid ||
          authResult.profile.role === 'manager'
        ) {
          delete store.subscriptions[body.endpoint];
          changed = true;
        }
      }
      if (body.removeAllForUser) {
        for (const [ep, sub] of Object.entries(store.subscriptions)) {
          if (sub.uid === authResult.profile.uid) {
            delete store.subscriptions[ep];
            changed = true;
          }
        }
      }
      if (changed) saveStore();
      res.json({ ok: true });
    } catch (err) {
      console.error('Push unsubscribe error:', err);
      res.status(500).json({ error: 'Failed to unsubscribe' });
    }
  });

  app.post('/api/push/test', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as { endpoint?: string; lang?: 'ar' | 'en' };
      const lang: 'ar' | 'en' = body.lang === 'en' ? 'en' : profile.preferredLang;

      const userSubs = Object.values(store.subscriptions).filter(
        (s) => s.uid === profile.uid && (!body.endpoint || s.endpoint === body.endpoint)
      );
      if (userSubs.length === 0) {
        res.status(404).json({ error: 'No active device subscription found for user' });
        return;
      }

      let sent = 0;
      await Promise.all(
        userSubs.map(async (sub) => {
          const title =
            lang === 'ar'
              ? 'إدارة الشقق — اختبار الإشعارات'
              : 'Apartments Management — Test Alert';
          const textBody =
            lang === 'ar'
              ? profile.role === 'worker'
                ? 'إشعارات مهام التنظيف مفعّلة بنجاح وستصلك فوراً حتى عند إغلاق التطبيق.'
                : 'إشعارات الإدارة مفعّلة بنجاح وستصلك في الخلفية حتى عند إغلاق التطبيق.'
              : 'Background push notifications are active and work even when the app is closed.';
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: sub.keys },
              JSON.stringify({
                title,
                body: textBody,
                tag: `test_${profile.uid}_${Date.now()}`,
                url: '/',
                lang,
                type: 'test',
              }),
              { TTL: 300, urgency: 'high' }
            );
            sent += 1;
          } catch (err: unknown) {
            const statusCode =
              typeof err === 'object' && err !== null && 'statusCode' in err
                ? Number((err as { statusCode?: number }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              delete store.subscriptions[sub.endpoint];
              saveStore();
            }
          }
        })
      );

      res.json({ ok: sent > 0, sent });
    } catch (err) {
      console.error('Push test error:', err);
      res.status(500).json({ error: 'Failed to send test notification' });
    }
  });

  app.post('/api/push/notify', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as {
        type?: PushEventType;
        targetRole?: 'manager' | 'worker' | 'all';
        placeId?: string;
        placeName?: string;
        apartmentId?: string;
        apartmentName?: string;
        actorName?: string;
        dedupeKey?: string;
      };

      const type = body.type;
      if (
        type !== 'booking_ended' &&
        type !== 'early_checkout' &&
        type !== 'manual_cleaning' &&
        type !== 'cleaning_done' &&
        type !== 'advance_booking_today'
      ) {
        res.status(400).json({ error: 'Invalid notification type' });
        return;
      }
      if (!body.placeName || !body.apartmentName) {
        res.status(400).json({ error: 'Missing placeName or apartmentName' });
        return;
      }

      if (
        (type === 'early_checkout' || type === 'manual_cleaning' || type === 'advance_booking_today') &&
        profile.role !== 'manager'
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const effectiveTargetRole: 'manager' | 'worker' | 'all' =
        type === 'cleaning_done' || type === 'advance_booking_today'
          ? 'manager'
          : body.targetRole === 'manager' || body.targetRole === 'worker' || body.targetRole === 'all'
            ? body.targetRole
            : 'all';

      const result = await dispatchPushToTargets({
        type,
        targetRole: effectiveTargetRole,
        placeId: body.placeId,
        placeName: body.placeName.slice(0, 120),
        apartmentId: body.apartmentId,
        apartmentName: body.apartmentName.slice(0, 120),
        actorName: body.actorName?.slice(0, 100),
        dedupeKey: body.dedupeKey?.slice(0, 140),
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('Push notify error:', err);
      res.status(500).json({ error: 'Failed to dispatch push notifications' });
    }
  });

  app.post('/api/push/schedule-booking', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult || authResult.profile.role !== 'manager') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const body = req.body as {
        action?: 'upsert' | 'remove';
        bookingId?: string;
        placeId?: string;
        placeName?: string;
        apartmentId?: string;
        apartmentName?: string;
        endAt?: string;
      };

      if (!body.bookingId) {
        res.status(400).json({ error: 'Missing bookingId' });
        return;
      }

      if (body.action === 'remove') {
        delete store.scheduledBookings[body.bookingId];
        saveStore();
        res.json({ ok: true });
        return;
      }

      if (!body.placeId || !body.placeName || !body.apartmentId || !body.apartmentName || !body.endAt) {
        res.status(400).json({ error: 'Missing booking schedule fields' });
        return;
      }

      const existing = store.scheduledBookings[body.bookingId];
      const endMs = Date.parse(body.endAt);
      const isFuture = !Number.isNaN(endMs) && endMs > Date.now();
      const dedupeKey = `notif_exp_${body.bookingId}`.slice(0, 120);
      if (isFuture && existing && existing.endAt !== body.endAt) {
        delete store.sentDedupeKeys[dedupeKey];
      }

      store.scheduledBookings[body.bookingId] = {
        bookingId: body.bookingId,
        placeId: body.placeId,
        placeName: body.placeName.slice(0, 120),
        apartmentId: body.apartmentId,
        apartmentName: body.apartmentName.slice(0, 120),
        endAt: body.endAt,
        notified: isFuture ? false : Boolean(existing?.notified),
        updatedAt: Date.now(),
      };
      saveStore();
      res.json({ ok: true });
    } catch (err) {
      console.error('Schedule booking error:', err);
      res.status(500).json({ error: 'Failed to schedule booking' });
    }
  });

  app.post('/api/push/sync-bookings', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult || authResult.profile.role !== 'manager') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const body = req.body as {
        activeBookings?: Array<{
          bookingId: string;
          placeId: string;
          placeName: string;
          apartmentId: string;
          apartmentName: string;
          endAt: string;
        }>;
        upcomingBookings?: Array<{
          bookingId: string;
          placeId: string;
          placeName: string;
          apartmentId: string;
          apartmentName: string;
          guestName?: string;
          startDate: string;
        }>;
      };
      const items = Array.isArray(body.activeBookings) ? body.activeBookings : [];
      const activeIds = new Set(items.map((i) => i.bookingId));

      for (const existingId of Object.keys(store.scheduledBookings)) {
        if (!activeIds.has(existingId)) {
          delete store.scheduledBookings[existingId];
        }
      }

      const now = Date.now();
      for (const item of items) {
        if (!item.bookingId || !item.endAt) continue;
        const prev = store.scheduledBookings[item.bookingId];
        const endMs = Date.parse(item.endAt);
        const isFuture = !Number.isNaN(endMs) && endMs > now;
        const dedupeKey = `notif_exp_${item.bookingId}`.slice(0, 120);
        if (isFuture && prev && prev.endAt !== item.endAt) {
          delete store.sentDedupeKeys[dedupeKey];
        }
        store.scheduledBookings[item.bookingId] = {
          bookingId: item.bookingId,
          placeId: item.placeId,
          placeName: (item.placeName || '').slice(0, 120),
          apartmentId: item.apartmentId,
          apartmentName: (item.apartmentName || '').slice(0, 120),
          endAt: item.endAt,
          notified: prev ? (isFuture && prev.endAt !== item.endAt ? false : prev.notified) : false,
          updatedAt: now,
        };
      }

      const advItems = Array.isArray(body.upcomingBookings) ? body.upcomingBookings : [];
      const advIds = new Set(advItems.map((i) => i.bookingId));
      for (const existingId of Object.keys(store.scheduledAdvanceBookings)) {
        if (!advIds.has(existingId)) {
          delete store.scheduledAdvanceBookings[existingId];
        }
      }
      const todayStr = getRiyadhNowInfo().dateStr;
      for (const item of advItems) {
        if (!item.bookingId || !item.startDate) continue;
        const prev = store.scheduledAdvanceBookings[item.bookingId];
        const isFutureDate = item.startDate > todayStr;
        const dedupeKey = `notif_adv_${item.bookingId}`.slice(0, 120);
        if (isFutureDate && prev && prev.startDate !== item.startDate) {
          delete store.sentDedupeKeys[dedupeKey];
        }
        store.scheduledAdvanceBookings[item.bookingId] = {
          bookingId: item.bookingId,
          placeId: item.placeId,
          placeName: (item.placeName || '').slice(0, 120),
          apartmentId: item.apartmentId,
          apartmentName: (item.apartmentName || '').slice(0, 120),
          guestName: item.guestName ? item.guestName.slice(0, 100) : undefined,
          startDate: item.startDate.slice(0, 20),
          notified: prev ? (isFutureDate && prev.startDate !== item.startDate ? false : prev.notified) : false,
          updatedAt: now,
        };
      }

      saveStore();
      res.json({ ok: true, count: items.length, upcomingCount: advItems.length });
    } catch (err) {
      console.error('Sync bookings error:', err);
      res.status(500).json({ error: 'Failed to sync bookings' });
    }
  });

  app.post('/api/push/sync-staff-policy', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult || authResult.profile.role !== 'manager') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const body = req.body as {
        uid?: string;
        deleted?: boolean;
        active?: boolean;
        role?: 'manager' | 'worker';
        accessScope?: 'all' | 'places' | 'apartments';
        assignedPlaceIds?: string[];
        assignedApartmentIds?: string[];
      };
      if (!body.uid) {
        res.status(400).json({ error: 'Missing uid' });
        return;
      }

      let changed = false;
      for (const [ep, sub] of Object.entries(store.subscriptions)) {
        if (sub.uid !== body.uid) continue;
        if (body.deleted) {
          delete store.subscriptions[ep];
          changed = true;
          continue;
        }
        if (typeof body.active === 'boolean') sub.active = body.active;
        if (body.role === 'manager' || body.role === 'worker') sub.role = body.role;
        if (
          body.accessScope === 'all' ||
          body.accessScope === 'places' ||
          body.accessScope === 'apartments'
        ) {
          sub.accessScope = sub.role === 'manager' ? 'all' : body.accessScope;
        }
        if (Array.isArray(body.assignedPlaceIds)) {
          sub.assignedPlaceIds = body.assignedPlaceIds;
        }
        if (Array.isArray(body.assignedApartmentIds)) {
          sub.assignedApartmentIds = body.assignedApartmentIds;
        }
        sub.updatedAt = Date.now();
        changed = true;
      }

      for (const [tok, sub] of Object.entries(store.expoSubscriptions)) {
        if (sub.uid !== body.uid) continue;
        if (body.deleted) {
          delete store.expoSubscriptions[tok];
          changed = true;
          continue;
        }
        if (typeof body.active === 'boolean') sub.active = body.active;
        if (body.role === 'manager' || body.role === 'worker') sub.role = body.role;
        if (
          body.accessScope === 'all' ||
          body.accessScope === 'places' ||
          body.accessScope === 'apartments'
        ) {
          sub.accessScope = sub.role === 'manager' ? 'all' : body.accessScope;
        }
        if (Array.isArray(body.assignedPlaceIds)) {
          sub.assignedPlaceIds = body.assignedPlaceIds;
        }
        if (Array.isArray(body.assignedApartmentIds)) {
          sub.assignedApartmentIds = body.assignedApartmentIds;
        }
        sub.updatedAt = Date.now();
        changed = true;
      }

      if (changed) saveStore();
      res.json({ ok: true });
    } catch (err) {
      console.error('Sync staff policy error:', err);
      res.status(500).json({ error: 'Failed to sync staff policy' });
    }
  });

  app.post('/api/expo-push/subscribe', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as {
        token?: string;
        platform?: 'ios' | 'android' | 'unknown';
        preferredLang?: 'ar' | 'en';
      };

      const token = body.token?.trim() || '';
      if (!isValidExpoPushToken(token)) {
        res.status(400).json({ error: 'Invalid Expo push token' });
        return;
      }

      const preferredLang: 'ar' | 'en' =
        body.preferredLang === 'en' || body.preferredLang === 'ar'
          ? body.preferredLang
          : profile.preferredLang;
      const platform: 'ios' | 'android' | 'unknown' =
        body.platform === 'ios' || body.platform === 'android' ? body.platform : 'unknown';

      store.expoSubscriptions[token] = {
        token,
        platform,
        uid: profile.uid,
        name: profile.name,
        role: profile.role,
        active: profile.active,
        preferredLang,
        accessScope: profile.accessScope,
        assignedPlaceIds: profile.assignedPlaceIds,
        assignedApartmentIds: profile.assignedApartmentIds,
        updatedAt: Date.now(),
      };
      saveStore();

      const deviceCount = Object.values(store.expoSubscriptions).filter(
        (s) => s.uid === profile.uid && s.active
      ).length;
      console.log(
        `[expo-push] subscribed uid=${profile.uid} role=${profile.role} platform=${platform} userDevices=${deviceCount}`
      );
      res.json({ ok: true, role: profile.role, deviceCount });
    } catch (err) {
      console.error('Expo push subscribe error:', err);
      res.status(500).json({ error: 'Failed to save Expo subscription' });
    }
  });

  app.post('/api/expo-push/status', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as { token?: string };
      const token = body.token?.trim();
      const sub = token ? store.expoSubscriptions[token] : undefined;
      const registered = Boolean(sub && sub.uid === profile.uid && sub.active);
      const deviceCount = Object.values(store.expoSubscriptions).filter(
        (s) => s.uid === profile.uid && s.active
      ).length;
      res.json({ ok: true, registered, deviceCount });
    } catch (err) {
      console.error('Expo push status error:', err);
      res.status(500).json({ error: 'Failed to check Expo push status' });
    }
  });

  app.post('/api/expo-push/unsubscribe', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const body = req.body as { token?: string; removeAllForUser?: boolean };
      let changed = false;
      if (body.token && store.expoSubscriptions[body.token]) {
        if (
          store.expoSubscriptions[body.token].uid === authResult.profile.uid ||
          authResult.profile.role === 'manager'
        ) {
          delete store.expoSubscriptions[body.token];
          changed = true;
        }
      }
      if (body.removeAllForUser) {
        for (const [tok, sub] of Object.entries(store.expoSubscriptions)) {
          if (sub.uid === authResult.profile.uid) {
            delete store.expoSubscriptions[tok];
            changed = true;
          }
        }
      }
      if (changed) saveStore();
      res.json({ ok: true });
    } catch (err) {
      console.error('Expo push unsubscribe error:', err);
      res.status(500).json({ error: 'Failed to unsubscribe Expo push' });
    }
  });

  app.post('/api/expo-push/test', async (req, res) => {
    try {
      const authResult = await authenticateRequest(req);
      if (!authResult) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const { profile } = authResult;
      const body = req.body as { token?: string; lang?: 'ar' | 'en' };
      const lang: 'ar' | 'en' = body.lang === 'en' ? 'en' : profile.preferredLang;

      const userSubs = Object.values(store.expoSubscriptions).filter(
        (s) => s.uid === profile.uid && s.active && (!body.token || s.token === body.token)
      );
      if (userSubs.length === 0) {
        res.status(404).json({ error: 'No active Expo push token found for user' });
        return;
      }

      const title =
        lang === 'ar'
          ? 'إدارة الشقق — اختبار إشعارات الجوال'
          : 'Apartments Management — Mobile Test Alert';
      const textBody =
        lang === 'ar'
          ? profile.role === 'worker'
            ? 'إشعارات مهام التنظيف مفعّلة بنجاح عبر تطبيق الجوال.'
            : 'إشعارات الإدارة مفعّلة بنجاح عبر تطبيق الجوال.'
          : 'Mobile push alerts are active for your account.';

      const result = await sendExpoPushBatch(
        userSubs.map((sub) => ({
          to: sub.token,
          title,
          body: textBody,
          sound: 'default',
          priority: 'high',
          channelId: 'apartments-alerts',
          data: { type: 'test', uid: profile.uid },
        }))
      );
      if (result.removedTokens > 0) {
        saveStore();
      }
      res.json({ ok: result.sent > 0, sent: result.sent });
    } catch (err) {
      console.error('Expo push test error:', err);
      res.status(500).json({ error: 'Failed to send Expo test notification' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-hmr-ws-in-preview',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                  'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
                ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  // Check booking expiries every 10s in the background
  void runBookingExpiryScheduler();
  setInterval(() => {
    void runBookingExpiryScheduler();
  }, 10000);
}

void startServer();
