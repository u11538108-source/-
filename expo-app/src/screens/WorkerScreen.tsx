import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Bell, Building2, CheckCircle2, Clock, Sparkles } from 'lucide-react-native';
import { EmptyCard, PrimaryButton, StatusBadge } from '../components/UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import { markApartmentCleaned } from '../services/firestoreActions';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import { Apartment, Language, Place, StaffUser, TimeFormat } from '../types/apartments';
import { MobilePushStatus } from '../utils/pushNotifications';
import { formatRiyadhDateTime, getRemainingTime } from '../utils/riyadhTime';

interface WorkerScreenProps {
  lang: Language;
  timeFormat: TimeFormat;
  worker: StaffUser;
  places: Place[];
  apartments: Apartment[];
  pushStatus: MobilePushStatus | null;
  onActivatePush: () => Promise<void>;
}

export const WorkerScreen: React.FC<WorkerScreenProps> = ({
  lang,
  timeFormat,
  worker,
  places,
  apartments,
  pushStatus,
  onActivatePush,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cleaningQueue = useMemo(
    () =>
      apartments
        .filter((a) => a.status === 'cleaning')
        .sort((a, b) => (a.cleaningRequiredAt || '').localeCompare(b.cleaningRequiredAt || '')),
    [apartments]
  );

  const scopeSummary = useMemo(() => {
    const scope = worker.accessScope || 'all';
    if (scope === 'all') return t.allApartmentsAccessBadge;
    if (scope === 'places') {
      const names = places
        .filter((p) => (worker.assignedPlaceIds || []).includes(p.id))
        .map((p) => p.name);
      return names.length > 0 ? names.join(' · ') : `${apartments.length}`;
    }
    const names = apartments
      .filter((a) => (worker.assignedApartmentIds || []).includes(a.id))
      .map((a) => `${a.placeName} - ${a.name}`);
    return names.length > 0 ? names.join(' · ') : `${apartments.length}`;
  }, [worker, places, apartments, t.allApartmentsAccessBadge]);

  const handleMarkCleaned = async (apt: Apartment) => {
    setBusyId(apt.id);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      await markApartmentCleaned(worker, apt);
      setSuccessMsg(`${t.cleaningDoneSuccess}: ${apt.placeName} · ${apt.name}`);
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر تحديث حالة التنظيف.' : 'Failed to update cleaning status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.root}>
      {pushStatus && !pushStatus.permissionGranted ? (
        <View style={styles.pushBanner}>
          <View style={[styles.pushHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={styles.pushIconBox}>
              <Bell size={18} color={colors.accentBright} />
            </View>
            <View style={styles.flex1}>
              <Text style={[styles.pushTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.enableBackgroundNotifs}
              </Text>
              <Text style={[styles.pushDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.backgroundNotifsDesc}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            disabled={pushBusy}
            onPress={async () => {
              setPushBusy(true);
              try {
                await onActivatePush();
              } finally {
                setPushBusy(false);
              }
            }}
            style={styles.pushActionBtn}
          >
            <Text style={styles.pushActionText}>{t.activateNowBtn}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.headerCard}>
        <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <View style={styles.flex1}>
            <Text style={[styles.pageTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.cleaningQueueTitle}
            </Text>
            <Text style={[styles.pageDesc, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.cleaningQueueDesc}
            </Text>
          </View>
          <View style={styles.queueBadge}>
            <Text style={[styles.queueBadgeText, TABULAR_NUMS]}>
              {cleaningQueue.length} {t.cleaningCount}
            </Text>
          </View>
        </View>

        <View style={[styles.scopeRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <View style={styles.flex1}>
            <Text style={[styles.scopeText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.assignedScopeLabel}: <Text style={styles.scopeBold}>{scopeSummary}</Text>
            </Text>
          </View>
          <Text style={[styles.scopeCount, TABULAR_NUMS]}>
            {apartments.length} {t.apartmentsCount}
          </Text>
        </View>
      </View>

      {successMsg ? (
        <View style={[styles.successBanner, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <CheckCircle2 size={18} color={colors.greenDark} />
          <Text style={[styles.successText, { textAlign: isRtl ? 'right' : 'left' }]}>
            {successMsg}
          </Text>
        </View>
      ) : null}

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <Text style={[styles.errorText, { textAlign: isRtl ? 'right' : 'left' }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      {cleaningQueue.length === 0 ? (
        <EmptyCard
          title={t.noCleaningTasks}
          icon={<Sparkles size={24} color={colors.green} />}
        />
      ) : (
        <View style={styles.list}>
          {cleaningQueue.map((apt) => (
            <View key={apt.id} style={styles.cleaningCard}>
              <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <View style={styles.flex1}>
                  <Text style={[styles.aptName, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {apt.name}
                  </Text>
                  <Text style={[styles.placeMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
                    {apt.placeName}
                  </Text>
                </View>
                <StatusBadge status="cleaning" label={t.taskStatusNeedsCleaning} isRtl={isRtl} />
              </View>

              {apt.cleaningRequiredAt ? (
                <View style={[styles.timeRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Clock size={14} color={colors.amberDark} />
                  <Text style={[styles.timeText, TABULAR_NUMS]}>
                    {t.cleaningRequiredSince}:{' '}
                    {formatRiyadhDateTime(apt.cleaningRequiredAt, lang, timeFormat)}
                  </Text>
                </View>
              ) : null}

              <PrimaryButton
                label={busyId === apt.id ? t.saving : t.finishCleaningBtn}
                onPress={() => handleMarkCleaned(apt)}
                loading={busyId === apt.id}
                tone="teal"
                icon={<CheckCircle2 size={18} color={colors.white} />}
                isRtl={isRtl}
              />
            </View>
          ))}
        </View>
      )}

      {apartments.length > 0 ? (
        <View style={styles.overviewSection}>
          <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.assignedUnitsCountLabel}
          </Text>
          {apartments.map((apt) => {
            const rem =
              apt.status === 'reserved' ? getRemainingTime(apt.bookingEndAt, lang) : null;
            const statusLabel =
              apt.status === 'reserved'
                ? t.statusReserved
                : apt.status === 'cleaning'
                  ? t.statusCleaning
                  : t.statusAvailable;

            return (
              <View
                key={apt.id}
                style={[styles.overviewRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <View
                  style={[
                    styles.rowStart,
                    { flexDirection: isRtl ? 'row-reverse' : 'row', flex: 1 },
                  ]}
                >
                  <Building2 size={16} color={colors.accent} />
                  <View style={styles.flex1}>
                    <Text style={[styles.overviewName, { textAlign: isRtl ? 'right' : 'left' }]}>
                      {apt.name} · {apt.placeName}
                    </Text>
                    {rem ? (
                      <Text
                        style={[
                          styles.overviewMeta,
                          TABULAR_NUMS,
                          { textAlign: isRtl ? 'right' : 'left' },
                        ]}
                      >
                        {rem.label}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <StatusBadge status={apt.status} label={statusLabel} isRtl={isRtl} />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: {
      gap: 14,
    },
    flex1: {
      flex: 1,
    },
    pushBanner: {
      backgroundColor: c.primary,
      borderRadius: 18,
      padding: 16,
      gap: 12,
    },
    pushHeader: {
      alignItems: 'center',
      gap: 12,
    },
    pushIconBox: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: 'rgba(134, 242, 228, 0.14)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    pushTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: c.white,
    },
    pushDesc: {
      fontSize: 12,
      lineHeight: 18,
      color: '#CBD5E1',
      marginTop: 2,
    },
    pushActionBtn: {
      minHeight: 44,
      borderRadius: 12,
      backgroundColor: c.accentBright,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pushActionText: {
      fontSize: 13,
      fontWeight: '800',
      color: '#0F172A',
    },
    headerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 16,
      gap: 12,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    rowStart: {
      alignItems: 'center',
      gap: 8,
    },
    pageTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: c.ink,
    },
    pageDesc: {
      fontSize: 12,
      color: c.inkMuted,
      marginTop: 2,
    },
    queueBadge: {
      backgroundColor: c.amberBg,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    queueBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      color: c.amberDark,
    },
    scopeRow: {
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: c.bg,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 10,
    },
    scopeText: {
      fontSize: 12,
      color: c.inkSecondary,
    },
    scopeBold: {
      fontWeight: '700',
      color: c.ink,
    },
    scopeCount: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
    },
    successBanner: {
      alignItems: 'center',
      gap: 8,
      backgroundColor: c.greenBg,
      borderWidth: 1,
      borderColor: c.greenBorder,
      borderRadius: 12,
      padding: 12,
    },
    successText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      color: c.greenDark,
    },
    errorBanner: {
      backgroundColor: c.redBg,
      borderWidth: 1,
      borderColor: c.redBorder,
      borderRadius: 12,
      padding: 12,
    },
    errorText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    list: {
      gap: 12,
    },
    cleaningCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 18,
      padding: 16,
      gap: 12,
    },
    aptName: {
      fontSize: 16,
      fontWeight: '800',
      color: c.ink,
    },
    placeMeta: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkMuted,
      marginTop: 2,
    },
    timeRow: {
      alignItems: 'center',
      gap: 6,
      backgroundColor: c.amberBg,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    timeText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.amberDark,
    },
    overviewSection: {
      gap: 8,
      marginTop: 6,
    },
    sectionTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: c.ink,
    },
    overviewRow: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    overviewName: {
      fontSize: 13,
      fontWeight: '700',
      color: c.ink,
    },
    overviewMeta: {
      fontSize: 11,
      color: c.redDark,
      marginTop: 2,
    },
  });
