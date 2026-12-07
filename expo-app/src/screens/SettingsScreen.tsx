import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  BellRing,
  Clock,
  Globe,
  LogOut,
  Moon,
  Server,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react-native';
import { ConfirmSheet } from '../components/ConfirmSheet';
import {
  AppTextInput,
  FieldLabel,
  OutlineButton,
  PrimaryButton,
  SegmentedTabs,
} from '../components/UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import { wipeOperationalDataKeepProperties } from '../services/firestoreActions';
import { ThemeColors, ThemeMode, useAppTheme } from '../theme';
import { Language, StaffUser, TimeFormat } from '../types/apartments';
import {
  getApiBaseUrl,
  getPushEnvironmentInfo,
  MobilePushStatus,
  sendMobileTestNotification,
  setApiBaseUrl,
} from '../utils/pushNotifications';

interface SettingsScreenProps {
  lang: Language;
  timeFormat: TimeFormat;
  theme: ThemeMode;
  staffUser: StaffUser;
  pushStatus: MobilePushStatus | null;
  onChangeLang: (next: Language) => Promise<void>;
  onChangeTimeFormat: (next: TimeFormat) => Promise<void>;
  onChangeTheme: (next: ThemeMode) => Promise<void>;
  onActivatePush: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  lang,
  timeFormat,
  theme,
  staffUser,
  pushStatus,
  onChangeLang,
  onChangeTimeFormat,
  onChangeTheme,
  onActivatePush,
  onSignOut,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [busyPush, setBusyPush] = useState(false);
  const [busyTest, setBusyTest] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [serverUrl, setServerUrl] = useState('');
  const [serverSavedMsg, setServerSavedMsg] = useState<string | null>(null);

  const [confirmCleanStartOpen, setConfirmCleanStartOpen] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeNotice, setWipeNotice] = useState<string | null>(null);

  useEffect(() => {
    void getApiBaseUrl().then(setServerUrl);
  }, []);

  const handleEnablePush = async () => {
    setBusyPush(true);
    setPushFeedback(null);
    try {
      await onActivatePush();
      setPushFeedback({ ok: true, msg: t.backgroundNotifsEnabled });
    } catch {
      setPushFeedback({ ok: false, msg: t.backgroundNotifsBlocked });
    } finally {
      setBusyPush(false);
    }
  };

  const handleTestPush = async () => {
    setBusyTest(true);
    setPushFeedback(null);
    try {
      const ok = await sendMobileTestNotification(
        pushStatus?.expoPushToken || null,
        lang,
        staffUser.role
      );
      setPushFeedback({
        ok,
        msg: ok ? t.testNotifSent : t.testNotifFailed,
      });
    } catch {
      setPushFeedback({ ok: false, msg: t.testNotifFailed });
    } finally {
      setBusyTest(false);
    }
  };

  const handleSaveServerUrl = async () => {
    setServerSavedMsg(null);
    try {
      const saved = await setApiBaseUrl(serverUrl);
      setServerUrl(saved);
      setServerSavedMsg(lang === 'ar' ? 'تم حفظ رابط الخادم.' : 'Server URL saved.');
    } catch {
      setServerSavedMsg(lang === 'ar' ? 'أدخل رابط http/https صحيح.' : 'Enter a valid http/https URL.');
    }
  };

  return (
    <View style={styles.root}>
      {/* Appearance / Theme Card */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          {theme === 'dark' ? (
            <Moon size={18} color={colors.accent} />
          ) : (
            <Sun size={18} color={colors.accent} />
          )}
          <Text style={styles.cardTitle}>{t.themeLabel}</Text>
        </View>
        <SegmentedTabs
          value={theme}
          onChange={(v) => void onChangeTheme(v)}
          options={[
            { key: 'light', label: t.lightThemeOption },
            { key: 'dark', label: t.darkThemeOption },
          ]}
          isRtl={isRtl}
        />
      </View>

      {/* Language Card */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Globe size={18} color={colors.accent} />
          <Text style={styles.cardTitle}>{t.languageSettingLabel}</Text>
        </View>
        <SegmentedTabs
          value={lang}
          onChange={(v) => void onChangeLang(v)}
          options={[
            { key: 'ar', label: t.arabicOption },
            { key: 'en', label: t.englishOption },
          ]}
          isRtl={isRtl}
        />
      </View>

      {/* Time Format Card */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Clock size={18} color={colors.accent} />
          <Text style={styles.cardTitle}>{t.timeFormatLabel}</Text>
        </View>
        <SegmentedTabs
          value={timeFormat}
          onChange={(v) => void onChangeTimeFormat(v)}
          options={[
            { key: '12h', label: t.time12h },
            { key: '24h', label: t.time24h },
          ]}
          isRtl={isRtl}
        />
      </View>

      {/* Clean Start Wipe Card (Manager only) */}
      {staffUser.role === 'manager' ? (
        <View style={styles.card}>
          <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Trash2 size={18} color={colors.redDark} />
            <Text style={styles.cardTitle}>{t.cleanStartTitle}</Text>
          </View>
          <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.cleanStartBannerDesc}
          </Text>
          <OutlineButton
            label={t.cleanStartBtn}
            onPress={() => setConfirmCleanStartOpen(true)}
            tone="danger"
            icon={<Trash2 size={15} color={colors.redDark} />}
            isRtl={isRtl}
          />
          {wipeNotice ? (
            <View style={styles.statusOkBox}>
              <Text style={[styles.statusOkText, { textAlign: isRtl ? 'right' : 'left' }]}>
                {wipeNotice}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Mobile Push & Local Notifications Card */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <BellRing size={18} color={colors.accent} />
          <Text style={styles.cardTitle}>{t.enableBackgroundNotifs}</Text>
        </View>
        <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
          {t.backgroundNotifsDesc}
        </Text>

        {pushStatus?.permissionGranted ? (
          <View style={styles.statusOkBox}>
            <Text style={[styles.statusOkText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {pushStatus.serverRegistered
                ? t.backgroundNotifsRemoteActive
                : t.backgroundNotifsEnabled}
            </Text>
          </View>
        ) : (
          <PrimaryButton
            label={t.activateNowBtn}
            onPress={handleEnablePush}
            loading={busyPush}
            tone="teal"
            isRtl={isRtl}
          />
        )}

        {pushStatus?.androidExpoGoLocalOnly ? (
          <View style={styles.noteAmberBox}>
            <Text style={[styles.noteAmberText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.backgroundNotifsAndroidExpoGoNote}
            </Text>
          </View>
        ) : null}

        {pushStatus?.errorMessage ? (
          <View style={styles.noteAmberBox}>
            <Text style={[styles.noteAmberText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {pushStatus.errorMessage}
            </Text>
          </View>
        ) : null}

        <OutlineButton
          label={busyTest ? t.saving : t.sendTestNotifBtn}
          onPress={handleTestPush}
          disabled={busyTest}
          tone="default"
          isRtl={isRtl}
        />

        {pushFeedback ? (
          <Text
            style={[
              styles.feedbackText,
              {
                color: pushFeedback.ok ? colors.greenDark : colors.redDark,
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {pushFeedback.msg}
          </Text>
        ) : null}
      </View>

      {/* Push Server URL Card */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Server size={18} color={colors.accent} />
          <Text style={styles.cardTitle}>{t.serverUrlLabel}</Text>
        </View>
        <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
          {t.serverUrlHint}
        </Text>
        <FieldLabel text="URL" isRtl={false} />
        <AppTextInput
          value={serverUrl}
          onChangeText={setServerUrl}
          forceLtr
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://..."
        />
        <OutlineButton
          label={t.saveServerUrlBtn}
          onPress={handleSaveServerUrl}
          tone="teal"
          isRtl={isRtl}
        />
        {serverSavedMsg ? (
          <Text
            style={[
              styles.feedbackText,
              { color: colors.accent, textAlign: isRtl ? 'right' : 'left' },
            ]}
          >
            {serverSavedMsg}
          </Text>
        ) : null}
      </View>

      {/* Expo Info + Sign Out */}
      <View style={styles.card}>
        <View style={[styles.cardHead, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Smartphone size={18} color={colors.inkSecondary} />
          <Text style={[styles.mutedText, { flex: 1, textAlign: isRtl ? 'right' : 'left' }]}>
            {t.expoPlatformNote}
          </Text>
        </View>
        {(() => {
          const env = getPushEnvironmentInfo();
          return (
            <>
              <Text style={[styles.accountLine, { textAlign: isRtl ? 'right' : 'left' }]}>
                {t.runtimeModeLabel}: {env.isStandalone ? t.runtimeStandalone : t.runtimeExpoGo} (v{env.appVersion})
              </Text>
              {env.projectId ? (
                <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {t.easProjectIdLabel}: {env.projectId}
                </Text>
              ) : null}
            </>
          );
        })()}
        <Text style={[styles.accountLine, { textAlign: isRtl ? 'right' : 'left' }]}>
          {staffUser.name} · {staffUser.email}
        </Text>
        <PrimaryButton
          label={t.signOut}
          onPress={() => void onSignOut()}
          tone="danger"
          icon={<LogOut size={16} color={colors.white} />}
          isRtl={isRtl}
        />
      </View>

      <ConfirmSheet
        visible={confirmCleanStartOpen}
        title={t.cleanStartTitle}
        message={t.confirmCleanStartMsg}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={wipeBusy}
        isRtl={isRtl}
        onCancel={() => setConfirmCleanStartOpen(false)}
        onConfirm={async () => {
          setWipeBusy(true);
          try {
            await wipeOperationalDataKeepProperties(staffUser);
            setConfirmCleanStartOpen(false);
            setWipeNotice(t.cleanStartSuccess);
          } finally {
            setWipeBusy(false);
          }
        }}
      />
    </View>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: {
      gap: 14,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 16,
      gap: 12,
    },
    cardHead: {
      alignItems: 'center',
      gap: 8,
    },
    cardTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: c.ink,
    },
    mutedText: {
      fontSize: 12,
      lineHeight: 19,
      color: c.inkMuted,
    },
    statusOkBox: {
      backgroundColor: c.greenBg,
      borderWidth: 1,
      borderColor: c.greenBorder,
      borderRadius: 12,
      padding: 12,
    },
    statusOkText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.greenDark,
    },
    noteAmberBox: {
      backgroundColor: c.amberBg,
      borderWidth: 1,
      borderColor: c.amberBorder,
      borderRadius: 12,
      padding: 12,
    },
    noteAmberText: {
      fontSize: 11,
      lineHeight: 18,
      color: c.amberDark,
    },
    feedbackText: {
      fontSize: 12,
      fontWeight: '700',
    },
    accountLine: {
      fontSize: 12,
      fontWeight: '600',
      color: c.inkSecondary,
    },
  });
