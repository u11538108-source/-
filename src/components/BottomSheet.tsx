import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  compactOnMobile?: boolean;
  children: React.ReactNode;
}

let openSheetCount = 0;

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  compactOnMobile = false,
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    openSheetCount += 1;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openSheetCount = Math.max(0, openSheetCount - 1);
      if (openSheetCount === 0) {
        document.body.style.overflow = '';
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] md:items-center md:p-4 dark:bg-black/65"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={
          compactOnMobile
            ? 'flex max-h-[90%] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_12px_32px_-4px_rgba(15,23,42,0.16)] md:max-w-lg md:rounded-2xl dark:border dark:border-[#1E293B] dark:bg-[#111827]'
            : 'flex h-full max-h-full w-full flex-col overflow-hidden rounded-none bg-white shadow-[0_12px_32px_-4px_rgba(15,23,42,0.16)] md:h-auto md:max-h-[90dvh] md:max-w-xl md:rounded-2xl dark:border dark:border-[#1E293B] dark:bg-[#111827]'
        }
      >
        {/* Mobile grab handle (compact dialogs only) */}
        {compactOnMobile && (
          <div className="flex shrink-0 justify-center pt-3 pb-1 md:hidden">
            <div className="h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155]" />
          </div>
        )}

        {/* Header */}
        <div
          className={`flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 sm:px-5 dark:border-[#1E293B] ${
            compactOnMobile ? '' : 'pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3.5'
          }`}
        >
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-bold text-[#0F172A] sm:text-lg dark:text-[#F1F5F9]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            aria-label="إغلاق النافذة"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="touch-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5">
          {children}
        </div>
      </div>
    </div>
  );
};
