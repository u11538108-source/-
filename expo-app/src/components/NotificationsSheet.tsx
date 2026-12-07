import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Bell, CheckCheck } from 'lucide-react-native';
import { SheetModal } from './SheetModal';
import { EmptyCard, OutlineButton } from './UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
import { AppNotification, Language, TimeFormat } from '../types/apartments';
import { formatRiyadhDateTime } from '../utils/riyadhTime';

interface NotificationsSheetProps {
  visible: boolean;
  onClose: () => void;
  lang: Language;
  timeFormat: TimeFormat;
  uid: string;
  notifications: AppNotification[];
  onMarkAllRead: () => Promise<void>;
}

export const NotificationsSheet: React.FC<NotificationsSheetProps> = ({
  visible,
  onClose,
  lang,
  timeFormat,
  uid,
  notifications,
  onMarkAllRead,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const getMessage = (n: AppNotification): string => {
    const unit = `${n.placeName} · ${n.apartmentName}`;
    if (n.type === 'booking_ended') {
      return `${t.notifBookingEndedPrefix} ${unit} — ${t.notifBookingEndedSuffix}`;
    }
    if (n.type === 'early_checkout') {
      return `${unit} — ${t.notifEarlyCheckoutSuffix}`;
    }
    if (n.type === 'cleaning_done') {
      return `${t.notifCleaningDonePrefix} ${unit}${
        n.actorName ? ` (${n.actorName})` : ''
      } ${t.notifCleaningDoneSuffix}`;
    }
    if (n.type === 'advance_booking_today') {
      return `${t.advanceBookingNotifPrefix} ${unit}${
        n.actorName ? ` (${n.actorName})` : ''
      } — ${t.advanceBookingNotifSuffix}`;
    }
    return `${unit}`;
  };

  const unreadCount = notifications.filter((n) => !n.readBy?.includes(uid)).length;

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={t.notificationsTitle}
      isRtl={isRtl}
    >
      {unreadCount > 0 ? (
        <OutlineButton
          label={`${t.markAllRead} (${unreadCount})`}
          onPress={() => void onMarkAllRead()}
          tone="teal"
          icon={<CheckCheck size={16} color={colors.accent} />}
          isRtl={isRtl}
        />
      ) : null}

      {notifications.length === 0 ? (
        <EmptyCard
          title={t.noNotifications}
          icon={<Bell size={24} color={colors.inkSubtle} />}
        />
      ) : (
        <View style={styles.list}>
          {notifications.map((n) => {
            const unread = !n.readBy?.includes(uid);
            return (
              <View key={n.id} style={[styles.item, unread && styles.itemUnread]}>
                <View style={[styles.row, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: unread ? colors.accent : colors.borderStrong },
                    ]}
                  />
                  <View style={styles.flex1}>
                    <Text style={[styles.msg, { textAlign: isRtl ? 'right' : 'left' }]}>
                      {getMessage(n)}
                    </Text>
                    <Text
                      style={[
                        styles.time,
                        TABULAR_NUMS,
                        { textAlign: isRtl ? 'right' : 'left' },
                      ]}
                    >
                      {formatRiyadhDateTime(n.createdAt, lang, timeFormat)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </SheetModal>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    list: {
      gap: 8,
    },
    item: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      backgroundColor: c.surface,
    },
    itemUnread: {
      backgroundColor: c.accentBg,
      borderColor: c.accentSoft,
    },
    row: {
      alignItems: 'flex-start',
      gap: 10,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      marginTop: 6,
    },
    flex1: {
      flex: 1,
    },
    msg: {
      fontSize: 13,
      fontWeight: '600',
      lineHeight: 20,
      color: c.ink,
    },
    time: {
      fontSize: 11,
      color: c.inkMuted,
      marginTop: 4,
    },
  });
