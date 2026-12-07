import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Globe,
  LogOut,
  Moon,
  Send,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { isInternalStaffEmail } from '../firebase';
import { TRANSLATIONS } from '../i18n/translations';
import { wipeOperationalDataKeepProperties } from '../services/firestoreActions';
import { Language, StaffUser, TimeFormat } from '../types/apartments';
import {
  checkServerPushStatus,
  getPushEnvironmentStatus,
  PushEnvironmentStatus,
  sendTestPushNotification,
  subscribeDeviceToPush,
} from '../utils/pushNotifications';
import { BottomSheet } from './BottomSheet';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  timeFormat: TimeFormat;
  onChangeTimeFormat: (fmt: TimeFormat) => void;
  theme?: 'light' | 'dark';
  onChangeTheme?: (theme: 'light' | 'dark') => void;
  staffUser: StaffUser;
  onSignOut: () => void;
  pushSubscribed?: boolean;
  onPushSubscribedChange?: (subscribed: boolean) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  onChangeLang,
  timeFormat,
  onChangeTimeFormat,
  theme = 'light',
  onChangeTheme,
  staffUser,
  onSignOut,
  pushSubscribed: pushSubscribedProp,
  onPushSubscribedChange,
}) => {
  const t = TRANSLATIONS[lang];
  const [envStatus, setEnvStatus] = useState<PushEnvironmentStatus>(() =>
    getPushEnvironmentStatus()
  );
  const [localSubscribed, setLocalSubscribed] = useState(false);
  const [deviceCount, setDeviceCount] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [confirmCleanStartOpen, setConfirmCleanStartOpen] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);

  const isSubscribed = pushSubscribedProp ?? localSubscribed;

  useEffect(() => {
    setEnvStatus(getPushEnvironmentStatus());
    checkServerPushStatus()
      .then((status) => {
        setLocalSubscribed(status.registered);
        setDeviceCount(status.deviceCount);
        onPushSubscribedChange?.(status.registered);
      })
      .catch(() => undefined);
  }, [onPushSubscribedChange]);

  const handleEnablePush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await subscribeDeviceToPush(staffUser, lang);
      const nextEnv = getPushEnvironmentStatus();
      setEnvStatus(nextEnv);
      setLocalSubscribed(res.subscribed);
      if (typeof res.deviceCount === 'number') {
        setDeviceCount(res.deviceCount);
      }
      onPushSubscribedChange?.(res.subscribed);
      if (res.subscribed) {
        setFeedback({ ok: true, msg: t.backgroundNotifsEnabled });
      } else if (res.reason === 'ios_install_required') {
        setFeedback({ ok: false, msg: t.backgroundNotifsIosGuide });
      } else if (res.permission === 'denied') {
        setFeedback({ ok: false, msg: t.backgroundNotifsBlocked });
      } else if (res.errorMessage) {
        setFeedback({ ok: false, msg: `${t.testNotifFailed} (${res.errorMessage})` });
      } else {
        setFeedback({ ok: false, msg: t.testNotifFailed });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setFeedback({ ok: false, msg: msg ? `${t.testNotifFailed} (${msg})` : t.testNotifFailed });
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTestBusy(true);
    setFeedback(null);
    try {
      const ok = await sendTestPushNotification(lang);
      setFeedback({
        ok,
        msg: ok ? t.testNotifSent : t.testNotifFailed,
      });
    } catch {
      setFeedback({ ok: false, msg: t.testNotifFailed });
    } finally {
      setTestBusy(false);
    }
  };

  const handleConfirmCleanStart = async () => {
    setWipeBusy(true);
    setFeedback(null);
    try {
      await wipeOperationalDataKeepProperties(staffUser);
      setConfirmCleanStartOpen(false);
      setFeedback({ ok: true, msg: t.cleanStartSuccess });
    } catch {
      setConfirmCleanStartOpen(false);
      setFeedback({
        ok: false,
        msg: lang === 'ar' ? 'تعذر مسح البيانات' : 'Failed to clear data',
      });
    } finally {
      setWipeBusy(false);
    }
  };

  const accountDisplay =
    isInternalStaffEmail(staffUser.email) && staffUser.username
      ? staffUser.username
      : staffUser.email;

  return (
    <div className="space-y-5">
      {/* Account Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {staffUser.name}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-md bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#047857] dark:bg-[#064E3B]/60 dark:text-[#6EE7B7]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{staffUser.role === 'manager' ? t.managerRole : t.workerRole}</span>
            </span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{accountDisplay}</p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
        >
          <LogOut className="h-4 w-4" />
          <span>{t.signOut}</span>
        </button>
      </div>

      {/* Theme Switcher (Light / Dark) */}
      {onChangeTheme && (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E293B] dark:bg-[#111827]">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {theme === 'dark' ? (
              <Moon className="h-4 w-4 text-[#0D9488]" />
            ) : (
              <Sun className="h-4 w-4 text-[#D97706]" />
            )}
            <span>{t.themeLabel}</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
                theme === 'light'
                  ? 'border-[#0F172A] bg-[#0F172A] text-white'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
              }`}
            >
              <Sun className="h-4 w-4" />
              <span>{t.lightThemeOption}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
                theme === 'dark'
                  ? 'border-[#0D9488] bg-[#0D9488] text-white'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
              }`}
            >
              <Moon className="h-4 w-4" />
              <span>{t.darkThemeOption}</span>
            </button>
          </div>
        </div>
      )}

      {/* Background & Closed-App Push Notifications */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3.5 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isSubscribed && envStatus.permission === 'granted'
                  ? 'bg-[#ECFDF5] text-[#047857] dark:bg-[#064E3B] dark:text-[#6EE7B7]'
                  : 'bg-[#F0FDFA] text-[#0D9488] dark:bg-[#134E4A] dark:text-[#5EEAD4]'
              }`}
            >
              {isSubscribed && envStatus.permission === 'granted' ? (
                <BellRing className="h-5 w-5" />
              ) : (
                <Bell className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                {isSubscribed && envStatus.permission === 'granted'
                  ? t.backgroundNotifsEnabled
                  : t.enableBackgroundNotifs}
              </h3>
              <p className="text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                {t.backgroundNotifsDesc}
              </p>
              {isSubscribed && deviceCount > 0 && (
                <p className="text-[11px] font-bold text-[#047857] tabular-nums dark:text-[#34D399]">
                  {lang === 'ar'
                    ? `هذا الجهاز مربوط بالسحابة (الأجهزة المفعّلة لهذا الحساب: ${deviceCount})`
                    : `This device is linked (Active devices on this account: ${deviceCount})`}
                </p>
              )}
            </div>
          </div>
        </div>

        {envStatus.needsIOSInstall && (
          <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-medium text-[#92400E] dark:border-[#92400E] dark:bg-[#451A03]/50 dark:text-[#FDE68A]">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t.backgroundNotifsIosGuide}</span>
          </div>
        )}

        {envStatus.permission === 'denied' && (
          <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/50 dark:text-[#FCA5A5]">
            {t.backgroundNotifsBlocked}
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border p-3 text-xs font-bold ${
              feedback.ok
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]'
                : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/50 dark:text-[#FCA5A5]'
            }`}
          >
            {feedback.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <span>{feedback.msg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {(!isSubscribed || envStatus.permission !== 'granted') &&
            !envStatus.needsIOSInstall &&
            envStatus.hasNotificationAPI && (
              <button
                type="button"
                disabled={busy}
                onClick={handleEnablePush}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white transition-colors hover:bg-[#0F766E] disabled:opacity-50"
              >
                <Bell className="h-4 w-4" />
                <span>{busy ? t.saving : t.activateNowBtn}</span>
              </button>
            )}

          {isSubscribed && envStatus.permission === 'granted' && (
            <>
              <button
                type="button"
                disabled={testBusy}
                onClick={handleSendTest}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#0D9488] bg-[#F0FDFA] px-4 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] disabled:opacity-50 dark:bg-[#134E4A]/50 dark:text-[#5EEAD4]"
              >
                <Send className="h-4 w-4" />
                <span>{testBusy ? t.saving : t.sendTestNotifBtn}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleEnablePush}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-semibold text-[#475569] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
              >
                <span>{lang === 'ar' ? 'تحديث الربط' : 'Refresh Link'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Language Switcher */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
          <Globe className="h-4 w-4 text-[#0D9488]" />
          <span>{t.languageSettingLabel}</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onChangeLang('ar')}
            className={`min-h-[46px] rounded-xl border text-xs font-bold transition-colors ${
              lang === 'ar'
                ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
            }`}
          >
            {t.arabicOption} (RTL)
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('en')}
            className={`min-h-[46px] rounded-xl border text-xs font-bold transition-colors ${
              lang === 'en'
                ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
            }`}
          >
            {t.englishOption} (LTR)
          </button>
        </div>
      </div>

      {/* Time Format (12h / 24h) */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
          <Clock className="h-4 w-4 text-[#0D9488]" />
          <span>{t.timeFormatLabel}</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onChangeTimeFormat('12h')}
            className={`min-h-[46px] rounded-xl border text-xs font-bold transition-colors ${
              timeFormat === '12h'
                ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
            }`}
          >
            {t.time12h}
          </button>
          <button
            type="button"
            onClick={() => onChangeTimeFormat('24h')}
            className={`min-h-[46px] rounded-xl border text-xs font-bold transition-colors ${
              timeFormat === '24h'
                ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
            }`}
          >
            {t.time24h}
          </button>
        </div>
      </div>

      {/* Manager Clean-Start Card */}
      {staffUser.role === 'manager' && (
        <div className="rounded-2xl border border-[#FCA5A5] bg-white p-5 space-y-3 dark:border-[#7F1D1D] dark:bg-[#111827]">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
              {t.cleanStartTitle}
            </h3>
            <p className="text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              {t.cleanStartBannerDesc}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmCleanStartOpen(true)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
          >
            <Trash2 className="h-4 w-4" />
            <span>{t.cleanStartBtn}</span>
          </button>
        </div>
      )}

      {/* Mobile PWA Install Card */}
      <PWAInstallButton variant="card" lang={lang} />

      {/* Clean Start Confirmation Modal */}
      <BottomSheet
        isOpen={confirmCleanStartOpen}
        onClose={() => setConfirmCleanStartOpen(false)}
        title={t.cleanStartTitle}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            {t.confirmCleanStartMsg}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={wipeBusy}
              onClick={handleConfirmCleanStart}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white disabled:opacity-50"
            >
              {wipeBusy ? t.saving : t.cleanStartBtn}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCleanStartOpen(false)}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:text-[#F1F5F9]"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
