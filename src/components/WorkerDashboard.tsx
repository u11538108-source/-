import React, { useMemo, useState } from 'react';
import { Building2, CheckCircle2, Clock, Eye, Sparkles } from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import { markApartmentCleaned } from '../services/firestoreActions';
import {
  Apartment,
  Language,
  Place,
  StaffUser,
  TimeFormat,
} from '../types/apartments';
import { formatRiyadhDateTime } from '../utils/riyadhTime';

interface WorkerDashboardProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  places: Place[];
  apartments: Apartment[];
}

export const WorkerDashboard: React.FC<WorkerDashboardProps> = ({
  lang,
  timeFormat,
  actor,
  places,
  apartments,
}) => {
  const t = TRANSLATIONS[lang];
  const [busyAptId, setBusyAptId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const cleaningApartments = useMemo(
    () =>
      apartments
        .filter((a) => a.status === 'cleaning')
        .sort((a, b) =>
          (a.cleaningRequiredAt || '').localeCompare(b.cleaningRequiredAt || '')
        ),
    [apartments]
  );

  const scopeSummary = useMemo(() => {
    const scope = actor.accessScope || 'all';
    if (scope === 'all') return t.allApartmentsAccessBadge;
    if (scope === 'places') {
      const ids = actor.assignedPlaceIds || [];
      const names = places.filter((p) => ids.includes(p.id)).map((p) => p.name);
      return names.length > 0 ? names.join('، ') : `${ids.length}`;
    }
    const count = (actor.assignedApartmentIds || []).length;
    return lang === 'ar' ? `${count} شقق محددة` : `${count} selected units`;
  }, [actor, places, t, lang]);

  const groupedAssignedApartments = useMemo(() => {
    const map = new Map<string, { placeName: string; items: Apartment[] }>();
    for (const apt of apartments) {
      const entry = map.get(apt.placeId) || { placeName: apt.placeName, items: [] };
      entry.items.push(apt);
      map.set(apt.placeId, entry);
    }
    return Array.from(map.entries()).map(([placeId, val]) => ({
      placeId,
      placeName: val.placeName,
      items: val.items.sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [apartments]);

  const handleMarkCleaned = async (apt: Apartment) => {
    setBusyAptId(apt.id);
    setFeedback(null);
    try {
      await markApartmentCleaned(actor, apt);
      setFeedback(`${t.cleaningDoneSuccess}: ${apt.placeName} · ${apt.name}`);
    } finally {
      setBusyAptId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Assigned Scope Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex items-center gap-2 text-[#475569] dark:text-[#CBD5E1]">
          <Eye className="h-4 w-4 text-[#0D9488]" />
          <span>
            {t.assignedScopeLabel}:{' '}
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{scopeSummary}</strong>
          </span>
        </div>
        <span className="rounded-lg bg-[#F1F5F9] px-2.5 py-1 font-bold text-[#0F172A] tabular-nums dark:bg-[#1E293B] dark:text-[#F1F5F9]">
          {t.assignedUnitsCountLabel}: {apartments.length}
        </span>
      </div>

      <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 dark:border-[#92400E] dark:bg-[#451A03]/45">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#92400E] dark:text-[#FDE68A]">
              {t.cleaningQueueTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#B45309] dark:text-[#FCD34D]">
              {t.cleaningQueueDesc}
            </p>
          </div>
          <span className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-white px-3 text-base font-bold text-[#B45309] shadow-xs tabular-nums dark:bg-[#111827] dark:text-[#FBBF24]">
            {cleaningApartments.length}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs font-bold text-[#047857] dark:border-[#047857] dark:bg-[#064E3B]/50 dark:text-[#6EE7B7]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {cleaningApartments.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center space-y-2 dark:border-[#334155] dark:bg-[#111827]">
          <Sparkles className="mx-auto h-9 w-9 text-[#10B981]" />
          <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            {t.noCleaningTasks}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {cleaningApartments.map((apt) => (
            <div
              key={apt.id}
              className="flex flex-col justify-between rounded-2xl border border-[#FDE68A] bg-white p-4 shadow-xs space-y-4 dark:border-[#92400E] dark:bg-[#111827]"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">
                      <Building2 className="h-3.5 w-3.5" />
                      <span>{apt.placeName}</span>
                    </p>
                    <h3 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {apt.name}
                    </h3>
                  </div>
                  <span className="rounded-md border border-[#FCD34D] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-bold text-[#B45309] dark:border-[#92400E] dark:bg-[#451A03] dark:text-[#FCD34D]">
                    {t.taskStatusNeedsCleaning}
                  </span>
                </div>

                {apt.cleaningRequiredAt && (
                  <div className="flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569] tabular-nums dark:bg-[#0F172A] dark:text-[#CBD5E1]">
                    <Clock className="h-4 w-4 text-[#F59E0B]" />
                    <span>
                      {t.cleaningRequiredSince}:{' '}
                      <strong>
                        {formatRiyadhDateTime(apt.cleaningRequiredAt, lang, timeFormat)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busyAptId === apt.id}
                onClick={() => handleMarkCleaned(apt)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#059669] px-4 text-sm font-bold text-white transition-colors hover:bg-[#047857] disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>{busyAptId === apt.id ? t.saving : t.finishCleaningBtn}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Assigned Units Operational Overview (Zero PII / Zero Prices) */}
      {groupedAssignedApartments.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
            {t.assignedUnitsCountLabel}
          </h3>
          {groupedAssignedApartments.map((group) => (
            <div
              key={group.placeId}
              className="rounded-2xl border border-[#E2E8F0] bg-white p-4 space-y-3 dark:border-[#1E293B] dark:bg-[#111827]"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                <Building2 className="h-4 w-4 text-[#0D9488]" />
                <span>{group.placeName}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((apt) => {
                  const statusColor =
                    apt.status === 'cleaning'
                      ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#92400E] dark:bg-[#451A03] dark:text-[#FCD34D]'
                      : apt.status === 'reserved'
                        ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#450A0A] dark:text-[#FCA5A5]'
                        : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#047857] dark:bg-[#064E3B] dark:text-[#6EE7B7]';
                  const statusLabel =
                    apt.status === 'cleaning'
                      ? t.statusCleaning
                      : apt.status === 'reserved'
                        ? t.statusReserved
                        : t.statusAvailable;
                  return (
                    <div
                      key={apt.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2.5 text-xs dark:border-[#1E293B] dark:bg-[#0F172A]"
                    >
                      <span className="truncate font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                        {apt.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusColor}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
