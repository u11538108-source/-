import React, { useState } from 'react';
import {
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { Building2, ExternalLink, Eye, EyeOff, Globe, Lock, ShieldCheck } from 'lucide-react';
import { auth, usernameToAuthEmail } from '../firebase';
import { TRANSLATIONS } from '../i18n/translations';
import { Language } from '../types/apartments';

interface AuthGateProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  authError: string | null;
  onClearAuthError: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  lang,
  onChangeLang,
  authError,
  onClearAuthError,
}) => {
  const t = TRANSLATIONS[lang];
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [needsConsoleEnable, setNeedsConsoleEnable] = useState(false);

  const displayError = authError || localError;

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setNeedsConsoleEnable(false);
    onClearAuthError();
    const cleanInput = email.trim().toLowerCase();
    if (!cleanInput || !password) return;
    setLoading(true);
    try {
      const authEmail = cleanInput.includes('@') ? cleanInput : usernameToAuthEmail(cleanInput);
      await signInWithEmailAndPassword(auth, authEmail, password);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setNeedsConsoleEnable(true);
        setLocalError(t.authErrNotAllowed);
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        setLocalError(t.authErrInvalid);
      } else {
        setLocalError(t.authErrGeneric);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLocalError(null);
    onClearAuthError();
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setLocalError(
          lang === 'ar'
            ? 'المتصفح حظر نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة أو فتح التطبيق مباشرة في المتصفح.'
            : 'Popup was blocked by the browser. Please allow popups or open directly in browser.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLocalError(null);
      } else {
        setLocalError(t.authErrGeneric);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setLocalError(null);
    setResetMessage(null);
    onClearAuthError();
    const cleanInput = email.trim().toLowerCase();
    if (!cleanInput || !cleanInput.includes('@')) {
      setLocalError(t.resetPasswordNeedEmail);
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanInput);
      setResetMessage(t.resetPasswordSent);
    } catch {
      setLocalError(t.resetPasswordErr);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="flex min-h-dvh w-full flex-col bg-[#F8FAFC] px-4 py-6 dark:bg-[#090D16]"
    >
      <div className="my-auto mx-auto w-full max-w-md space-y-5">
        {/* Language Switcher at top */}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onChangeLang(lang === 'ar' ? 'en' : 'ar')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:border-[#0D9488] dark:border-[#1E293B] dark:bg-[#111827] dark:text-[#F1F5F9]"
          >
            <Globe className="h-4 w-4 text-[#0D9488]" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>

        {/* Main Card */}
        <div className="rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-[0_12px_32px_-4px_rgba(15,23,42,0.08)] sm:p-8 dark:border-[#1E293B] dark:bg-[#111827]">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F172A] text-white dark:bg-[#0D9488]">
              <Building2 className="h-7 w-7 text-[#86F2E4] dark:text-white" />
            </div>
            <h1 className="mt-4 text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {t.appName}
            </h1>
            <p className="mt-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              {t.appTagline}
            </p>

            <div className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-[11px] font-semibold text-[#047857] dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t.closedSystemBadge}</span>
            </div>
          </div>

          <div className="mt-6 border-t border-[#F1F5F9] pt-5 dark:border-[#1E293B]">
            <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              {t.loginTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              {t.loginSubtitle}
            </p>

            {displayError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-medium leading-relaxed text-[#B91C1C] space-y-2 dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
              >
                <p>{displayError}</p>
                {needsConsoleEnable && (
                  <a
                    href="https://console.firebase.google.com/project/winged-copilot-lpd8p/authentication/providers"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E293B]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#86F2E4]" />
                    <span>
                      {lang === 'ar'
                        ? 'فتح إعدادات المصادقة في Firebase Console'
                        : 'Open Firebase Console Sign-in Providers'}
                    </span>
                  </a>
                )}
              </div>
            )}

            <form onSubmit={handleEmailLogin} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]"
                >
                  {t.emailLabel}
                </label>
                <input
                  id="login-email"
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  dir="ltr"
                  maxLength={160}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.usernamePlaceholder}
                  className="h-[50px] w-full rounded-xl border-[1.5px] border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-left text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]"
                >
                  {t.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    dir="ltr"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-[50px] w-full rounded-xl border-[1.5px] border-[#E2E8F0] bg-[#F8FAFC] pl-3.5 pr-11 text-left text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-2 flex items-center justify-center px-2 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B] disabled:opacity-60 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
              >
                <Lock className="h-4 w-4" />
                <span>{loading ? t.signingIn : t.signInBtn}</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={handleResetPassword}
                className="w-full py-1.5 text-center text-xs font-semibold text-[#0D9488] hover:underline disabled:opacity-60"
              >
                {t.resetPasswordBtn}
              </button>

              {resetMessage && (
                <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs font-medium leading-relaxed text-[#047857] dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]">
                  {resetMessage}
                </div>
              )}
            </form>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#1E293B]" />
              <span className="text-xs font-medium text-[#94A3B8]">{t.orDivider}</span>
              <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#1E293B]" />
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
            >
              <span>{t.googleSignInBtn}</span>
            </button>
          </div>
        </div>

        <p className="text-center text-[11px] text-[#94A3B8]">{t.pwaPlatformNote}</p>
      </div>
    </div>
  );
};
