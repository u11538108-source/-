import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Search,
  Square,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react-native';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { SheetModal } from '../components/SheetModal';
import {
  AppTextInput,
  EmptyCard,
  FieldLabel,
  PrimaryButton,
  SegmentedTabs,
} from '../components/UiPrimitives';
import { TRANSLATIONS } from '../i18n/translations';
import {
  createWorkerUser,
  deleteWorkerDoc,
  toggleWorkerActive,
  updateStaffMember,
} from '../services/firestoreActions';
import { TABULAR_NUMS, ThemeColors, useAppTheme } from '../theme';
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

interface AdminScreenProps {
  lang: Language;
  timeFormat: TimeFormat;
  actor: StaffUser;
  staffList: StaffUser[];
  places: Place[];
  apartments: Apartment[];
  logs: OperationLog[];
}

export const AdminScreen: React.FC<AdminScreenProps> = ({
  lang,
  timeFormat,
  actor,
  staffList,
  places,
  apartments,
  logs,
}) => {
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [subTab, setSubTab] = useState<'staff' | 'logs'>('staff');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [roleInput, setRoleInput] = useState<StaffRole>('worker');
  const [scopeInput, setScopeInput] = useState<WorkerAccessScope>('all');
  const [selectedPlaces, setSelectedPlaces] = useState<string[]>([]);
  const [selectedApts, setSelectedApts] = useState<string[]>([]);
  const [createdNotice, setCreatedNotice] = useState<{
    name: string;
    email: string;
    password: string;
    role: StaffRole;
  } | null>(null);

  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('worker');
  const [editScope, setEditScope] = useState<WorkerAccessScope>('all');
  const [editPlaces, setEditPlaces] = useState<string[]>([]);
  const [editApts, setEditApts] = useState<string[]>([]);

  const [confirmDeleteStaff, setConfirmDeleteStaff] = useState<StaffUser | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < 8; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setPasswordInput(out);
    setShowPass(true);
  };

  const handleCreateStaff = async () => {
    setErrMsg(null);
    if (!nameInput.trim() || !emailInput.trim() || passwordInput.length < 6) {
      setErrMsg(
        lang === 'ar'
          ? 'يرجى إدخال الاسم والبريد الإلكتروني وكلمة مرور من 6 أحرف على الأقل'
          : 'Enter name, email, and password (min 6 chars)'
      );
      return;
    }
    if (
      roleInput === 'worker' &&
      ((scopeInput === 'places' && selectedPlaces.length === 0) ||
        (scopeInput === 'apartments' && selectedApts.length === 0))
    ) {
      setErrMsg(t.noScopeSelectedErr);
      return;
    }

    setBusy(true);
    try {
      const savedName = nameInput.trim();
      const savedEmail = emailInput.trim().toLowerCase();
      const savedPass = passwordInput;
      const savedRole = roleInput;

      await createWorkerUser(actor, savedName, savedEmail, savedPass, savedRole, {
        accessScope: scopeInput,
        assignedPlaceIds: selectedPlaces,
        assignedApartmentIds: selectedApts,
      });

      setCreatedNotice({
        name: savedName,
        email: savedEmail,
        password: savedPass,
        role: savedRole,
      });
      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      setRoleInput('worker');
      setScopeInput('all');
      setSelectedPlaces([]);
      setSelectedApts([]);
    } catch {
      setErrMsg(
        lang === 'ar'
          ? 'تعذر إنشاء الحساب. قد يكون البريد الإلكتروني مستخدماً مسبقاً.'
          : 'Failed to create account. Email may already be in use.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditStaff = (u: StaffUser) => {
    setEditingStaff(u);
    setEditName(u.name);
    setEditRole(u.role);
    setEditScope(u.accessScope || 'all');
    setEditPlaces(u.assignedPlaceIds || []);
    setEditApts(u.assignedApartmentIds || []);
    setErrMsg(null);
  };

  const handleSaveEditStaff = async () => {
    if (!editingStaff || !editName.trim()) return;
    if (
      editRole === 'worker' &&
      ((editScope === 'places' && editPlaces.length === 0) ||
        (editScope === 'apartments' && editApts.length === 0))
    ) {
      setErrMsg(t.noScopeSelectedErr);
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      await updateStaffMember(actor, editingStaff, {
        name: editName,
        role: editRole,
        accessScope: editScope,
        assignedPlaceIds: editPlaces,
        assignedApartmentIds: editApts,
      });
      setEditingStaff(null);
    } catch {
      setErrMsg(lang === 'ar' ? 'تعذر حفظ التعديلات' : 'Failed to update staff');
    } finally {
      setBusy(false);
    }
  };

  const describeScope = (u: StaffUser): string => {
    if (u.role === 'manager') return t.managerRole;
    const sc = u.accessScope || 'all';
    if (sc === 'all') return t.allApartmentsAccessBadge;
    if (sc === 'places') {
      const names = places
        .filter((p) => (u.assignedPlaceIds || []).includes(p.id))
        .map((p) => p.name);
      return names.join(' · ') || t.scopePlaces;
    }
    const names = apartments
      .filter((a) => (u.assignedApartmentIds || []).includes(a.id))
      .map((a) => `${a.placeName} - ${a.name}`);
    return names.join(' · ') || t.scopeApartments;
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs
      .filter((l) => {
        if (!q) return true;
        return (
          l.details.toLowerCase().includes(q) ||
          l.actorName.toLowerCase().includes(q) ||
          (l.placeName || '').toLowerCase().includes(q) ||
          (l.apartmentName || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [logs, logSearch]);

  return (
    <View style={styles.root}>
      <View style={styles.headerCard}>
        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          options={[
            { key: 'staff', label: t.staffManagementTab },
            { key: 'logs', label: t.operationLogTab },
          ]}
          isRtl={isRtl}
        />
      </View>

      {subTab === 'staff' ? (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <Text style={[styles.sectionTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.addWorkerTitle}
            </Text>
            <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.workerRestrictionsNote}
            </Text>

            {errMsg ? <Text style={styles.errInline}>{errMsg}</Text> : null}

            {createdNotice ? (
              <View style={styles.createdBox}>
                <Text style={[styles.createdTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {createdNotice.name} (
                  {createdNotice.role === 'manager' ? t.managerRole : t.workerRole})
                </Text>
                <Text style={[styles.createdLine, TABULAR_NUMS]}>
                  {t.emailLabel}: {createdNotice.email}
                </Text>
                <Text style={[styles.createdLine, TABULAR_NUMS]}>
                  {t.passwordLabel}: {createdNotice.password}
                </Text>
              </View>
            ) : null}

            <FieldLabel text={`${t.workerNameLabel} *`} isRtl={isRtl} />
            <AppTextInput value={nameInput} onChangeText={setNameInput} isRtl={isRtl} />

            <FieldLabel text={`${t.workerEmailLabel} *`} isRtl={isRtl} />
            <AppTextInput
              value={emailInput}
              onChangeText={setEmailInput}
              placeholder={t.workerUsernamePlaceholder}
              keyboardType="email-address"
              autoCapitalize="none"
              forceLtr
            />

            <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <FieldLabel text={`${t.workerPasswordLabel} *`} isRtl={isRtl} />
              <TouchableOpacity
                onPress={generatePassword}
                style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              >
                <KeyRound size={14} color={colors.accent} />
                <Text style={styles.genPassText}>
                  {lang === 'ar' ? 'توليد كلمة مرور' : 'Generate'}
                </Text>
              </TouchableOpacity>
            </View>
            <View style={styles.passWrap}>
              <AppTextInput
                value={passwordInput}
                onChangeText={setPasswordInput}
                secureTextEntry={!showPass}
                autoCapitalize="none"
                forceLtr
                style={{ paddingRight: 44 }}
              />
              <TouchableOpacity
                onPress={() => setShowPass((v) => !v)}
                style={styles.eyeBtn}
              >
                {showPass ? (
                  <EyeOff size={18} color={colors.inkMuted} />
                ) : (
                  <Eye size={18} color={colors.inkMuted} />
                )}
              </TouchableOpacity>
            </View>

            <FieldLabel text={t.accountRoleLabel} isRtl={isRtl} />
            <SegmentedTabs
              value={roleInput}
              onChange={setRoleInput}
              options={[
                { key: 'worker', label: t.workerRole },
                { key: 'manager', label: t.managerRole },
              ]}
              isRtl={isRtl}
            />

            {roleInput === 'worker' ? (
              <View style={styles.scopeBox}>
                <FieldLabel text={t.workerVisibilityLabel} isRtl={isRtl} />
                <SegmentedTabs
                  value={scopeInput}
                  onChange={setScopeInput}
                  options={[
                    { key: 'all', label: t.scopeAll },
                    { key: 'places', label: t.scopePlaces },
                    { key: 'apartments', label: t.scopeApartments },
                  ]}
                  isRtl={isRtl}
                />
                {scopeInput === 'places' ? (
                  <View style={styles.checkList}>
                    {places.map((p) => {
                      const checked = selectedPlaces.includes(p.id);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          onPress={() => toggleId(selectedPlaces, p.id, setSelectedPlaces)}
                          style={[styles.checkRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                        >
                          {checked ? (
                            <CheckSquare size={18} color={colors.accent} />
                          ) : (
                            <Square size={18} color={colors.inkSubtle} />
                          )}
                          <Text style={styles.checkText}>{p.name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
                {scopeInput === 'apartments' ? (
                  <View style={styles.checkList}>
                    {apartments.map((a) => {
                      const checked = selectedApts.includes(a.id);
                      return (
                        <TouchableOpacity
                          key={a.id}
                          onPress={() => toggleId(selectedApts, a.id, setSelectedApts)}
                          style={[styles.checkRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                        >
                          {checked ? (
                            <CheckSquare size={18} color={colors.accent} />
                          ) : (
                            <Square size={18} color={colors.inkSubtle} />
                          )}
                          <Text style={styles.checkText}>
                            {a.placeName} · {a.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}

            <PrimaryButton
              label={busy ? t.saving : t.createWorkerBtn}
              onPress={() => void handleCreateStaff()}
              loading={busy}
              tone="dark"
              icon={<UserPlus size={16} color={colors.accentBright} />}
              isRtl={isRtl}
            />
          </View>

          {staffList.length === 0 ? (
            <EmptyCard
              title={t.noWorkersYet}
              icon={<Users size={24} color={colors.inkSubtle} />}
            />
          ) : (
            staffList.map((u) => {
              const isSelf = u.uid === actor.uid;
              return (
                <View key={u.uid} style={styles.staffCard}>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <View style={styles.flex1}>
                      <Text style={[styles.staffName, { textAlign: isRtl ? 'right' : 'left' }]}>
                        {u.name}
                      </Text>
                      <Text style={[styles.staffMeta, { textAlign: isRtl ? 'right' : 'left' }]}>
                        {u.email}
                      </Text>
                      <Text style={[styles.staffScope, { textAlign: isRtl ? 'right' : 'left' }]}>
                        {describeScope(u)}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusTag,
                        { backgroundColor: u.active ? colors.greenBg : colors.redBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusTagText,
                          { color: u.active ? colors.greenDark : colors.redDark },
                        ]}
                      >
                        {u.active ? t.workerStatusActive : t.workerStatusDisabled}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.rowStart, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <TouchableOpacity onPress={() => openEditStaff(u)} style={styles.smallBtn}>
                      <Edit3 size={14} color={colors.ink} />
                      <Text style={styles.smallBtnText}>{t.edit}</Text>
                    </TouchableOpacity>
                    {!isSelf ? (
                      <>
                        <TouchableOpacity
                          onPress={() => void toggleWorkerActive(actor, u)}
                          style={styles.smallBtn}
                        >
                          {u.active ? (
                            <UserX size={14} color={colors.amberDark} />
                          ) : (
                            <UserCheck size={14} color={colors.greenDark} />
                          )}
                          <Text style={styles.smallBtnText}>
                            {u.active ? t.disableWorkerBtn : t.enableWorkerBtn}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setConfirmDeleteStaff(u)}
                          style={[styles.smallBtn, styles.smallDelBtn]}
                        >
                          <Trash2 size={14} color={colors.redDark} />
                        </TouchableOpacity>
                      </>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : (
        <View style={styles.sectionStack}>
          <View style={styles.card}>
            <Text style={[styles.mutedText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.operationLogImmutableNote}
            </Text>
            <View style={styles.searchWrap}>
              <Search size={16} color={colors.inkSubtle} />
              <AppTextInput
                value={logSearch}
                onChangeText={setLogSearch}
                placeholder={t.searchApartments}
                isRtl={isRtl}
                style={styles.searchInput}
              />
            </View>
          </View>

          {filteredLogs.length === 0 ? (
            <EmptyCard
              title={t.noNotifications}
              icon={<History size={24} color={colors.inkSubtle} />}
            />
          ) : (
            filteredLogs.map((log) => (
              <View key={log.id} style={styles.logCard}>
                <Text style={[styles.logDetails, { textAlign: isRtl ? 'right' : 'left' }]}>
                  {log.details}
                </Text>
                <Text
                  style={[styles.logMeta, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}
                >
                  {t.actorLabel}: {log.actorName} ·{' '}
                  {formatRiyadhDateTime(log.createdAt, lang, timeFormat)}
                </Text>
                {log.beforeData || log.afterData ? (
                  <Text
                    style={[styles.logDiff, TABULAR_NUMS, { textAlign: isRtl ? 'right' : 'left' }]}
                  >
                    {log.beforeData ? `${t.beforeLabel}: ${log.beforeData}  ` : ''}
                    {log.afterData ? `${t.afterLabel}: ${log.afterData}` : ''}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </View>
      )}

      <SheetModal
        visible={editingStaff !== null}
        onClose={() => setEditingStaff(null)}
        title={t.editStaffTitle}
        subtitle={editingStaff?.email}
        isRtl={isRtl}
      >
        {errMsg ? <Text style={styles.errInline}>{errMsg}</Text> : null}
        <FieldLabel text={t.workerNameLabel} isRtl={isRtl} />
        <AppTextInput value={editName} onChangeText={setEditName} isRtl={isRtl} />

        <FieldLabel text={t.accountRoleLabel} isRtl={isRtl} />
        <SegmentedTabs
          value={editRole}
          onChange={setEditRole}
          options={[
            { key: 'worker', label: t.workerRole },
            { key: 'manager', label: t.managerRole },
          ]}
          isRtl={isRtl}
        />

        {editRole === 'worker' ? (
          <View style={styles.scopeBox}>
            <FieldLabel text={t.workerVisibilityLabel} isRtl={isRtl} />
            <SegmentedTabs
              value={editScope}
              onChange={setEditScope}
              options={[
                { key: 'all', label: t.scopeAll },
                { key: 'places', label: t.scopePlaces },
                { key: 'apartments', label: t.scopeApartments },
              ]}
              isRtl={isRtl}
            />
            {editScope === 'places' ? (
              <View style={styles.checkList}>
                {places.map((p) => {
                  const checked = editPlaces.includes(p.id);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => toggleId(editPlaces, p.id, setEditPlaces)}
                      style={[styles.checkRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                    >
                      {checked ? (
                        <CheckSquare size={18} color={colors.accent} />
                      ) : (
                        <Square size={18} color={colors.inkSubtle} />
                      )}
                      <Text style={styles.checkText}>{p.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {editScope === 'apartments' ? (
              <View style={styles.checkList}>
                {apartments.map((a) => {
                  const checked = editApts.includes(a.id);
                  return (
                    <TouchableOpacity
                      key={a.id}
                      onPress={() => toggleId(editApts, a.id, setEditApts)}
                      style={[styles.checkRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                    >
                      {checked ? (
                        <CheckSquare size={18} color={colors.accent} />
                      ) : (
                        <Square size={18} color={colors.inkSubtle} />
                      )}
                      <Text style={styles.checkText}>
                        {a.placeName} · {a.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}

        <PrimaryButton
          label={busy ? t.saving : t.save}
          onPress={() => void handleSaveEditStaff()}
          loading={busy}
          isRtl={isRtl}
        />
      </SheetModal>

      <ConfirmSheet
        visible={confirmDeleteStaff !== null}
        title={t.confirmDeleteTitle}
        message={`${t.delete}: ${confirmDeleteStaff?.name || ''}`}
        confirmLabel={t.confirmYesDelete}
        cancelLabel={t.cancel}
        busy={busy}
        isRtl={isRtl}
        onCancel={() => setConfirmDeleteStaff(null)}
        onConfirm={async () => {
          if (!confirmDeleteStaff) return;
          setBusy(true);
          try {
            await deleteWorkerDoc(actor, confirmDeleteStaff);
            setConfirmDeleteStaff(null);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: {
      gap: 12,
    },
    flex1: {
      flex: 1,
    },
    sectionStack: {
      gap: 10,
    },
    rowBetween: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    rowStart: {
      alignItems: 'center',
      gap: 8,
    },
    headerCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 12,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      padding: 14,
      gap: 10,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: c.ink,
    },
    mutedText: {
      fontSize: 12,
      lineHeight: 18,
      color: c.inkMuted,
    },
    errInline: {
      fontSize: 12,
      fontWeight: '700',
      color: c.redDark,
    },
    createdBox: {
      backgroundColor: c.greenBg,
      borderWidth: 1,
      borderColor: c.greenBorder,
      borderRadius: 12,
      padding: 12,
      gap: 4,
    },
    createdTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: c.greenDark,
    },
    createdLine: {
      fontSize: 12,
      fontWeight: '600',
      color: c.ink,
    },
    genPassText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
    },
    passWrap: {
      position: 'relative',
      justifyContent: 'center',
    },
    eyeBtn: {
      position: 'absolute',
      right: 12,
      height: 44,
      justifyContent: 'center',
    },
    scopeBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      gap: 8,
    },
    checkList: {
      gap: 6,
    },
    checkRow: {
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4,
    },
    checkText: {
      fontSize: 13,
      fontWeight: '600',
      color: c.ink,
    },
    staffCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 16,
      padding: 14,
      gap: 10,
    },
    staffName: {
      fontSize: 15,
      fontWeight: '800',
      color: c.ink,
    },
    staffMeta: {
      fontSize: 12,
      color: c.inkMuted,
    },
    staffScope: {
      fontSize: 11,
      fontWeight: '700',
      color: c.accent,
      marginTop: 2,
    },
    statusTag: {
      borderRadius: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    statusTagText: {
      fontSize: 11,
      fontWeight: '700',
    },
    smallBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 7,
      backgroundColor: c.bg,
    },
    smallDelBtn: {
      borderColor: c.redBorder,
      backgroundColor: c.redBg,
    },
    smallBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.bg,
      paddingHorizontal: 12,
    },
    searchInput: {
      flex: 1,
      borderWidth: 0,
      backgroundColor: 'transparent',
      paddingHorizontal: 0,
    },
    logCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    logDetails: {
      fontSize: 13,
      fontWeight: '700',
      color: c.ink,
    },
    logMeta: {
      fontSize: 11,
      color: c.inkMuted,
    },
    logDiff: {
      fontSize: 11,
      color: c.inkSecondary,
      backgroundColor: c.bg,
      borderRadius: 8,
      padding: 6,
      marginTop: 2,
    },
  });
