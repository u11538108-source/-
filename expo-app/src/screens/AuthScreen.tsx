import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Building2, Eye, EyeOff, Globe, Lock, ShieldAlert } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TRANSLATIONS } from '../i18n/translations';
import { ThemeColors, useAppTheme } from '../theme';
import { Language } from '../types/apartments';
import {
  AppTextInput,
  FieldLabel,
  PrimaryButton,
} from '../components/UiPrimitives';

interface AuthScreenProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<boolean>;
  externalError?: string | null;
  loading?: boolean;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  lang,
  onChangeLang,
  onSignIn,
  onResetPassword,
  externalError,
  loading = false,
}) => {
  const insets = useSafeAreaInsets();
  const t = TRANSLATIONS[lang];
  const isRtl = lang === 'ar';
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetNotice, setResetNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleSubmit = () => {
    if (!email.trim() || !password) return;
    setResetNotice(null);
    void onSignIn(email, password);
  };

  const handleReset = async () => {
    const clean = email.trim();
    if (!clean || !clean.includes('@')) {
      setResetNotice({ ok: false, msg: t.resetPasswordNeedEmail });
      return;
    }
    setResetBusy(true);
    setResetNotice(null);
    try {
      const sent = await onResetPassword(clean);
      setResetNotice({
        ok: sent,
        msg: sent ? t.resetPasswordSent : t.resetPasswordErr,
      });
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.root,
        {
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 16,
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.topRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <View style={[styles.brandRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={styles.brandIcon}>
              <Building2 size={22} color={colors.accentBright} />
            </View>
            <Text style={styles.brandTitle}>{t.appName}</Text>
          </View>

          <TouchableOpacity
            onPress={() => onChangeLang(lang === 'ar' ? 'en' : 'ar')}
            style={[styles.langBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
          >
            <Globe size={16} color={colors.accent} />
            <Text style={styles.langBtnText}>{lang === 'ar' ? 'English' : 'العربية'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <View style={[styles.closedNotice, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Lock size={14} color={colors.accent} />
            <Text style={[styles.closedNoticeText, { textAlign: isRtl ? 'right' : 'left' }]}>
              {t.closedSystemBadge}
            </Text>
          </View>

          <Text style={[styles.title, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.loginTitle}
          </Text>
          <Text style={[styles.subtitle, { textAlign: isRtl ? 'right' : 'left' }]}>
            {t.loginSubtitle}
          </Text>

          {externalError ? (
            <View style={[styles.errorBox, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <ShieldAlert size={18} color={colors.redDark} />
              <Text style={[styles.errorText, { textAlign: isRtl ? 'right' : 'left' }]}>
                {externalError}
              </Text>
            </View>
          ) : null}

          <View style={styles.fieldGroup}>
            <FieldLabel text={t.emailLabel} isRtl={isRtl} />
            <AppTextInput
              value={email}
              onChangeText={setEmail}
              placeholder={t.usernamePlaceholder}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              forceLtr
              returnKeyType="next"
            />
          </View>

          <View style={styles.fieldGroup}>
            <FieldLabel text={t.passwordLabel} isRtl={isRtl} />
            <View style={styles.passwordWrap}>
              <AppTextInput
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                forceLtr
                style={styles.passwordInput}
                returnKeyType="done"
                onSubmitEditing={handleSubmit}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.eyeBtn}
                hitSlop={8}
              >
                {showPassword ? (
                  <EyeOff size={18} color={colors.inkMuted} />
                ) : (
                  <Eye size={18} color={colors.inkMuted} />
                )}
              </TouchableOpacity>
            </View>
          </View>

          <PrimaryButton
            label={loading ? t.signingIn : t.signInBtn}
            onPress={handleSubmit}
            loading={loading}
            disabled={!email.trim() || !password}
            tone="dark"
            isRtl={isRtl}
          />

          <TouchableOpacity
            onPress={() => void handleReset()}
            disabled={resetBusy || loading}
            style={styles.resetBtn}
          >
            <Text style={styles.resetBtnText}>
              {resetBusy ? t.saving : t.resetPasswordBtn}
            </Text>
          </TouchableOpacity>

          {resetNotice ? (
            <View
              style={[
                styles.resetNoticeBox,
                resetNotice.ok ? styles.resetNoticeOk : styles.resetNoticeErr,
              ]}
            >
              <Text
                style={[
                  styles.resetNoticeText,
                  {
                    color: resetNotice.ok ? colors.greenDark : colors.redDark,
                    textAlign: isRtl ? 'right' : 'left',
                  },
                ]}
              >
                {resetNotice.msg}
              </Text>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: c.bg,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: 20,
      paddingVertical: 24,
      gap: 20,
    },
    topRow: {
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    brandRow: {
      alignItems: 'center',
      gap: 10,
    },
    brandIcon: {
      width: 42,
      height: 42,
      borderRadius: 12,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: c.ink,
    },
    langBtn: {
      minHeight: 40,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      gap: 6,
    },
    langBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.ink,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 22,
      padding: 20,
      gap: 14,
    },
    closedNotice: {
      alignItems: 'center',
      gap: 8,
      backgroundColor: c.bg,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    closedNoticeText: {
      flex: 1,
      fontSize: 11,
      fontWeight: '700',
      color: c.inkSecondary,
    },
    title: {
      fontSize: 22,
      fontWeight: '800',
      color: c.ink,
    },
    subtitle: {
      fontSize: 13,
      lineHeight: 20,
      color: c.inkMuted,
    },
    errorBox: {
      alignItems: 'flex-start',
      gap: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.redBorder,
      backgroundColor: c.redBg,
      padding: 12,
    },
    errorText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
      color: c.redDark,
    },
    fieldGroup: {
      marginTop: 2,
    },
    passwordWrap: {
      position: 'relative',
      justifyContent: 'center',
    },
    passwordInput: {
      paddingRight: 44,
    },
    eyeBtn: {
      position: 'absolute',
      right: 12,
      height: 44,
      justifyContent: 'center',
    },
    resetBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 8,
    },
    resetBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.accent,
    },
    resetNoticeBox: {
      borderRadius: 12,
      borderWidth: 1,
      padding: 11,
    },
    resetNoticeOk: {
      borderColor: c.greenBorder,
      backgroundColor: c.greenBg,
    },
    resetNoticeErr: {
      borderColor: c.redBorder,
      backgroundColor: c.redBg,
    },
    resetNoticeText: {
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
    },
  });
