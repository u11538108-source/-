import React, { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { TRANSLATIONS } from '../i18n/translations';
import { Language } from '../types/apartments';
import { BottomSheet } from './BottomSheet';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
  lang?: Language;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  lang = 'ar',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const t = TRANSLATIONS[lang];

  if (isInstalled && variant === 'header') {
    return null;
  }

  const handleTrigger = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleTrigger}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] transition-colors hover:border-[#0D9488] hover:text-[#0D9488] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488] sm:min-h-[44px] sm:px-3.5 sm:text-xs dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
          aria-label={t.mobileInstallTitle}
        >
          <Download className="h-4 w-4 shrink-0 text-[#0D9488]" />
          <span className="hidden sm:inline">
            {isInstallable
              ? lang === 'ar'
                ? 'تثبيت'
                : 'Install'
              : isIOS
                ? lang === 'ar'
                  ? 'آيفون'
                  : 'iOS'
                : lang === 'ar'
                  ? 'تطبيق'
                  : 'App'}
          </span>
        </button>
      ) : (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.05),0_1px_4px_-1px_rgba(15,23,42,0.03)] dark:border-[#1E293B] dark:bg-[#111827]">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {t.mobileInstallTitle}
              </h3>
              <p className="text-sm leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                {isInstalled
                  ? lang === 'ar'
                    ? 'التطبيق مثبت ويعمل حالياً بوضع الشاشة الكاملة دون شريط المتصفح.'
                    : 'App is installed and running in standalone full-screen mode.'
                  : t.mobileInstallNote}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488]">
              <Smartphone className="h-5 w-5" />
            </div>
          </div>

          {!isInstalled && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleTrigger}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-white transition-transform hover:bg-[#1E293B] active:scale-[0.98] dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
              >
                <Download className="h-4 w-4" />
                <span>
                  {isInstallable
                    ? lang === 'ar'
                      ? 'تثبيت الآن مباشرة'
                      : 'Install App Now'
                    : lang === 'ar'
                      ? 'طريقة التثبيت على الآيفون والأندرويد'
                      : 'iPhone & Android Install Guide'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      <BottomSheet
        isOpen={showGuide}
        onClose={() => setShowGuide(false)}
        title={t.mobileInstallTitle}
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
            {t.mobileInstallNote}
          </p>

          <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-[#334155] dark:bg-[#0F172A]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              <Share className="h-4 w-4 text-[#0D9488]" />
              <span>{lang === 'ar' ? 'أجهزة الآيفون والآيباد (Safari)' : 'iPhone & iPad (Safari)'}</span>
            </div>
            <p className="text-sm leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
              {t.iosInstallSteps}
            </p>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-[#334155] dark:bg-[#0F172A]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              <MoreVertical className="h-4 w-4 text-[#0D9488]" />
              <span>{lang === 'ar' ? 'أجهزة الأندرويد (Chrome)' : 'Android (Chrome)'}</span>
            </div>
            <p className="text-sm leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
              {t.androidInstallSteps}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="min-h-[48px] w-full rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B] dark:bg-[#0D9488]"
          >
            {t.close}
          </button>
        </div>
      </BottomSheet>
    </>
  );
};

export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'ar' }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] start-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-xs font-semibold text-[#B45309] shadow-lg md:bottom-6 md:start-4"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[#F59E0B]" />
      <span>
        {lang === 'ar'
          ? 'وضع عدم الاتصال — ستتم المزامنة فور عودة الشبكة'
          : 'Offline mode — changes sync when reconnected'}
      </span>
    </div>
  );
};
