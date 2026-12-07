import React, { useMemo, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  Power,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { auth, isInternalStaffEmail } from '../firebase';
import { TRANSLATIONS } from '../i18n/translations';
import {
  createWorkerUser,
  deleteWorkerDoc,
  toggleWorkerActive,
  updateStaffMember,
} from '../services/firestoreActions';
import {
  Apartment,
  Language,
  OperationLog,
  Place,
  StaffRole,
  StaffUser,
  TimeFormat,
  WorkerAccessScope,
} from '../types/apartments';
import { formatRiyadhDateTime } from '../utils/riyadhTime';
import { BottomSheet } from './BottomSheet';

interface StaffAndLogsViewProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  staffUsers: StaffUser[];
  operationLogs: OperationLog[];
  places: Place[];
  apartments: Apartment[];
}

export const StaffAndLogsView: React.FC<StaffAndLogsViewProps> = ({
  lang,
  timeFormat,
  actor,
  staffUsers,
  operationLogs,
  places,
  apartments,
}) => {
  const t = TRANSLATIONS[lang];
  const [subTab, setSubTab] = useState<'staff' | 'logs'>('staff');

  // Create Staff Account form (email + password, Manager or Worker)
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<StaffRole>('worker');
  const [accessScope, setAccessScope] = useState<WorkerAccessScope>('all');
  const [assignedPlaceIds, setAssignedPlaceIds] = useState<string[]>([]);
  const [assignedApartmentIds, setAssignedApartmentIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsConsoleEnable, setNeedsConsoleEnable] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    password: string;
    role: StaffRole;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<StaffUser | null>(null);
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffRole, setEditStaffRole] = useState<StaffRole>('worker');
  const [editAccessScope, setEditAccessScope] = useState<WorkerAccessScope>('all');
  const [editPlaceIds, setEditPlaceIds] = useState<string[]>([]);
  const [editAptIds, setEditAptIds] = useState<string[]>([]);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);

  const [logSearch, setLogSearch] = useState('');

  const handleGeneratePassword = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let generated = '';
    for (let i = 0; i < 8; i++) {
      generated += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setPassword(generated);
    setShowPassword(true);
  };

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return;
    const text =
      lang === 'ar'
        ? `الاسم: ${createdCredentials.name}\nالبريد الإلكتروني: ${createdCredentials.email}\nكلمة المرور: ${createdCredentials.password}`
        : `Name: ${createdCredentials.name}\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNeedsConsoleEnable(false);
    setCreatedCredentials(null);
    setCopiedCreds(false);

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (name.trim().length < 1) {
      setErrorMsg(lang === 'ar' ? 'يرجى إدخال الاسم الكامل' : 'Please enter full name');
      return;
    }
    if (!emailRegex.test(cleanEmail)) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال بريد إلكتروني صحيح (مثال: worker@example.com)'
          : 'Please enter a valid email address (e.g. worker@example.com)'
      );
      return;
    }
    if (password.length < 6) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال كلمة مرور لا تقل عن 6 أحرف'
          : 'Please enter a password of at least 6 characters'
      );
      return;
    }
    if (
      role === 'worker' &&
      ((accessScope === 'places' && assignedPlaceIds.length === 0) ||
        (accessScope === 'apartments' && assignedApartmentIds.length === 0))
    ) {
      setErrorMsg(t.noScopeSelectedErr);
      return;
    }

    setBusy(true);
    try {
      await createWorkerUser(actor, name, cleanEmail, password, role, {
        accessScope: role === 'manager' ? 'all' : accessScope,
        assignedPlaceIds,
        assignedApartmentIds,
      });
      setCreatedCredentials({
        name: name.trim(),
        email: cleanEmail,
        password,
        role,
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('worker');
      setAccessScope('all');
      setAssignedPlaceIds([]);
      setAssignedApartmentIds([]);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setNeedsConsoleEnable(true);
        setErrorMsg(t.authErrNotAllowed);
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg(
          lang === 'ar'
            ? 'هذا البريد الإلكتروني مسجل مسبقاً في النظام.'
            : 'This email is already registered.'
        );
      } else if (code === 'auth/invalid-email') {
        setErrorMsg(
          lang === 'ar'
            ? 'صيغة البريد الإلكتروني غير صحيحة.'
            : 'Invalid email address format.'
        );
      } else if (code === 'auth/weak-password') {
        setErrorMsg(
          lang === 'ar'
            ? 'كلمة المرور ضعيفة، يجب أن لا تقل عن 6 أحرف.'
            : 'Password is too weak (must be at least 6 characters).'
        );
      } else {
        setErrorMsg(
          lang === 'ar'
            ? 'تعذر إنشاء الحساب. تحقق من البريد الإلكتروني وكلمة المرور.'
            : 'Failed to create account. Please verify email and password.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const sortedStaff = useMemo(
    () =>
      [...staffUsers].sort((a, b) => {
        if (a.role !== b.role) return a.role === 'manager' ? -1 : 1;
        return a.name.localeCompare(b.name);
      }),
    [staffUsers]
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return operationLogs.filter((log) => {
      if (!q) return true;
      const hay =
        `${log.actionType} ${log.actorName} ${log.placeName || ''} ${log.apartmentName || ''} ${log.details}`.toLowerCase();
      return hay.includes(q);
    });
  }, [operationLogs, logSearch]);

  const displayAccountHandle = (u: StaffUser): string => {
    if (isInternalStaffEmail(u.email) && u.username) return u.username;
    return u.email;
  };

  const describeWorkerScope = (u: StaffUser): string => {
    if (u.role === 'manager') return t.allApartmentsAccessBadge;
    const scope = u.accessScope || 'all';
    if (scope === 'all') return t.allApartmentsAccessBadge;
    if (scope === 'places') {
      const ids = u.assignedPlaceIds || [];
      const names = places.filter((p) => ids.includes(p.id)).map((p) => p.name);
      if (names.length > 0) return names.join('، ');
      return lang === 'ar' ? `${ids.length} مكان` : `${ids.length} places`;
    }
    const aptCount = (u.assignedApartmentIds || []).length;
    return lang === 'ar' ? `${aptCount} شقق محددة` : `${aptCount} selected units`;
  };

  const renderScopeSelector = (
    currentScope: WorkerAccessScope,
    setCurrentScope: (s: WorkerAccessScope) => void,
    selectedPlaceIds: string[],
    setSelectedPlaceIds: React.Dispatch<React.SetStateAction<string[]>>,
    selectedAptIds: string[],
    setSelectedAptIds: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const togglePlace = (placeId: string) => {
      setSelectedPlaceIds((prev) =>
        prev.includes(placeId) ? prev.filter((id) => id !== placeId) : [...prev, placeId]
      );
    };
    const toggleApt = (aptId: string) => {
      setSelectedAptIds((prev) =>
        prev.includes(aptId) ? prev.filter((id) => id !== aptId) : [...prev, aptId]
      );
    };
    const toggleAllAptsInPlace = (placeId: string) => {
      const placeApts = apartments.filter((a) => a.placeId === placeId).map((a) => a.id);
      const allSelected = placeApts.every((id) => selectedAptIds.includes(id));
      setSelectedAptIds((prev) => {
        if (allSelected) return prev.filter((id) => !placeApts.includes(id));
        return Array.from(new Set([...prev, ...placeApts]));
      });
    };

    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3 dark:border-[#334155] dark:bg-[#0F172A]">
        <p className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
          {t.workerVisibilityLabel}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              { id: 'all', label: t.scopeAll },
              { id: 'places', label: t.scopePlaces },
              { id: 'apartments', label: t.scopeApartments },
            ] as { id: WorkerAccessScope; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCurrentScope(opt.id)}
              className={`min-h-[40px] rounded-lg border px-3 text-xs font-bold transition-colors ${
                currentScope === opt.id
                  ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#0D9488] dark:bg-[#0D9488]'
                  : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#0D9488] dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {currentScope === 'places' && (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
              {t.selectPlacesHint}
            </p>
            {places.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">{t.noPlacesTitle}</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {places.map((p) => {
                  const checked = selectedPlaceIds.includes(p.id);
                  const count = apartments.filter((a) => a.placeId === p.id).length;
                  return (
                    <label
                      key={p.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs transition-colors ${
                        checked
                          ? 'border-[#0D9488] bg-[#ECFDF5] text-[#0F172A] dark:bg-[#064E3B]/45 dark:text-[#F1F5F9]'
                          : 'border-[#E2E8F0] bg-white text-[#475569] dark:border-[#334155] dark:bg-[#111827] dark:text-[#CBD5E1]'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-bold">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlace(p.id)}
                          className="h-4 w-4 accent-[#0D9488]"
                        />
                        <span>{p.name}</span>
                      </span>
                      <span className="text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                        {count} {t.apartmentsCount}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {currentScope === 'apartments' && (
          <div className="space-y-2.5 pt-1 max-h-64 overflow-y-auto">
            <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
              {t.selectApartmentsHint}
            </p>
            {places.map((p) => {
              const pApts = apartments.filter((a) => a.placeId === p.id);
              if (pApts.length === 0) return null;
              const allInPlace = pApts.every((a) => selectedAptIds.includes(a.id));
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 space-y-2 dark:border-[#334155] dark:bg-[#111827]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {p.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleAllAptsInPlace(p.id)}
                      className="text-[11px] font-bold text-[#0D9488] hover:underline"
                    >
                      {allInPlace
                        ? lang === 'ar'
                          ? 'إلغاء الكل'
                          : 'Unselect all'
                        : lang === 'ar'
                          ? 'تحديد الكل'
                          : 'Select all'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {pApts.map((a) => {
                      const checked = selectedAptIds.includes(a.id);
                      return (
                        <label
                          key={a.id}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                            checked
                              ? 'border-[#0D9488] bg-[#ECFDF5] font-bold text-[#0F172A] dark:bg-[#064E3B]/45 dark:text-[#F1F5F9]'
                              : 'border-[#F1F5F9] bg-[#F8FAFC] text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#CBD5E1]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleApt(a.id)}
                            className="h-4 w-4 accent-[#0D9488]"
                          />
                          <span className="truncate">{a.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-2 dark:border-[#1E293B] dark:bg-[#111827]">
        <button
          type="button"
          onClick={() => setSubTab('staff')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-bold transition-colors ${
            subTab === 'staff'
              ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
              : 'text-[#475569] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>{t.staffManagementTab}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-bold transition-colors ${
            subTab === 'logs'
              ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
              : 'text-[#475569] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]'
          }`}
        >
          <History className="h-4 w-4" />
          <span>{t.operationLogTab}</span>
        </button>
      </div>

      {subTab === 'staff' ? (
        <div className="space-y-5">
          {/* Create Manager / Worker Account Card */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-4 dark:border-[#1E293B] dark:bg-[#111827]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488]">
                <UserPlus className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {t.addWorkerTitle}
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  {t.workerRestrictionsNote}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-semibold text-[#B91C1C] space-y-2 dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
              >
                <p>{errorMsg}</p>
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
            {createdCredentials && (
              <div
                role="status"
                className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs text-[#047857] space-y-2 dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {lang === 'ar'
                      ? `تم إنشاء وتفعيل حساب (${createdCredentials.role === 'manager' ? 'الإدارة' : 'العامل'}) بنجاح:`
                      : `${createdCredentials.role === 'manager' ? 'Manager' : 'Worker'} account created & activated:`}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCredentials}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#047857] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#065F46]"
                  >
                    {copiedCreds ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>
                      {copiedCreds
                        ? lang === 'ar'
                          ? 'تم النسخ'
                          : 'Copied'
                        : lang === 'ar'
                          ? 'نسخ البريد وكلمة المرور'
                          : 'Copy Email & Password'}
                    </span>
                  </button>
                </div>
                <div dir="ltr" className="rounded-lg bg-white/80 px-3 py-2 text-left font-mono text-[11px] text-[#0F172A] space-y-0.5 dark:bg-[#0F172A] dark:text-[#F1F5F9]">
                  <div>Email: {createdCredentials.email}</div>
                  <div>Password: {createdCredentials.password}</div>
                </div>
              </div>
            )}

            <form onSubmit={handleCreateAccount} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.workerNameLabel} *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.workerEmailLabel} *
                  </label>
                  <input
                    type="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    dir="ltr"
                    required
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.workerUsernamePlaceholder}
                    className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-left text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                      {t.workerPasswordLabel} *
                    </label>
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="text-[11px] font-bold text-[#0D9488] hover:underline"
                    >
                      {lang === 'ar' ? 'توليد تلقائي' : 'Generate'}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-3 pr-10 text-left text-sm text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-1.5 flex items-center justify-center px-2 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.accountRoleLabel}
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as StaffRole)}
                    className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-bold text-[#0F172A] focus:border-[#0D9488] focus:bg-white focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
                  >
                    <option value="worker">{t.workerRole}</option>
                    <option value="manager">{t.managerRole}</option>
                  </select>
                </div>
              </div>
              {role === 'worker' &&
                renderScopeSelector(
                  accessScope,
                  setAccessScope,
                  assignedPlaceIds,
                  setAssignedPlaceIds,
                  assignedApartmentIds,
                  setAssignedApartmentIds
                )}
              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] text-xs font-bold text-white hover:bg-[#1E293B] disabled:opacity-50 dark:bg-[#0D9488] dark:hover:bg-[#0F766E]"
              >
                <UserPlus className="h-4 w-4 text-[#86F2E4] dark:text-white" />
                <span>{busy ? t.saving : t.createWorkerBtn}</span>
              </button>
            </form>
          </div>

          {/* Staff List */}
          <div className="space-y-3">
            {sortedStaff.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-6 text-center text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]">
                {t.noWorkersYet}
              </div>
            ) : (
              sortedStaff.map((u) => {
                const isSelf = u.uid === actor.uid;
                const isPrimaryOwner = u.email.toLowerCase() === 'dipale220@gmail.com';
                return (
                  <div
                    key={u.uid}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E293B] dark:bg-[#111827]"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                          {u.name}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            u.role === 'manager'
                              ? 'bg-[#0F172A] text-white dark:bg-[#0D9488]'
                              : 'bg-[#F1F5F9] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {u.role === 'manager' ? t.managerRole : t.workerRole}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            u.active
                              ? 'bg-[#ECFDF5] text-[#047857] dark:bg-[#064E3B] dark:text-[#6EE7B7]'
                              : 'bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#450A0A] dark:text-[#FCA5A5]'
                          }`}
                        >
                          {u.active ? t.workerStatusActive : t.workerStatusDisabled}
                        </span>
                        {u.role === 'worker' && (
                          <span className="rounded-md bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-bold text-[#1D4ED8] dark:bg-[#1E3A8A]/50 dark:text-[#93C5FD]">
                            {describeWorkerScope(u)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                        {displayAccountHandle(u)}
                      </p>
                    </div>

                    {!isSelf && !isPrimaryOwner ? (
                      <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStaff(u);
                            setEditStaffName(u.name);
                            setEditStaffRole(u.role);
                            setEditAccessScope(u.accessScope || 'all');
                            setEditPlaceIds(u.assignedPlaceIds || []);
                            setEditAptIds(u.assignedApartmentIds || []);
                            setEditErrorMsg(null);
                            setResetSentMsg(null);
                          }}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                          aria-label={t.edit}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleWorkerActive(actor, u)}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                            u.active
                              ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#92400E] dark:bg-[#451A03] dark:text-[#FCD34D]'
                              : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#047857] dark:bg-[#064E3B] dark:text-[#6EE7B7]'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>{u.active ? t.disableWorkerBtn : t.enableWorkerBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(u)}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] text-[#EF4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
                          aria-label={t.delete}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488]">
                        <ShieldCheck className="h-4 w-4" />
                        <span>{t.managerRole}</span>
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E293B] dark:bg-[#111827]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              <Lock className="h-4 w-4 text-[#0D9488]" />
              <span>{t.operationLogImmutableNote}</span>
            </div>
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث في السجل...' : 'Search logs...'}
              className="h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs text-[#0F172A] sm:w-64 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>

          <div className="space-y-2.5">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl border border-[#E2E8F0] bg-white p-4 space-y-1.5 text-xs dark:border-[#1E293B] dark:bg-[#111827]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-md bg-[#F1F5F9] px-2.5 py-0.5 font-bold text-[#0F172A] dark:bg-[#1E293B] dark:text-[#F1F5F9]">
                    {log.actionType}
                  </span>
                  <span className="text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                    {formatRiyadhDateTime(log.createdAt, lang, timeFormat)}
                  </span>
                </div>
                <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{log.details}</p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  <span>
                    {t.actorLabel}: <strong>{log.actorName}</strong> (
                    {log.actorRole === 'manager' ? t.managerRole : t.workerRole})
                  </span>
                  {log.placeName && (
                    <span>
                      · {log.placeName}
                      {log.apartmentName ? ` / ${log.apartmentName}` : ''}
                    </span>
                  )}
                </div>
                {(log.beforeData || log.afterData) && (
                  <div className="mt-1 grid grid-cols-1 gap-1.5 rounded-xl bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569] sm:grid-cols-2 dark:bg-[#0F172A] dark:text-[#CBD5E1]">
                    {log.beforeData && (
                      <p dir="ltr" className="truncate">
                        {t.beforeLabel}: {log.beforeData}
                      </p>
                    )}
                    {log.afterData && (
                      <p dir="ltr" className="truncate">
                        {t.afterLabel}: {log.afterData}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Staff Sheet */}
      <BottomSheet
        isOpen={Boolean(editingStaff)}
        onClose={() => setEditingStaff(null)}
        title={t.editStaffTitle}
        subtitle={editingStaff?.name}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingStaff || !editStaffName.trim()) return;
            setEditErrorMsg(null);
            if (
              editStaffRole === 'worker' &&
              ((editAccessScope === 'places' && editPlaceIds.length === 0) ||
                (editAccessScope === 'apartments' && editAptIds.length === 0))
            ) {
              setEditErrorMsg(t.noScopeSelectedErr);
              return;
            }
            setBusy(true);
            try {
              await updateStaffMember(actor, editingStaff, {
                name: editStaffName,
                role: editStaffRole,
                accessScope: editStaffRole === 'manager' ? 'all' : editAccessScope,
                assignedPlaceIds: editPlaceIds,
                assignedApartmentIds: editAptIds,
              });
              setEditingStaff(null);
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-4"
        >
          {editErrorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-semibold text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A]/60 dark:text-[#FCA5A5]"
            >
              {editErrorMsg}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.workerNameLabel} *
            </label>
            <input
              type="text"
              required
              value={editStaffName}
              onChange={(e) => setEditStaffName(e.target.value)}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            />
          </div>
          {editingStaff && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                {t.workerEmailLabel}
              </label>
              <input
                type="text"
                readOnly
                dir="ltr"
                value={displayAccountHandle(editingStaff)}
                className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-left text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              {t.accountRoleLabel}
            </label>
            <select
              value={editStaffRole}
              onChange={(e) => setEditStaffRole(e.target.value as StaffRole)}
              className="h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-bold text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <option value="worker">{t.workerRole}</option>
              <option value="manager">{t.managerRole}</option>
            </select>
          </div>
          {editStaffRole === 'worker' &&
            renderScopeSelector(
              editAccessScope,
              setEditAccessScope,
              editPlaceIds,
              setEditPlaceIds,
              editAptIds,
              setEditAptIds
            )}
          {editingStaff && !isInternalStaffEmail(editingStaff.email) && (
            <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#334155] dark:bg-[#0F172A]">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!editingStaff) return;
                  setBusy(true);
                  setResetSentMsg(null);
                  try {
                    await sendPasswordResetEmail(auth, editingStaff.email);
                    setResetSentMsg(
                      lang === 'ar'
                        ? `تم إرسال رابط إعادة تعيين كلمة المرور إلى: ${editingStaff.email}`
                        : `Password reset email sent to: ${editingStaff.email}`
                    );
                  } catch {
                    setResetSentMsg(
                      lang === 'ar'
                        ? 'تعذر إرسال رابط إعادة التعيين. تأكد من صحة البريد الإلكتروني.'
                        : 'Could not send password reset email.'
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#0D9488] bg-white px-3 text-xs font-bold text-[#0D9488] hover:bg-[#ECFDF5] dark:bg-[#111827] dark:text-[#5EEAD4]"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>
                  {lang === 'ar'
                    ? 'إرسال رابط تغيير كلمة المرور لبريد العامل'
                    : 'Send Password Reset Email'}
                </span>
              </button>
              {resetSentMsg && (
                <p className="text-[11px] font-semibold text-[#047857] dark:text-[#6EE7B7]">
                  {resetSentMsg}
                </p>
              )}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-[46px] w-full rounded-xl bg-[#0F172A] text-xs font-bold text-white dark:bg-[#0D9488]"
          >
            {busy ? t.saving : t.save}
          </button>
        </form>
      </BottomSheet>

      {/* Confirm Remove Staff */}
      <BottomSheet
        isOpen={Boolean(confirmRemove)}
        onClose={() => setConfirmRemove(null)}
        title={t.confirmDeleteTitle}
        subtitle={confirmRemove?.name}
        compactOnMobile
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
            {lang === 'ar'
              ? 'هل أنت متأكد من حذف صلاحية وصول هذا الحساب نهائياً؟'
              : 'Remove this account access profile permanently?'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!confirmRemove) return;
                setBusy(true);
                try {
                  await deleteWorkerDoc(actor, confirmRemove);
                  setConfirmRemove(null);
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[46px] flex-1 rounded-xl bg-[#EF4444] text-xs font-bold text-white"
            >
              {t.confirmYesDelete}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(null)}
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
